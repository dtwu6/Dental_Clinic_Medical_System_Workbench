package com.cosine.dental.biz.finance;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.springframework.jdbc.core.JdbcTemplate;

/**
 * 账房模块公共工具：payload 读取、数值规整、分页。
 */
public final class FinanceSupport {

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;

    public FinanceSupport(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.mapper = mapper;
    }

    /** 读取多行 payload JSON */
    public List<Map<String, Object>> payloads(String sql, Object... args) {
        List<String> rows = jdbc.query(sql, (rs, i) -> rs.getString(1), args);
        List<Map<String, Object>> list = new ArrayList<>();
        for (String p : rows) {
            Map<String, Object> m = parse(p);
            if (m != null) {
                list.add(m);
            }
        }
        return list;
    }

    /** 读取单行 payload JSON */
    public Map<String, Object> payload(String sql, Object... args) {
        List<String> rows = jdbc.query(sql, (rs, i) -> rs.getString(1), args);
        if (rows.isEmpty() || rows.get(0) == null) {
            return null;
        }
        return parse(rows.get(0));
    }

    private Map<String, Object> parse(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return mapper.readValue(json, new TypeReference<LinkedHashMap<String, Object>>() {
            });
        } catch (Exception e) {
            return null;
        }
    }

    public String json(Object o) {
        try {
            return mapper.writeValueAsString(o);
        } catch (Exception e) {
            throw new IllegalStateException("JSON 序列化失败", e);
        }
    }

    /** 执行写语句（参数化） */
    public int exec(String sql, Object... args) {
        return jdbc.update(sql, args);
    }

    public Integer queryInt(String sql, Object... args) {
        return jdbc.queryForObject(sql, Integer.class, args);
    }

    public Long nextId(String table) {
        Long max = jdbc.queryForObject("SELECT COALESCE(MAX(id), 0) FROM `" + table + "`", Long.class);
        return (max == null ? 0 : max) + 1;
    }

    public static double round2(double n) {
        return BigDecimal.valueOf(n).setScale(2, RoundingMode.HALF_UP).doubleValue();
    }

    public static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    public static int num(Object o) {
        if (o == null) {
            return 0;
        }
        if (o instanceof Number n) {
            return n.intValue();
        }
        try {
            return (int) Double.parseDouble(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    public static double dbl(Object o) {
        if (o == null) {
            return 0;
        }
        if (o instanceof Number n) {
            return n.doubleValue();
        }
        try {
            return Double.parseDouble(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    public static Long longOf(Object o) {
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

    public static boolean truthy(Object o) {
        if (o == null) {
            return false;
        }
        if (o instanceof Boolean b) {
            return b;
        }
        String s = String.valueOf(o);
        return "true".equals(s) || "1".equals(s);
    }

    /** 按前端规则排序：其他置末 → 字数短→长 → sort → id */
    public static int categoryOrder(Map<String, Object> a, Map<String, Object> b) {
        boolean ao = str(a.get("name")).startsWith("其他");
        boolean bo = str(b.get("name")).startsWith("其他");
        if (ao != bo) {
            return ao ? 1 : -1;
        }
        int d = str(a.get("name")).length() - str(b.get("name")).length();
        if (d != 0) {
            return d;
        }
        int so = num(a.get("sort")) - num(b.get("sort"));
        if (so != 0) {
            return so;
        }
        return Long.compare(longOf(a.get("id")), longOf(b.get("id")));
    }

    static Map<String, Object> page(List<Map<String, Object>> rows, int page, int size) {
        int p = Math.max(1, page);
        int s = Math.max(1, Math.min(size, 200));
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
}
