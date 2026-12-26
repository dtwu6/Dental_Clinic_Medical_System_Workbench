package com.cosine.dental.biz.ai;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.biz.ai.ws.GatewayProps;
import com.cosine.dental.biz.finance.FinanceSupport;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 从 OpenClaw 的 MEMORY.md 拉取诊所知识，落到应用侧 ai_kb，供会员端秒回与兜底。
 * <p>方向：agent（企微对话写入）→ 应用侧知识库。定时执行，失败保留旧数据。</p>
 */
@Service
public class MemorySyncService {

    private static final Logger log = LoggerFactory.getLogger(MemorySyncService.class);

    private final GatewayRpc rpc;
    private final GatewayProps props;
    private final JdbcTemplate jdbc;
    private final FinanceSupport support;
    private final AiKnowledge knowledge;

    /** 最近一次同步结果（供管理端展示） */
    private volatile Map<String, Object> last = new LinkedHashMap<>();

    public MemorySyncService(GatewayRpc rpc, GatewayProps props, JdbcTemplate jdbc,
                             ObjectMapper mapper, AiKnowledge knowledge) {
        this.rpc = rpc;
        this.props = props;
        this.jdbc = jdbc;
        this.support = new FinanceSupport(jdbc, mapper);
        this.knowledge = knowledge;
        last.put("ok", false);
        last.put("message", "尚未同步");
    }

    /** 每 10 分钟自动拉一次（可用 app.ai.memory-pull-ms 调整） */
    @Scheduled(fixedDelayString = "${app.ai.memory-pull-ms:600000}", initialDelay = 20000)
    public void autoPull() {
        if (!props.enabled()) {
            return;
        }
        try {
            Map<String, Object> r = pull();
            log.info("MEMORY.md 自动同步：{} 条，{}", r.get("topics"), r.get("message"));
        } catch (Exception e) {
            log.debug("MEMORY.md 自动同步失败（保留旧数据）：{}", e.getMessage());
        }
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> pull() throws Exception {
        String md = rpc.fetchMemory();
        if (md == null || md.isBlank()) {
            last = result(false, "agent 侧 MEMORY.md 为空", 0, 0);
            return last;
        }
        List<Entry> entries = parse(md);
        if (entries.isEmpty()) {
            last = result(false, "未从 MEMORY.md 解析出可用条目", 0, 0);
            return last;
        }
        support.exec("DELETE FROM ai_kb");
        String now = OffsetDateTime.now().toString();
        int i = 0;
        for (Entry e : entries) {
            Long id = support.nextId("ai_kb");
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("id", id);
            row.put("topic", e.topic);
            row.put("keywords", String.join(",", e.keywords));
            row.put("answer", e.answer);
            row.put("updatedAt", now);
            support.exec("INSERT INTO ai_kb (id, topic, keywords, answer, updated_at, payload) VALUES (?,?,?,?,?,?)",
                    id, e.topic, String.join(",", e.keywords), e.answer, now, support.json(row));
            i++;
        }
        knowledge.reload();
        last = result(true, "已从 agent 同步", entries.size(), md.length());
        return last;
    }

    public Map<String, Object> status() {
        Integer count = support.queryInt("SELECT COUNT(*) FROM ai_kb");
        Map<String, Object> data = new LinkedHashMap<>(last);
        data.put("topics", count == null ? 0 : count);
        data.put("gateway", props.enabled());
        return data;
    }

    private Map<String, Object> result(boolean ok, String msg, int topics, int chars) {
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("ok", ok);
        m.put("message", msg);
        m.put("topics", topics);
        m.put("chars", chars);
        m.put("at", OffsetDateTime.now().toString());
        return m;
    }

    /* ---------------- 解析 MEMORY.md ---------------- */

    List<Entry> parse(String md) {
        List<Entry> list = new ArrayList<>();
        String[] sections = md.split("(?m)^## ");
        for (String sec : sections) {
            String s = sec.trim();
            if (s.isEmpty() || s.startsWith("#")) {
                continue;
            }
            int nl = s.indexOf('\n');
            String title = (nl < 0 ? s : s.substring(0, nl)).trim();
            String body = nl < 0 ? "" : s.substring(nl + 1).trim();
            if (body.isEmpty() || title.contains("回答规则") || title.contains("角色设定")
                    || title.contains("知识库")) {
                continue;
            }
            /* 价格表按“项目”逐行拆分，避免一次报全部价格 */
            List<Entry> rows = splitPriceRows(title, body);
            if (!rows.isEmpty()) {
                list.addAll(rows);
                continue;
            }
            String answer = toPlain(body);
            if (answer.isBlank()) {
                continue;
            }
            list.add(new Entry(title, keywordsOf(title, body), answer));
        }
        return list;
    }

    /** 价格/项目类表格 → 每个项目一条，便于精准命中 */
    private List<Entry> splitPriceRows(String title, String body) {
        List<Entry> rows = new ArrayList<>();
        boolean isPriceTable = false;
        for (String line : body.split("\n")) {
            String t = line.trim();
            if (!t.startsWith("|")) {
                continue;
            }
            if (t.contains("参考价") || t.contains("价格")) {
                isPriceTable = true;
            }
            /* 基本信息的“项 | 内容”表格也拆分（地址/电话/营业时间…） */
            if ((t.contains("| 项") || t.contains("|项") || t.contains("| 名称")) && t.contains("内容")) {
                isPriceTable = true;
            }
            break;   /* 只看表头 */
        }
        if (!isPriceTable) {
            return rows;
        }
        for (String line : body.split("\n")) {
            String t = line.trim();
            if (!t.startsWith("|")) {
                continue;
            }
            List<String> cells = new ArrayList<>();
            for (String c : t.split("\\|")) {
                String v = c.trim();
                if (!v.isEmpty() && !v.matches("[-: ]+")) {
                    cells.add(v);
                }
            }
            if (cells.size() < 2) {
                continue;
            }
            String item = cells.get(0);
            String price = cells.get(1);
            if (item.contains("项目") || item.contains("参考价") || price.contains("参考价")) {
                continue;
            }
            boolean knownKey = item.matches(".*(地址|电话|营业时间|停车|支付|医保|名称|发票).*");
            if (!price.contains("¥") && !price.matches(".*\\d.*") && !knownKey) {
                continue;
            }
            String note = cells.size() > 2 ? cells.get(2) : "";
            String answer = item + "：" + price + (note.isEmpty() ? "" : "，" + note) + "。";
            List<String> kws = new ArrayList<>();
            kws.add(item);
            for (String k : item.split("[\\s/（）()、]+")) {
                if (k.length() >= 2) {
                    kws.add(k);
                }
            }
            kws.add("多少钱");
            kws.add("价格");
            kws.add("费用");
            kws.add("收费");
            /* 常见同义词 */
            if (item.contains("洁牙") || item.contains("洗牙")) {
                kws.add("洗牙"); kws.add("洁牙");
            }
            if (item.contains("充填") || item.contains("补牙")) {
                kws.add("补牙"); kws.add("充填");
            }
            if (item.contains("根管")) { kws.add("根管"); kws.add("根管治疗"); }
            if (item.contains("种植")) { kws.add("种植"); kws.add("种植牙"); }
            if (item.contains("冠")) { kws.add("牙冠"); kws.add("全瓷冠"); }
            if (item.contains("拔牙")) { kws.add("拔牙"); kws.add("拔智齿"); }
            if (item.contains("涂氟")) { kws.add("涂氟"); }
            if (item.contains("窝沟")) { kws.add("窝沟封闭"); }
            if (item.contains("营业")) { kws.add("几点"); kws.add("开门"); kws.add("关门"); kws.add("休息"); kws.add("周末"); }
            if (item.contains("支付")) { kws.add("微信"); kws.add("支付宝"); kws.add("刷卡"); }
            if (item.contains("医保")) { kws.add("报销"); kws.add("发票"); kws.add("开票"); }
            if (item.contains("电话")) { kws.add("联系"); kws.add("拨打"); }
            if (item.contains("地址")) { kws.add("在哪"); kws.add("位置"); kws.add("导航"); kws.add("停车"); }
            rows.add(new Entry(title.replaceAll("^\\d+\\.\\s*", "") + "·" + item, kws, answer));
        }
        return rows;
    }

    /** 表格转“项目：值”的纯文本，便于直接回复患者 */
    private String toPlain(String body) {
        StringBuilder sb = new StringBuilder();
        for (String line : body.split("\n")) {
            String t = line.trim();
            if (t.isEmpty() || t.startsWith("---") || t.startsWith(">")) {
                continue;
            }
            if (t.startsWith("|")) {
                String[] cells = t.split("\\|");
                List<String> vals = new ArrayList<>();
                for (String c : cells) {
                    String v = c.trim();
                    if (!v.isEmpty() && !v.matches("[-: ]+")) {
                        vals.add(v);
                    }
                }
                if (vals.size() >= 2) {
                    if ("项目".equals(vals.get(0)) || "项".equals(vals.get(0))) {
                        continue;
                    }
                    sb.append(vals.get(0)).append("：")
                      .append(String.join("｜", vals.subList(1, vals.size()))).append("\n");
                }
                continue;
            }
            sb.append(t.replaceAll("^[*-]\\s*", "")).append("\n");
        }
        return sb.toString().trim();
    }

    /** 标题 + 正文 → 关键词（覆盖常见问法） */
    private List<String> keywordsOf(String title, String body) {
        List<String> kws = new ArrayList<>();
        String text = title + "\n" + body;
        String[][] map = {
                {"地址", "地址,在哪,位置,怎么走,导航,停车"},
                {"营业时间", "营业,几点,开门,关门,上班,休息,周末,周日,节假日"},
                {"电话", "电话,联系,拨打,号码"},
                {"参考价", "价格,多少钱,费用,收费,贵,价目"},
                {"医生", "医生,科室,专家,擅长,主任,医师"},
                {"预约", "预约,挂号,改期,取消,怎么约"},
                {"医保", "医保,报销,发票,开票"},
                {"儿童", "儿童,孩子,小孩,几岁,涂氟,窝沟"},
                {"拔牙", "拔牙,智齿,术后"},
                {"洁牙", "洗牙,洁牙,抛光"},
                {"停车", "停车,车位"},
                {"支付", "支付,微信,支付宝,刷卡"},
        };
        for (String[] m : map) {
            if (text.contains(m[0]) || title.contains(m[0])) {
                for (String k : m[1].split(",")) {
                    if (!kws.contains(k)) {
                        kws.add(k);
                    }
                }
            }
        }
        if (kws.isEmpty()) {
            for (String w : title.split("[\\s·、/（）()]+")) {
                if (w.length() >= 2) {
                    kws.add(w);
                }
            }
        }
        return kws;
    }

    static class Entry {
        final String topic;
        final List<String> keywords;
        final String answer;

        Entry(String topic, List<String> keywords, String answer) {
            this.topic = topic;
            this.keywords = keywords;
            this.answer = answer;
        }
    }
}
