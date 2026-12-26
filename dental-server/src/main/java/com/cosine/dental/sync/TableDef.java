package com.cosine.dental.sync;

import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * 一张同步表的定义：集合 key、物理表名、字段→列映射、特殊形态。
 * <p>与 TableRegistry 表定义对应，改动需同步。</p>
 */
public class TableDef {

    /** 前端集合 key，如 users */
    private final String key;
    /** 物理表名，如 sys_user */
    private final String table;
    /** 字段名 → 列类型（字段名保持前端 camelCase，落库时转 snake_case） */
    private final Map<String, String> columns;
    /** 需要建索引的字段 */
    private final List<String> indexes;
    /** 标量数组表（如耗材分类）：只有 idx/value/payload */
    private final boolean scalar;
    /** 单对象表（如 clinicProfile） */
    private final boolean single;

    public TableDef(String key, String table, Map<String, String> columns, List<String> indexes,
                    boolean scalar, boolean single) {
        this.key = key;
        this.table = table;
        this.columns = Collections.unmodifiableMap(new LinkedHashMap<>(columns));
        this.indexes = indexes == null ? List.of() : List.copyOf(indexes);
        this.scalar = scalar;
        this.single = single;
    }

    public String getKey() {
        return key;
    }

    public String getTable() {
        return table;
    }

    public Map<String, String> getColumns() {
        return columns;
    }

    public List<String> getIndexes() {
        return indexes;
    }

    public boolean isScalar() {
        return scalar;
    }

    public boolean isSingle() {
        return single;
    }
}
