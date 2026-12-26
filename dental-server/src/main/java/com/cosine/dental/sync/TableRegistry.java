package com.cosine.dental.sync;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;

import org.springframework.stereotype.Component;

/**
 * 21 张同步表的注册表。
 * <p>列名规则：字段 camelCase → 列 snake_case；类型仅用于建表/文档，
 * 实际写入由 JdbcTemplate 完成。</p>
 */
@Component
public class TableRegistry {

    private final Map<String, TableDef> byKey = new LinkedHashMap<>();

    public TableRegistry() {
        register("users", "sys_user", cols(
                "id", "BIGINT", "username", "VARCHAR(64)", "password", "VARCHAR(128)", "role", "VARCHAR(16)",
                "realName", "VARCHAR(64)", "phone", "VARCHAR(32)", "status", "TINYINT", "isOwner", "TINYINT",
                "remark", "VARCHAR(120)", "createdBy", "BIGINT", "lastLoginAt", "VARCHAR(32)", "createdAt", "VARCHAR(32)"),
                List.of("role", "phone", "username"), false, false);

        register("patients", "patient", cols(
                "id", "BIGINT", "userId", "BIGINT", "gender", "TINYINT", "birthday", "VARCHAR(16)",
                "allergy", "VARCHAR(255)", "history", "VARCHAR(1000)", "createdAt", "VARCHAR(32)"),
                List.of("userId"), false, false);

        register("doctors", "doctor", cols(
                "id", "BIGINT", "userId", "BIGINT", "deptId", "BIGINT", "title", "VARCHAR(32)",
                "education", "VARCHAR(16)", "years", "INT", "specialty", "JSON", "intro", "TEXT",
                "nation", "VARCHAR(32)", "politics", "VARCHAR(32)", "idCard", "VARCHAR(32)", "gender", "TINYINT",
                "birthday", "VARCHAR(16)", "status", "TINYINT", "sort", "INT", "createdAt", "VARCHAR(32)"),
                List.of("deptId", "status"), false, false);

        register("departments", "department", cols(
                "id", "BIGINT", "name", "VARCHAR(64)", "code", "VARCHAR(32)", "descr", "VARCHAR(255)"),
                List.of(), false, false);

        register("schedules", "schedule", cols(
                "id", "BIGINT", "doctorId", "BIGINT", "date", "VARCHAR(16)", "start", "VARCHAR(8)",
                "end", "VARCHAR(8)", "slot", "VARCHAR(24)", "capacity", "INT", "booked", "INT", "suspended", "TINYINT"),
                List.of("doctorId", "date"), false, false);

        register("appointments", "appointment", cols(
                "id", "BIGINT", "no", "VARCHAR(32)", "patientId", "BIGINT", "doctorId", "BIGINT",
                "scheduleId", "BIGINT", "date", "VARCHAR(16)", "slot", "VARCHAR(24)", "purpose", "VARCHAR(32)",
                "status", "VARCHAR(16)", "source", "VARCHAR(16)", "createdAt", "VARCHAR(32)"),
                List.of("patientId", "doctorId", "status", "date"), false, false);

        register("cases", "medical_case", cols(
                "id", "BIGINT", "caseNo", "VARCHAR(32)", "patientId", "BIGINT", "doctorId", "BIGINT",
                "appointmentId", "BIGINT", "visitDate", "VARCHAR(16)", "diagnosis", "VARCHAR(255)",
                "status", "VARCHAR(16)", "nextVisit", "VARCHAR(24)", "createdAt", "VARCHAR(32)"),
                List.of("patientId", "doctorId", "status"), false, false);

        register("notices", "announcement", cols(
                "id", "BIGINT", "title", "VARCHAR(160)", "summary", "VARCHAR(255)", "target", "VARCHAR(32)",
                "status", "VARCHAR(16)", "top", "TINYINT", "publishAt", "VARCHAR(32)", "views", "INT"),
                List.of("status", "target"), false, false);

        register("opLogs", "op_log", cols(
                "id", "BIGINT", "userId", "BIGINT", "username", "VARCHAR(64)", "role", "VARCHAR(16)",
                "module", "VARCHAR(32)", "action", "VARCHAR(32)", "target", "VARCHAR(64)",
                "detail", "VARCHAR(255)", "createdAt", "VARCHAR(32)"),
                List.of("userId", "module", "createdAt"), false, false);

        register("financeCategories", "finance_category", cols(
                "id", "BIGINT", "type", "VARCHAR(8)", "name", "VARCHAR(32)", "isFixed", "TINYINT",
                "status", "TINYINT", "sort", "INT"),
                List.of("type", "status"), false, false);

        register("financeItems", "finance_item", cols(
                "id", "BIGINT", "name", "VARCHAR(64)", "categoryId", "BIGINT", "price", "DECIMAL(10,2)",
                "unit", "VARCHAR(16)", "status", "TINYINT"),
                List.of("categoryId"), false, false);

        register("financeBills", "finance_bill", cols(
                "id", "BIGINT", "billNo", "VARCHAR(32)", "type", "VARCHAR(8)", "categoryId", "BIGINT",
                "amount", "DECIMAL(12,2)", "occurredOn", "VARCHAR(16)", "paymentMethod", "VARCHAR(16)",
                "status", "VARCHAR(16)"),
                List.of("type", "occurredOn", "status"), false, false);

        register("financeRecurring", "finance_recurring", cols(
                "id", "BIGINT", "categoryId", "BIGINT", "amount", "DECIMAL(12,2)", "enabled", "TINYINT",
                "lastGeneratedMonth", "VARCHAR(8)"),
                List.of("categoryId"), false, false);

        register("financeConsumables", "finance_consumable", cols(
                "id", "BIGINT", "name", "VARCHAR(80)", "category", "VARCHAR(120)", "unit", "VARCHAR(16)",
                "unitPrice", "DECIMAL(10,2)", "stockQty", "DECIMAL(10,2)", "allowDecimal", "TINYINT"),
                List.of("name"), false, false);

        register("financeConsumableCats", "finance_consumable_category",
                new LinkedHashMap<>(), List.of(), true, false);

        register("financeBoms", "finance_bom", cols(
                "id", "BIGINT", "itemId", "BIGINT"), List.of("itemId"), false, false);

        register("leaveRequests", "leave_request", cols(
                "id", "BIGINT", "doctorId", "BIGINT", "date", "VARCHAR(16)", "status", "VARCHAR(16)",
                "createdAt", "VARCHAR(32)"),
                List.of("doctorId", "status"), false, false);

        register("media", "media", cols(
                "id", "BIGINT", "patientId", "BIGINT", "doctorId", "BIGINT", "name", "VARCHAR(200)",
                "kind", "VARCHAR(16)", "mime", "VARCHAR(100)", "size", "BIGINT", "fileKey", "VARCHAR(120)",
                "reportId", "BIGINT", "createdAt", "VARCHAR(32)"),
                List.of("patientId", "kind"), false, false);

        register("mediaReports", "media_report", cols(
                "id", "BIGINT", "mediaId", "BIGINT", "patientId", "BIGINT", "kind", "VARCHAR(16)",
                "createdAt", "VARCHAR(32)"),
                List.of("mediaId", "patientId"), false, false);

        register("financeLocks", "finance_lock", cols(
                "month", "VARCHAR(7) PRIMARY KEY", "lockedAt", "VARCHAR(32)", "lockedBy", "BIGINT",
                "lockedByName", "VARCHAR(64)", "bills", "INT", "income", "DECIMAL(12,2)",
                "expense", "DECIMAL(12,2)", "net", "DECIMAL(12,2)"),
                List.of(), false, false);

        register("patientSources", "patient_source", cols(
                "id", "BIGINT PRIMARY KEY", "level", "TINYINT", "name", "VARCHAR(32)",
                "sort", "INT", "status", "TINYINT"),
                List.of("level"), false, false);

        register("aiKb", "ai_kb", cols(
                "id", "BIGINT PRIMARY KEY", "topic", "VARCHAR(64)", "keywords", "VARCHAR(255)",
                "answer", "TEXT", "updatedAt", "VARCHAR(32)"),
                List.of("topic"), false, false);

        register("aiMessages", "ai_chat", cols(
                "id", "BIGINT PRIMARY KEY", "patientId", "BIGINT", "sessionKey", "VARCHAR(128)",
                "role", "VARCHAR(16)", "content", "TEXT", "createdAt", "VARCHAR(32)"),
                List.of("patientId", "createdAt"), false, false);

        register("aiSessions", "ai_session", cols(
                "id", "BIGINT PRIMARY KEY", "sessionKey", "VARCHAR(64)", "patientId", "BIGINT",
                "createdAt", "VARCHAR(32)", "updatedAt", "VARCHAR(32)"),
                List.of("sessionKey", "patientId"), false, false);

        register("analyticsInsights", "analytics_insight", cols(
                "id", "BIGINT", "rangeKey", "VARCHAR(16)", "doctorId", "BIGINT", "categoryId", "BIGINT",
                "periodStart", "VARCHAR(16)", "periodEnd", "VARCHAR(16)", "generatedAt", "VARCHAR(32)",
                "createdBy", "BIGINT"),
                List.of("rangeKey", "doctorId", "categoryId"), false, false);

        register("clinicProfile", "clinic_profile", cols(
                "id", "BIGINT", "address", "VARCHAR(120)", "phone", "VARCHAR(32)", "hours", "VARCHAR(64)"),
                List.of(), false, true);

        register("meta", "sys_meta", new LinkedHashMap<>(), List.of(), false, true);
    }

    private static Map<String, String> cols(String... pairs) {
        Map<String, String> map = new LinkedHashMap<>();
        for (int i = 0; i + 1 < pairs.length; i += 2) {
            map.put(pairs[i], pairs[i + 1]);
        }
        return map;
    }

    private void register(String key, String table, Map<String, String> columns, List<String> indexes,
                          boolean scalar, boolean single) {
        byKey.put(key, new TableDef(key, table, columns, indexes, scalar, single));
    }

    public Optional<TableDef> find(String key) {
        return Optional.ofNullable(byKey.get(key));
    }

    public TableDef require(String key) {
        return find(key).orElseThrow(() -> new IllegalArgumentException("未知集合：" + key));
    }

    public List<TableDef> all() {
        return new ArrayList<>(byKey.values());
    }

    /** camelCase 字段 → snake_case 列名 */
    public static String colName(String field) {
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < field.length(); i++) {
            char c = field.charAt(i);
            if (Character.isUpperCase(c) && i > 0) {
                sb.append('_').append(Character.toLowerCase(c));
            } else {
                sb.append(Character.toLowerCase(c));
            }
        }
        return sb.toString();
    }
}
