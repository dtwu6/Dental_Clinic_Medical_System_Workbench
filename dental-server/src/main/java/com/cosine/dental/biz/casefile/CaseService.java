package com.cosine.dental.biz.casefile;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.biz.ai.CaseAiService;
import com.cosine.dental.common.BizException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 病例管理（M4-B）：草稿保存、归档、详情、删除；归档时联动预约状态。
 */
@Service
public class CaseService {

    private static final Logger log = LoggerFactory.getLogger(CaseService.class);

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final CaseAiService caseAi;
    private final CasePdfService casePdf;

    public CaseService(JdbcTemplate jdbc, ObjectMapper mapper, CaseAiService caseAi, CasePdfService casePdf) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.caseAi = caseAi;
        this.casePdf = casePdf;
    }

    /** 导出文件：字节 + 文件名 */
    public record PdfFile(String filename, byte[] bytes) {
    }

    /* ---------------- 会员端 ---------------- */

    public Map<String, Object> listMine(Long userId, String year, int page, int size) {
        Long patientId = patientIdOf(userId);
        List<Map<String, Object>> all = payloads(
                "SELECT payload FROM medical_case WHERE patient_id = ? AND status = 'ARCHIVED' ORDER BY visit_date DESC",
                patientId);
        List<Map<String, Object>> filtered = new ArrayList<>();
        for (Map<String, Object> c : all) {
            if (year != null && !year.isBlank() && !str(c.get("visitDate")).startsWith(year)) {
                continue;
            }
            filtered.add(c);
        }
        List<String> years = new ArrayList<>();
        for (Map<String, Object> c : all) {
            String y = str(c.get("visitDate"));
            if (y.length() >= 4 && !years.contains(y.substring(0, 4))) {
                years.add(y.substring(0, 4));
            }
        }
        years.sort((a, b) -> b.compareTo(a));
        return page(filtered, page, size, years, true);
    }

    public Map<String, Object> detailMine(Long userId, Long id) {
        Long patientId = patientIdOf(userId);
        Map<String, Object> c = load(id);
        if (c == null || !patientId.equals(longOf(c.get("patientId")))) {
            throw new BizException(40301, "无权查看该病例");
        }
        if (!"ARCHIVED".equals(str(c.get("status")))) {
            throw new BizException(40401, "病例尚未归档");
        }
        return view(c, false);
    }

    /* ---------------- 医护端 ---------------- */

    public Map<String, Object> listDoctor(Long userId, String status, String keyword, int page, int size) {
        Long doctorId = doctorIdOf(userId);
        List<Map<String, Object>> all = payloads(
                "SELECT payload FROM medical_case WHERE doctor_id = ? ORDER BY visit_date DESC", doctorId);
        String kw = keyword == null ? "" : keyword.trim();
        List<Map<String, Object>> filtered = new ArrayList<>();
        for (Map<String, Object> c : all) {
            if (status != null && !status.isBlank() && !status.equals(str(c.get("status")))) {
                continue;
            }
            if (!kw.isEmpty()) {
                String name = patientName(longOf(c.get("patientId")));
                String diag = str(c.get("diagnosis"));
                String no = str(c.get("caseNo"));
                if (!name.contains(kw) && !diag.contains(kw) && !no.contains(kw)) {
                    continue;
                }
            }
            filtered.add(c);
        }
        long draft = all.stream().filter(x -> "DRAFT".equals(str(x.get("status")))).count();
        long archived = all.stream().filter(x -> "ARCHIVED".equals(str(x.get("status")))).count();
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("DRAFT", draft);
        counts.put("ARCHIVED", archived);
        Map<String, Object> data = page(filtered, page, size, null, true);
        data.put("counts", counts);
        return data;
    }

    public Map<String, Object> detailDoctor(Long userId, Long id) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> c = load(id);
        if (c == null || !doctorId.equals(longOf(c.get("doctorId")))) {
            throw new BizException(40401, "病例不存在或无权查看");
        }
        Map<String, Object> view = view(c, true);
        Long apptId = longOf(c.get("appointmentId"));
        if (apptId > 0) {
            List<Map<String, Object>> rows = jdbc.queryForList("SELECT payload FROM appointment WHERE id = ?", apptId);
            if (!rows.isEmpty()) {
                try {
                    view.put("appointment", mapper.readValue(str(rows.get(0).get("payload")),
                            new TypeReference<LinkedHashMap<String, Object>>() {
                            }));
                } catch (Exception ignored) {
                    view.put("appointment", null);
                }
            }
        } else {
            view.put("appointment", null);
        }
        return view;
    }

    /** 仅归档病例可导出；仅病例所属医生可导出；每次导出写审计。 */
    public PdfFile exportPdf(Long userId, Long id) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> c = load(id);
        if (c == null || !doctorId.equals(longOf(c.get("doctorId")))) {
            throw new BizException(40401, "病例不存在或无权查看");
        }
        if (!"ARCHIVED".equals(str(c.get("status")))) {
            throw new BizException(40903, "病例尚未归档，暂不支持导出 PDF");
        }
        Long patientId = longOf(c.get("patientId"));
        Map<String, Object> p = one("SELECT u.real_name AS name, u.phone AS phone, p.gender AS gender, "
                + "p.birthday AS birthday FROM patient p LEFT JOIN sys_user u ON p.user_id = u.id WHERE p.id = ?", patientId);
        Map<String, Object> d = one("SELECT u.real_name AS name, d.title AS title FROM doctor d "
                + "LEFT JOIN sys_user u ON d.user_id = u.id WHERE d.id = ?", doctorId);
        Map<String, Object> clinic = null;
        try {
            clinic = one("SELECT address, phone FROM clinic_profile LIMIT 1");
        } catch (Exception ignored) {
            /* 诊所资料缺失时使用默认抬头 */
        }

        Map<String, Object> model = new LinkedHashMap<>();
        model.put("case", c);
        model.put("caseNo", str(c.get("caseNo")));
        model.put("patientName", p == null ? "" : str(p.get("name")));
        model.put("patientPhone", p == null ? "" : str(p.get("phone")));
        model.put("patientGender", p == null ? 0 : num(p.get("gender")));
        model.put("patientAge", p == null ? 0 : ageOf(str(p.get("birthday"))));
        model.put("doctorName", d == null ? "" : str(d.get("name")));
        model.put("doctorTitle", d == null ? "" : str(d.get("title")));
        model.put("clinicAddress", clinic == null ? "" : str(clinic.get("address")));
        model.put("clinicPhone", clinic == null ? "" : str(clinic.get("phone")));
        model.put("aiUsed", bool(c.get("aiUsed")));
        model.put("aiReviewedAt", str(c.get("aiReviewedAt")));
        model.put("generatedAt", OffsetDateTime.now().toString());

        byte[] bytes = casePdf.render(model);
        auditExport(userId, doctorId, id, str(c.get("caseNo")));
        String filename = "病历_" + sanitizeFilename(str(model.get("patientName")))
                + "_" + str(c.get("visitDate")) + ".pdf";
        return new PdfFile(filename, bytes);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> save(Long userId, Map<String, Object> payload) {
        Long doctorId = doctorIdOf(userId);
        Long id = longOf(payload.get("id"));
        Long patientId = longOf(payload.get("patientId"));
        if (patientId <= 0) {
            throw new BizException(40001, "请选择患者");
        }
        String status = "ARCHIVED".equals(str(payload.get("status"))) ? "ARCHIVED" : "DRAFT";
        if ("ARCHIVED".equals(status)) {
            requireText(payload, "chiefComplaint", "请填写主诉症状");
            requireText(payload, "diagnosis", "请填写诊断");
            requireText(payload, "treatmentPlan", "请填写治疗计划");
        }

        Map<String, Object> c;
        if (id > 0) {
            c = load(id);
            if (c == null || !doctorId.equals(longOf(c.get("doctorId")))) {
                throw new BizException(40401, "病例不存在");
            }
            if ("ARCHIVED".equals(str(c.get("status")))) {
                throw new BizException(40903, "已归档病例不可编辑");
            }
        } else {
            id = nextId();
            String date = payload.get("visitDate") == null || str(payload.get("visitDate")).isBlank()
                    ? LocalDate.now().toString() : str(payload.get("visitDate"));
            c = new LinkedHashMap<>();
            c.put("id", id);
            c.put("caseNo", "MC" + date.replace("-", "").substring(2) + String.format("%04d", id % 10000));
            c.put("doctorId", doctorId);
            c.put("visitCount", 1);
            c.put("createdAt", OffsetDateTime.now().toString());
        }

        c.put("patientId", patientId);
        if (longOf(payload.get("appointmentId")) > 0) {
            c.put("appointmentId", longOf(payload.get("appointmentId")));
        }
        c.put("visitDate", str(payload.getOrDefault("visitDate", c.get("visitDate"))));
        c.put("chiefComplaint", str(payload.get("chiefComplaint")));
        c.put("pastHistory", str(payload.get("pastHistory")));
        c.put("allergyHistory", str(payload.get("allergyHistory")));
        c.put("oralExam", str(payload.get("oralExam")));
        c.put("imagingExam", str(payload.get("imagingExam")));
        c.put("diagnosis", str(payload.get("diagnosis")));
        c.put("clinicalDiagnosis", str(payload.get("clinicalDiagnosis")));
        c.put("treatmentPlan", str(payload.get("treatmentPlan")));
        c.put("treatmentRecord", str(payload.get("treatmentRecord")));
        c.put("advice", str(payload.get("advice")));
        c.put("nextVisit", str(payload.get("nextVisit")));

        String template = str(payload.get("template"));
        if (template.isBlank()) {
            template = str(c.get("template"));
        }
        c.put("template", template);

        boolean aiUsed = bool(payload.get("aiUsed")) || bool(c.get("aiUsed"));
        c.put("aiUsed", aiUsed);
        String aiModel = str(payload.get("aiModel"));
        if (aiModel.isBlank()) {
            aiModel = str(c.get("aiModel"));
        }
        c.put("aiModel", aiModel);
        String aiTemplate = str(payload.get("aiTemplate"));
        if (aiTemplate.isBlank()) {
            aiTemplate = str(c.get("aiTemplate"));
        }
        c.put("aiTemplate", aiTemplate);

        c.put("status", status);
        c.put("updatedAt", OffsetDateTime.now().toString());

        if ("ARCHIVED".equals(status)) {
            c.put("archivedAt", OffsetDateTime.now().toString());
            if (aiUsed) {
                c.put("aiReviewedAt", OffsetDateTime.now().toString());
            }
            Integer n = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM medical_case WHERE patient_id = ? AND doctor_id = ? AND status = 'ARCHIVED' AND id <> ?",
                    Integer.class, patientId, doctorId, id);
            c.put("visitCount", (n == null ? 0 : n) + 1);
            Long apptId = longOf(c.get("appointmentId"));
            if (apptId > 0) {
                jdbc.update("UPDATE appointment SET status = 'COMPLETED' WHERE id = ? AND status = 'CONFIRMED'", apptId);
            }
        }

        upsert(c);

        /* 归档即沉淀：把结构化病例推送到智能体知识库（失败不阻断归档） */
        if ("ARCHIVED".equals(status)) {
            try {
                caseAi.syncKnowledge(userId, Map.of("caseId", id));
            } catch (Exception e) {
                org.slf4j.LoggerFactory.getLogger(CaseService.class)
                        .warn("病例知识沉淀失败 case#{}：{}", id, e.getMessage());
            }
        }
        return c;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> archive(Long userId, Long id) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> c = load(id);
        if (c == null || !doctorId.equals(longOf(c.get("doctorId")))) {
            throw new BizException(40401, "病例不存在");
        }
        if ("ARCHIVED".equals(str(c.get("status")))) {
            throw new BizException(40903, "病例已归档");
        }
        Map<String, Object> payload = new LinkedHashMap<>(c);
        payload.put("status", "ARCHIVED");
        return save(userId, payload);
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean delete(Long userId, Long id) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> c = load(id);
        if (c == null || !doctorId.equals(longOf(c.get("doctorId")))) {
            throw new BizException(40401, "病例不存在");
        }
        if (!"DRAFT".equals(str(c.get("status")))) {
            throw new BizException(40903, "仅草稿可删除");
        }
        jdbc.update("DELETE FROM medical_case WHERE id = ?", id);
        return true;
    }

    private void auditExport(Long userId, Long doctorId, Long caseId, String caseNo) {
        Map<String, Object> entry = new LinkedHashMap<>();
        entry.put("userId", userId);
        entry.put("username", "");
        entry.put("role", "DOCTOR");
        entry.put("module", "病例");
        entry.put("action", "EXPORT_PDF");
        entry.put("target", "case#" + caseId);
        entry.put("detail", "PDF · " + caseNo);
        entry.put("createdAt", OffsetDateTime.now().toString());
        entry.put("payload", Map.of("doctorId", doctorId, "caseId", caseId, "caseNo", caseNo));
        Long logId = jdbc.queryForObject("SELECT COALESCE(MAX(id), 0) + 1 FROM op_log", Long.class);
        jdbc.update("INSERT INTO op_log (id, user_id, username, role, module, action, target, detail, created_at, payload) "
                        + "VALUES (?,?,?,?,?,?,?,?,?,?)",
                logId, userId, "", "DOCTOR", "病例", "EXPORT_PDF", "case#" + caseId,
                "PDF · " + caseNo, str(entry.get("createdAt")), json(entry));
    }

    private static boolean bool(Object o) {
        if (o instanceof Boolean b) {
            return b;
        }
        if (o instanceof Number n) {
            return n.intValue() != 0;
        }
        return "true".equalsIgnoreCase(String.valueOf(o)) || "1".equals(String.valueOf(o));
    }

    private static int ageOf(String birthday) {
        if (birthday == null || birthday.isBlank()) {
            return 0;
        }
        try {
            return java.time.Period.between(LocalDate.parse(birthday.trim()), LocalDate.now()).getYears();
        } catch (Exception e) {
            return 0;
        }
    }

    private static String sanitizeFilename(String name) {
        if (name == null || name.isBlank()) {
            return "患者";
        }
        return name.replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_");
    }

    /* ---------------- 内部 ---------------- */

    private void requireText(Map<String, Object> p, String key, String msg) {
        if (str(p.get(key)).trim().isEmpty()) {
            throw new BizException(40001, msg);
        }
    }

    private Long patientIdOf(Long userId) {
        List<Long> ids = jdbc.query("SELECT id FROM patient WHERE user_id = ?", (rs, i) -> rs.getLong(1), userId);
        if (ids.isEmpty()) {
            throw new BizException(40301, "当前账号未绑定患者档案");
        }
        return ids.get(0);
    }

    private Long doctorIdOf(Long userId) {
        List<Long> ids = jdbc.query("SELECT id FROM doctor WHERE user_id = ?", (rs, i) -> rs.getLong(1), userId);
        if (ids.isEmpty()) {
            throw new BizException(40301, "当前账号未绑定医生档案");
        }
        return ids.get(0);
    }

    private Long nextId() {
        Long max = jdbc.queryForObject("SELECT COALESCE(MAX(id), 0) FROM medical_case", Long.class);
        return (max == null ? 0 : max) + 1;
    }

    private Map<String, Object> load(Long id) {
        List<String> rows = jdbc.query("SELECT payload FROM medical_case WHERE id = ?", (rs, i) -> rs.getString(1), id);
        if (rows.isEmpty() || rows.get(0) == null) {
            return null;
        }
        try {
            return mapper.readValue(rows.get(0), new TypeReference<LinkedHashMap<String, Object>>() {
            });
        } catch (Exception e) {
            return null;
        }
    }

    private List<Map<String, Object>> payloads(String sql, Object... args) {
        List<String> rows = jdbc.query(sql, (rs, i) -> rs.getString(1), args);
        List<Map<String, Object>> list = new ArrayList<>();
        for (String p : rows) {
            if (p == null || p.isBlank()) {
                continue;
            }
            try {
                list.add(mapper.readValue(p, new TypeReference<LinkedHashMap<String, Object>>() {
                }));
            } catch (Exception ignored) {
                /* 跳过损坏记录 */
            }
        }
        return list;
    }

    private void upsert(Map<String, Object> c) {
        Long id = longOf(c.get("id"));
        Integer exists = jdbc.queryForObject("SELECT COUNT(*) FROM medical_case WHERE id = ?", Integer.class, id);
        String json = json(c);
        if (exists != null && exists > 0) {
            jdbc.update("UPDATE medical_case SET case_no = ?, patient_id = ?, doctor_id = ?, appointment_id = ?, "
                            + "visit_date = ?, diagnosis = ?, status = ?, next_visit = ?, payload = ? WHERE id = ?",
                    str(c.get("caseNo")), longOf(c.get("patientId")), longOf(c.get("doctorId")),
                    longOf(c.get("appointmentId")) == 0 ? null : longOf(c.get("appointmentId")),
                    str(c.get("visitDate")), str(c.get("diagnosis")), str(c.get("status")),
                    str(c.get("nextVisit")), json, id);
        } else {
            jdbc.update("INSERT INTO medical_case (id, case_no, patient_id, doctor_id, appointment_id, visit_date, "
                            + "diagnosis, status, next_visit, created_at, payload) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                    id, str(c.get("caseNo")), longOf(c.get("patientId")), longOf(c.get("doctorId")),
                    longOf(c.get("appointmentId")) == 0 ? null : longOf(c.get("appointmentId")),
                    str(c.get("visitDate")), str(c.get("diagnosis")), str(c.get("status")),
                    str(c.get("nextVisit")), str(c.get("createdAt")), json);
        }
    }

    private Map<String, Object> page(List<Map<String, Object>> rows, int page, int size, List<String> years, boolean withPatient) {
        int p = Math.max(1, page);
        int s = Math.max(1, Math.min(size, 100));
        int from = Math.min(rows.size(), (p - 1) * s);
        int to = Math.min(rows.size(), from + s);
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> c : rows.subList(from, to)) {
            list.add(view(c, withPatient));
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("list", list);
        data.put("total", rows.size());
        data.put("page", p);
        data.put("size", s);
        data.put("hasMore", to < rows.size());
        if (years != null) {
            data.put("years", years);
        }
        return data;
    }

    /** 追加医生与患者展示字段 */
    private Map<String, Object> view(Map<String, Object> c, boolean withPatient) {
        Map<String, Object> v = new LinkedHashMap<>(c);
        Map<String, Object> d = one("SELECT d.title AS title, u.real_name AS name, dept.name AS dept_name "
                + "FROM doctor d LEFT JOIN sys_user u ON d.user_id = u.id LEFT JOIN department dept ON d.dept_id = dept.id "
                + "WHERE d.id = ?", longOf(c.get("doctorId")));
        v.put("doctorName", d == null ? "" : str(d.get("name")));
        v.put("doctorTitle", d == null ? "" : str(d.get("title")));
        v.put("deptName", d == null ? "" : str(d.get("dept_name")));
        if (withPatient) {
            Map<String, Object> p = one("SELECT p.gender, p.birthday, p.allergy, p.history, u.real_name AS name, u.phone "
                    + "FROM patient p LEFT JOIN sys_user u ON p.user_id = u.id WHERE p.id = ?", longOf(c.get("patientId")));
            v.put("patientName", p == null ? "" : str(p.get("name")));
            v.put("patientPhone", p == null ? "" : str(p.get("phone")));
            v.put("patientGender", p == null ? 0 : num(p.get("gender")));
            v.put("patientBirthday", p == null ? "" : str(p.get("birthday")));
            v.put("patientAllergy", p == null ? "" : str(p.get("allergy")));
            v.put("patientHistory", p == null ? "" : str(p.get("history")));
        }
        return v;
    }

    private String patientName(Long patientId) {
        Map<String, Object> p = one("SELECT u.real_name AS name FROM patient p LEFT JOIN sys_user u ON p.user_id = u.id WHERE p.id = ?", patientId);
        return p == null ? "" : str(p.get("name"));
    }

    private Map<String, Object> one(String sql, Object... args) {
        List<Map<String, Object>> rows = jdbc.queryForList(sql, args);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private String json(Object o) {
        try {
            return mapper.writeValueAsString(o);
        } catch (Exception e) {
            throw new IllegalStateException("JSON 序列化失败", e);
        }
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static int num(Object o) {
        return o == null ? 0 : ((Number) o).intValue();
    }

    private static Long longOf(Object o) {
        if (o == null) {
            return 0L;
        }
        if (o instanceof Number n) {
            return n.longValue();
        }
        try {
            return Long.parseLong(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }
}
