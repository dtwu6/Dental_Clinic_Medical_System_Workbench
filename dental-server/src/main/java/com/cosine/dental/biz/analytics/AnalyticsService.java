package com.cosine.dental.biz.analytics;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.cosine.dental.biz.finance.BillService;
import com.cosine.dental.biz.finance.FinanceSupport;
import com.cosine.dental.common.BizException;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 经营罗盘：基于账房与预约数据做多维统计与经营洞察。
 */
@Service
public class AnalyticsService {

    private final JdbcTemplate jdbc;
    private final FinanceSupport support;
    private final AnalyticsAiService analyticsAi;

    public AnalyticsService(JdbcTemplate jdbc, ObjectMapper mapper, AnalyticsAiService analyticsAi) {
        this.jdbc = jdbc;
        this.support = new FinanceSupport(jdbc, mapper);
        this.analyticsAi = analyticsAi;
    }

    public Map<String, Object> analytics(String range, long doctorId, long categoryId) {
        Map<String, Object> r = rangeOf(range);
        Map<String, Object> prev = prevRangeOf(r);
        List<Map<String, Object>> bills = support.payloads("SELECT payload FROM finance_bill");
        List<Map<String, Object>> categories = support.payloads("SELECT payload FROM finance_category");
        List<Map<String, Object>> appointments = support.payloads("SELECT payload FROM appointment");
        Map<Long, Map<String, Object>> catById = new LinkedHashMap<>();
        for (Map<String, Object> c : categories) {
            catById.put(FinanceSupport.longOf(c.get("id")), c);
        }
        Map<Long, String> doctorNames = doctorNames();

        Map<String, Object> cur = periodStats(bills, appointments, categories, r, doctorId, categoryId);
        Map<String, Object> before = periodStats(bills, appointments, categories, prev, doctorId, categoryId);

        /* 近 12 个月趋势 */
        String curMonth = LocalDate.now().toString().substring(0, 7);
        List<Map<String, Object>> trend = new ArrayList<>();
        for (int i = 11; i >= 0; i--) {
            String m = BillService.monthAdd(curMonth, -i);
            Map<String, Object> s = sum(scoped(bills, m + "%", null, doctorId, categoryId));
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("month", m);
            row.put("label", Integer.parseInt(m.substring(5)) + "月");
            row.putAll(s);
            trend.add(row);
        }

        /* 收支构成 */
        List<Map<String, Object>> incomeComp = composition(bills, catById, "INCOME", r, doctorId, categoryId);
        List<Map<String, Object>> expenseComp = composition(bills, catById, "EXPENSE", r, doctorId, categoryId);

        /* 医生排行 */
        Map<Long, double[]> docMap = new LinkedHashMap<>();
        for (Map<String, Object> b : scoped(bills, null, "INCOME", doctorId, categoryId)) {
            if (!inRange(b, r)) {
                continue;
            }
            Long did = FinanceSupport.longOf(b.get("doctorId"));
            if (did <= 0) {
                continue;
            }
            double[] e = docMap.computeIfAbsent(did, k -> new double[]{0, 0});
            e[0] += FinanceSupport.dbl(b.get("amount"));
            e[1] += 1;
        }
        Map<Long, Integer> apptByDoc = new LinkedHashMap<>();
        for (Map<String, Object> a : appointments) {
            if (!"COMPLETED".equals(FinanceSupport.str(a.get("status")))) {
                continue;
            }
            if (!inRange(a, r)) {
                continue;
            }
            Long did = FinanceSupport.longOf(a.get("doctorId"));
            apptByDoc.merge(did, 1, Integer::sum);
        }
        List<Map<String, Object>> doctorRanking = new ArrayList<>();
        for (Map.Entry<Long, double[]> en : docMap.entrySet()) {
            Map<String, Object> e = new LinkedHashMap<>();
            e.put("doctorId", en.getKey());
            e.put("amount", FinanceSupport.round2(en.getValue()[0]));
            e.put("count", (int) en.getValue()[1]);
            e.put("name", doctorNames.getOrDefault(en.getKey(), "医生" + en.getKey()));
            e.put("visits", apptByDoc.getOrDefault(en.getKey(), 0));
            doctorRanking.add(e);
        }
        doctorRanking.sort((a, b) -> Double.compare(FinanceSupport.dbl(b.get("amount")), FinanceSupport.dbl(a.get("amount"))));

        /* 项目 Top10（按收入分类） */
        List<Map<String, Object>> items = new ArrayList<>();
        double income = FinanceSupport.dbl(cur.get("income"));
        for (int i = 0; i < Math.min(10, incomeComp.size()); i++) {
            Map<String, Object> x = incomeComp.get(i);
            Map<String, Object> item = new LinkedHashMap<>();
            item.put("rank", i + 1);
            item.put("name", x.get("name"));
            item.put("amount", x.get("amount"));
            item.put("count", x.get("count"));
            item.put("avg", FinanceSupport.num(x.get("count")) > 0
                    ? FinanceSupport.round2(FinanceSupport.dbl(x.get("amount")) / FinanceSupport.num(x.get("count"))) : 0);
            item.put("share", income > 0 ? Math.round(FinanceSupport.dbl(x.get("amount")) / income * 1000.0) / 10.0 : 0);
            items.add(item);
        }

        /* 近 30 天日营收 */
        List<Map<String, Object>> daily = new ArrayList<>();
        for (int i = 29; i >= 0; i--) {
            String date = LocalDate.now().minusDays(i).toString();
            double dayIncome = 0;
            for (Map<String, Object> b : scoped(bills, date, "INCOME", doctorId, categoryId)) {
                if (date.equals(FinanceSupport.str(b.get("occurredOn")))) {
                    dayIncome += FinanceSupport.dbl(b.get("amount"));
                }
            }
            Map<String, Object> d = new LinkedHashMap<>();
            d.put("date", date);
            d.put("label", date.substring(5));
            d.put("income", FinanceSupport.round2(dayIncome));
            daily.add(d);
        }

        /* 经营洞察：规则结果作为保底；若有当前筛选/周期的 AI 结果则优先返回 */
        List<Map<String, Object>> ruleInsights = buildInsights(cur, before, expenseComp, bills, items, daily,
                doctorId, catById, prev);

        /* 获客渠道分布：按 patient.source1 聚合患者数、营收、客单 */
        List<Map<String, Object>> sources = sourceBreakdown(bills, r, doctorId, categoryId);

        Map<String, Object> data = new LinkedHashMap<>();
        Map<String, Object> rangeInfo = new LinkedHashMap<>(r);
        rangeInfo.put("label", r.get("label"));
        rangeInfo.put("prevLabel", prev.get("label"));
        data.put("range", rangeInfo);
        Map<String, Object> kpi = new LinkedHashMap<>();
        for (String k : List.of("income", "expense", "net", "margin", "visits", "avgTicket",
                "repurchase", "fixedRatio", "breakEven", "fixed", "variable")) {
            kpi.put(k, cur.get(k));
        }
        data.put("kpi", kpi);
        Map<String, Object> compare = new LinkedHashMap<>();
        for (String k : List.of("income", "expense", "net", "margin", "avgTicket", "visits")) {
            compare.put(k, before.get(k));
        }
        data.put("compare", compare);
        data.put("trend", trend);
        Map<String, Object> comp = new LinkedHashMap<>();
        comp.put("income", incomeComp);
        comp.put("expense", expenseComp);
        data.put("composition", comp);
        data.put("doctorRanking", doctorRanking);
        data.put("items", items);
        data.put("daily", daily);
        data.put("insights", ruleInsights.size() > 4 ? ruleInsights.subList(0, 4) : ruleInsights);
        data.put("sources", sources);

        /* V2.51：优先返回当前筛选/周期已落库的 AI 经营洞察 */
        Map<String, Object> stored = loadStoredInsight(range, doctorId, categoryId, r);
        if (stored != null && stored.get("insights") instanceof List<?> storedInsights && !storedInsights.isEmpty()) {
            data.put("insights", storedInsights);
            Object meta = stored.get("meta");
            data.put("insightMeta", meta instanceof Map<?, ?> ? meta : aiMetaFromStored(stored));
        } else {
            data.put("insightMeta", ruleMeta());
        }
        return data;
    }

    @SuppressWarnings("unchecked")
    public Map<String, Object> generateInsights(String range, long doctorId, long categoryId, long userId) {
        String rangeKey = range == null || range.isBlank() ? "6m" : range;
        Map<String, Object> data = analytics(rangeKey, doctorId, categoryId);
        Map<String, Object> aiResult;
        try {
            aiResult = analyticsAi.generate(data);
        } catch (BizException e) {
            throw e;
        } catch (Exception e) {
            throw new BizException(50302, "AI 经营分析失败，请稍后重试");
        }
        Object rawInsights = aiResult.get("insights");
        if (!(rawInsights instanceof List<?>) || ((List<?>) rawInsights).isEmpty()) {
            throw new BizException(50302, "AI 未返回有效经营洞察，请稍后重试");
        }
        List<Map<String, Object>> insights = (List<Map<String, Object>>) rawInsights;
        Map<String, Object> rangeInfo = (Map<String, Object>) data.get("range");
        String generatedAt = FinanceSupport.str(aiResult.get("generatedAt"));
        if (generatedAt.isBlank()) {
            generatedAt = java.time.OffsetDateTime.now().toString();
        }
        long id = support.nextId("analytics_insight");

        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("id", id);
        meta.put("source", "ai");
        meta.put("engine", aiResult.get("engine"));
        meta.put("model", aiResult.get("model"));
        meta.put("provider", aiResult.get("provider"));
        meta.put("usage", aiResult.get("usage"));
        meta.put("latencyMs", aiResult.get("latencyMs"));
        meta.put("promptVersion", aiResult.get("promptVersion"));
        meta.put("disclaimer", aiResult.get("disclaimer"));
        meta.put("generatedAt", generatedAt);
        meta.put("createdBy", userId);

        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("id", id);
        payload.put("rangeKey", rangeKey);
        payload.put("doctorId", doctorId);
        payload.put("categoryId", categoryId);
        payload.put("periodStart", rangeInfo.get("start"));
        payload.put("periodEnd", rangeInfo.get("end"));
        payload.put("generatedAt", generatedAt);
        payload.put("createdBy", userId);
        payload.put("insights", insights);
        payload.put("summary", aiResult.get("summary"));
        payload.put("meta", meta);
        Map<String, Object> snapshot = new LinkedHashMap<>();
        snapshot.put("range", data.get("range"));
        snapshot.put("kpi", data.get("kpi"));
        snapshot.put("compare", data.get("compare"));
        snapshot.put("trend", data.get("trend"));
        snapshot.put("composition", data.get("composition"));
        snapshot.put("doctorRanking", data.get("doctorRanking"));
        snapshot.put("items", data.get("items"));
        snapshot.put("daily", data.get("daily"));
        snapshot.put("sources", data.get("sources"));
        payload.put("snapshot", snapshot);

        jdbc.update("INSERT INTO analytics_insight (id, range_key, doctor_id, category_id, period_start, period_end, generated_at, created_by, payload) "
                        + "VALUES (?,?,?,?,?,?,?,?,?)",
                id, rangeKey, doctorId, categoryId, rangeInfo.get("start"), rangeInfo.get("end"), generatedAt, userId,
                support.json(payload));

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("insights", insights);
        out.put("summary", aiResult.get("summary"));
        out.put("meta", meta);
        return out;
    }

    private Map<String, Object> loadStoredInsight(String range, long doctorId, long categoryId, Map<String, Object> r) {
        String rangeKey = range == null || range.isBlank() ? "6m" : range;
        return support.payload("SELECT payload FROM analytics_insight "
                        + "WHERE range_key = ? AND doctor_id = ? AND category_id = ? AND period_start = ? AND period_end = ? "
                        + "ORDER BY id DESC LIMIT 1",
                rangeKey, doctorId, categoryId, r.get("start"), r.get("end"));
    }

    private Map<String, Object> ruleMeta() {
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("source", "rule");
        meta.put("engine", "规则引擎");
        meta.put("model", "");
        meta.put("generatedAt", "");
        return meta;
    }

    private Map<String, Object> aiMetaFromStored(Map<String, Object> stored) {
        Map<String, Object> meta = new LinkedHashMap<>();
        meta.put("source", "ai");
        meta.put("engine", FinanceSupport.str(stored.get("engine")));
        meta.put("model", FinanceSupport.str(stored.get("model")));
        meta.put("generatedAt", FinanceSupport.str(stored.get("generatedAt")));
        return meta;
    }

    private List<Map<String, Object>> buildInsights(Map<String, Object> cur, Map<String, Object> before,
                                                    List<Map<String, Object>> expenseComp,
                                                    List<Map<String, Object>> bills,
                                                    List<Map<String, Object>> items,
                                                    List<Map<String, Object>> daily,
                                                    long doctorId,
                                                    Map<Long, Map<String, Object>> catById,
                                                    Map<String, Object> prev) {
        List<Map<String, Object>> insights = new ArrayList<>();
        if (cur.get("margin") != null && before.get("margin") != null) {
            double d = FinanceSupport.round2(FinanceSupport.dbl(cur.get("margin")) - FinanceSupport.dbl(before.get("margin")));
            if (d <= -5) {
                insights.add(insight("warn", "毛利率下滑",
                        "毛利率环比下降 " + Math.abs(d) + " 个百分点（" + before.get("margin") + "% → " + cur.get("margin")
                                + "%），建议核对耗材与人工成本。", "categoryId=15"));
            }
        }
        Map<Long, Double> prevByCat = new LinkedHashMap<>();
        for (Map<String, Object> b : scoped(bills, null, "EXPENSE", doctorId, 0)) {
            if (!inRange(b, prev) || !"NORMAL".equals(FinanceSupport.str(b.get("status")))) {
                continue;
            }
            prevByCat.merge(FinanceSupport.longOf(b.get("categoryId")), FinanceSupport.dbl(b.get("amount")), Double::sum);
        }
        for (Map<String, Object> c : expenseComp) {
            double old = prevByCat.getOrDefault(FinanceSupport.longOf(c.get("id")), 0.0);
            if (old >= 500 && FinanceSupport.dbl(c.get("amount")) >= 1000) {
                double g = Math.round((FinanceSupport.dbl(c.get("amount")) - old) / old * 1000.0) / 10.0;
                if (g >= 20) {
                    insights.add(insight("warn", FinanceSupport.str(c.get("name")) + "支出上涨",
                            FinanceSupport.str(c.get("name")) + "环比上涨 " + g + "%，本月 ¥"
                                    + Math.round(FinanceSupport.dbl(c.get("amount"))) + "，建议核对采购单价与用量。",
                            "categoryId=" + c.get("id")));
                }
            }
        }
        if (items.size() >= 3 && FinanceSupport.dbl(cur.get("income")) > 0) {
            double top3 = items.stream().limit(3).mapToDouble(x -> FinanceSupport.dbl(x.get("amount"))).sum();
            double share = Math.round(top3 / FinanceSupport.dbl(cur.get("income")) * 1000.0) / 10.0;
            if (share >= 60) {
                List<String> names = items.stream().limit(3).map(x -> FinanceSupport.str(x.get("name"))).toList();
                insights.add(insight("info", "收入集中度偏高",
                        String.join("、", names) + " 贡献 " + share + "% 营收，建议拓展其他项目降低依赖。", ""));
            }
        }
        List<Double> recent = daily.stream().skip(Math.max(0, daily.size() - 14))
                .map(d -> FinanceSupport.dbl(d.get("income"))).toList();
        double avg = recent.stream().mapToDouble(Double::doubleValue).average().orElse(0);
        long low = recent.stream().filter(x -> x < avg * 0.5).count();
        if (avg > 0 && low >= 3) {
            insights.add(insight("info", "存在营收低谷",
                    "近 14 天有 " + low + " 天营收不足均值一半，可结合排班与套餐活动做拉动。", ""));
        }
        if (cur.get("avgTicket") != null && before.get("avgTicket") != null
                && FinanceSupport.dbl(before.get("avgTicket")) > 0) {
            double d = (FinanceSupport.dbl(cur.get("avgTicket")) - FinanceSupport.dbl(before.get("avgTicket")))
                    / FinanceSupport.dbl(before.get("avgTicket")) * 100;
            if (d <= -10) {
                insights.add(insight("warn", "客单价下降",
                        "客单价环比下降 " + Math.abs(FinanceSupport.round2(d)) + "%（¥" + before.get("avgTicket")
                                + " → ¥" + cur.get("avgTicket") + "），建议推组合套餐。", ""));
            }
        }
        insights.sort((a, b) -> "warn".equals(a.get("level")) ? -1 : 1);
        return insights;
    }

    private Map<String, Object> insight(String level, String title, String desc, String action) {
        Map<String, Object> i = new LinkedHashMap<>();
        i.put("level", level);
        i.put("title", title);
        i.put("desc", desc);
        i.put("action", action);
        return i;
    }

    private List<Map<String, Object>> composition(List<Map<String, Object>> bills,
                                                  Map<Long, Map<String, Object>> catById, String type,
                                                  Map<String, Object> r, long doctorId, long categoryId) {
        Map<Long, Map<String, Object>> map = new LinkedHashMap<>();
        for (Map<String, Object> b : bills) {
            if (!"NORMAL".equals(FinanceSupport.str(b.get("status"))) || !type.equals(FinanceSupport.str(b.get("type")))) {
                continue;
            }
            if (!inRange(b, r) || !scopeMatch(b, doctorId, categoryId)) {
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

    private Map<String, Object> periodStats(List<Map<String, Object>> bills,
                                            List<Map<String, Object>> appointments,
                                            List<Map<String, Object>> categories,
                                            Map<String, Object> r, long doctorId, long categoryId) {
        List<Map<String, Object>> scoped = new ArrayList<>();
        for (Map<String, Object> b : bills) {
            if (!"NORMAL".equals(FinanceSupport.str(b.get("status")))) {
                continue;
            }
            if (!inRange(b, r) || !scopeMatch(b, doctorId, categoryId)) {
                continue;
            }
            scoped.add(b);
        }
        Map<String, Object> s = sum(scoped);
        List<Map<String, Object>> appts = new ArrayList<>();
        for (Map<String, Object> a : appointments) {
            if (!"COMPLETED".equals(FinanceSupport.str(a.get("status")))) {
                continue;
            }
            if (!inRange(a, r)) {
                continue;
            }
            if (doctorId > 0 && FinanceSupport.longOf(a.get("doctorId")) != doctorId) {
                continue;
            }
            appts.add(a);
        }
        int visits = appts.size();
        Map<Long, Integer> counts = new LinkedHashMap<>();
        for (Map<String, Object> a : appts) {
            counts.merge(FinanceSupport.longOf(a.get("patientId")), 1, Integer::sum);
        }
        int patientCount = counts.size();
        long repurchaseCount = counts.values().stream().filter(v -> v >= 2).count();

        Map<Long, Integer> fixedCatIds = new LinkedHashMap<>();
        for (Map<String, Object> c : categories) {
            if (FinanceSupport.num(c.get("isFixed")) == 1) {
                fixedCatIds.put(FinanceSupport.longOf(c.get("id")), 1);
            }
        }
        double fixed = 0;
        for (Map<String, Object> b : scoped) {
            if ("EXPENSE".equals(FinanceSupport.str(b.get("type")))
                    && fixedCatIds.containsKey(FinanceSupport.longOf(b.get("categoryId")))) {
                fixed += FinanceSupport.dbl(b.get("amount"));
            }
        }
        double income = FinanceSupport.dbl(s.get("income"));
        double expense = FinanceSupport.dbl(s.get("expense"));
        double variable = expense - fixed;
        double variableRate = income > 0 ? variable / income : 0;
        Double breakEven = variableRate < 1 ? fixed / (1 - variableRate) : null;

        Map<String, Object> out = new LinkedHashMap<>(s);
        out.put("margin", income > 0
                ? Math.round((FinanceSupport.dbl(s.get("net")) / income) * 1000.0) / 10.0 : null);
        out.put("visits", visits);
        out.put("patients", patientCount);
        out.put("repurchase", patientCount > 0 ? Math.round(repurchaseCount * 1000.0 / patientCount) / 10.0 : 0);
        out.put("fixedRatio", expense > 0 ? Math.round(fixed / expense * 1000.0) / 10.0 : null);
        out.put("avgTicket", visits > 0 ? FinanceSupport.round2(income / visits) : null);
        out.put("fixed", FinanceSupport.round2(fixed));
        out.put("variable", FinanceSupport.round2(variable));
        out.put("breakEven", breakEven == null ? null : FinanceSupport.round2(breakEven));
        out.put("billCount", scoped.size());
        return out;
    }

    private boolean scopeMatch(Map<String, Object> b, long doctorId, long categoryId) {
        if (doctorId > 0 && FinanceSupport.longOf(b.get("doctorId")) != doctorId) {
            return false;
        }
        if (categoryId > 0 && FinanceSupport.longOf(b.get("categoryId")) != categoryId) {
            return false;
        }
        return true;
    }

    private boolean inRange(Map<String, Object> record, Map<String, Object> r) {
        String date = FinanceSupport.str(record.get("occurredOn")).isBlank()
                ? FinanceSupport.str(record.get("date")) : FinanceSupport.str(record.get("occurredOn"));
        String start = FinanceSupport.str(r.get("start"));
        String end = FinanceSupport.str(r.get("end"));
        return date.compareTo(start) >= 0 && date.compareTo(end) <= 0;
    }

    private List<Map<String, Object>> scoped(List<Map<String, Object>> bills, String monthPrefix,
                                              String type, long doctorId, long categoryId) {
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> b : bills) {
            if (!"NORMAL".equals(FinanceSupport.str(b.get("status")))) {
                continue;
            }
            if (monthPrefix != null && !FinanceSupport.str(b.get("occurredOn")).startsWith(monthPrefix)) {
                continue;
            }
            if (type != null && !type.equals(FinanceSupport.str(b.get("type")))) {
                continue;
            }
            if (!scopeMatch(b, doctorId, categoryId)) {
                continue;
            }
            list.add(b);
        }
        return list;
    }

    private Map<String, Object> sum(List<Map<String, Object>> list) {
        double income = 0;
        double expense = 0;
        for (Map<String, Object> b : list) {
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

    private Map<Long, String> doctorNames() {
        Map<Long, String> names = new LinkedHashMap<>();
        for (Map<String, Object> d : support.payloads("SELECT payload FROM doctor")) {
            Long uid = FinanceSupport.longOf(d.get("userId"));
            Map<String, Object> u = support.payload("SELECT payload FROM sys_user WHERE id = ?", uid);
            names.put(FinanceSupport.longOf(d.get("id")), u == null ? "" : FinanceSupport.str(u.get("realName")));
        }
        return names;
    }

    /**
     * 获客渠道分布：按患者来源聚合「患者数 / 营收 / 客单 / 占比」。
     * <p>营收取自账单（INCOME、NORMAL、区间内、可带医生/分类过滤），按 patientId 关联来源。</p>
     */
    private List<Map<String, Object>> sourceBreakdown(List<Map<String, Object>> bills, Map<String, Object> r,
                                                      long doctorId, long categoryId) {
        Map<Long, String> patientSource = new LinkedHashMap<>();
        for (Map<String, Object> p : support.payloads("SELECT payload FROM patient")) {
            Long pid = FinanceSupport.longOf(p.get("id"));
            String src = FinanceSupport.str(p.get("source1")).trim();
            patientSource.put(pid, src.isEmpty() ? "未填写" : src);
        }

        Map<String, long[]> stat = new LinkedHashMap<>();   // name -> [revenueCents, bills, patients]
        Map<String, Set<Long>> patientsBySrc = new LinkedHashMap<>();
        double totalRevenue = 0;

        for (Map<String, Object> b : bills) {
            if (!"NORMAL".equals(FinanceSupport.str(b.get("status")))
                    || !"INCOME".equals(FinanceSupport.str(b.get("type")))) {
                continue;
            }
            if (!inRange(b, r) || !scopeMatch(b, doctorId, categoryId)) {
                continue;
            }
            Long pid = FinanceSupport.longOf(b.get("patientId"));
            String src = pid > 0 ? patientSource.getOrDefault(pid, "未填写") : "未关联患者";
            double amount = FinanceSupport.dbl(b.get("amount"));
            long[] e = stat.computeIfAbsent(src, k -> new long[]{0, 0, 0});
            e[0] += Math.round(amount * 100);
            e[1] += 1;
            patientsBySrc.computeIfAbsent(src, k -> new LinkedHashSet<>()).add(pid);
            totalRevenue += amount;
        }

        /* 范围内没有任何收入、但仍有患者来源的，也要展示患者数 */
        for (Map.Entry<Long, String> en : patientSource.entrySet()) {
            String src = en.getValue();
            stat.computeIfAbsent(src, k -> new long[]{0, 0, 0});
            patientsBySrc.computeIfAbsent(src, k -> new LinkedHashSet<>()).add(en.getKey());
        }

        List<Map<String, Object>> list = new ArrayList<>();
        for (Map.Entry<String, long[]> en : stat.entrySet()) {
            String name = en.getKey();
            long[] e = en.getValue();
            double revenue = e[0] / 100.0;
            int patientCount = patientsBySrc.getOrDefault(name, Set.of()).size();
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("name", name);
            row.put("patients", patientCount);
            row.put("revenue", FinanceSupport.round2(revenue));
            row.put("bills", e[1]);
            row.put("avg", patientCount > 0 ? FinanceSupport.round2(revenue / patientCount) : 0);
            row.put("share", totalRevenue > 0 ? Math.round(revenue / totalRevenue * 1000.0) / 10.0 : 0);
            list.add(row);
        }
        list.sort((a, b) -> Double.compare(FinanceSupport.dbl(b.get("revenue")), FinanceSupport.dbl(a.get("revenue"))));
        return list;
    }

    private Map<String, Object> rangeOf(String range) {
        String today = LocalDate.now().toString();
        String cur = today.substring(0, 7);
        switch (range == null ? "6m" : range) {
            case "this_month" -> {
                return range(cur + "-01", today, "本月");
            }
            case "last_month" -> {
                String m = BillService.monthAdd(cur, -1);
                return range(m + "-01", monthEnd(m), "上月");
            }
            case "3m" -> {
                return range(BillService.monthAdd(cur, -2) + "-01", today, "近 3 个月");
            }
            case "12m" -> {
                return range(BillService.monthAdd(cur, -11) + "-01", today, "近 12 个月");
            }
            case "year" -> {
                return range(cur.substring(0, 4) + "-01-01", today, "本年");
            }
            default -> {
                return range(BillService.monthAdd(cur, -5) + "-01", today, "近 6 个月");
            }
        }
    }

    private Map<String, Object> prevRangeOf(Map<String, Object> r) {
        String start = FinanceSupport.str(r.get("start"));
        String end = FinanceSupport.str(r.get("end"));
        long days = java.time.temporal.ChronoUnit.DAYS.between(LocalDate.parse(start), LocalDate.parse(end)) + 1;
        String prevEnd = LocalDate.parse(start).minusDays(1).toString();
        String prevStart = LocalDate.parse(prevEnd).minusDays(days - 1).toString();
        return range(prevStart, prevEnd, "上一周期");
    }

    private Map<String, Object> range(String start, String end, String label) {
        Map<String, Object> r = new LinkedHashMap<>();
        r.put("start", start);
        r.put("end", end);
        r.put("label", label);
        return r;
    }

    private String monthEnd(String month) {
        LocalDate d = LocalDate.of(Integer.parseInt(month.substring(0, 4)), Integer.parseInt(month.substring(5)), 1);
        return d.withDayOfMonth(d.lengthOfMonth()).toString();
    }
}
