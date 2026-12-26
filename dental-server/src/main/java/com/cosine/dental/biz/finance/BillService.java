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
 * 账房流水、月结锁账、汇总趋势与固定支出。
 */
@Service
public class BillService {

    private static final Map<String, String> PAYMENT_LABEL = Map.of(
            "WECHAT", "微信支付", "ALIPAY", "支付宝", "CASH", "现金",
            "BANK", "银行卡", "TRANSFER", "对公转账", "OTHER", "其他");

    private final FinanceSupport support;

    public BillService(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.support = new FinanceSupport(jdbc, mapper);
    }

    /* ---------------- 流水列表 ---------------- */

    public Map<String, Object> bills(String month, String type, long categoryId, String paymentMethod,
                                     String keyword, int page, int size) {
        List<Map<String, Object>> all = support.payloads(
                "SELECT payload FROM finance_bill ORDER BY occurred_on DESC, id DESC");
        Map<Long, Map<String, Object>> catById = catMap();
        Map<Long, String> patientNames = patientNames();
        Map<Long, String> doctorNames = doctorNames();

        String kw = keyword == null ? "" : keyword.trim();
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> b : all) {
            if (month != null && !month.isBlank() && !FinanceSupport.str(b.get("occurredOn")).startsWith(month)) {
                continue;
            }
            if (type != null && !type.isBlank() && !type.equals(FinanceSupport.str(b.get("type")))) {
                continue;
            }
            if (categoryId > 0 && categoryId != FinanceSupport.longOf(b.get("categoryId"))) {
                continue;
            }
            if (paymentMethod != null && !paymentMethod.isBlank()
                    && !paymentMethod.equals(FinanceSupport.str(b.get("paymentMethod")))) {
                continue;
            }
            if (!kw.isEmpty()) {
                Map<String, Object> v = view(b, catById, patientNames, doctorNames);
                String hay = FinanceSupport.str(v.get("description")) + FinanceSupport.str(v.get("counterparty"))
                        + FinanceSupport.str(v.get("billNo")) + FinanceSupport.str(v.get("patientName"))
                        + FinanceSupport.str(v.get("doctorName"));
                if (!hay.contains(kw)) {
                    continue;
                }
            }
            list.add(b);
        }
        Map<String, Object> sums = sum(list);
        Map<String, Object> data = FinanceSupport.page(list, page, size);
        List<Map<String, Object>> views = new ArrayList<>();
        for (Map<String, Object> b : (List<Map<String, Object>>) data.get("list")) {
            views.add(view(b, catById, patientNames, doctorNames));
        }
        data.put("list", views);
        data.put("sum", sums);
        return data;
    }

    private Map<String, Object> view(Map<String, Object> b, Map<Long, Map<String, Object>> catById,
                                     Map<Long, String> patientNames, Map<Long, String> doctorNames) {
        Map<String, Object> v = new LinkedHashMap<>(b);
        Map<String, Object> cat = catById.get(FinanceSupport.longOf(b.get("categoryId")));
        v.put("categoryName", cat == null ? "未分类" : FinanceSupport.str(cat.get("name")));
        v.put("categoryColor", cat == null ? "#9AA8B8" : FinanceSupport.str(cat.get("color")));
        v.put("categoryFixed", cat == null ? 0 : FinanceSupport.num(cat.get("isFixed")));
        Long patientId = FinanceSupport.longOf(b.get("patientId"));
        v.put("patientName", patientId > 0 ? patientNames.getOrDefault(patientId, "") : "");
        Long doctorId = FinanceSupport.longOf(b.get("doctorId"));
        v.put("doctorName", doctorId > 0 ? doctorNames.getOrDefault(doctorId, "") : "");
        String pay = FinanceSupport.str(b.get("paymentMethod"));
        v.put("paymentLabel", PAYMENT_LABEL.getOrDefault(pay, pay));
        v.put("itemName", FinanceSupport.str(b.get("itemName")));
        List<String> parts = new ArrayList<>();
        if (b.get("consumableLines") instanceof List<?> lines) {
            for (Object o : lines) {
                if (o instanceof Map<?, ?> line) {
                    parts.add(FinanceSupport.str(line.get("name")) + "×" + line.get("qty"));
                }
            }
        }
        v.put("consumableSummary", String.join("、", parts));
        return v;
    }

    private Map<Long, Map<String, Object>> catMap() {
        Map<Long, Map<String, Object>> map = new LinkedHashMap<>();
        for (Map<String, Object> c : support.payloads("SELECT payload FROM finance_category")) {
            map.put(FinanceSupport.longOf(c.get("id")), c);
        }
        return map;
    }

    private Map<Long, String> patientNames() {
        Map<Long, String> names = new LinkedHashMap<>();
        for (Map<String, Object> p : support.payloads("SELECT payload FROM patient")) {
            Map<String, Object> u = support.payload("SELECT payload FROM sys_user WHERE id = ?",
                    FinanceSupport.longOf(p.get("userId")));
            names.put(FinanceSupport.longOf(p.get("id")), u == null ? "" : FinanceSupport.str(u.get("realName")));
        }
        return names;
    }

    private Map<Long, String> doctorNames() {
        Map<Long, String> names = new LinkedHashMap<>();
        for (Map<String, Object> d : support.payloads("SELECT payload FROM doctor")) {
            Map<String, Object> u = support.payload("SELECT payload FROM sys_user WHERE id = ?",
                    FinanceSupport.longOf(d.get("userId")));
            names.put(FinanceSupport.longOf(d.get("id")), u == null ? "" : FinanceSupport.str(u.get("realName")));
        }
        return names;
    }

    private Map<String, Object> sum(List<Map<String, Object>> list) {
        double income = 0;
        double expense = 0;
        for (Map<String, Object> b : list) {
            if (!"NORMAL".equals(FinanceSupport.str(b.get("status")))) {
                continue;
            }
            if ("INCOME".equals(FinanceSupport.str(b.get("type")))) {
                income += FinanceSupport.dbl(b.get("amount"));
            } else {
                expense += FinanceSupport.dbl(b.get("amount"));
            }
        }
        Map<String, Object> s = new LinkedHashMap<>();
        s.put("income", FinanceSupport.round2(income));
        s.put("expense", FinanceSupport.round2(expense));
        s.put("net", FinanceSupport.round2(income - expense));
        return s;
    }

    /* ---------------- 记一笔（含耗材自动核算） ---------------- */

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> create(Long adminUserId, Map<String, Object> payload) {
        String type = "EXPENSE".equals(FinanceSupport.str(payload.get("type"))) ? "EXPENSE" : "INCOME";
        String date = FinanceSupport.str(payload.get("occurredOn")).isBlank()
                ? LocalDate.now().toString() : FinanceSupport.str(payload.get("occurredOn"));
        String today = LocalDate.now().toString();

        if (monthLocked(date.substring(0, 7)) != null) {
            throw new BizException(40903, date.substring(0, 7) + " 已月结，无法记账");
        }

        List<Map<String, Object>> consumables = support.payloads("SELECT payload FROM finance_consumable");
        Map<Long, Map<String, Object>> consById = new LinkedHashMap<>();
        for (Map<String, Object> c : consumables) {
            consById.put(FinanceSupport.longOf(c.get("id")), c);
        }

        List<Map<String, Object>> bomLines = new ArrayList<>();
        Map<String, Object> bomItem = null;
        double bomTotal = 0;
        if (payload.get("consumableLines") instanceof List<?> raw && !raw.isEmpty()) {
            type = "EXPENSE";
            bomItem = support.payload("SELECT payload FROM finance_item WHERE id = ?",
                    FinanceSupport.longOf(payload.get("itemId")));
            if (bomItem == null) {
                throw new BizException(40001, "请选择诊疗项目");
            }
            List<Long> seen = new ArrayList<>();
            for (Object o : raw) {
                if (!(o instanceof Map<?, ?> lineRaw)) {
                    continue;
                }
                Long cid = FinanceSupport.longOf(lineRaw.get("consumableId"));
                double qty = FinanceSupport.dbl(lineRaw.get("qty"));
                Map<String, Object> c = consById.get(cid);
                if (c == null) {
                    throw new BizException(40401, "耗材不存在");
                }
                if (seen.contains(cid)) {
                    throw new BizException(40001, "同一耗材不能重复添加");
                }
                if (qty <= 0 || qty > 1000) {
                    throw new BizException(40001, "耗材数量不合法");
                }
                if (FinanceSupport.num(c.get("allowDecimal")) == 0 && Math.abs(qty - Math.round(qty)) > 1e-9) {
                    throw new BizException(40001, "「" + FinanceSupport.str(c.get("name")) + "」按"
                            + FinanceSupport.str(c.get("unit")) + "整数领用");
                }
                if (FinanceSupport.dbl(c.get("stockQty")) < qty) {
                    throw new BizException(40905, "「" + FinanceSupport.str(c.get("name")) + "」用量 " + qty
                            + FinanceSupport.str(c.get("unit")) + " 超过库存 "
                            + FinanceSupport.str(c.get("stockQty")) + FinanceSupport.str(c.get("unit")));
                }
                seen.add(cid);
                Map<String, Object> line = new LinkedHashMap<>();
                line.put("consumableId", cid);
                line.put("name", FinanceSupport.str(c.get("name")));
                line.put("spec", FinanceSupport.str(c.get("spec")));
                line.put("unit", FinanceSupport.str(c.get("unit")));
                line.put("unitPrice", FinanceSupport.dbl(c.get("unitPrice")));
                line.put("qty", FinanceSupport.round2(qty));
                line.put("cost", FinanceSupport.round2(FinanceSupport.dbl(c.get("unitPrice")) * qty));
                bomLines.add(line);
                bomTotal += FinanceSupport.dbl(c.get("unitPrice")) * qty;
            }
            bomTotal = FinanceSupport.round2(bomTotal);
        }

        double amount = bomLines.isEmpty() ? FinanceSupport.dbl(payload.get("amount")) : bomTotal;
        if (amount <= 0) {
            throw new BizException(40001, "金额必须大于 0");
        }
        if (amount > 1000000) {
            throw new BizException(40001, "单笔金额不能超过 1,000,000 元");
        }
        if (!date.matches("^\\d{4}-\\d{2}-\\d{2}$")) {
            throw new BizException(40001, "日期格式不正确");
        }
        if (date.compareTo(today) > 0) {
            throw new BizException(40001, "不能记录未来日期的账");
        }
        if (date.compareTo(LocalDate.now().minusDays(730).toString()) < 0) {
            throw new BizException(40001, "只能记录近 24 个月的流水");
        }
        long categoryId = FinanceSupport.longOf(payload.get("categoryId"));
        if (categoryId == 0) {
            categoryId = bomLines.isEmpty() ? 0 : 15;
        }
        final long catId = categoryId;
        Map<String, Object> cat = support.payload(
                "SELECT payload FROM finance_category WHERE id = ? AND type = ?", catId, type);
        if (cat == null) {
            throw new BizException(40001, "请选择有效的收支分类");
        }
        String paymentMethod = FinanceSupport.str(payload.get("paymentMethod")).isBlank()
                ? "WECHAT" : FinanceSupport.str(payload.get("paymentMethod"));
        if (!PAYMENT_LABEL.containsKey(paymentMethod)) {
            throw new BizException(40001, "支付方式不正确");
        }
        Long patientId = null;
        Long doctorId = null;
        if ("INCOME".equals(type)) {
            if (FinanceSupport.longOf(payload.get("patientId")) > 0) {
                patientId = FinanceSupport.longOf(payload.get("patientId"));
                if (support.queryInt("SELECT COUNT(*) FROM patient WHERE id = ?", patientId) == 0) {
                    throw new BizException(40401, "患者不存在");
                }
            }
            if (FinanceSupport.longOf(payload.get("doctorId")) > 0) {
                doctorId = FinanceSupport.longOf(payload.get("doctorId"));
                if (support.queryInt("SELECT COUNT(*) FROM doctor WHERE id = ?", doctorId) == 0) {
                    throw new BizException(40401, "医生不存在");
                }
            }
        }

        Map<String, Object> created = new LinkedHashMap<>();
        created.put("id", support.nextId("finance_bill"));
        created.put("billNo", nextBillNo(date));
        created.put("type", type);
        created.put("categoryId", catId);
        created.put("itemId", bomItem == null ? null : FinanceSupport.longOf(bomItem.get("id")));
        created.put("itemName", bomItem == null ? "" : FinanceSupport.str(bomItem.get("name")));
        created.put("consumableLines", bomLines);
        created.put("amount", FinanceSupport.round2(amount));
        created.put("occurredOn", date);
        created.put("paymentMethod", paymentMethod);
        created.put("patientId", patientId);
        created.put("doctorId", doctorId);
        created.put("description", FinanceSupport.str(payload.get("description")).isBlank()
                ? (bomItem == null ? "" : FinanceSupport.str(bomItem.get("name")) + " · 耗材成本")
                : FinanceSupport.str(payload.get("description")));
        created.put("counterparty", "EXPENSE".equals(type)
                ? FinanceSupport.str(payload.get("counterparty")) : "");
        created.put("invoiceNo", FinanceSupport.str(payload.get("invoiceNo")));
        created.put("source", "MANUAL");
        created.put("status", "NORMAL");
        created.put("voidReason", "");
        created.put("createdBy", adminUserId);
        created.put("createdAt", OffsetDateTime.now().toString());
        upsertBill(created);

        /* 扣库存 */
        for (Map<String, Object> line : bomLines) {
            Map<String, Object> c = consById.get(FinanceSupport.longOf(line.get("consumableId")));
            if (c != null) {
                c.put("stockQty", FinanceSupport.round2(
                        Math.max(0, FinanceSupport.dbl(c.get("stockQty")) - FinanceSupport.dbl(line.get("qty")))));
                support.exec("UPDATE finance_consumable SET stock_qty = ?, payload = ? WHERE id = ?",
                        FinanceSupport.dbl(c.get("stockQty")), support.json(c),
                        FinanceSupport.longOf(c.get("id")));
            }
        }
        return created;
    }

    private String nextBillNo(String date) {
        String dayKey = date.replace("-", "");
        long sameDay = support.queryInt("SELECT COUNT(*) FROM finance_bill WHERE occurred_on = ?", date);
        String no = "FB" + dayKey + String.format("%03d", sameDay + 1);
        while (support.queryInt("SELECT COUNT(*) FROM finance_bill WHERE bill_no = ?", no) > 0) {
            int n = Integer.parseInt(no.substring(no.length() - 3)) + 1;
            no = "FB" + dayKey + String.format("%03d", n);
        }
        return no;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean voidBill(Long adminUserId, Long id, String reason) {
        String r = reason == null ? "" : reason.trim();
        if (r.isEmpty()) {
            throw new BizException(40001, "请填写作废原因");
        }
        Map<String, Object> b = support.payload("SELECT payload FROM finance_bill WHERE id = ?", id);
        if (b == null) {
            throw new BizException(40401, "流水不存在");
        }
        if (!"NORMAL".equals(FinanceSupport.str(b.get("status")))) {
            throw new BizException(40903, "该流水已作废");
        }
        String month = FinanceSupport.str(b.get("occurredOn")).substring(0, 7);
        if (monthLocked(month) != null) {
            throw new BizException(40903, month + " 已月结，无法作废");
        }
        b.put("status", "VOID");
        b.put("voidReason", r.substring(0, Math.min(100, r.length())));
        b.put("voidedBy", adminUserId);
        b.put("voidedAt", OffsetDateTime.now().toString());
        upsertBill(b);

        /* 作废退库存 */
        if (b.get("consumableLines") instanceof List<?> lines) {
            for (Object o : lines) {
                if (!(o instanceof Map<?, ?> line)) {
                    continue;
                }
                Map<String, Object> c = support.payload("SELECT payload FROM finance_consumable WHERE id = ?",
                        FinanceSupport.longOf(line.get("consumableId")));
                if (c != null) {
                    c.put("stockQty", FinanceSupport.round2(
                            FinanceSupport.dbl(c.get("stockQty")) + FinanceSupport.dbl(line.get("qty"))));
                    support.exec("UPDATE finance_consumable SET stock_qty = ?, payload = ? WHERE id = ?",
                            FinanceSupport.dbl(c.get("stockQty")), support.json(c),
                            FinanceSupport.longOf(c.get("id")));
                }
            }
        }
        return true;
    }

    private void upsertBill(Map<String, Object> b) {
        Long id = FinanceSupport.longOf(b.get("id"));
        Integer exists = support.queryInt("SELECT COUNT(*) FROM finance_bill WHERE id = ?", id);
        String sql;
        if (exists != null && exists > 0) {
            sql = "UPDATE finance_bill SET bill_no = ?, type = ?, category_id = ?, amount = ?, occurred_on = ?, "
                    + "payment_method = ?, status = ?, payload = ? WHERE id = ?";
            support.exec(sql, FinanceSupport.str(b.get("billNo")), FinanceSupport.str(b.get("type")),
                    FinanceSupport.longOf(b.get("categoryId")), FinanceSupport.dbl(b.get("amount")),
                    FinanceSupport.str(b.get("occurredOn")), FinanceSupport.str(b.get("paymentMethod")),
                    FinanceSupport.str(b.get("status")), support.json(b), id);
        } else {
            sql = "INSERT INTO finance_bill (id, bill_no, type, category_id, amount, occurred_on, payment_method, status, payload) "
                    + "VALUES (?,?,?,?,?,?,?,?,?)";
            support.exec(sql, id, FinanceSupport.str(b.get("billNo")), FinanceSupport.str(b.get("type")),
                    FinanceSupport.longOf(b.get("categoryId")), FinanceSupport.dbl(b.get("amount")),
                    FinanceSupport.str(b.get("occurredOn")), FinanceSupport.str(b.get("paymentMethod")),
                    FinanceSupport.str(b.get("status")), support.json(b));
        }
    }

    /* ---------------- 月结锁账 ---------------- */

    public List<Map<String, Object>> locks() {
        List<Map<String, Object>> list = support.payloads(
                "SELECT payload FROM finance_lock ORDER BY month DESC");
        return list;
    }

    private Map<String, Object> monthLocked(String month) {
        return support.payload("SELECT payload FROM finance_lock WHERE month = ?", month);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> lockMonth(Long adminUserId, String month) {
        Map<String, Object> admin = support.payload("SELECT payload FROM sys_user WHERE id = ?", adminUserId);
        String adminName = admin == null ? "" : FinanceSupport.str(admin.get("realName"));
        String m = month == null ? "" : month.trim();
        if (!m.matches("^\\d{4}-\\d{2}$")) {
            throw new BizException(40001, "月份不正确");
        }
        if (m.compareTo(LocalDate.now().toString().substring(0, 7)) > 0) {
            throw new BizException(40001, "不能对未到来的月份月结");
        }
        if (monthLocked(m) != null) {
            throw new BizException(40903, "该月份已月结");
        }
        List<Map<String, Object>> list = support.payloads(
                "SELECT payload FROM finance_bill WHERE occurred_on LIKE ?", m + "%");
        Map<String, Object> sums = sum(list);
        Map<String, Object> rec = new LinkedHashMap<>();
        rec.put("month", m);
        rec.put("lockedAt", OffsetDateTime.now().toString());
        rec.put("lockedBy", adminUserId);
        rec.put("lockedByName", adminName);
        rec.put("bills", list.size());
        rec.put("income", sums.get("income"));
        rec.put("expense", sums.get("expense"));
        rec.put("net", sums.get("net"));
        support.exec("INSERT INTO finance_lock (month, locked_at, locked_by, locked_by_name, bills, income, expense, net, payload) "
                        + "VALUES (?,?,?,?,?,?,?,?,?)",
                m, FinanceSupport.str(rec.get("lockedAt")), adminUserId, adminName, list.size(),
                FinanceSupport.dbl(sums.get("income")), FinanceSupport.dbl(sums.get("expense")),
                FinanceSupport.dbl(sums.get("net")), support.json(rec));
        return rec;
    }

    @Transactional(rollbackFor = Exception.class)
    public boolean unlockMonth(Long adminUserId, String month, String reason) {
        Map<String, Object> admin = support.payload("SELECT payload FROM sys_user WHERE id = ?", adminUserId);
        String adminUsername = admin == null ? "" : FinanceSupport.str(admin.get("username"));
        String adminRole = admin == null ? "ADMIN" : FinanceSupport.str(admin.get("role"));
        String m = month == null ? "" : month.trim();
        String r = reason == null ? "" : reason.trim();
        if (r.isEmpty()) {
            throw new BizException(40001, "反结账需填写原因");
        }
        if (monthLocked(m) == null) {
            throw new BizException(40903, "该月份未月结");
        }
        support.exec("DELETE FROM finance_lock WHERE month = ?", m);
        Map<String, Object> log = new LinkedHashMap<>();
        log.put("id", support.nextId("op_log"));
        log.put("userId", adminUserId);
        log.put("username", adminUsername);
        log.put("role", adminRole);
        log.put("module", "经营账房");
        log.put("action", "UNLOCK_MONTH");
        log.put("target", m);
        log.put("detail", r);
        log.put("ip", "127.0.0.1");
        log.put("createdAt", OffsetDateTime.now().toString());
        support.exec("INSERT INTO op_log (id, user_id, username, role, module, action, target, detail, created_at, payload) "
                        + "VALUES (?,?,?,?,?,?,?,?,?,?)",
                FinanceSupport.longOf(log.get("id")), adminUserId, adminUsername, adminRole,
                "经营账房", "UNLOCK_MONTH", m, r, FinanceSupport.str(log.get("createdAt")), support.json(log));
        return true;
    }

    /* ---------------- 汇总 / 趋势 / 固定支出 ---------------- */

    public Map<String, Object> summary(String month) {
        String m = month == null || month.isBlank() ? LocalDate.now().toString().substring(0, 7) : month;
        List<Map<String, Object>> list = support.payloads(
                "SELECT payload FROM finance_bill WHERE occurred_on LIKE ?", m + "%");
        Map<String, Object> sums = sum(list);
        Map<Long, Map<String, Object>> catById = catMap();

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("month", m);
        data.put("income", sums.get("income"));
        data.put("expense", sums.get("expense"));
        data.put("net", sums.get("net"));
        data.put("margin", FinanceSupport.dbl(sums.get("income")) > 0
                ? Math.round(FinanceSupport.dbl(sums.get("net")) / FinanceSupport.dbl(sums.get("income")) * 1000.0) / 10.0
                : null);
        Map<String, Object> counts = new LinkedHashMap<>();
        counts.put("total", list.size());
        counts.put("income", list.stream().filter(b -> "INCOME".equals(FinanceSupport.str(b.get("type")))).count());
        counts.put("expense", list.stream().filter(b -> "EXPENSE".equals(FinanceSupport.str(b.get("type")))).count());
        counts.put("void", list.stream().filter(b -> "VOID".equals(FinanceSupport.str(b.get("status")))).count());
        data.put("counts", counts);
        data.put("incomeByCat", byCat(list, "INCOME", catById));
        data.put("expenseByCat", byCat(list, "EXPENSE", catById));
        return data;
    }

    private List<Map<String, Object>> byCat(List<Map<String, Object>> bills, String type,
                                            Map<Long, Map<String, Object>> catById) {
        Map<Long, Map<String, Object>> map = new LinkedHashMap<>();
        for (Map<String, Object> b : bills) {
            if (!type.equals(FinanceSupport.str(b.get("type"))) || !"NORMAL".equals(FinanceSupport.str(b.get("status")))) {
                continue;
            }
            Long cid = FinanceSupport.longOf(b.get("categoryId"));
            Map<String, Object> cat = catById.get(cid);
            Map<String, Object> e = map.computeIfAbsent(cid, k -> {
                Map<String, Object> n = new LinkedHashMap<>();
                n.put("id", k);
                n.put("name", cat == null ? "未分类" : FinanceSupport.str(cat.get("name")));
                n.put("color", cat == null ? "#9AA8B8" : FinanceSupport.str(cat.get("color")));
                n.put("amount", 0.0);
                n.put("count", 0);
                return n;
            });
            e.put("amount", FinanceSupport.round2(FinanceSupport.dbl(e.get("amount")) + FinanceSupport.dbl(b.get("amount"))));
            e.put("count", FinanceSupport.num(e.get("count")) + 1);
        }
        List<Map<String, Object>> out = new ArrayList<>(map.values());
        out.sort((a, b) -> Double.compare(FinanceSupport.dbl(b.get("amount")), FinanceSupport.dbl(a.get("amount"))));
        return out;
    }

    public List<Map<String, Object>> trend(int months) {
        int n = Math.min(24, Math.max(1, months));
        String cur = LocalDate.now().toString().substring(0, 7);
        List<Map<String, Object>> out = new ArrayList<>();
        for (int i = n - 1; i >= 0; i--) {
            String m = monthAdd(cur, -i);
            List<Map<String, Object>> list = support.payloads(
                    "SELECT payload FROM finance_bill WHERE occurred_on LIKE ?", m + "%");
            Map<String, Object> s = sum(list);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("month", m);
            row.put("label", Integer.parseInt(m.substring(5)) + "月");
            row.put("income", s.get("income"));
            row.put("expense", s.get("expense"));
            row.put("net", s.get("net"));
            out.add(row);
        }
        return out;
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> generateRecurring(Long adminUserId, String month) {
        String m = month == null || month.isBlank() ? LocalDate.now().toString().substring(0, 7) : month;
        String today = LocalDate.now().toString();
        if (m.compareTo(today.substring(0, 7)) > 0) {
            throw new BizException(40001, "不能为未来月份生成固定支出");
        }
        List<Map<String, Object>> templates = support.payloads(
                "SELECT payload FROM finance_recurring WHERE enabled = 1");
        List<Map<String, Object>> created = new ArrayList<>();
        int daysInMonth = LocalDate.of(Integer.parseInt(m.substring(0, 4)), Integer.parseInt(m.substring(5)), 1)
                .lengthOfMonth();
        for (Map<String, Object> tpl : templates) {
            if (m.equals(FinanceSupport.str(tpl.get("lastGeneratedMonth")))) {
                continue;
            }
            Integer dup = support.queryInt(
                    "SELECT COUNT(*) FROM finance_bill WHERE occurred_on LIKE ? AND category_id = ? "
                            + "AND JSON_UNQUOTE(JSON_EXTRACT(payload,'$.counterparty')) = ? AND status = 'NORMAL'",
                    m + "%", FinanceSupport.longOf(tpl.get("categoryId")),
                    FinanceSupport.str(tpl.get("counterparty")));
            if (dup != null && dup > 0) {
                tpl.put("lastGeneratedMonth", m);
                upsertRecurring(tpl);
                continue;
            }
            int day = Math.min(FinanceSupport.num(tpl.get("dayOfMonth")), daysInMonth);
            if (m.equals(today.substring(0, 7))) {
                day = Math.min(day, Integer.parseInt(today.substring(8)));
            }
            String date = m + "-" + String.format("%02d", day);
            Map<String, Object> bill = new LinkedHashMap<>();
            bill.put("id", support.nextId("finance_bill"));
            bill.put("billNo", nextBillNo(date));
            bill.put("type", "EXPENSE");
            bill.put("categoryId", FinanceSupport.longOf(tpl.get("categoryId")));
            bill.put("itemId", null);
            bill.put("itemName", "");
            bill.put("consumableLines", List.of());
            bill.put("amount", FinanceSupport.dbl(tpl.get("amount")));
            bill.put("occurredOn", date);
            bill.put("paymentMethod", "TRANSFER");
            bill.put("patientId", null);
            bill.put("doctorId", null);
            bill.put("description", "固定支出");
            bill.put("counterparty", FinanceSupport.str(tpl.get("counterparty")));
            bill.put("invoiceNo", "");
            bill.put("source", "MANUAL");
            bill.put("status", "NORMAL");
            bill.put("voidReason", "");
            bill.put("createdBy", adminUserId);
            bill.put("createdAt", OffsetDateTime.now().toString());
            upsertBill(bill);
            created.add(bill);
            tpl.put("lastGeneratedMonth", m);
            upsertRecurring(tpl);
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("month", m);
        data.put("count", created.size());
        List<String> nos = new ArrayList<>();
        for (Map<String, Object> b : created) {
            nos.add(FinanceSupport.str(b.get("billNo")));
        }
        data.put("bills", nos);
        return data;
    }

    private void upsertRecurring(Map<String, Object> r) {
        support.exec("UPDATE finance_recurring SET category_id = ?, amount = ?, enabled = ?, payload = ? WHERE id = ?",
                FinanceSupport.longOf(r.get("categoryId")), FinanceSupport.dbl(r.get("amount")),
                FinanceSupport.truthy(r.get("enabled")) ? 1 : 0, support.json(r),
                FinanceSupport.longOf(r.get("id")));
    }

    public static String monthAdd(String month, int delta) {
        LocalDate d = LocalDate.of(Integer.parseInt(month.substring(0, 4)), Integer.parseInt(month.substring(5)), 1);
        return d.plusMonths(delta).toString().substring(0, 7);
    }
}
