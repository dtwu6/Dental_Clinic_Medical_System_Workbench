package com.cosine.dental.biz.schedule;

import java.time.LocalDate;
import java.time.OffsetDateTime;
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
 * 排班管理（M4-B）：周模板生成、单格停诊、容量调整、批量停诊、停诊申请审批。
 */
@Service
public class ScheduleService {

    private static final String[][] SLOTS = {
            {"09:00", "09:30"}, {"09:30", "10:00"}, {"10:00", "10:30"},
            {"14:00", "14:30"}, {"14:30", "15:00"}, {"15:00", "15:30"},
    };
    private static final String[] WEEKDAY = {"周日", "周一", "周二", "周三", "周四", "周五", "周六"};

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public ScheduleService(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    /* ---------------- 排班面板 ---------------- */

    public Map<String, Object> grid(Long doctorId, String startDate, int days) {
        Long did = doctorId != null && doctorId > 0 ? doctorId : firstActiveDoctor();
        Map<String, Object> doctor = doctorInfo(did);
        if (doctor == null) {
            throw new BizException(40401, "医生不存在");
        }
        String from = (startDate == null || startDate.isBlank()) ? LocalDate.now().toString() : startDate;
        int n = Math.min(31, Math.max(1, days));
        LocalDate start = LocalDate.parse(from);
        String to = start.plusDays(n - 1).toString();

        List<Map<String, Object>> scheduleRows = jdbc.queryForList(
                "SELECT id, date, start, end, capacity, booked, suspended FROM schedule "
                        + "WHERE doctor_id = ? AND date >= ? AND date <= ?", did, from, to);
        Map<String, Map<String, Object>> index = new LinkedHashMap<>();
        for (Map<String, Object> s : scheduleRows) {
            index.put(str(s.get("date")) + "|" + str(s.get("start")), s);
        }

        List<Map<String, Object>> dates = new ArrayList<>();
        for (int i = 0; i < n; i++) {
            LocalDate d = start.plusDays(i);
            int wd = d.getDayOfWeek().getValue() % 7;
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("date", d.toString());
            item.put("weekday", wd);
            item.put("label", WEEKDAY[wd]);
            item.put("short", d.toString().substring(5));
            item.put("today", d.toString().equals(LocalDate.now().toString()));
            dates.add(item);
        }

        List<Map<String, Object>> rows = new ArrayList<>();
        for (String[] slot : SLOTS) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("start", slot[0]);
            row.put("end", slot[1]);
            List<Map<String, Object>> cells = new ArrayList<>();
            for (Map<String, Object> d : dates) {
                Map<String, Object> cell = new LinkedHashMap<>();
                cell.put("date", d.get("date"));
                cell.put("start", slot[0]);
                cell.put("end", slot[1]);
                Map<String, Object> s = index.get(d.get("date") + "|" + slot[0]);
                if (s == null) {
                    cell.put("exists", false);
                    cell.put("state", "none");
                    cell.put("capacity", 0);
                    cell.put("booked", 0);
                } else {
                    int cap = num(s.get("capacity"));
                    int booked = num(s.get("booked"));
                    boolean off = num(s.get("suspended")) == 1;
                    cell.put("id", s.get("id"));
                    cell.put("exists", true);
                    cell.put("capacity", cap);
                    cell.put("booked", booked);
                    cell.put("suspended", off);
                    cell.put("state", off ? "off" : booked >= cap ? "full" : "on");
                }
                cells.add(cell);
            }
            row.put("cells", cells);
            rows.add(row);
        }

        Map<String, Object> stats = new LinkedHashMap<>();
        int total = 0, on = 0, off = 0, booked = 0, capacity = 0;
        for (Map<String, Object> s : scheduleRows) {
            total++;
            capacity += num(s.get("capacity"));
            booked += num(s.get("booked"));
            if (num(s.get("suspended")) == 1) {
                off++;
            } else {
                on++;
            }
        }
        stats.put("total", total);
        stats.put("on", on);
        stats.put("off", off);
        stats.put("booked", booked);
        stats.put("capacity", capacity);

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("doctor", doctor);
        data.put("from", from);
        data.put("days", n);
        data.put("dates", dates);
        data.put("rows", rows);
        data.put("stats", stats);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> generate(Long doctorId, String startDate, int days, List<Integer> weekdays,
                                        List<String> times, int capacity) {
        Map<String, Object> doctor = doctorInfo(doctorId);
        if (doctor == null) {
            throw new BizException(40401, "医生不存在");
        }
        if (num(doctor.get("status")) != 1) {
            throw new BizException(40903, "该医生已停用，无法排班");
        }
        String from = (startDate == null || startDate.isBlank()) ? LocalDate.now().toString() : startDate;
        int n = Math.min(31, Math.max(1, days));
        int cap = Math.min(3, Math.max(1, capacity));
        List<Integer> wd = weekdays == null ? List.of(1, 2, 3, 4, 5) : weekdays;
        if (wd.isEmpty()) {
            throw new BizException(40001, "请至少选择一个出诊日");
        }
        List<String> pick = new ArrayList<>();
        if (times == null || times.isEmpty()) {
            for (String[] s : SLOTS) {
                pick.add(s[0]);
            }
        } else {
            for (String t : times) {
                for (String[] s : SLOTS) {
                    if (s[0].equals(t) && !pick.contains(t)) {
                        pick.add(t);
                    }
                }
            }
        }
        if (pick.isEmpty()) {
            throw new BizException(40001, "请至少选择一个时段");
        }

        int created = 0, skipped = 0;
        LocalDate start = LocalDate.parse(from);
        Long id = nextScheduleId();
        for (int i = 0; i < n; i++) {
            LocalDate d = start.plusDays(i);
            int dayOfWeek = d.getDayOfWeek().getValue() % 7;
            if (!wd.contains(dayOfWeek)) {
                continue;
            }
            for (String t : pick) {
                Integer exists = jdbc.queryForObject(
                        "SELECT COUNT(*) FROM schedule WHERE doctor_id = ? AND date = ? AND start = ?",
                        Integer.class, doctorId, d.toString(), t);
                if (exists != null && exists > 0) {
                    skipped++;
                    continue;
                }
                String end = endOf(t);
                Map<String, Object> payload = new LinkedHashMap<>();
                payload.put("id", id);
                payload.put("doctorId", doctorId);
                payload.put("date", d.toString());
                payload.put("start", t);
                payload.put("end", end);
                payload.put("slot", t + "-" + end);
                payload.put("capacity", cap);
                payload.put("booked", 0);
                payload.put("suspended", false);
                jdbc.update("INSERT INTO schedule (id, doctor_id, date, start, end, slot, capacity, booked, suspended, payload) "
                                + "VALUES (?,?,?,?,?,?,?,0,0,?)",
                        id, doctorId, d.toString(), t, end, t + "-" + end, cap, json(payload));
                id++;
                created++;
            }
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("created", created);
        data.put("skipped", skipped);
        data.put("from", from);
        data.put("days", n);
        data.put("capacity", cap);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> toggle(Long doctorId, String date, String start, boolean suspended) {
        Map<String, Object> s = one("SELECT * FROM schedule WHERE doctor_id = ? AND date = ? AND start = ?",
                doctorId, date, start);
        if (s == null) {
            throw new BizException(40401, "该时段尚未生成号源，请先生成");
        }
        Long id = longOf(s.get("id"));
        if (suspended) {
            Integer active = jdbc.queryForObject(
                    "SELECT COUNT(*) FROM appointment WHERE schedule_id = ? AND status IN ('PENDING','CONFIRMED')",
                    Integer.class, id);
            if (active != null && active > 0) {
                throw new BizException(40903, "该时段有 " + active + " 条预约待处理，请先改期或取消");
            }
        }
        jdbc.update("UPDATE schedule SET suspended = ? WHERE id = ?", suspended ? 1 : 0, id);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("suspended", suspended);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> capacity(Long doctorId, String date, String start, int capacity) {
        if (capacity < 1 || capacity > 3) {
            throw new BizException(40001, "单时段容量需为 1–3");
        }
        Map<String, Object> s = one("SELECT * FROM schedule WHERE doctor_id = ? AND date = ? AND start = ?",
                doctorId, date, start);
        if (s == null) {
            throw new BizException(40401, "该时段尚未生成号源");
        }
        int booked = num(s.get("booked"));
        if (capacity < booked) {
            throw new BizException(40903, "已预约 " + booked + " 人，容量不能小于已约人数");
        }
        jdbc.update("UPDATE schedule SET capacity = ? WHERE id = ?", capacity, longOf(s.get("id")));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", s.get("id"));
        data.put("capacity", capacity);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> batchSuspend(Long doctorId, String from, String to, String reason, boolean force) {
        Map<String, Object> doctor = doctorInfo(doctorId);
        if (doctor == null) {
            throw new BizException(40401, "医生不存在");
        }
        String r = reason == null ? "" : reason.trim();
        if (r.isEmpty()) {
            throw new BizException(40001, "请填写停诊原因");
        }
        if (from == null || to == null || from.isBlank() || to.isBlank() || from.compareTo(to) > 0) {
            throw new BizException(40001, "请选择正确的日期范围");
        }
        List<Map<String, Object>> targets = jdbc.queryForList(
                "SELECT id FROM schedule WHERE doctor_id = ? AND date >= ? AND date <= ? AND suspended = 0",
                doctorId, from, to);
        if (targets.isEmpty()) {
            throw new BizException(40903, "该日期范围内没有可停诊的号源");
        }
        List<Long> ids = new ArrayList<>();
        for (Map<String, Object> t : targets) {
            ids.add(longOf(t.get("id")));
        }
        String in = String.join(",", ids.stream().map(String::valueOf).toList());
        Integer affected = jdbc.queryForObject(
                "SELECT COUNT(*) FROM appointment WHERE schedule_id IN (" + in + ") AND status IN ('PENDING','CONFIRMED')",
                Integer.class);
        int cancelled = 0;
        if (affected != null && affected > 0) {
            if (!force) {
                throw new BizException(40903, "有 " + affected + " 条预约待处理，请先改期或取消后再停诊");
            }
            cancelled = jdbc.update("UPDATE appointment SET status = 'CANCELLED', payload = JSON_SET(payload, "
                    + "'$.status', 'CANCELLED', '$.cancelReason', ?, '$.cancelledBy', 'ADMIN') "
                    + "WHERE schedule_id IN (" + in + ") AND status IN ('PENDING','CONFIRMED')", "医生停诊：" + r);
        }
        jdbc.update("UPDATE schedule SET suspended = 1 WHERE id IN (" + in + ")");
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("suspended", ids.size());
        data.put("cancelled", cancelled);
        return data;
    }

    /* ---------------- 停诊申请 ---------------- */

    public Map<String, Object> listLeave(String status) {
        List<Map<String, Object>> all = payloads("SELECT payload FROM leave_request ORDER BY created_at DESC");
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> r : all) {
            if (status != null && !status.isBlank() && !status.equals(str(r.get("status")))) {
                continue;
            }
            Map<String, Object> d = doctorInfo(longOf(r.get("doctorId")));
            r.put("doctorName", d == null ? "" : str(d.get("name")));
            r.put("deptName", d == null ? "" : str(d.get("deptName")));
            if (r.get("slots") instanceof List<?> slots) {
                r.put("slotText", String.join("、", slots.stream().map(String::valueOf).toList()));
            } else {
                r.put("slotText", "");
            }
            list.add(r);
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("list", list);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> reviewLeave(Long id, boolean approve, String remark) {
        Map<String, Object> req = payload("SELECT payload FROM leave_request WHERE id = ?", id);
        if (req == null) {
            throw new BizException(40401, "申请不存在");
        }
        if (!"PENDING".equals(str(req.get("status")))) {
            throw new BizException(40903, "该申请已处理");
        }
        req.put("status", approve ? "APPROVED" : "REJECTED");
        req.put("reviewedAt", OffsetDateTime.now().toString());
        req.put("remark", remark == null ? "" : remark.substring(0, Math.min(100, remark.length())));
        Integer cancelled = 0;
        if (approve) {
            Long doctorId = longOf(req.get("doctorId"));
            String date = str(req.get("date"));
            List<?> slots = req.get("slots") instanceof List<?> l ? l : List.of();
            for (Object slot : slots) {
                jdbc.update("UPDATE schedule SET suspended = 1 WHERE doctor_id = ? AND date = ? AND start = ?",
                        doctorId, date, String.valueOf(slot));
                List<Map<String, Object>> rows = jdbc.queryForList(
                        "SELECT id FROM schedule WHERE doctor_id = ? AND date = ? AND start = ?", doctorId, date, String.valueOf(slot));
                for (Map<String, Object> row : rows) {
                    cancelled += jdbc.update("UPDATE appointment SET status = 'CANCELLED', payload = JSON_SET(payload, "
                                    + "'$.status', 'CANCELLED', '$.cancelReason', '医生停诊（审批通过）', '$.cancelledBy', 'ADMIN') "
                                    + "WHERE schedule_id = ? AND status IN ('PENDING','CONFIRMED')",
                            longOf(row.get("id")));
                }
            }
        }
        jdbc.update("UPDATE leave_request SET status = ?, payload = ? WHERE id = ?",
                str(req.get("status")), json(req), id);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("status", req.get("status"));
        data.put("cancelled", cancelled == null ? 0 : cancelled);
        return data;
    }

    public List<Map<String, Object>> mySlots(Long userId, int days) {
        Long doctorId = doctorIdOf(userId);
        int n = Math.min(30, Math.max(1, days));
        String today = LocalDate.now().toString();
        String end = LocalDate.now().plusDays(n).toString();
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, date, start, end, slot, capacity, booked FROM schedule "
                        + "WHERE doctor_id = ? AND date >= ? AND date <= ? AND suspended = 0 AND booked < capacity "
                        + "ORDER BY date, start", doctorId, today, end);
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> s = new LinkedHashMap<>();
            s.put("id", r.get("id"));
            s.put("date", r.get("date"));
            s.put("start", r.get("start"));
            s.put("end", r.get("end"));
            s.put("slot", r.get("slot"));
            s.put("capacity", num(r.get("capacity")));
            s.put("booked", num(r.get("booked")));
            s.put("remain", num(r.get("capacity")) - num(r.get("booked")));
            list.add(s);
        }
        return list;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> submitLeave(Long userId, String date, List<String> slots, String reason) {
        Long doctorId = doctorIdOf(userId);
        String r = reason == null ? "" : reason.trim();
        if (date == null || date.isBlank()) {
            throw new BizException(40001, "请选择停诊日期");
        }
        if (slots == null || slots.isEmpty()) {
            throw new BizException(40001, "请选择停诊时段");
        }
        if (r.isEmpty()) {
            throw new BizException(40001, "请填写停诊原因");
        }
        if (date.compareTo(LocalDate.now().toString()) < 0) {
            throw new BizException(40001, "不能申请过去的日期");
        }
        Integer pending = jdbc.queryForObject(
                "SELECT COUNT(*) FROM leave_request WHERE doctor_id = ? AND date = ? AND status = 'PENDING'",
                Integer.class, doctorId, date);
        if (pending != null && pending > 0) {
            throw new BizException(40903, "该日期已有一条待审批申请");
        }
        Long id = nextId("leave_request");
        Map<String, Object> rec = new LinkedHashMap<>();
        rec.put("id", id);
        rec.put("doctorId", doctorId);
        rec.put("date", date);
        rec.put("slots", slots);
        rec.put("reason", r.substring(0, Math.min(100, r.length())));
        rec.put("status", "PENDING");
        rec.put("createdAt", OffsetDateTime.now().toString());
        rec.put("reviewedBy", null);
        rec.put("reviewedAt", null);
        rec.put("remark", "");
        jdbc.update("INSERT INTO leave_request (id, doctor_id, date, status, created_at, payload) VALUES (?,?,?,?,?,?)",
                id, doctorId, date, "PENDING", str(rec.get("createdAt")), json(rec));
        return rec;
    }

    /* ---------------- 内部 ---------------- */

    private Long firstActiveDoctor() {
        List<Long> ids = jdbc.query("SELECT id FROM doctor WHERE status = 1 ORDER BY id LIMIT 1",
                (rs, i) -> rs.getLong(1));
        if (ids.isEmpty()) {
            throw new BizException(40401, "没有可排班的医生");
        }
        return ids.get(0);
    }

    private Map<String, Object> doctorInfo(Long doctorId) {
        if (doctorId == null || doctorId <= 0) {
            return null;
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT d.id, d.title, d.status, u.real_name AS name, dept.name AS dept_name "
                        + "FROM doctor d LEFT JOIN sys_user u ON d.user_id = u.id "
                        + "LEFT JOIN department dept ON d.dept_id = dept.id WHERE d.id = ?", doctorId);
        if (rows.isEmpty()) {
            return null;
        }
        Map<String, Object> r = rows.get(0);
        Map<String, Object> d = new LinkedHashMap<>();
        d.put("id", r.get("id"));
        d.put("name", str(r.get("name")));
        d.put("title", str(r.get("title")));
        d.put("status", num(r.get("status")));
        d.put("deptName", str(r.get("dept_name")));
        return d;
    }

    private Long doctorIdOf(Long userId) {
        List<Long> ids = jdbc.query("SELECT id FROM doctor WHERE user_id = ?", (rs, i) -> rs.getLong(1), userId);
        if (ids.isEmpty()) {
            throw new BizException(40301, "当前账号未绑定医生档案");
        }
        return ids.get(0);
    }

    private String endOf(String start) {
        for (String[] s : SLOTS) {
            if (s[0].equals(start)) {
                return s[1];
            }
        }
        return "10:00";
    }

    private Long nextScheduleId() {
        Long max = jdbc.queryForObject("SELECT COALESCE(MAX(id), 0) FROM schedule", Long.class);
        return (max == null ? 0 : max) + 1;
    }

    private Long nextId(String table) {
        Long max = jdbc.queryForObject("SELECT COALESCE(MAX(id), 0) FROM `" + table + "`", Long.class);
        return (max == null ? 0 : max) + 1;
    }

    private Map<String, Object> one(String sql, Object... args) {
        List<Map<String, Object>> rows = jdbc.queryForList(sql, args);
        return rows.isEmpty() ? null : rows.get(0);
    }

    private Map<String, Object> payload(String sql, Object... args) {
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
