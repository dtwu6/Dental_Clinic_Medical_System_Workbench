package com.cosine.dental.biz.media;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.biz.finance.FinanceSupport;
import com.cosine.dental.common.ApiResponse;
import com.cosine.dental.common.BizException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 医护端影像资料（V2.47）：列表 / 预签名上传 / 元数据保存 / 签名访问 / 删除。
 * <p>二进制在阿里云 OSS（私有 Bucket）；未配置 OSS 时 {@code storage=local}，前端回退 IndexedDB。</p>
 */
@RestController
@RequestMapping("/api/doctor")
public class MediaController {

    private static final Logger log = LoggerFactory.getLogger(MediaController.class);

    private static final long MAX_SIZE = 200L * 1024 * 1024;
    private static final List<String> ALLOWED_EXT = List.of(
            ".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp",
            ".mp4", ".webm", ".mov", ".m4v",
            ".pdf", ".doc", ".docx");

    private final JdbcTemplate jdbc;
    private final OssService oss;
    private final MediaAiService mediaAi;
    private final FinanceSupport support;

    public MediaController(JdbcTemplate jdbc, ObjectMapper mapper, OssService oss, MediaAiService mediaAi) {
        this.jdbc = jdbc;
        this.oss = oss;
        this.mediaAi = mediaAi;
        this.support = new FinanceSupport(jdbc, mapper);
    }

    /* ---------------- 列表 ---------------- */

    @GetMapping("/media")
    public ApiResponse<Map<String, Object>> list(@RequestAttribute("userId") Long userId,
                                                 @RequestParam(required = false) Long patientId,
                                                 @RequestParam(required = false) String kind,
                                                 @RequestParam(required = false) String keyword,
                                                 @RequestParam(defaultValue = "1") int page,
                                                 @RequestParam(defaultValue = "12") int size) {
        Long doctorId = doctorIdOf(userId);

        List<Map<String, Object>> rows = doctorId == null
                ? support.payloads("SELECT payload FROM media")
                : support.payloads("SELECT payload FROM media WHERE doctor_id = ?", doctorId);
        String kw = keyword == null ? "" : keyword.trim();
        List<Map<String, Object>> list = new ArrayList<>();
        Map<Long, Map<String, Object>> patientCache = new LinkedHashMap<>();
        for (Map<String, Object> m : rows) {
            Long pid = FinanceSupport.longOf(m.get("patientId"));
            /* 患者标识：姓名-手机尾号（如「徐婷-0011」），列表卡片与 OSS 文件夹共用 */
            Map<String, Object> pi = patientCache.computeIfAbsent(pid, this::patientInfo);
            m.put("patientName", FinanceSupport.str(pi.get("name")));
            m.put("patientPhone", FinanceSupport.str(pi.get("phone")));
            m.put("patientPhoneTail", FinanceSupport.str(pi.get("phoneTail")));
            m.put("patientLabel", FinanceSupport.str(pi.get("label")));
            m.put("kindLabel", kindLabel(FinanceSupport.str(m.get("kind"))));
            m.put("sizeText", sizeText(FinanceSupport.longOf(m.get("size"))));
            if (FinanceSupport.str(m.get("storage")).isBlank()) {
                m.put("storage", FinanceSupport.str(m.get("fileKey")).startsWith("media/") ? "oss" : "local");
            }
            if (patientId != null && patientId > 0
                    && !patientId.equals(pid)) {
                continue;
            }
            if (kind != null && !kind.isBlank() && !kind.equals(FinanceSupport.str(m.get("kind")))) {
                continue;
            }
            if (!kw.isEmpty() && !FinanceSupport.str(m.get("name")).contains(kw)
                    && !FinanceSupport.str(m.get("note")).contains(kw)
                    && !FinanceSupport.str(m.get("patientName")).contains(kw)
                    && !FinanceSupport.str(m.get("patientLabel")).contains(kw)) {
                continue;
            }
            list.add(m);
        }
        list.sort((a, b) -> FinanceSupport.str(b.get("createdAt")).compareTo(FinanceSupport.str(a.get("createdAt"))));

        int p = Math.max(1, page);
        int s = Math.max(1, Math.min(size, 100));
        int from = Math.min(list.size(), (p - 1) * s);
        int to = Math.min(list.size(), from + s);

        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("total", list.size());
        counts.put("photo", list.stream().filter(m -> "PHOTO".equals(FinanceSupport.str(m.get("kind")))).count());
        counts.put("xray", list.stream().filter(m -> "XRAY".equals(FinanceSupport.str(m.get("kind")))).count());
        counts.put("analyzed", list.stream().filter(m -> FinanceSupport.longOf(m.get("reportId")) > 0).count());

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("list", new ArrayList<>(list.subList(from, to)));
        data.put("total", list.size());
        data.put("page", p);
        data.put("size", s);
        data.put("hasMore", to < list.size());
        data.put("counts", counts);
        data.put("storage", oss.enabled() ? "oss" : "local");
        return ApiResponse.ok(data);
    }

    /* ---------------- 预签名上传 ---------------- */

    @PostMapping("/media/upload-url")
    public ApiResponse<Map<String, Object>> uploadUrl(@RequestAttribute("userId") Long userId,
                                                      @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        Long doctorId = doctorIdOf(userId);
        Long patientId = FinanceSupport.longOf(b.get("patientId"));
        String name = FinanceSupport.str(b.get("name")).trim();
        long size = FinanceSupport.longOf(b.get("size"));
        String mime = FinanceSupport.str(b.get("mime")).trim();

        if (patientId <= 0) throw new BizException(40001, "请选择患者");
        if (name.isEmpty()) throw new BizException(40001, "文件名不能为空");
        if (!ownsPatient(doctorId, patientId)) throw new BizException(40301, "该患者不在您的就诊名单中");
        if (size <= 0 || size > MAX_SIZE) throw new BizException(40001, "单个文件不能超过 200MB");
        String ext = extOf(name);
        if (!ALLOWED_EXT.contains(ext)) throw new BizException(40001, "不支持的文件类型：" + (ext.isEmpty() ? "未知" : ext));
        if (!oss.enabled()) {
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("storage", "local");
            return ApiResponse.ok(data);
        }

        Map<String, Object> pi = patientInfo(patientId);
        String patientLabel = FinanceSupport.str(pi.get("label"));
        String objectKey = oss.objectKey(patientLabel, name);
        Map<String, Object> pre = oss.presignPut(objectKey, mime, size);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("storage", "oss");
        data.put("patientLabel", patientLabel);
        data.put("objectKey", objectKey);
        data.put("uploadUrl", pre.get("url"));
        data.put("method", pre.get("method"));
        data.put("signedHeaders", pre.get("signedHeaders"));
        data.put("expiresAt", pre.get("expiresAt"));
        audit(userId, doctorId, "SIGN_UPLOAD", objectKey, name);
        return ApiResponse.ok(data);
    }

    /* ---------------- 保存元数据 ---------------- */

    @PostMapping("/media")
    public ApiResponse<Map<String, Object>> save(@RequestAttribute("userId") Long userId,
                                                 @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        Long doctorId = doctorIdOf(userId);
        Long patientId = FinanceSupport.longOf(b.get("patientId"));
        String name = FinanceSupport.str(b.get("name")).trim();
        String mime = FinanceSupport.str(b.get("mime")).trim();
        long size = FinanceSupport.longOf(b.get("size"));
        String kind = FinanceSupport.str(b.get("kind")).trim().toUpperCase();
        String note = FinanceSupport.str(b.get("note")).trim();
        String fileKey = FinanceSupport.str(b.get("fileKey")).trim();
        String storage = oss.enabled() ? "oss" : "local";

        if (patientId <= 0) throw new BizException(40001, "请选择患者");
        if (name.isEmpty()) throw new BizException(40001, "文件名不能为空");
        if (fileKey.isEmpty()) throw new BizException(40001, "文件未上传成功，请重试");
        if (!ownsPatient(doctorId, patientId)) throw new BizException(40301, "该患者不在您的就诊名单中");
        if (size <= 0 || size > MAX_SIZE) throw new BizException(40001, "单个文件不能超过 200MB");
        String ext = extOf(name);
        if (!ALLOWED_EXT.contains(ext)) throw new BizException(40001, "不支持的文件类型：" + (ext.isEmpty() ? "未知" : ext));
        if (kind.isEmpty()) kind = "OTHER";
        if (!List.of("PHOTO", "XRAY", "DOC", "VIDEO", "OTHER").contains(kind)) kind = "OTHER";

        if ("oss".equals(storage)) {
            /* 直传后校验：对象必须存在，且大小与申报一致（允许 0 字节误差） */
            Map<String, Object> pi = patientInfo(patientId);
            String patientLabel = FinanceSupport.str(pi.get("label"));
            if (!fileKey.startsWith(oss.objectKeyPrefix(patientLabel))) {
                throw new BizException(40301, "文件 Key 不合法");
            }
            Map<String, Object> head = oss.head(fileKey);
            if (head == null) throw new BizException(40001, "文件尚未上传到对象存储，请重新上传");
            long actual = ((Number) head.getOrDefault("size", -1L)).longValue();
            if (actual >= 0 && actual != size) {
                throw new BizException(40001, "文件大小与上传结果不一致（申报 " + size + "，实际 " + actual + "），请重新上传");
            }
        }

        Map<String, Object> created = new LinkedHashMap<>();
        long id = support.nextId("media");
        created.put("id", id);
        created.put("patientId", patientId);
        created.put("doctorId", doctorId);
        created.put("caseId", b.get("caseId") == null ? null : FinanceSupport.longOf(b.get("caseId")));
        created.put("name", name);
        created.put("ext", ext);
        created.put("mime", mime);
        created.put("size", size);
        created.put("kind", kind);
        created.put("note", note.length() > 100 ? note.substring(0, 100) : note);
        created.put("fileKey", fileKey);
        created.put("storage", storage);
        created.put("reportId", null);
        created.put("createdAt", java.time.OffsetDateTime.now().toString());

        jdbc.update("INSERT INTO media (id, patient_id, doctor_id, name, kind, mime, size, file_key, report_id, created_at, payload) "
                        + "VALUES (?,?,?,?,?,?,?,?,?,?,?)",
                id, patientId, doctorId, name, kind, mime, size, fileKey, null,
                String.valueOf(created.get("createdAt")), support.json(created));
        audit(userId, doctorId, "UPLOAD_MEDIA", fileKey, name);
        return ApiResponse.ok(created);
    }

    /* ---------------- 签名访问 ---------------- */

    @GetMapping("/media/{id}/url")
    public ApiResponse<Map<String, Object>> url(@RequestAttribute("userId") Long userId, @PathVariable Long id) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> m = loadOwned(id, doctorId);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("storage", FinanceSupport.str(m.getOrDefault("storage", "local")));
        if (oss.enabled() && "oss".equals(data.get("storage"))) {
            Map<String, Object> pre = oss.presignGet(FinanceSupport.str(m.get("fileKey")), FinanceSupport.str(m.get("name")));
            data.put("url", pre.get("url"));
            data.put("expiresAt", pre.get("expiresAt"));
            audit(userId, doctorId, "SIGN_DOWNLOAD", FinanceSupport.str(m.get("fileKey")), FinanceSupport.str(m.get("name")));
        } else {
            data.put("url", "");
        }
        return ApiResponse.ok(data);
    }

    /* ---------------- AI 影像分析（V2.50） ---------------- */

    @PostMapping("/media/{id}/analyze")
    public ApiResponse<Map<String, Object>> analyze(@RequestAttribute("userId") Long userId,
                                                    @PathVariable Long id) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> m = loadOwned(id, doctorId);
        String kind = FinanceSupport.str(m.get("kind")).trim().toUpperCase();
        if (!List.of("PHOTO", "XRAY").contains(kind)) {
            throw new BizException(40001, "仅口腔照片与 X 光片支持 AI 影像分析");
        }

        Map<String, Object> ai;
        try {
            ai = mediaAi.analyze(m);
        } catch (BizException e) {
            audit(userId, doctorId, "AI_ANALYZE_FAIL", "media#" + id, e.getMessage());
            throw e;
        } catch (Exception e) {
            audit(userId, doctorId, "AI_ANALYZE_FAIL", "media#" + id, "AI 影像分析失败");
            throw new BizException(50302, "AI 影像分析失败，请稍后重试");
        }

        long reportId = FinanceSupport.longOf(m.get("reportId"));
        boolean updating = reportId > 0 && reportExists(reportId);
        if (!updating) {
            reportId = support.nextId("media_report");
        }
        String now = java.time.OffsetDateTime.now().toString();
        Long patientId = FinanceSupport.longOf(m.get("patientId"));
        Map<String, Object> report = new LinkedHashMap<>(ai);
        report.put("id", reportId);
        report.put("mediaId", id);
        report.put("patientId", patientId);
        report.put("doctorId", doctorId);
        report.put("kind", kind);
        report.put("mediaName", FinanceSupport.str(m.get("name")));
        report.put("fileKey", FinanceSupport.str(m.get("fileKey")));
        report.put("doctorName", doctorName(doctorId));
        report.put("patientName", FinanceSupport.str(patientInfo(patientId).get("name")));
        report.put("createdAt", now);
        report.put("analyzedAt", now);

        if (updating) {
            jdbc.update("UPDATE media_report SET media_id=?, patient_id=?, kind=?, created_at=?, payload=? WHERE id=?",
                    id, patientId, kind, now, support.json(report), reportId);
        } else {
            jdbc.update("INSERT INTO media_report (id, media_id, patient_id, kind, created_at, payload) "
                            + "VALUES (?,?,?,?,?,?)",
                    reportId, id, patientId, kind, now, support.json(report));
        }
        /* media 的 payload 是列表/报表读取依据，必须同步更新 reportId */
        m.put("reportId", reportId);
        jdbc.update("UPDATE media SET report_id=?, payload=? WHERE id=?", reportId, support.json(m), id);
        audit(userId, doctorId, "AI_ANALYZE", "media#" + id,
                "engine=" + FinanceSupport.str(report.get("engine"))
                        + " model=" + FinanceSupport.str(report.get("model"))
                        + " latency=" + FinanceSupport.str(report.get("latencyMs")) + "ms");
        return ApiResponse.ok(report);
    }

    @GetMapping("/media/{id}/report")
    public ApiResponse<Map<String, Object>> report(@RequestAttribute("userId") Long userId,
                                                   @PathVariable Long id) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> m = loadOwned(id, doctorId);
        long reportId = FinanceSupport.longOf(m.get("reportId"));
        Map<String, Object> report = reportId > 0
                ? support.payload("SELECT payload FROM media_report WHERE id = ?", reportId)
                : null;
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("mediaId", id);
        data.put("report", report);
        return ApiResponse.ok(data);
    }

    private boolean reportExists(long reportId) {
        Integer n = jdbc.queryForObject("SELECT COUNT(*) FROM media_report WHERE id = ?", Integer.class, reportId);
        return n != null && n > 0;
    }

    private String doctorName(Long doctorId) {
        Map<String, Object> row = one("SELECT u.real_name AS name FROM doctor d "
                + "LEFT JOIN sys_user u ON d.user_id = u.id WHERE d.id = ?", doctorId);
        String name = row == null ? "" : FinanceSupport.str(row.get("name"));
        if (name.isBlank()) {
            Map<String, Object> d = one("SELECT name FROM doctor WHERE id = ?", doctorId);
            name = d == null ? "" : FinanceSupport.str(d.get("name"));
        }
        return name;
    }

    /* ---------------- 删除 ---------------- */

    @DeleteMapping("/media/{id}")
    public ApiResponse<Map<String, Object>> delete(@RequestAttribute("userId") Long userId, @PathVariable Long id) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> m = loadOwned(id, doctorId);
        String fileKey = FinanceSupport.str(m.get("fileKey"));
        String storage = FinanceSupport.str(m.getOrDefault("storage", "local"));
        jdbc.update("DELETE FROM media WHERE id = ?", id);
        jdbc.update("DELETE FROM media_report WHERE media_id = ?", id);
        boolean ossDeleted = true;
        if ("oss".equals(storage) && oss.enabled() && !fileKey.isEmpty()) {
            try {
                ossDeleted = oss.delete(fileKey);
            } catch (Exception e) {
                ossDeleted = false;
                log.warn("OSS 对象删除失败（待清理）：key={}, err={}", fileKey, e.getMessage());
            }
        }
        audit(userId, doctorId, "DELETE_MEDIA", fileKey, FinanceSupport.str(m.get("name")));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("fileKey", fileKey);
        data.put("storage", storage);
        data.put("ossDeleted", ossDeleted);
        return ApiResponse.ok(data);
    }

    /* ---------------- 内部 ---------------- */

    private Map<String, Object> loadOwned(Long id, Long doctorId) {
        Map<String, Object> m = support.payload("SELECT payload FROM media WHERE id = ?", id);
        if (m == null || !doctorId.equals(FinanceSupport.longOf(m.get("doctorId")))) {
            throw new BizException(40401, "资料不存在或无权访问");
        }
        return m;
    }

    /** 患者标识：姓名-手机尾号（如「徐婷-0011」）；无姓名/尾号时兜底 */
    private Map<String, Object> patientInfo(Long patientId) {
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("name", "");
        out.put("phone", "");
        out.put("phoneTail", "");
        out.put("label", "");
        if (patientId == null || patientId <= 0) {
            out.put("label", "patient");
            return out;
        }
        Map<String, Object> u = one("SELECT u.real_name AS name, u.phone AS phone FROM patient p "
                + "LEFT JOIN sys_user u ON p.user_id = u.id WHERE p.id = ?", patientId);
        String name = u == null ? "" : FinanceSupport.str(u.get("name"));
        String phone = u == null ? "" : FinanceSupport.str(u.get("phone"));
        String tail = phone.length() >= 4 ? phone.substring(phone.length() - 4) : phone;
        String label;
        if (!name.isBlank()) {
            label = tail.isBlank() ? name : name + "-" + tail;
        } else {
            label = tail.isBlank() ? ("患者-" + patientId) : ("患者-" + tail);
        }
        out.put("name", name);
        out.put("phone", phone);
        out.put("phoneTail", tail);
        out.put("label", label);
        return out;
    }

    private static String kindLabel(String kind) {
        return switch (kind == null ? "" : kind) {
            case "PHOTO" -> "口腔照片";
            case "XRAY" -> "X 光片";
            case "DOC" -> "病历资料";
            case "VIDEO" -> "视频";
            default -> "其他";
        };
    }

    private static String sizeText(long size) {
        if (size > 1048576L) {
            return String.format("%.1f MB", size / 1048576.0);
        }
        return Math.max(1, Math.round(size / 1024.0)) + " KB";
    }

    private Map<String, Object> one(String sql, Object... args) {
        List<Map<String, Object>> rows = jdbc.queryForList(sql, args);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private Long doctorIdOf(Long userId) {
        List<Long> ids = jdbc.query("SELECT id FROM doctor WHERE user_id = ?", (rs, i) -> rs.getLong(1), userId);
        if (ids.isEmpty()) throw new BizException(40301, "当前账号未绑定医生档案");
        return ids.get(0);
    }

    /** 医生只能为「本人有预约或病例关系」的患者上传 */
    private boolean ownsPatient(Long doctorId, Long patientId) {
        Integer appt = jdbc.queryForObject(
                "SELECT COUNT(*) FROM appointment WHERE doctor_id = ? AND patient_id = ?", Integer.class, doctorId, patientId);
        if (appt != null && appt > 0) return true;
        Integer cs = jdbc.queryForObject(
                "SELECT COUNT(*) FROM medical_case WHERE doctor_id = ? AND patient_id = ?", Integer.class, doctorId, patientId);
        return cs != null && cs > 0;
    }

    private static String extOf(String name) {
        if (name == null) return "";
        int dot = name.lastIndexOf('.');
        return dot < 0 ? "" : name.substring(dot).toLowerCase();
    }

    private void audit(Long userId, Long doctorId, String action, String target, String detail) {
        try {
            long id = support.nextId("op_log");
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("userId", userId);
            entry.put("doctorId", doctorId);
            entry.put("username", "");
            entry.put("role", "DOCTOR");
            entry.put("module", "影像资料");
            entry.put("action", action);
            entry.put("target", target);
            String safeDetail = detail == null ? "" : detail;
            if (safeDetail.length() > 240) {
                safeDetail = safeDetail.substring(0, 240);
            }
            entry.put("detail", safeDetail);
            entry.put("createdAt", java.time.OffsetDateTime.now().toString());
            jdbc.update("INSERT INTO op_log (id, user_id, username, role, module, action, target, detail, created_at, payload) "
                            + "VALUES (?,?,?,?,?,?,?,?,?,?)",
                    id, userId, "", "DOCTOR", "影像资料", action, target,
                    safeDetail, String.valueOf(entry.get("createdAt")), support.json(entry));
        } catch (Exception e) {
            log.warn("影像资料审计写入失败：{}", e.getMessage());
        }
    }
}
