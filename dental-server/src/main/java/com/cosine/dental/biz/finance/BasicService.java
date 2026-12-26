package com.cosine.dental.biz.finance;

import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.common.BizException;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 账房基础数据：分类、诊疗项目、耗材分类字典。
 */
@Service
public class BasicService {

    private final FinanceSupport support;

    public BasicService(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.support = new FinanceSupport(jdbc, mapper);
    }

    /* ---------------- 记账用患者下拉 ---------------- */

    public List<Map<String, Object>> patients(String keyword) {
        List<Map<String, Object>> patients = support.payloads("SELECT payload FROM patient ORDER BY id");
        String kw = keyword == null ? "" : keyword.trim();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> p : patients) {
            Long userId = FinanceSupport.longOf(p.get("userId"));
            Map<String, Object> u = support.payload("SELECT payload FROM sys_user WHERE id = ?", userId);
            String name = u == null ? "" : FinanceSupport.str(u.get("realName"));
            String phone = u == null ? "" : FinanceSupport.str(u.get("phone"));
            if (!kw.isEmpty() && !name.contains(kw) && !phone.contains(kw)) {
                continue;
            }
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("id", p.get("id"));
            o.put("name", name);
            o.put("phone", phone);
            out.add(o);
        }
        return out;
    }

    /* ---------------- 收支分类 ---------------- */

    public List<Map<String, Object>> categories(String type) {
        List<Map<String, Object>> all = support.payloads("SELECT payload FROM finance_category");
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> c : all) {
            if (type != null && !type.isBlank() && !type.equals(FinanceSupport.str(c.get("type")))) {
                continue;
            }
            list.add(c);
        }
        list.sort(FinanceSupport::categoryOrder);
        return list;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> saveCategory(Map<String, Object> payload) {
        Long id = FinanceSupport.longOf(payload.get("id"));
        String name = FinanceSupport.str(payload.get("name")).trim();
        String type = "EXPENSE".equals(FinanceSupport.str(payload.get("type"))) ? "EXPENSE" : "INCOME";
        if (name.isEmpty() || name.length() > 16) {
            throw new BizException(40001, "分类名需为 1–16 个字符");
        }
        for (Map<String, Object> c : support.payloads("SELECT payload FROM finance_category")) {
            if (type.equals(FinanceSupport.str(c.get("type"))) && name.equals(FinanceSupport.str(c.get("name")))
                    && !FinanceSupport.longOf(c.get("id")).equals(id)) {
                throw new BizException(40901, "同名分类已存在");
            }
        }
        Map<String, Object> saved;
        if (id > 0) {
            saved = support.payload("SELECT payload FROM finance_category WHERE id = ?", id);
            if (saved == null) {
                throw new BizException(40401, "分类不存在");
            }
            saved.put("name", name);
            if (payload.get("color") != null) {
                saved.put("color", FinanceSupport.str(payload.get("color")));
            }
            saved.put("isFixed", "EXPENSE".equals(type) && FinanceSupport.truthy(payload.get("isFixed")) ? 1 : 0);
            saved.put("status", FinanceSupport.num(payload.get("status")) == 0 ? 0 : 1);
        } else {
            saved = new LinkedHashMap<>();
            saved.put("id", support.nextId("finance_category"));
            saved.put("type", type);
            saved.put("name", name);
            saved.put("color", payload.get("color") == null ? "#9AA8B8" : FinanceSupport.str(payload.get("color")));
            saved.put("isFixed", "EXPENSE".equals(type) && FinanceSupport.truthy(payload.get("isFixed")) ? 1 : 0);
            saved.put("sort", maxSort() + 1);
            saved.put("status", 1);
            saved.put("builtin", 0);
        }
        upsertCategory(saved);
        return saved;
    }

    private int maxSort() {
        Integer max = support.payloads("SELECT payload FROM finance_category").stream()
                .mapToInt(c -> FinanceSupport.num(c.get("sort"))).max().orElse(0);
        return max;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> deleteCategory(Long id) {
        Map<String, Object> cat = support.payload("SELECT payload FROM finance_category WHERE id = ?", id);
        if (cat == null) {
            throw new BizException(40401, "分类不存在");
        }
        boolean usedBills = !support.payloads("SELECT payload FROM finance_bill WHERE category_id = ?", id).isEmpty();
        boolean usedItems = !support.payloads("SELECT payload FROM finance_item WHERE category_id = ?", id).isEmpty();
        if (usedBills || usedItems) {
            cat.put("status", 0);
            upsertCategory(cat);
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("id", id);
            data.put("deactivated", true);
            data.put("message", "该分类已被流水或项目引用，已改为停用");
            return data;
        }
        support.exec("DELETE FROM finance_category WHERE id = ?", id);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("deleted", true);
        return data;
    }

    private void upsertCategory(Map<String, Object> c) {
        Long id = FinanceSupport.longOf(c.get("id"));
        Integer exists = count("finance_category", id);
        if (exists != null && exists > 0) {
            support.exec("UPDATE finance_category SET type = ?, name = ?, is_fixed = ?, status = ?, sort = ?, payload = ? WHERE id = ?",
                    FinanceSupport.str(c.get("type")), FinanceSupport.str(c.get("name")),
                    FinanceSupport.num(c.get("isFixed")), FinanceSupport.num(c.get("status")),
                    FinanceSupport.num(c.get("sort")), support.json(c), id);
        } else {
            support.exec("INSERT INTO finance_category (id, type, name, is_fixed, status, sort, payload) VALUES (?,?,?,?,?,?,?)",
                    id, FinanceSupport.str(c.get("type")), FinanceSupport.str(c.get("name")),
                    FinanceSupport.num(c.get("isFixed")), FinanceSupport.num(c.get("status")),
                    FinanceSupport.num(c.get("sort")), support.json(c));
        }
    }

    /* ---------------- 诊疗项目 ---------------- */

    public List<Map<String, Object>> items(String keyword) {
        List<Map<String, Object>> items = support.payloads("SELECT payload FROM finance_item ORDER BY category_id, id");
        Map<Long, Map<String, Object>> catById = catMap();
        String kw = keyword == null ? "" : keyword.trim();
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> i : items) {
            if (!kw.isEmpty() && !FinanceSupport.str(i.get("name")).contains(kw)) {
                continue;
            }
            Map<String, Object> v = new LinkedHashMap<>(i);
            Map<String, Object> cat = catById.get(FinanceSupport.longOf(i.get("categoryId")));
            v.put("categoryName", cat == null ? "" : FinanceSupport.str(cat.get("name")));
            out.add(v);
        }
        return out;
    }

    private Map<Long, Map<String, Object>> catMap() {
        Map<Long, Map<String, Object>> map = new LinkedHashMap<>();
        for (Map<String, Object> c : support.payloads("SELECT payload FROM finance_category")) {
            map.put(FinanceSupport.longOf(c.get("id")), c);
        }
        return map;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> saveItem(Map<String, Object> payload) {
        Long id = FinanceSupport.longOf(payload.get("id"));
        String name = FinanceSupport.str(payload.get("name")).trim();
        double price = FinanceSupport.dbl(payload.get("price"));
        if (name.isEmpty() || name.length() > 32) {
            throw new BizException(40001, "项目名需为 1–32 个字符");
        }
        if (price < 0 || price > 1000000) {
            throw new BizException(40001, "参考价不合法");
        }
        Map<String, Object> cat = support.payload(
                "SELECT payload FROM finance_category WHERE id = ? AND type = 'INCOME'",
                FinanceSupport.longOf(payload.get("categoryId")));
        if (cat == null) {
            throw new BizException(40001, "请选择收入分类");
        }
        Map<String, Object> saved;
        if (id > 0) {
            saved = support.payload("SELECT payload FROM finance_item WHERE id = ?", id);
            if (saved == null) {
                throw new BizException(40401, "项目不存在");
            }
        } else {
            saved = new LinkedHashMap<>();
            saved.put("id", support.nextId("finance_item"));
        }
        saved.put("name", name);
        saved.put("categoryId", FinanceSupport.longOf(payload.get("categoryId")));
        saved.put("price", FinanceSupport.round2(price));
        saved.put("unit", payload.get("unit") == null || FinanceSupport.str(payload.get("unit")).isBlank()
                ? "次" : FinanceSupport.str(payload.get("unit")));
        saved.put("status", FinanceSupport.num(payload.get("status")) == 0 ? 0 : 1);
        upsertItem(saved);
        return saved;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean deleteItem(Long id) {
        Map<String, Object> item = support.payload("SELECT payload FROM finance_item WHERE id = ?", id);
        if (item == null) {
            throw new BizException(40401, "项目不存在");
        }
        support.exec("DELETE FROM finance_item WHERE id = ?", id);
        support.exec("DELETE FROM finance_bom WHERE item_id = ?", id);
        return true;
    }

    private void upsertItem(Map<String, Object> i) {
        Long id = FinanceSupport.longOf(i.get("id"));
        Integer exists = count("finance_item", id);
        if (exists != null && exists > 0) {
            support.exec("UPDATE finance_item SET name = ?, category_id = ?, price = ?, unit = ?, status = ?, payload = ? WHERE id = ?",
                    FinanceSupport.str(i.get("name")), FinanceSupport.longOf(i.get("categoryId")),
                    FinanceSupport.dbl(i.get("price")), FinanceSupport.str(i.get("unit")),
                    FinanceSupport.num(i.get("status")), support.json(i), id);
        } else {
            support.exec("INSERT INTO finance_item (id, name, category_id, price, unit, status, payload) VALUES (?,?,?,?,?,?,?)",
                    id, FinanceSupport.str(i.get("name")), FinanceSupport.longOf(i.get("categoryId")),
                    FinanceSupport.dbl(i.get("price")), FinanceSupport.str(i.get("unit")),
                    FinanceSupport.num(i.get("status")), support.json(i));
        }
    }

    /* ---------------- 耗材分类字典 ---------------- */

    public List<Map<String, Object>> consumableCategories() {
        List<Map<String, Object>> consumables = support.payloads("SELECT payload FROM finance_consumable");
        List<String> dict = new ArrayList<>();
        for (Map<String, Object> c : support.payloads("SELECT value FROM finance_consumable_category ORDER BY idx")) {
            String v = FinanceSupport.str(c.get("value"));
            if (!v.isEmpty()) {
                dict.add(v);
            }
        }
        for (Map<String, Object> c : consumables) {
            Object cats = c.get("categories");
            List<?> list = cats instanceof List<?> l ? l : List.of(FinanceSupport.str(c.get("category")));
            for (Object o : list) {
                String x = String.valueOf(o);
                if (!x.isEmpty() && !dict.contains(x)) {
                    dict.add(x);
                }
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (String name : dict) {
            long n = 0;
            for (Map<String, Object> c : consumables) {
                Object cats = c.get("categories");
                List<?> list = cats instanceof List<?> l ? l : List.of(FinanceSupport.str(c.get("category")));
                if (list.contains(name)) {
                    n++;
                }
            }
            Map<String, Object> o = new LinkedHashMap<>();
            o.put("name", name);
            o.put("count", n);
            out.add(o);
        }
        out.sort((a, b) -> (int) (FinanceSupport.num(b.get("count")) - FinanceSupport.num(a.get("count"))));
        return out;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> saveConsumableCategory(Map<String, Object> payload) {
        String name = FinanceSupport.str(payload.get("name")).trim();
        String oldName = FinanceSupport.str(payload.get("oldName")).trim();
        if (name.isEmpty() || name.length() > 16) {
            throw new BizException(40001, "分类名需为 1–16 个字符");
        }
        List<String> dict = dictValues();
        if (dict.contains(name) && !name.equals(oldName)) {
            throw new BizException(40901, "同名分类已存在");
        }
        if (!oldName.isEmpty()) {
            for (Map<String, Object> c : support.payloads("SELECT payload FROM finance_consumable")) {
                Object cats = c.get("categories");
                List<String> list = new ArrayList<>();
                if (cats instanceof List<?> l) {
                    for (Object o : l) {
                        list.add(String.valueOf(o));
                    }
                } else {
                    list.add(FinanceSupport.str(c.get("category")));
                }
                if (list.contains(oldName)) {
                    List<String> next = new ArrayList<>();
                    for (String x : list) {
                        next.add(x.equals(oldName) ? name : x);
                    }
                    c.put("categories", next);
                    c.put("category", String.join("、", next));
                    support.exec("UPDATE finance_consumable SET category = ?, payload = ? WHERE id = ?",
                            FinanceSupport.str(c.get("category")), support.json(c), FinanceSupport.longOf(c.get("id")));
                }
            }
        }
        if (!dict.contains(name)) {
            support.exec("INSERT INTO finance_consumable_category (idx, value, payload) SELECT COALESCE(MAX(idx),-1)+1, ?, ? FROM finance_consumable_category",
                    name, support.json(name));
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("name", name);
        data.put("oldName", oldName);
        return data;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean deleteConsumableCategory(String name) {
        String target = name == null ? "" : name.trim();
        if (target.isEmpty()) {
            throw new BizException(40001, "分类名不能为空");
        }
        List<Map<String, Object>> used = new ArrayList<>();
        for (Map<String, Object> c : support.payloads("SELECT payload FROM finance_consumable")) {
            Object cats = c.get("categories");
            List<?> list = cats instanceof List<?> l ? l : List.of(FinanceSupport.str(c.get("category")));
            if (list.contains(target)) {
                used.add(c);
            }
        }
        if (!used.isEmpty()) {
            throw new BizException(40903, "该分类已被 " + used.size() + " 项耗材使用，请先调整这些耗材的分类");
        }
        support.exec("DELETE FROM finance_consumable_category WHERE value = ?", target);
        return true;
    }

    private List<String> dictValues() {
        List<String> dict = new ArrayList<>();
        for (Map<String, Object> c : support.payloads("SELECT value FROM finance_consumable_category ORDER BY idx")) {
            String v = FinanceSupport.str(c.get("value"));
            if (!v.isEmpty()) {
                dict.add(v);
            }
        }
        return dict;
    }

    private Integer count(String table, Long id) {
        return support.queryInt("SELECT COUNT(*) FROM `" + table + "` WHERE id = ?", id);
    }
}
