package com.cosine.dental.biz.finance;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.cosine.dental.common.BizException;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 耗材库与诊疗项目耗材清单（BOM）。
 */
@Service
public class StockService {

    private final FinanceSupport support;

    public StockService(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.support = new FinanceSupport(jdbc, mapper);
    }

    /* ---------------- 耗材库 ---------------- */

    public Map<String, Object> consumables(String keyword, String category) {
        List<Map<String, Object>> all = support.payloads("SELECT payload FROM finance_consumable");
        Set<Long> used = new LinkedHashSet<>();
        for (Map<String, Object> b : support.payloads("SELECT payload FROM finance_bom")) {
            Object lines = b.get("lines");
            if (lines instanceof List<?> list) {
                for (Object o : list) {
                    if (o instanceof Map<?, ?> line) {
                        used.add(FinanceSupport.longOf(line.get("consumableId")));
                    }
                }
            }
        }
        String kw = keyword == null ? "" : keyword.trim();
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> c : all) {
            List<String> cats = catListOf(c);
            if (!kw.isEmpty() && !FinanceSupport.str(c.get("name")).contains(kw)
                    && !FinanceSupport.str(c.get("spec")).contains(kw)) {
                continue;
            }
            if (category != null && !category.isBlank() && !cats.contains(category)) {
                continue;
            }
            Map<String, Object> v = new LinkedHashMap<>(c);
            v.put("categories", cats);
            v.put("usedBy", used.contains(FinanceSupport.longOf(c.get("id"))));
            v.put("lowStock", FinanceSupport.dbl(c.get("stockQty")) <= 10);
            list.add(v);
        }
        list.sort((a, b) -> {
            int ia = dict().indexOf(catListOf(a).isEmpty() ? "" : catListOf(a).get(0));
            int ib = dict().indexOf(catListOf(b).isEmpty() ? "" : catListOf(b).get(0));
            int x = (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
            if (x != 0) {
                return x;
            }
            return Long.compare(FinanceSupport.longOf(a.get("id")), FinanceSupport.longOf(b.get("id")));
        });
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("list", list);
        data.put("categories", dict());
        data.put("total", all.size());
        return data;
    }

    private List<String> catListOf(Map<String, Object> c) {
        Object cats = c.get("categories");
        List<String> list = new ArrayList<>();
        if (cats instanceof List<?> l) {
            for (Object o : l) {
                list.add(String.valueOf(o));
            }
        } else {
            String single = FinanceSupport.str(c.get("category"));
            for (String x : single.split("[、,，]")) {
                if (!x.isBlank()) {
                    list.add(x.trim());
                }
            }
        }
        return list;
    }

    private List<String> dict() {
        List<String> dict = new ArrayList<>();
        for (Map<String, Object> c : support.payloads("SELECT value FROM finance_consumable_category ORDER BY idx")) {
            String v = FinanceSupport.str(c.get("value"));
            if (!v.isEmpty()) {
                dict.add(v);
            }
        }
        for (Map<String, Object> c : support.payloads("SELECT payload FROM finance_consumable")) {
            for (String x : catListOf(c)) {
                if (!dict.contains(x)) {
                    dict.add(x);
                }
            }
        }
        return dict;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> saveConsumable(Map<String, Object> payload) {
        Long id = FinanceSupport.longOf(payload.get("id"));
        String name = FinanceSupport.str(payload.get("name")).trim();
        String spec = FinanceSupport.str(payload.get("spec")).trim();
        String unit = FinanceSupport.str(payload.get("unit")).trim();

        List<String> catList = new ArrayList<>();
        if (payload.get("categories") instanceof List<?> list && !list.isEmpty()) {
            for (Object o : list) {
                catList.add(String.valueOf(o));
            }
        } else {
            for (String x : FinanceSupport.str(payload.get("category")).split("[、,，]")) {
                if (!x.isBlank()) {
                    catList.add(x.trim());
                }
            }
        }
        if (catList.size() > 5) {
            catList = catList.subList(0, 5);
        }
        if (catList.isEmpty()) {
            throw new BizException(40001, "请至少选择一个分类");
        }
        for (String x : catList) {
            if (x.length() > 16) {
                throw new BizException(40001, "分类名称不能超过 16 个字符");
            }
        }
        List<String> categories = new ArrayList<>(new LinkedHashSet<>(catList));
        String category = String.join("、", categories);

        double unitPrice = FinanceSupport.dbl(payload.get("unitPrice"));
        double stockQty = FinanceSupport.dbl(payload.get("stockQty"));
        int allowDecimal;
        if (payload.get("allowDecimal") == null) {
            allowDecimal = autoAllowDecimal(unit, category);
        } else {
            allowDecimal = FinanceSupport.truthy(payload.get("allowDecimal")) ? 1 : 0;
        }
        if (name.isEmpty() || name.length() > 40) {
            throw new BizException(40001, "耗材名称需为 1–40 个字符");
        }
        if (unit.isEmpty()) {
            throw new BizException(40001, "请填写单位");
        }
        if (unitPrice < 0 || unitPrice > 1000000) {
            throw new BizException(40001, "单价不合法");
        }
        if (stockQty < 0 || stockQty > 1000000) {
            throw new BizException(40001, "库存数量不合法");
        }
        for (Map<String, Object> c : support.payloads("SELECT payload FROM finance_consumable")) {
            if (name.equals(FinanceSupport.str(c.get("name"))) && !FinanceSupport.longOf(c.get("id")).equals(id)) {
                throw new BizException(40901, "同名耗材已存在");
            }
        }

        Map<String, Object> saved;
        if (id > 0) {
            saved = support.payload("SELECT payload FROM finance_consumable WHERE id = ?", id);
            if (saved == null) {
                throw new BizException(40401, "耗材不存在");
            }
        } else {
            saved = new LinkedHashMap<>();
            saved.put("id", support.nextId("finance_consumable"));
            saved.put("status", 1);
            saved.put("createdAt", OffsetDateTime.now().toString());
        }
        saved.put("name", name);
        saved.put("spec", spec);
        saved.put("unit", unit);
        saved.put("category", category);
        saved.put("categories", categories);
        saved.put("unitPrice", FinanceSupport.round2(unitPrice));
        saved.put("stockQty", FinanceSupport.round2(stockQty));
        saved.put("allowDecimal", allowDecimal);
        upsert(saved);

        /* 新分类并入字典 */
        List<String> dict = dict();
        for (String x : categories) {
            if (!dict.contains(x)) {
                support.exec("INSERT INTO finance_consumable_category (idx, value, payload) "
                        + "SELECT COALESCE(MAX(idx),-1)+1, ?, ? FROM finance_consumable_category", x, support.json(x));
            }
        }
        return saved;
    }

    private int autoAllowDecimal(String unit, String category) {
        if (List.of("颗", "个", "副", "只", "根", "张").contains(unit)) {
            return 0;
        }
        if ("套".equals(unit) && (category.contains("种植") || category.contains("正畸"))) {
            return 0;
        }
        return 1;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean deleteConsumable(Long id) {
        Map<String, Object> c = support.payload("SELECT payload FROM finance_consumable WHERE id = ?", id);
        if (c == null) {
            throw new BizException(40401, "耗材不存在");
        }
        int used = 0;
        for (Map<String, Object> b : support.payloads("SELECT payload FROM finance_bom")) {
            Object lines = b.get("lines");
            if (lines instanceof List<?> list) {
                for (Object o : list) {
                    if (o instanceof Map<?, ?> line
                            && FinanceSupport.longOf(line.get("consumableId")).equals(id)) {
                        used++;
                        break;
                    }
                }
            }
        }
        if (used > 0) {
            throw new BizException(40903, "该耗材已被 " + used + " 个诊疗项目引用，请先在耗材清单中移除");
        }
        support.exec("DELETE FROM finance_consumable WHERE id = ?", id);
        return true;
    }

    private void upsert(Map<String, Object> c) {
        Long id = FinanceSupport.longOf(c.get("id"));
        Integer exists = support.queryInt("SELECT COUNT(*) FROM finance_consumable WHERE id = ?", id);
        if (exists != null && exists > 0) {
            support.exec("UPDATE finance_consumable SET name = ?, category = ?, unit = ?, unit_price = ?, "
                            + "stock_qty = ?, allow_decimal = ?, payload = ? WHERE id = ?",
                    FinanceSupport.str(c.get("name")), FinanceSupport.str(c.get("category")),
                    FinanceSupport.str(c.get("unit")), FinanceSupport.dbl(c.get("unitPrice")),
                    FinanceSupport.dbl(c.get("stockQty")), FinanceSupport.num(c.get("allowDecimal")),
                    support.json(c), id);
        } else {
            support.exec("INSERT INTO finance_consumable (id, name, category, unit, unit_price, stock_qty, allow_decimal, payload) "
                            + "VALUES (?,?,?,?,?,?,?,?)",
                    id, FinanceSupport.str(c.get("name")), FinanceSupport.str(c.get("category")),
                    FinanceSupport.str(c.get("unit")), FinanceSupport.dbl(c.get("unitPrice")),
                    FinanceSupport.dbl(c.get("stockQty")), FinanceSupport.num(c.get("allowDecimal")), support.json(c));
        }
    }

    /* ---------------- BOM（耗材清单） ---------------- */

    public List<Map<String, Object>> boms() {
        Map<Long, Map<String, Object>> consById = new LinkedHashMap<>();
        for (Map<String, Object> c : support.payloads("SELECT payload FROM finance_consumable")) {
            consById.put(FinanceSupport.longOf(c.get("id")), c);
        }
        Map<Long, Map<String, Object>> bomByItem = new LinkedHashMap<>();
        for (Map<String, Object> b : support.payloads("SELECT payload FROM finance_bom")) {
            bomByItem.put(FinanceSupport.longOf(b.get("itemId")), b);
        }
        Map<Long, Map<String, Object>> catById = new LinkedHashMap<>();
        for (Map<String, Object> c : support.payloads("SELECT payload FROM finance_category")) {
            catById.put(FinanceSupport.longOf(c.get("id")), c);
        }

        List<Map<String, Object>> rows = new ArrayList<>();
        for (Map<String, Object> item : support.payloads("SELECT payload FROM finance_item ORDER BY category_id, id")) {
            Long itemId = FinanceSupport.longOf(item.get("id"));
            Map<String, Object> bom = bomByItem.get(itemId);
            List<Map<String, Object>> lines = new ArrayList<>();
            if (bom != null && bom.get("lines") instanceof List<?> list) {
                for (Object o : list) {
                    if (!(o instanceof Map<?, ?> raw)) {
                        continue;
                    }
                    Map<String, Object> line = new LinkedHashMap<>();
                    Long cid = FinanceSupport.longOf(raw.get("consumableId"));
                    Map<String, Object> c = consById.get(cid);
                    double price = c == null ? 0 : FinanceSupport.dbl(c.get("unitPrice"));
                    double qty = FinanceSupport.dbl(raw.get("qty"));
                    line.put("consumableId", cid);
                    line.put("name", c == null ? "已删除耗材" : FinanceSupport.str(c.get("name")));
                    line.put("spec", c == null ? "" : FinanceSupport.str(c.get("spec")));
                    line.put("unit", c == null ? "" : FinanceSupport.str(c.get("unit")));
                    line.put("unitPrice", price);
                    line.put("stockQty", c == null ? 0 : FinanceSupport.dbl(c.get("stockQty")));
                    line.put("allowDecimal", c == null ? 1 : FinanceSupport.num(c.get("allowDecimal")));
                    line.put("qty", qty);
                    line.put("cost", FinanceSupport.round2(price * qty));
                    lines.add(line);
                }
            }
            double cost = FinanceSupport.round2(lines.stream().mapToDouble(l -> FinanceSupport.dbl(l.get("cost"))).sum());
            double price = FinanceSupport.dbl(item.get("price"));
            double profit = FinanceSupport.round2(price - cost);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("itemId", itemId);
            row.put("itemName", item.get("name"));
            row.put("categoryId", item.get("categoryId"));
            Map<String, Object> cat = catById.get(FinanceSupport.longOf(item.get("categoryId")));
            row.put("categoryName", cat == null ? "" : FinanceSupport.str(cat.get("name")));
            row.put("price", price);
            row.put("cost", cost);
            row.put("profit", profit);
            row.put("profitRate", price > 0 ? Math.round(profit / price * 1000.0) / 10.0 : null);
            row.put("margin", price > 0 ? Math.round((price - cost) / price * 1000.0) / 10.0 : null);
            row.put("lines", lines);
            rows.add(row);
        }
        return rows;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> saveBom(Long itemId, List<Map<String, Object>> lines) {
        Map<String, Object> item = support.payload("SELECT payload FROM finance_item WHERE id = ?", itemId);
        if (item == null) {
            throw new BizException(40401, "诊疗项目不存在");
        }
        Map<Long, Map<String, Object>> consById = new LinkedHashMap<>();
        for (Map<String, Object> c : support.payloads("SELECT payload FROM finance_consumable")) {
            consById.put(FinanceSupport.longOf(c.get("id")), c);
        }
        Set<Long> seen = new LinkedHashSet<>();
        List<Map<String, Object>> clean = new ArrayList<>();
        for (Map<String, Object> line : lines == null ? List.<Map<String, Object>>of() : lines) {
            Long cid = FinanceSupport.longOf(line.get("consumableId"));
            double qty = FinanceSupport.dbl(line.get("qty"));
            Map<String, Object> c = consById.get(cid);
            if (c == null) {
                throw new BizException(40401, "耗材不存在");
            }
            if (qty <= 0 || qty > 1000) {
                throw new BizException(40001, "耗材数量需大于 0");
            }
            if (FinanceSupport.dbl(c.get("stockQty")) < qty) {
                throw new BizException(40905, "「" + FinanceSupport.str(c.get("name")) + "」用量 " + qty
                        + FinanceSupport.str(c.get("unit")) + " 超过库存 " + FinanceSupport.str(c.get("stockQty"))
                        + FinanceSupport.str(c.get("unit")));
            }
            if (FinanceSupport.num(c.get("allowDecimal")) == 0 && Math.abs(qty - Math.round(qty)) > 1e-9) {
                throw new BizException(40001, "「" + FinanceSupport.str(c.get("name")) + "」按"
                        + FinanceSupport.str(c.get("unit")) + "整数领用");
            }
            if (seen.contains(cid)) {
                throw new BizException(40001, "同一耗材不能重复添加");
            }
            seen.add(cid);
            Map<String, Object> l = new LinkedHashMap<>();
            l.put("consumableId", cid);
            l.put("qty", FinanceSupport.round2(qty));
            clean.add(l);
        }
        support.exec("DELETE FROM finance_bom WHERE item_id = ?", itemId);
        if (!clean.isEmpty()) {
            Map<String, Object> bom = new LinkedHashMap<>();
            bom.put("id", support.nextId("finance_bom"));
            bom.put("itemId", itemId);
            bom.put("lines", clean);
            support.exec("INSERT INTO finance_bom (id, item_id, payload) VALUES (?,?,?)",
                    FinanceSupport.longOf(bom.get("id")), itemId, support.json(bom));
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("itemId", itemId);
        data.put("count", clean.size());
        return data;
    }
}
