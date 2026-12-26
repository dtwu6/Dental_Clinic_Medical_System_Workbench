package com.cosine.dental.sync;

import java.sql.PreparedStatement;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 结构化数据同步：整表事务替换（与 Python 版行为一致）。
 * <p>每张表 = 业务列 + payload(JSON)，读时以 payload 为准，保证字段零丢失。</p>
 */
@Service
public class SyncService {

    private static final Logger log = LoggerFactory.getLogger(SyncService.class);

    private final JdbcTemplate jdbc;
    private final TableRegistry registry;
    private final ObjectMapper mapper;

    public SyncService(JdbcTemplate jdbc, TableRegistry registry, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.registry = registry;
        this.mapper = mapper;
    }

    /** 读取全量快照 */
    public Map<String, Object> snapshot() {
        Map<String, Object> out = new LinkedHashMap<>();
        for (TableDef def : registry.all()) {
            out.put(def.getKey(), loadTable(def));
        }
        return out;
    }

    private Object loadTable(TableDef def) {
        String sql;
        if (def.isScalar()) {
            sql = "SELECT payload FROM `" + def.getTable() + "` ORDER BY idx";
        } else if (def.isSingle()) {
            sql = "SELECT payload FROM `" + def.getTable() + "` LIMIT 1";
        } else {
            sql = "SELECT payload FROM `" + def.getTable() + "`";
        }
        List<String> payloads = jdbc.query(sql, (rs, rowNum) -> rs.getString(1));
        List<Object> rows = new ArrayList<>(payloads.size());
        for (String p : payloads) {
            rows.add(parse(p));
        }
        if (def.isSingle()) {
            return rows.isEmpty() ? null : rows.get(0);
        }
        return rows;
    }

    private Object parse(String json) {
        if (json == null || json.isBlank()) {
            return null;
        }
        try {
            return mapper.readValue(json, Object.class);
        } catch (JsonProcessingException e) {
            return json;
        }
    }

    /** 整表替换 */
    @Transactional(rollbackFor = Exception.class)
    public int saveTable(String key, Object rows) {
        TableDef def = registry.require(key);
        jdbc.execute("DELETE FROM `" + def.getTable() + "`");

        if (def.isScalar()) {
            return saveScalar(def, rows);
        }
        if (def.isSingle()) {
            return saveSingle(def, rows);
        }
        return saveRows(def, rows);
    }

    private int saveScalar(TableDef def, Object rows) {
        if (!(rows instanceof List<?> list)) {
            throw new IllegalArgumentException("该集合需要数组：" + def.getKey());
        }
        String sql = "INSERT INTO `" + def.getTable() + "` (idx, value, payload) VALUES (?, ?, ?)";
        int i = 0;
        for (Object v : list) {
            jdbc.update(sql, i++, String.valueOf(v), toJson(v));
        }
        return i;
    }

    private int saveSingle(TableDef def, Object row) {
        if (row == null) {
            return 0;
        }
        if (def.getKey().equals("meta")) {
            jdbc.update("INSERT INTO `" + def.getTable() + "` (k, payload) VALUES ('meta', ?)", toJson(row));
            return 1;
        }
        Map<?, ?> map = row instanceof Map<?, ?> m ? m : Map.of();
        jdbc.update("INSERT INTO `" + def.getTable() + "` (id, address, phone, hours, payload) VALUES (1, ?, ?, ?, ?)",
                str(map.get("address")), str(map.get("phone")), str(map.get("hours")), toJson(row));
        return 1;
    }

    private int saveRows(TableDef def, Object rows) {
        if (!(rows instanceof List<?> list)) {
            throw new IllegalArgumentException("该集合需要数组：" + def.getKey());
        }
        List<String> fields = new ArrayList<>(def.getColumns().keySet());
        String columns = String.join(", ", fields.stream().map(TableRegistry::colName).map(c -> "`" + c + "`").toList());
        String placeholders = String.join(", ", fields.stream().map(f -> "?").toList());
        String sql = "INSERT INTO `" + def.getTable() + "` (" + columns + ", `payload`) VALUES (" + placeholders + ", ?)";

        List<Object[]> batch = new ArrayList<>(list.size());
        for (Object row : list) {
            if (!(row instanceof Map<?, ?> map)) {
                throw new IllegalArgumentException("记录必须是对象：" + def.getKey());
            }
            Object[] args = new Object[fields.size() + 1];
            for (int i = 0; i < fields.size(); i++) {
                Object v = map.get(fields.get(i));
                args[i] = v instanceof Map || v instanceof List ? toJson(v) : v;
            }
            args[fields.size()] = toJson(row);
            batch.add(args);
        }
        jdbc.batchUpdate(sql, batch);
        return batch.size();
    }

    /* ---------------- M4-C：行级增量写入 ---------------- */

    /**
     * 增量写入：按 id upsert 指定行、删除指定行。
     * <p>替代整表替换，适合大数据量表与并发场景；标量/单例集合不支持（走整表）。</p>
     */
    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> applyRows(String key, List<?> upserts, List<?> deletes) {
        TableDef def = registry.require(key);
        if (def.isScalar() || def.isSingle()) {
            throw new IllegalArgumentException("该集合不支持增量写入，请使用整表接口：" + key);
        }
        List<String> fields = new ArrayList<>(def.getColumns().keySet());
        if (!fields.contains("id")) {
            throw new IllegalArgumentException("该集合缺少 id 字段，无法增量写入：" + key);
        }

        int deleted = 0;
        if (deletes != null) {
            for (Object idObj : deletes) {
                if (idObj == null) {
                    continue;
                }
                deleted += jdbc.update("DELETE FROM `" + def.getTable() + "` WHERE id = ?",
                        Long.parseLong(String.valueOf(idObj)));
            }
        }

        int upserted = 0;
        if (upserts != null && !upserts.isEmpty()) {
            String columns = String.join(", ", fields.stream().map(TableRegistry::colName).map(c -> "`" + c + "`").toList());
            String placeholders = String.join(", ", fields.stream().map(f -> "?").toList());
            String updateClause = String.join(", ", fields.stream()
                    .filter(f -> !"id".equals(f))
                    .map(TableRegistry::colName)
                    .map(c -> "`" + c + "` = VALUES(`" + c + "`)").toList())
                    + ", `payload` = VALUES(`payload`)";
            String sql = "INSERT INTO `" + def.getTable() + "` (" + columns + ", `payload`) VALUES (" + placeholders + ", ?) "
                    + "ON DUPLICATE KEY UPDATE " + updateClause;

            List<Object[]> batch = new ArrayList<>(upserts.size());
            for (Object row : upserts) {
                if (!(row instanceof Map<?, ?> map)) {
                    throw new IllegalArgumentException("记录必须是对象：" + def.getKey());
                }
                Object[] args = new Object[fields.size() + 1];
                for (int i = 0; i < fields.size(); i++) {
                    Object v = map.get(fields.get(i));
                    args[i] = v instanceof Map || v instanceof List ? toJson(v) : v;
                }
                args[fields.size()] = toJson(row);
                batch.add(args);
            }
            jdbc.batchUpdate(sql, batch);
            upserted = batch.size();
        }

        Map<String, Object> result = new LinkedHashMap<>();
        result.put("key", key);
        result.put("upserted", upserted);
        result.put("deleted", deleted);
        return result;
    }

    /** 各表行数（stats 接口） */
    public List<Map<String, Object>> tableStats() {
        List<Map<String, Object>> list = new ArrayList<>();
        for (TableDef def : registry.all()) {
            Long count = jdbc.queryForObject("SELECT COUNT(*) FROM `" + def.getTable() + "`", Long.class);
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("key", def.getKey());
            item.put("table", def.getTable());
            item.put("rows", count == null ? 0 : count);
            list.add(item);
        }
        return list;
    }

    /** 启动时确保表存在（幂等） */
    public void ensureTables() {
        for (TableDef def : registry.all()) {
            String t = def.getTable();
            String ddl;
            if (def.isScalar()) {
                ddl = "CREATE TABLE IF NOT EXISTS `" + t + "` (`idx` INT PRIMARY KEY, `value` VARCHAR(64), `payload` JSON)"
                        + " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
            } else if (def.isSingle() && def.getKey().equals("meta")) {
                ddl = "CREATE TABLE IF NOT EXISTS `" + t + "` (`k` VARCHAR(32) PRIMARY KEY, `payload` JSON)"
                        + " ENGINE=InnoDB DEFAULT CHARSET=utf8mb4";
            } else {
                StringBuilder sb = new StringBuilder("CREATE TABLE IF NOT EXISTS `" + t + "` (");
                List<String> parts = new ArrayList<>();
                def.getColumns().forEach((field, type) -> {
                    String col = TableRegistry.colName(field);
                    String extra = field.equals("id") ? " PRIMARY KEY" : "";
                    parts.add("`" + col + "` " + type + extra);
                });
                parts.add("`payload` JSON");
                sb.append(String.join(", ", parts)).append(") ENGINE=InnoDB DEFAULT CHARSET=utf8mb4");
                ddl = sb.toString();
            }
            try {
                jdbc.execute(ddl);
            } catch (Exception e) {
                log.warn("建表失败 {}：{}", t, e.getMessage());
            }
        }
    }

    private String toJson(Object v) {
        try {
            return mapper.writeValueAsString(v);
        } catch (JsonProcessingException e) {
            throw new IllegalArgumentException("JSON 序列化失败：" + e.getOriginalMessage());
        }
    }

    private static String str(Object v) {
        return v == null ? "" : String.valueOf(v);
    }
}
