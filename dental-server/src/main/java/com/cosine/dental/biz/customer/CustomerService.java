package com.cosine.dental.biz.customer;

import java.security.SecureRandom;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.common.BizException;
import com.cosine.dental.security.PasswordService;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 客户管理（M4-B）：管理员维护全部客户；医生只看与自己有过预约的客户。
 */
@Service
public class CustomerService {

    private static final String DEFAULT_PASSWORD = "Patient@123";

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final PasswordService passwords;

    public CustomerService(JdbcTemplate jdbc, ObjectMapper mapper, PasswordService passwords) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.passwords = passwords;
    }

    /* ---------------- 管理员端 ---------------- */

    public Map<String, Object> listAll(String keyword, String status, int page, int size) {
        List<Map<String, Object>> all = rows("SELECT payload FROM patient", null);
        List<Map<String, Object>> list = new ArrayList<>();
        String kw = keyword == null ? "" : keyword.trim();
        for (Map<String, Object> p : all) {
            Map<String, Object> row = row(p);
            if (!kw.isEmpty()) {
                if (kw.matches("^\\d{1,6}$")) {
                    if (!String.valueOf(row.get("id")).equals(kw)) {
                        continue;
                    }
                } else if (kw.matches("^\\d{4,11}$")) {
                    if (!str(row.get("phone")).contains(kw)) {
                        continue;
                    }
                } else if (!str(row.get("name")).contains(kw)) {
                    continue;
                }
            }
            if (status != null && !status.isBlank() && !String.valueOf(row.get("status")).equals(status)) {
                continue;
            }
            list.add(row);
        }
        list.sort((a, b) -> str(b.get("lastVisit")).compareTo(str(a.get("lastVisit"))));
        Map<String, Object> data = page(list, page, size);
        long active = list.stream().filter(x -> num(x.get("status")) == 1).count();
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("total", all.size());
        counts.put("active", active);
        counts.put("disabled", list.size() - active);
        data.put("counts", counts);
        return data;
    }

    public Map<String, Object> detail(Long patientId) {
        Map<String, Object> p = one("SELECT payload FROM patient WHERE id = ?", patientId);
        if (p == null) {
            throw new BizException(40401, "客户不存在");
        }
        Map<String, Object> data = row(p);
        data.put("appointments", appointmentsOf(patientId));
        data.put("cases", casesOf(patientId));
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> create(Long adminUserId, Map<String, Object> payload) {
        String name = str(payload.get("realName")).trim();
        String phone = str(payload.get("phone")).trim();
        int gender = num(payload.get("gender"));
        String birthday = str(payload.get("birthday"));
        validate(name, phone, gender, birthday);
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM sys_user WHERE phone = ? OR username = ?",
                Integer.class, phone, phone);
        if (dup != null && dup > 0) {
            throw new BizException(40906, "手机号已被使用");
        }
        Long userId = nextId("sys_user");
        Long patientId = nextId("patient");
        String now = OffsetDateTime.now().toString();
        jdbc.update("INSERT INTO sys_user (id, username, password, role, real_name, phone, status, is_owner, created_by, created_at, payload) "
                        + "VALUES (?,?,?,'PATIENT',?,?,1,0,?,?,?)",
                userId, phone, passwords.encode(DEFAULT_PASSWORD), name, phone, adminUserId, now,
                json(Map.of("id", userId, "username", phone, "password", passwords.encode(DEFAULT_PASSWORD),
                        "role", "PATIENT", "realName", name, "phone", phone, "status", 1,
                        "createdBy", adminUserId, "createdAt", now)));
        jdbc.update("INSERT INTO patient (id, user_id, gender, birthday, allergy, history, created_at, payload) VALUES (?,?,?,?,?,?,?,?)",
                patientId, userId, gender, birthday, str(payload.get("allergy")), str(payload.get("history")), now,
                json(Map.of("id", patientId, "userId", userId, "gender", gender, "birthday", birthday,
                        "allergy", str(payload.get("allergy")), "history", str(payload.get("history")), "createdAt", now)));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", patientId);
        data.put("initialPassword", DEFAULT_PASSWORD);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean update(Long patientId, Map<String, Object> payload) {
        Map<String, Object> p = one("SELECT payload FROM patient WHERE id = ?", patientId);
        if (p == null) {
            throw new BizException(40401, "客户不存在");
        }
        String name = str(payload.get("realName")).trim();
        String phone = str(payload.get("phone")).trim();
        int gender = num(payload.get("gender"));
        String birthday = str(payload.get("birthday"));
        validate(name, phone, gender, birthday);
        Long userId = longOf(p.get("userId"));
        Integer dup = jdbc.queryForObject("SELECT COUNT(*) FROM sys_user WHERE id <> ? AND (phone = ? OR username = ?)",
                Integer.class, userId, phone, phone);
        if (dup != null && dup > 0) {
            throw new BizException(40906, "手机号已被使用");
        }
        jdbc.update("UPDATE sys_user SET real_name = ?, phone = ?, username = ? WHERE id = ?", name, phone, phone, userId);
        Map<String, Object> u = one("SELECT payload FROM sys_user WHERE id = ?", userId);
        if (u != null) {
            u.put("realName", name);
            u.put("phone", phone);
            u.put("username", phone);
            jdbc.update("UPDATE sys_user SET payload = ? WHERE id = ?", json(u), userId);
        }
        p.put("gender", gender);
        p.put("birthday", birthday);
        p.put("allergy", str(payload.get("allergy")));
        p.put("history", str(payload.get("history")));
        jdbc.update("UPDATE patient SET gender = ?, birthday = ?, allergy = ?, history = ?, payload = ? WHERE id = ?",
                gender, birthday, str(payload.get("allergy")), str(payload.get("history")), json(p), patientId);
        return true;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> setStatus(Long patientId, Integer status, String reason) {
        Map<String, Object> p = one("SELECT payload FROM patient WHERE id = ?", patientId);
        if (p == null) {
            throw new BizException(40401, "客户不存在");
        }
        int next = status != null && status == 1 ? 1 : 0;
        String r = reason == null ? "" : reason.trim();
        if (next == 0 && r.isEmpty()) {
            throw new BizException(40001, "禁用需填写原因");
        }
        Long userId = longOf(p.get("userId"));
        jdbc.update("UPDATE sys_user SET status = ? WHERE id = ?", next, userId);
        Map<String, Object> u = one("SELECT payload FROM sys_user WHERE id = ?", userId);
        if (u != null) {
            u.put("status", next);
            if (next == 0) {
                u.put("disabledReason", r);
                u.put("disabledAt", OffsetDateTime.now().toString());
            }
            jdbc.update("UPDATE sys_user SET payload = ? WHERE id = ?", json(u), userId);
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", patientId);
        data.put("status", next);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> resetPassword(Long patientId) {
        Map<String, Object> p = one("SELECT payload FROM patient WHERE id = ?", patientId);
        if (p == null) {
            throw new BizException(40401, "客户不存在");
        }
        String plain = "Dental@" + (1000 + new SecureRandom().nextInt(9000));
        Long userId = longOf(p.get("userId"));
        jdbc.update("UPDATE sys_user SET password = ? WHERE id = ?", passwords.encode(plain), userId);
        Map<String, Object> u = one("SELECT payload FROM sys_user WHERE id = ?", userId);
        if (u != null) {
            u.put("password", passwords.encode(plain));
            jdbc.update("UPDATE sys_user SET payload = ? WHERE id = ?", json(u), userId);
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("password", plain);
        return data;
    }

    public List<Map<String, Object>> logs(Long patientId) {
        Map<String, Object> p = one("SELECT payload FROM patient WHERE id = ?", patientId);
        String target = "patient#" + patientId;
        String userTarget = p == null ? "" : "user#" + longOf(p.get("userId"));
        return rows("SELECT payload FROM op_log WHERE target = ? OR target = ? ORDER BY created_at DESC", target, userTarget);
    }

    /* ---------------- 医护端 ---------------- */

    public Map<String, Object> listDoctor(Long userId, String keyword, int page, int size) {
        Long doctorId = doctorIdOf(userId);
        List<Map<String, Object>> related = jdbc.queryForList(
                "SELECT DISTINCT patient_id FROM appointment WHERE doctor_id = ?", doctorId);
        String kw = keyword == null ? "" : keyword.trim();
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> r : related) {
            Long pid = ((Number) r.get("patient_id")).longValue();
            Map<String, Object> p = one("SELECT payload FROM patient WHERE id = ?", pid);
            if (p == null) {
                continue;
            }
            Map<String, Object> row = doctorRow(p, doctorId);
            if (!kw.isEmpty() && !str(row.get("name")).contains(kw) && !str(row.get("phone")).contains(kw)) {
                continue;
            }
            list.add(row);
        }
        list.sort((a, b) -> str(b.get("lastVisit")).compareTo(str(a.get("lastVisit"))));
        return page(list, page, size);
    }

    public Map<String, Object> detailDoctor(Long userId, Long patientId) {
        Long doctorId = doctorIdOf(userId);
        Integer relation = jdbc.queryForObject(
                "SELECT COUNT(*) FROM appointment WHERE doctor_id = ? AND patient_id = ?", Integer.class, doctorId, patientId);
        if (relation == null || relation == 0) {
            throw new BizException(40301, "该客户不属于当前医生");
        }
        Map<String, Object> p = one("SELECT payload FROM patient WHERE id = ?", patientId);
        if (p == null) {
            throw new BizException(40401, "客户不存在");
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("patient", doctorRow(p, doctorId));
        data.put("appointments", appointmentsOfDoctor(patientId, doctorId));
        data.put("cases", casesOfDoctor(patientId, doctorId));
        return data;
    }

    /** 下拉用患者选项（病例/影像等页面） */
    public List<Map<String, Object>> patientOptions(Long userId, String keyword) {
        Long doctorId = doctorIdOf(userId);
        String kw = keyword == null ? "" : keyword.trim();
        List<Map<String, Object>> related = jdbc.queryForList(
                "SELECT DISTINCT patient_id FROM appointment WHERE doctor_id = ?", doctorId);
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> r : related) {
            Long pid = ((Number) r.get("patient_id")).longValue();
            Map<String, Object> p = one("SELECT payload FROM patient WHERE id = ?", pid);
            if (p == null) {
                continue;
            }
            Map<String, Object> row = doctorRow(p, doctorId);
            if (!kw.isEmpty() && !str(row.get("name")).contains(kw) && !str(row.get("phone")).contains(kw)) {
                continue;
            }
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("id", pid);
            o.put("name", row.get("name"));
            o.put("phone", row.get("phone"));
            o.put("allergy", row.get("allergy"));
            o.put("gender", row.get("gender"));
            o.put("birthday", row.get("birthday"));
            list.add(o);
        }
        list.sort((a, b) -> str(a.get("name")).compareTo(str(b.get("name"))));
        return list;
    }

    /* ---------------- 内部 ---------------- */

    private void validate(String name, String phone, int gender, String birthday) {
        if (name.length() < 2 || name.length() > 16) {
            throw new BizException(40001, "姓名需为 2–16 个字符");
        }
        if (!phone.matches("^1\\d{10}$")) {
            throw new BizException(40001, "请输入 11 位手机号");
        }
        if (gender != 0 && gender != 1 && gender != 2) {
            throw new BizException(40001, "性别不正确");
        }
        if (!birthday.isBlank() && birthday.compareTo(LocalDate.now().toString()) > 0) {
            throw new BizException(40001, "生日不能晚于今天");
        }
    }

    private Map<String, Object> row(Map<String, Object> p) {
        Long userId = longOf(p.get("userId"));
        Map<String, Object> u = one("SELECT payload FROM sys_user WHERE id = ?", userId);
        Long pid = longOf(p.get("id"));
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", pid);
        row.put("userId", userId);
        row.put("name", u == null ? "" : str(u.get("realName")));
        row.put("phone", u == null ? "" : str(u.get("phone")));
        row.put("status", u == null ? 1 : num(u.get("status")));
        row.put("gender", num(p.get("gender")));
        row.put("birthday", str(p.get("birthday")));
        row.put("allergy", str(p.get("allergy")));
        row.put("history", str(p.get("history")));
        row.put("createdAt", u == null ? str(p.get("createdAt")) : str(u.get("createdAt")));
        row.put("lastLoginAt", u == null ? "" : str(u.get("lastLoginAt")));
        row.put("lastLoginIp", "127.0.0.1");
        row.putAll(stats(pid));
        return row;
    }

    private Map<String, Object> doctorRow(Map<String, Object> p, Long doctorId) {
        Map<String, Object> row = row(p);
        row.put("patientId", longOf(p.get("id")));
        row.put("visits", stats(longOf(p.get("id"))).get("visits"));
        return row;
    }

    private Map<String, Object> stats(Long patientId) {
        Integer total = jdbc.queryForObject("SELECT COUNT(*) FROM appointment WHERE patient_id = ?", Integer.class, patientId);
        Integer done = jdbc.queryForObject(
                "SELECT COUNT(*) FROM appointment WHERE patient_id = ? AND status = 'COMPLETED'", Integer.class, patientId);
        Integer cases = jdbc.queryForObject("SELECT COUNT(*) FROM medical_case WHERE patient_id = ?", Integer.class, patientId);
        String lastVisit = "";
        List<String> dates = jdbc.query(
                "SELECT date FROM appointment WHERE patient_id = ? AND status = 'COMPLETED' ORDER BY date DESC LIMIT 1",
                (rs, i) -> rs.getString(1), patientId);
        if (!dates.isEmpty()) {
            lastVisit = dates.get(0);
        }
        String next = "";
        List<String> nexts = jdbc.query(
                "SELECT CONCAT(date, ' ', SUBSTRING(slot, 1, 5)) FROM appointment WHERE patient_id = ? "
                        + "AND status IN ('PENDING','CONFIRMED') AND date >= CURDATE() ORDER BY date, slot LIMIT 1",
                (rs, i) -> rs.getString(1), patientId);
        if (!nexts.isEmpty()) {
            next = nexts.get(0);
        }
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("visits", done == null ? 0 : done);
        s.put("totalAppointments", total == null ? 0 : total);
        s.put("caseCount", cases == null ? 0 : cases);
        s.put("lastVisit", lastVisit);
        s.put("nextVisit", next);
        s.put("spend", 0);
        return s;
    }

    private List<Map<String, Object>> appointmentsOf(Long patientId) {
        return rows("SELECT payload FROM appointment WHERE patient_id = ? ORDER BY date DESC, slot DESC", patientId);
    }

    private List<Map<String, Object>> appointmentsOfDoctor(Long patientId, Long doctorId) {
        return rows("SELECT payload FROM appointment WHERE patient_id = ? AND doctor_id = ? ORDER BY date DESC, slot DESC",
                patientId, doctorId);
    }

    private List<Map<String, Object>> casesOf(Long patientId) {
        return rows("SELECT payload FROM medical_case WHERE patient_id = ? ORDER BY visit_date DESC", patientId);
    }

    private List<Map<String, Object>> casesOfDoctor(Long patientId, Long doctorId) {
        return rows("SELECT payload FROM medical_case WHERE patient_id = ? AND doctor_id = ? ORDER BY visit_date DESC",
                patientId, doctorId);
    }

    private List<Map<String, Object>> rows(String sql, Object... args) {
        List<String> payloads = jdbc.query(sql, (rs, i) -> rs.getString(1), args);
        List<Map<String, Object>> list = new ArrayList<>();
        for (String p : payloads) {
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

    private Map<String, Object> page(List<Map<String, Object>> rows, int page, int size) {
        int p = Math.max(1, page);
        int s = Math.max(1, Math.min(size, 100));
        int from = Math.min(rows.size(), (p - 1) * s);
        int to = Math.min(rows.size(), from + s);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("list", new ArrayList<>(rows.subList(from, to)));
        data.put("total", rows.size());
        data.put("page", p);
        data.put("size", s);
        data.put("hasMore", to < rows.size());
        return data;
    }

    private Long doctorIdOf(Long userId) {
        List<Long> ids = jdbc.query("SELECT id FROM doctor WHERE user_id = ?", (rs, i) -> rs.getLong(1), userId);
        if (ids.isEmpty()) {
            throw new BizException(40301, "当前账号未绑定医生档案");
        }
        return ids.get(0);
    }

    private Long nextId(String table) {
        Long max = jdbc.queryForObject("SELECT COALESCE(MAX(id), 0) FROM `" + table + "`", Long.class);
        return (max == null ? 0 : max) + 1;
    }

    private Map<String, Object> one(String sql, Object... args) {
        List<String> rows = jdbc.query(sql, (rs, i) -> rs.getString(1), args);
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
