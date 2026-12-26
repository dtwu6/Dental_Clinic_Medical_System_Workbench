package com.cosine.dental.biz.appointment;

import java.time.Duration;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.common.BizException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 预约模块（M4-B）：号源查询、下单、取消、医生操作与改期。
 * <p>并发安全依赖事务 + schedule.booked 条件更新；业务规则与前端演示期保持一致。</p>
 */
@Service
public class AppointmentService {

    private static final List<String> ACTIVE = List.of("PENDING", "CONFIRMED");
    private static final DateTimeFormatter DATE = DateTimeFormatter.ofPattern("yyyy-MM-dd");
    private static final DateTimeFormatter SLOT = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public AppointmentService(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    /* ---------------- 号源 ---------------- */

    public Map<String, Object> slots(Long doctorId, int days) {
        int span = Math.max(1, Math.min(days, 30));
        LocalDate today = LocalDate.now();
        List<Map<String, Object>> out = new ArrayList<>();
        for (int i = 0; i < span; i++) {
            String date = today.plusDays(i).format(DATE);
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "SELECT id, start, end, slot, capacity, booked, suspended FROM schedule "
                            + "WHERE doctor_id = ? AND date = ? ORDER BY start", doctorId, date);
            List<Map<String, Object>> slots = new ArrayList<>();
            int available = 0;
            for (Map<String, Object> r : rows) {
                Map<String, Object> s = new LinkedHashMap<>();
                long id = ((Number) r.get("id")).longValue();
                String start = str(r.get("start"));
                String end = str(r.get("end"));
                int capacity = num(r.get("capacity"));
                int booked = num(r.get("booked"));
                boolean suspended = num(r.get("suspended")) == 1;
                String state = state(date, start, suspended, capacity, booked);
                if ("avail".equals(state) || "few".equals(state)) {
                    available++;
                }
                s.put("id", id);
                s.put("start", start);
                s.put("end", end);
                s.put("slot", str(r.get("slot")));
                s.put("state", state);
                s.put("remain", Math.max(0, capacity - booked));
                slots.add(s);
            }
            Map<String, Object> day = new LinkedHashMap<>();
            day.put("date", date);
            day.put("available", available);
            day.put("slots", slots);
            out.add(day);
        }
        return Map.of("days", out);
    }

    private String state(String date, String start, boolean suspended, int capacity, int booked) {
        if (suspended) {
            return "off";
        }
        if (!LocalDateTime.parse(date + " " + start.substring(0, 5), SLOT).isAfter(LocalDateTime.now())) {
            return "past";
        }
        if (booked >= capacity) {
            return "full";
        }
        return (capacity - booked == 1 && capacity > 1) ? "few" : "avail";
    }

    /* ---------------- 会员端 ---------------- */

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> create(Long userId, Long scheduleId, String purpose, String complaint,
                                      Map<String, Object> sourceInfo) {
        Long patientId = patientIdOf(userId);
        Map<String, Object> sc = one("SELECT * FROM schedule WHERE id = ?", scheduleId);
        if (sc == null) {
            throw new BizException(40401, "号源不存在");
        }
        String date = str(sc.get("date"));
        String start = str(sc.get("start"));
        if (num(sc.get("suspended")) == 1) {
            throw new BizException(40905, "该时段已停诊，请选择其他时间");
        }
        if (!LocalDateTime.parse(date + " " + start.substring(0, 5), SLOT).isAfter(LocalDateTime.now())) {
            throw new BizException(40905, "该时段已过期，请重新选择");
        }
        Long doctorId = ((Number) sc.get("doctor_id")).longValue();
        Integer occupied = jdbc.queryForObject(
                "SELECT COUNT(*) FROM appointment WHERE patient_id = ? AND schedule_id = ? AND status IN ('PENDING','CONFIRMED')",
                Integer.class, patientId, scheduleId);
        if (occupied != null && occupied > 0) {
            throw new BizException(40902, "你已预约该时段，请勿重复提交");
        }
        Integer sameDay = jdbc.queryForObject(
                "SELECT COUNT(*) FROM appointment WHERE patient_id = ? AND doctor_id = ? AND date = ? AND status IN ('PENDING','CONFIRMED')",
                Integer.class, patientId, doctorId, date);
        if (sameDay != null && sameDay > 0) {
            throw new BizException(40902, "当天你已预约该医生，请选择其他日期");
        }
        int updated = jdbc.update(
                "UPDATE schedule SET booked = booked + 1 WHERE id = ? AND booked < capacity AND suspended = 0", scheduleId);
        if (updated == 0) {
            throw new BizException(40901, "该时段号源已约满");
        }

        Long id = nextId("appointment");
        String no = "AP" + date.replace("-", "").substring(2) + String.format("%04d", id % 10000);
        String now = OffsetDateTime.now().toString();
        Map<String, Object> a = new LinkedHashMap<>();
        a.put("id", id);
        a.put("no", no);
        a.put("patientId", patientId);
        a.put("doctorId", doctorId);
        a.put("scheduleId", scheduleId);
        a.put("date", date);
        a.put("slot", str(sc.get("slot")));
        a.put("purpose", purpose == null || purpose.isBlank() ? "检查" : purpose);
        a.put("complaint", complaint == null ? "" : complaint.substring(0, Math.min(200, complaint.length())));
        a.put("status", "PENDING");
        a.put("source", "ONLINE");
        a.put("cancelReason", "");
        a.put("cancelledBy", "");
        a.put("createdAt", now);
        /* 接诊与来源（会员预约时填写） */
        if (sourceInfo != null && !sourceInfo.isEmpty()) {
            a.put("source1", str(sourceInfo.get("source1")));
            a.put("source2", str(sourceInfo.get("source2")));
            a.put("source3", str(sourceInfo.get("source3")));
            a.put("source4", str(sourceInfo.get("source4")));
            a.put("referrerType", str(sourceInfo.get("referrerType")));
            a.put("referrer", str(sourceInfo.get("referrer")));
            a.put("note", str(sourceInfo.get("note")));
            /* 同步到患者档案，便于客户管理查看来源 */
            Map<String, Object> patient = loadPayload("SELECT payload FROM patient WHERE id = ?", patientId);
            if (patient != null) {
                for (String k : List.of("source1", "source2", "source3", "source4",
                        "referrerType", "referrer")) {
                    if (!str(sourceInfo.get(k)).isEmpty()) {
                        patient.put(k, str(sourceInfo.get(k)));
                    }
                }
                jdbc.update("UPDATE patient SET payload = ? WHERE id = ?", json(patient), patientId);
            }
        }
        insert(a);

        Map<String, Object> saved = loadAppt(id);
        return view(saved, true);
    }

    public Map<String, Object> listMine(Long userId, String status, int page, int size) {
        Long patientId = patientIdOf(userId);
        List<Map<String, Object>> all = listPayload(
                "SELECT payload FROM appointment WHERE patient_id = ? ORDER BY date DESC, slot DESC", patientId);
        List<Map<String, Object>> filtered = new ArrayList<>();
        for (Map<String, Object> a : all) {
            String st = str(a.get("status"));
            if (status == null || status.isBlank() || "ALL".equals(status)) {
                filtered.add(a);
            } else if ("CANCELLED".equals(status)) {
                if ("CANCELLED".equals(st) || "REJECTED".equals(st)) {
                    filtered.add(a);
                }
            } else if (status.equals(st)) {
                filtered.add(a);
            }
        }
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("ALL", all.size());
        for (String k : List.of("PENDING", "CONFIRMED", "COMPLETED", "CANCELLED", "EXPIRED")) {
            counts.put(k, 0);
        }
        for (Map<String, Object> a : all) {
            String st = str(a.get("status"));
            String key = "REJECTED".equals(st) ? "CANCELLED" : st;
            counts.computeIfPresent(key, (k, v) -> ((Number) v).intValue() + 1);
        }
        int p = Math.max(1, page);
        int s = Math.max(1, Math.min(size, 100));
        int from = Math.min(filtered.size(), (p - 1) * s);
        int to = Math.min(filtered.size(), from + s);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> a : filtered.subList(from, to)) {
            rows.add(view(a, true));
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("list", rows);
        data.put("total", filtered.size());
        data.put("page", p);
        data.put("size", s);
        data.put("hasMore", to < filtered.size());
        data.put("counts", counts);
        return data;
    }

    public Map<String, Object> detailMine(Long userId, Long id) {
        Long patientId = patientIdOf(userId);
        Map<String, Object> a = loadAppt(id);
        if (a == null || !patientId.equals(longOf(a.get("patientId")))) {
            throw new BizException(40301, "无权查看该预约");
        }
        return view(a, true);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> cancelMine(Long userId, Long id, String reason) {
        Long patientId = patientIdOf(userId);
        Map<String, Object> a = loadAppt(id);
        if (a == null) {
            throw new BizException(40401, "预约不存在");
        }
        if (!patientId.equals(longOf(a.get("patientId")))) {
            throw new BizException(40301, "无权操作该预约");
        }
        if (!ACTIVE.contains(str(a.get("status")))) {
            throw new BizException(40903, "当前状态不可取消");
        }
        Map<String, Object> sc = one("SELECT * FROM schedule WHERE id = ?", longOf(a.get("scheduleId")));
        if (sc != null) {
            LocalDateTime start = LocalDateTime.parse(str(sc.get("date")) + " " + str(sc.get("start")).substring(0, 5), SLOT);
            long minutes = Duration.between(LocalDateTime.now(), start).toMinutes();
            if (minutes <= 120) {
                throw new BizException(40910, "距就诊不足 2 小时，无法自助取消，请致电诊所");
            }
        }
        a.put("status", "CANCELLED");
        a.put("cancelledBy", "PATIENT");
        a.put("cancelReason", (reason == null || reason.isBlank()) ? "用户取消" : reason.substring(0, Math.min(100, reason.length())));
        a.put("cancelledAt", OffsetDateTime.now().toString());
        saveAppt(a);
        release(a);
        return view(a, true);
    }

    /* ---------------- 医护端 ---------------- */

    public Map<String, Object> listDoctor(Long userId, String date, String status, String keyword, int page, int size) {
        Long doctorId = doctorIdOf(userId);
        LocalDate todayDate = LocalDate.now();
        String today = todayDate.format(DATE);
        String tomorrow = todayDate.plusDays(1).format(DATE);
        String weekEnd = todayDate.plusDays(7).format(DATE);
        List<Map<String, Object>> all = listPayload(
                "SELECT payload FROM appointment WHERE doctor_id = ? ORDER BY date DESC, slot DESC", doctorId);
        List<Map<String, Object>> filtered = new ArrayList<>();
        String kw = keyword == null ? "" : keyword.trim();
        for (Map<String, Object> a : all) {
            String d = str(a.get("date"));
            if ("today".equals(date) && !today.equals(d)) {
                continue;
            }
            if ("tomorrow".equals(date) && !tomorrow.equals(d)) {
                continue;
            }
            if ("week".equals(date) && (d.compareTo(today) < 0 || d.compareTo(weekEnd) > 0)) {
                continue;
            }
            if (date != null && !date.isBlank() && !"today".equals(date) && !"tomorrow".equals(date) && !"week".equals(date) && !date.equals(d)) {
                continue;
            }
            String st = str(a.get("status"));
            if (status != null && !status.isBlank() && !"ALL".equals(status)) {
                if ("CANCELLED".equals(status)) {
                    if (!"CANCELLED".equals(st) && !"REJECTED".equals(st)) {
                        continue;
                    }
                } else if (!status.equals(st)) {
                    continue;
                }
            }
            if (!kw.isEmpty()) {
                String name = str(a.get("patientName"));
                String phone = str(a.get("patientPhone"));
                String no = str(a.get("no"));
                if (!name.contains(kw) && !phone.contains(kw) && !no.contains(kw)) {
                    continue;
                }
            }
            filtered.add(a);
        }
        int p = Math.max(1, page);
        int s = Math.max(1, Math.min(size, 100));
        int from = Math.min(filtered.size(), (p - 1) * s);
        int to = Math.min(filtered.size(), from + s);
        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> a : filtered.subList(from, to)) {
            rows.add(view(a, true));
        }
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("ALL", all.size());
        counts.put("PENDING", all.stream().filter(x -> "PENDING".equals(str(x.get("status")))).count());
        counts.put("CONFIRMED", all.stream().filter(x -> "CONFIRMED".equals(str(x.get("status")))).count());

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("list", rows);
        data.put("total", filtered.size());
        data.put("page", p);
        data.put("size", s);
        data.put("hasMore", to < filtered.size());
        data.put("counts", counts);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> transition(Long userId, Long id, String action, String reason) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> a = loadAppt(id);
        if (a == null || !doctorId.equals(longOf(a.get("doctorId")))) {
            throw new BizException(40401, "预约不存在或不属于当前医生");
        }
        String from = str(a.get("status"));
        String to;
        switch (action) {
            case "confirm" -> {
                require(from, "PENDING");
                to = "CONFIRMED";
            }
            case "reject" -> {
                require(from, "PENDING");
                if (reason == null || reason.isBlank()) {
                    throw new BizException(40001, "请填写拒绝原因");
                }
                to = "REJECTED";
            }
            case "complete" -> {
                require(from, "CONFIRMED");
                to = "COMPLETED";
            }
            case "cancel" -> {
                if (!ACTIVE.contains(from)) {
                    throw new BizException(40903, "当前状态不可执行该操作");
                }
                to = "CANCELLED";
            }
            default -> throw new BizException(40001, "未知操作");
        }
        a.put("status", to);
        if ("reject".equals(action) || "cancel".equals(action)) {
            a.put("cancelReason", (reason == null || reason.isBlank() ? "医生操作" : reason).substring(0, Math.min(100, reason.length())));
            a.put("cancelledBy", "DOCTOR");
            a.put("cancelledAt", OffsetDateTime.now().toString());
        }
        saveAppt(a);
        if ("reject".equals(action) || "cancel".equals(action)) {
            release(a);
        }
        return view(a, true);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> reschedule(Long userId, Long id, Long scheduleId, String reason) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> a = loadAppt(id);
        if (a == null || !doctorId.equals(longOf(a.get("doctorId")))) {
            throw new BizException(40401, "预约不存在或不属于当前医生");
        }
        if (!ACTIVE.contains(str(a.get("status")))) {
            throw new BizException(40903, "当前状态不可改期");
        }
        Map<String, Object> sc = one("SELECT * FROM schedule WHERE id = ?", scheduleId);
        if (sc == null) {
            throw new BizException(40401, "目标号源不存在");
        }
        if (num(sc.get("suspended")) == 1) {
            throw new BizException(40905, "目标时段已停诊");
        }
        int updated = jdbc.update("UPDATE schedule SET booked = booked + 1 WHERE id = ? AND booked < capacity", scheduleId);
        if (updated == 0) {
            throw new BizException(40901, "目标时段号源已约满");
        }
        release(a);
        a.put("scheduleId", scheduleId);
        a.put("date", str(sc.get("date")));
        a.put("slot", str(sc.get("slot")));
        a.put("status", "CONFIRMED");
        a.put("rescheduleReason", reason == null ? "" : reason);
        a.put("rescheduledAt", OffsetDateTime.now().toString());
        saveAppt(a);
        return view(a, true);
    }

    @Transactional(rollbackFor = Exception.class)
    public int batchConfirm(Long userId, List<Long> ids) {
        int n = 0;
        for (Long id : ids) {
            try {
                transition(userId, id, "confirm", "");
                n++;
            } catch (BizException ignored) {
                /* 跳过状态不允许的记录 */
            }
        }
        return n;
    }

    /* ---------------- 内部工具 ---------------- */

    private void require(String from, String expect) {
        if (!expect.equals(from)) {
            throw new BizException(40903, "当前状态不可执行该操作");
        }
    }

    private void release(Map<String, Object> a) {
        jdbc.update("UPDATE schedule SET booked = GREATEST(booked - 1, 0) WHERE id = ?", longOf(a.get("scheduleId")));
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

    private Long nextId(String table) {
        Long max = jdbc.queryForObject("SELECT COALESCE(MAX(id), 0) FROM `" + table + "`", Long.class);
        return (max == null ? 0 : max) + 1;
    }

    private Map<String, Object> one(String sql, Object... args) {
        List<Map<String, Object>> rows = jdbc.queryForList(sql, args);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private List<Map<String, Object>> listPayload(String sql, Object... args) {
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

    private Map<String, Object> loadAppt(Long id) {
        List<String> payloads = jdbc.query("SELECT payload FROM appointment WHERE id = ?", (rs, i) -> rs.getString(1), id);
        if (payloads.isEmpty() || payloads.get(0) == null) {
            return null;
        }
        try {
            return mapper.readValue(payloads.get(0), new TypeReference<LinkedHashMap<String, Object>>() {
            });
        } catch (Exception e) {
            return null;
        }
    }

    private void insert(Map<String, Object> a) {
        jdbc.update("INSERT INTO appointment (id, no, patient_id, doctor_id, schedule_id, date, slot, purpose, status, source, created_at, payload) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                longOf(a.get("id")), str(a.get("no")), longOf(a.get("patientId")), longOf(a.get("doctorId")),
                longOf(a.get("scheduleId")), str(a.get("date")), str(a.get("slot")), str(a.get("purpose")),
                str(a.get("status")), str(a.get("source")), str(a.get("createdAt")), json(a));
    }

    private void saveAppt(Map<String, Object> a) {
        jdbc.update("UPDATE appointment SET no = ?, patient_id = ?, doctor_id = ?, schedule_id = ?, date = ?, slot = ?, "
                        + "purpose = ?, status = ?, source = ?, payload = ? WHERE id = ?",
                str(a.get("no")), longOf(a.get("patientId")), longOf(a.get("doctorId")), longOf(a.get("scheduleId")),
                str(a.get("date")), str(a.get("slot")), str(a.get("purpose")), str(a.get("status")),
                str(a.get("source")), json(a), longOf(a.get("id")));
    }

    private Map<String, Object> loadPayload(String sql, Object... args) {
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

    /** 追加展示字段：医生、科室、患者、起止时间 */
    private Map<String, Object> view(Map<String, Object> a, boolean withPatient) {
        Map<String, Object> v = new LinkedHashMap<>(a);
        Long doctorId = longOf(a.get("doctorId"));
        Map<String, Object> d = one("SELECT d.title AS title, u.real_name AS name, dept.name AS dept_name "
                + "FROM doctor d LEFT JOIN sys_user u ON d.user_id = u.id LEFT JOIN department dept ON d.dept_id = dept.id "
                + "WHERE d.id = ?", doctorId);
        v.put("doctorName", d == null ? "" : str(d.get("name")));
        v.put("doctorTitle", d == null ? "" : str(d.get("title")));
        v.put("deptName", d == null ? "" : str(d.get("dept_name")));
        String slot = str(a.get("slot"));
        v.put("start", slot.length() >= 5 ? slot.substring(0, 5) : slot);
        v.put("end", slot.length() >= 8 ? slot.substring(6) : "");
        if (withPatient) {
            Map<String, Object> p = one("SELECT p.gender, p.birthday, p.allergy, u.real_name AS name, u.phone "
                    + "FROM patient p LEFT JOIN sys_user u ON p.user_id = u.id WHERE p.id = ?", longOf(a.get("patientId")));
            v.put("patientName", p == null ? "" : str(p.get("name")));
            v.put("patientPhone", p == null ? "" : str(p.get("phone")));
            v.put("patientGender", p == null ? 0 : num(p.get("gender")));
            v.put("patientBirthday", p == null ? "" : str(p.get("birthday")));
            v.put("patientAllergy", p == null ? "" : str(p.get("allergy")));
        }
        return v;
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
