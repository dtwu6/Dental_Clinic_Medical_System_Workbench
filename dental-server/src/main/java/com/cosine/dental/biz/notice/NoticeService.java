package com.cosine.dental.biz.notice;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.cosine.dental.common.BizException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 公告（M4-B）：管理员维护，会员端/医护端按目标角色可见。
 */
@Service
public class NoticeService {

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public NoticeService(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    /* ---------------- 会员端 / 医护端 ---------------- */

    public Map<String, Object> listVisible(String role, int page, int size) {
        List<Map<String, Object>> all = payloads("SELECT payload FROM announcement");
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> n : all) {
            if (!"PUBLISHED".equals(str(n.get("status")))) {
                continue;
            }
            if (!targetMatch(n, role)) {
                continue;
            }
            list.add(n);
        }
        list.sort((a, b) -> {
            int ta = num(a.get("top"));
            int tb = num(b.get("top"));
            if (ta != tb) {
                return tb - ta;
            }
            return str(b.get("publishAt")).compareTo(str(a.get("publishAt")));
        });
        return page(list, page, size);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> detailVisible(String role, Long id) {
        Map<String, Object> n = payload("SELECT payload FROM announcement WHERE id = ?", id);
        if (n == null || !"PUBLISHED".equals(str(n.get("status"))) || !targetMatch(n, role)) {
            throw new BizException(40401, "公告不存在或已下架");
        }
        int views = num(n.get("views")) + 1;
        n.put("views", views);
        jdbc.update("UPDATE announcement SET views = ?, payload = ? WHERE id = ?", views, json(n), id);
        return n;
    }

    /* ---------------- 管理员端 ---------------- */

    public Map<String, Object> listAdmin(String keyword, String status, String target, int page, int size) {
        List<Map<String, Object>> all = payloads("SELECT payload FROM announcement");
        String kw = keyword == null ? "" : keyword.trim();
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> n : all) {
            if (status != null && !status.isBlank() && !status.equals(str(n.get("status")))) {
                continue;
            }
            if (target != null && !target.isBlank()
                    && !Set.of(str(n.get("target")).split(",")).contains(target)) {
                continue;
            }
            if (!kw.isEmpty() && !str(n.get("title")).contains(kw) && !str(n.get("summary")).contains(kw)) {
                continue;
            }
            list.add(n);
        }
        list.sort((a, b) -> {
            int ta = num(a.get("top"));
            int tb = num(b.get("top"));
            if (ta != tb) {
                return tb - ta;
            }
            String pa = str(a.get("publishAt"));
            String pb = str(b.get("publishAt"));
            if (pa.isEmpty()) {
                pa = str(a.get("createdAt"));
            }
            if (pb.isEmpty()) {
                pb = str(b.get("createdAt"));
            }
            return pb.compareTo(pa);
        });
        Map<String, Object> data = page(list, page, size);
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("total", all.size());
        counts.put("published", all.stream().filter(x -> "PUBLISHED".equals(str(x.get("status")))).count());
        counts.put("draft", all.stream().filter(x -> "DRAFT".equals(str(x.get("status")))).count());
        counts.put("offline", all.stream().filter(x -> "OFFLINE".equals(str(x.get("status")))).count());
        data.put("counts", counts);
        return data;
    }

    public Map<String, Object> adminDetail(Long id) {
        Map<String, Object> n = payload("SELECT payload FROM announcement WHERE id = ?", id);
        if (n == null) {
            throw new BizException(40401, "公告不存在");
        }
        return n;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> save(Map<String, Object> payload) {
        Long id = longOf(payload.get("id"));
        String title = str(payload.get("title")).trim();
        String content = str(payload.get("content")).trim();
        if (title.length() < 2 || title.length() > 60) {
            throw new BizException(40001, "标题需为 2–60 个字符");
        }
        if (content.length() < 5) {
            throw new BizException(40001, "正文至少 5 个字符");
        }
        if (content.length() > 20000) {
            throw new BizException(40001, "正文过长");
        }
        List<String> targets = new ArrayList<>();
        if (payload.get("targets") instanceof List<?> list) {
            for (Object o : list) {
                String t = String.valueOf(o);
                if (List.of("ALL", "PATIENT", "DOCTOR").contains(t) && !targets.contains(t)) {
                    targets.add(t);
                }
            }
        }
        if (targets.isEmpty()) {
            targets.add("ALL");
        }
        String target = targets.contains("ALL") ? "ALL" : String.join(",", targets);
        String summary = str(payload.get("summary")).trim();
        if (summary.isEmpty()) {
            summary = content.replaceAll("<[^>]+>", "").replaceAll("\\s+", " ").trim();
        }
        if (summary.length() > 120) {
            summary = summary.substring(0, 120);
        }

        Map<String, Object> n;
        if (id > 0) {
            n = payload("SELECT payload FROM announcement WHERE id = ?", id);
            if (n == null) {
                throw new BizException(40401, "公告不存在");
            }
            n.put("title", title);
            n.put("summary", summary);
            n.put("content", content);
            n.put("target", target);
            n.put("updatedAt", OffsetDateTime.now().toString());
        } else {
            n = new LinkedHashMap<>();
            n.put("id", nextId());
            n.put("title", title);
            n.put("summary", summary);
            n.put("content", content);
            n.put("target", target);
            n.put("status", "DRAFT");
            n.put("top", 0);
            n.put("publishAt", "");
            n.put("views", 0);
            n.put("createdAt", OffsetDateTime.now().toString());
        }
        upsert(n);
        return n;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> publish(Long id) {
        Map<String, Object> n = payload("SELECT payload FROM announcement WHERE id = ?", id);
        if (n == null) {
            throw new BizException(40401, "公告不存在");
        }
        if ("PUBLISHED".equals(str(n.get("status")))) {
            throw new BizException(40903, "公告已发布");
        }
        String publishAt = LocalDate.now() + " " + OffsetDateTime.now().format(DateTimeFormatter.ofPattern("HH:mm"));
        n.put("status", "PUBLISHED");
        n.put("publishAt", publishAt);
        upsert(n);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("status", "PUBLISHED");
        data.put("publishAt", publishAt);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> offline(Long id) {
        Map<String, Object> n = payload("SELECT payload FROM announcement WHERE id = ?", id);
        if (n == null) {
            throw new BizException(40401, "公告不存在");
        }
        if (!"PUBLISHED".equals(str(n.get("status")))) {
            throw new BizException(40903, "仅已发布公告可下架");
        }
        n.put("status", "OFFLINE");
        upsert(n);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("status", "OFFLINE");
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean delete(Long id) {
        Map<String, Object> n = payload("SELECT payload FROM announcement WHERE id = ?", id);
        if (n == null) {
            throw new BizException(40401, "公告不存在");
        }
        if ("PUBLISHED".equals(str(n.get("status")))) {
            throw new BizException(40903, "已发布公告需先下架才能删除");
        }
        jdbc.update("DELETE FROM announcement WHERE id = ?", id);
        return true;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> setTop(Long id, int top) {
        Map<String, Object> n = payload("SELECT payload FROM announcement WHERE id = ?", id);
        if (n == null) {
            throw new BizException(40401, "公告不存在");
        }
        int next = top == 1 ? 1 : 0;
        if (next == 1) {
            /* 同一目标下最多一条置顶 */
            List<Map<String, Object>> all = payloads("SELECT payload FROM announcement");
            for (Map<String, Object> x : all) {
                if (!longOf(x.get("id")).equals(id) && str(x.get("target")).equals(str(n.get("target")))) {
                    if (num(x.get("top")) == 1) {
                        x.put("top", 0);
                        upsert(x);
                    }
                }
            }
        }
        n.put("top", next);
        upsert(n);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("top", next);
        return data;
    }

    /* ---------------- 内部 ---------------- */

    private boolean targetMatch(Map<String, Object> n, String role) {
        String target = str(n.get("target"));
        if (target.isEmpty() || "ALL".equals(target)) {
            return true;
        }
        for (String t : target.split(",")) {
            if ("ADMIN".equals(role)) {
                return true;
            }
            if ("PATIENT".equals(role) && "PATIENT".equals(t)) {
                return true;
            }
            if ("DOCTOR".equals(role) && "DOCTOR".equals(t)) {
                return true;
            }
        }
        return false;
    }

    private void upsert(Map<String, Object> n) {
        Long id = longOf(n.get("id"));
        Integer exists = jdbc.queryForObject("SELECT COUNT(*) FROM announcement WHERE id = ?", Integer.class, id);
        String json = json(n);
        if (exists != null && exists > 0) {
            jdbc.update("UPDATE announcement SET title = ?, summary = ?, target = ?, status = ?, top = ?, "
                            + "publish_at = ?, views = ?, payload = ? WHERE id = ?",
                    str(n.get("title")), str(n.get("summary")), str(n.get("target")), str(n.get("status")),
                    num(n.get("top")), str(n.get("publishAt")), num(n.get("views")), json, id);
        } else {
            jdbc.update("INSERT INTO announcement (id, title, summary, target, status, top, publish_at, views, payload) "
                            + "VALUES (?,?,?,?,?,?,?,?,?)",
                    id, str(n.get("title")), str(n.get("summary")), str(n.get("target")), str(n.get("status")),
                    num(n.get("top")), str(n.get("publishAt")), num(n.get("views")), json);
        }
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

    private Long nextId() {
        Long max = jdbc.queryForObject("SELECT COALESCE(MAX(id), 0) FROM announcement", Long.class);
        return (max == null ? 0 : max) + 1;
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
