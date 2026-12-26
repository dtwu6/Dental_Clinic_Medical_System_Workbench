package com.cosine.dental.biz.source;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.biz.finance.FinanceSupport;
import com.cosine.dental.common.BizException;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 患者来源渠道字典（一级/二级/三级）。
 */
@Service
public class SourceService {

    /** 默认渠道（首次初始化时写入，之后由管理员维护） */
    private static final String[] DEFAULTS = {
            "网络咨询", "朋友介绍", "家住附近", "诊所网站", "线上平台", "路过", "地图", "其他"
    };

    private final FinanceSupport support;

    public SourceService(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.support = new FinanceSupport(jdbc, mapper);
    }

    /** 全部渠道（仅一级），供预约页与管理端使用 */
    public Map<String, Object> list() {
        ensureDefaults();
        List<Map<String, Object>> rows = support.payloads(
                "SELECT payload FROM patient_source WHERE status = 1 AND level = 1 ORDER BY sort, id");
        List<Map<String, Object>> items = new ArrayList<>();
        List<String> names = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> it = new LinkedHashMap<>();
            it.put("id", FinanceSupport.longOf(r.get("id")));
            it.put("name", FinanceSupport.str(r.get("name")));
            items.add(it);
            names.add(FinanceSupport.str(r.get("name")));
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("items", items);
        data.put("names", names);
        /* 兼容旧字段 */
        data.put("level1", names);
        data.put("all", names);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> add(int level, String name) {
        level = 1;
        String n = name == null ? "" : name.trim();
        if (n.isEmpty() || n.length() > 16) {
            throw new BizException(40001, "渠道名称需为 1–16 个字符");
        }
        Integer exists = support.queryInt(
                "SELECT COUNT(*) FROM patient_source WHERE level = ? AND name = ?", level, n);
        if (exists != null && exists > 0) {
            throw new BizException(40901, "该渠道已存在");
        }
        Long id = support.nextId("patient_source");
        Integer maxSort = support.queryInt(
                "SELECT COALESCE(MAX(sort),0) FROM patient_source WHERE level = ?", level);
        int sort = (maxSort == null ? 0 : maxSort) + 1;
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", id);
        row.put("level", level);
        row.put("name", n);
        row.put("sort", sort);
        row.put("status", 1);
        support.exec("INSERT INTO patient_source (id, level, name, sort, status, payload) VALUES (?,?,?,?,?,?)",
                id, level, n, sort, 1, support.json(row));
        return row;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean delete(Long id) {
        Map<String, Object> row = support.payload("SELECT payload FROM patient_source WHERE id = ?", id);
        if (row == null) {
            throw new BizException(40401, "渠道不存在");
        }
        support.exec("DELETE FROM patient_source WHERE id = ?", id);
        return true;
    }

    /** 首次使用时写入默认渠道 */
    private void ensureDefaults() {
        Integer count = support.queryInt("SELECT COUNT(*) FROM patient_source");
        if (count != null && count > 0) {
            return;
        }
        int level = 1;
        {
            int sort = 1;
            for (String n : DEFAULTS) {
                Long id = support.nextId("patient_source");
                Map<String, Object> row = new LinkedHashMap<>();
                row.put("id", id);
                row.put("level", level);
                row.put("name", n);
                row.put("sort", sort++);
                row.put("status", 1);
                support.exec("INSERT INTO patient_source (id, level, name, sort, status, payload) VALUES (?,?,?,?,?,?)",
                        id, level, n, row.get("sort"), 1, support.json(row));
            }
        }
    }
}
