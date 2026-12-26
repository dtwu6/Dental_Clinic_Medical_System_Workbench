package com.cosine.dental.biz.ai;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.UUID;

import com.cosine.dental.biz.ai.ws.GatewayProps;
import com.cosine.dental.biz.finance.FinanceSupport;
import com.cosine.dental.common.BizException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 会员端 AI 助手：文本问答。
 * <p>当前实现为本地规则（可演示）；配置 OPENCLAW_* 后自动切到 OpenClaw 智能体。
 * 请求/响应结构已按智能体对接预留，前端只认 {@code reply} 与 {@code suggestions}。</p>
 */
@Service
public class AiService {

    private static final Logger log = LoggerFactory.getLogger(AiService.class);

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final AiConfig config;
    private final FinanceSupport support;
    private final GatewayProps gateway;
    private final AiKnowledge knowledge;
    private final AiGuard guard;

    @org.springframework.beans.factory.annotation.Value("${app.ai.kb-only:true}")
    private boolean kbOnly;

    @org.springframework.beans.factory.annotation.Value("${app.ai.kb-miss:这个问题我这边没有准确信息，请致电 022-1234 5678 咨询前台。}")
    private String kbMiss;

    public AiService(JdbcTemplate jdbc, ObjectMapper mapper, AiConfig config, GatewayProps gateway,
                     AiKnowledge knowledge, AiGuard guard) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.config = config;
        this.gateway = gateway;
        this.knowledge = knowledge;
        this.guard = guard;
        this.support = new FinanceSupport(jdbc, mapper);
    }

    /* ---------------- 配置 ---------------- */

    public Map<String, Object> settings() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("name", config.getName());
        data.put("avatar", config.getAvatar());
        data.put("mode", config.isOpenClaw() ? "openclaw" : "mock");
        /* 传输层：配置了 Gateway 就必须走 WS，前端不得静默回落本地规则 */
        data.put("kbOnly", kbOnly);
        data.put("transport", kbOnly ? "rest" : (gateway.enabled() ? "ws" : "rest"));
        data.put("transportHint", kbOnly
                ? "知识库直答（不调用大模型）"
                : (gateway.enabled() ? "浏览器 → /ws/ai → OpenClaw Gateway" : "后端 REST（本地规则/OpenClaw HTTP）"));
        data.put("welcome", "你好，我是" + config.getName() + "，可以问我诊所地址、营业时间、预约流程、科室与医生、收费等口腔相关问题。");
        data.put("suggestions", List.of(
                "你们诊所地址在哪？",
                "营业时间是几点到几点？",
                "第一次来需要准备什么？",
                "洗牙大概多少钱？",
                "怎么预约医生？",
                "孩子几岁可以开始看牙？"));
        /* 预留：多模态能力开关，后续开放图片/视频/音频 */
        Map<String, Object> features = new LinkedHashMap<>();
        features.put("text", true);
        features.put("image", false);
        features.put("video", false);
        features.put("audio", false);
        features.put("stream", false);
        data.put("features", features);
        data.put("disclaimer", "AI 回答仅供参考，具体诊疗请以医生面诊为准。");
        return data;
    }

    /** 网关可达性自检（TCP 连接测试），用于排障与前端状态展示 */
    public Map<String, Object> gatewayHealth() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("configured", gateway.enabled());
        data.put("url", gateway.safeUrl());
        if (!gateway.enabled()) {
            data.put("reachable", false);
            data.put("message", "未配置 OPENCLAW_WS_URL");
            return data;
        }
        long start = System.currentTimeMillis();
        try {
            java.net.URI uri = java.net.URI.create(gateway.getUrl());
            int port = uri.getPort() > 0 ? uri.getPort() : 80;
            try (java.net.Socket sock = new java.net.Socket()) {
                sock.connect(new java.net.InetSocketAddress(uri.getHost(), port), 2000);
            }
            data.put("reachable", true);
            data.put("host", uri.getHost());
            data.put("port", port);
            data.put("latencyMs", System.currentTimeMillis() - start);
            data.put("message", "网关可达");
        } catch (Exception e) {
            data.put("reachable", false);
            data.put("latencyMs", System.currentTimeMillis() - start);
            data.put("message", "网关不可达：" + e.getClass().getSimpleName()
                    + (e.getMessage() == null ? "" : " · " + e.getMessage()));
        }
        return data;
    }

    /** 话题守卫：是否允许问 agent；不允许直接给固定话术 */
    public Map<String, Object> checkQuestion(String message) {
        boolean allow = guard.allowQuestion(message);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("allow", allow);
        if (!allow) {
            data.put("reply", guard.missText());
            data.put("reason", "off-topic");
        }
        return data;
    }

    /** 回复净化：跑题/泄露技术信息则替换为固定话术 */
    public Map<String, Object> sanitize(String reply) {
        boolean bad = guard.shouldSanitize(reply);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("sanitized", bad);
        data.put("reply", bad ? guard.missText() : reply);
        return data;
    }

    /** 知识库单问（agent 不可用时的兜底，不调模型） */
    public Map<String, Object> kbAnswer(String message) {
        AiKnowledge.Entry hit = knowledge.match(message);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("reply", hit == null ? kbMiss : hit.answer);
        data.put("matched", hit == null ? "" : hit.topic);
        data.put("engine", "kb");
        return data;
    }

    /* ---------------- 对话 ---------------- */

    public Map<String, Object> chat(Long userId, Map<String, Object> body) {
        Long patientId = patientIdOf(userId);
        String sessionId = FinanceSupport.str(body.get("sessionId")).trim();
        if (sessionId.isEmpty()) {
            sessionId = "s_" + UUID.randomUUID().toString().replace("-", "").substring(0, 20);
        }
        String message = FinanceSupport.str(body.get("message")).trim();
        if (message.isEmpty()) {
            throw new BizException(40001, "请输入问题");
        }
        /* 只答知识库（MEMORY.md）里的内容：命中即答，未命中不调用大模型 */
        if (kbOnly) {
            AiKnowledge.Entry hit = knowledge.match(message);
            String reply = hit == null ? kbMiss : hit.answer;
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("sessionId", sessionId);
            data.put("reply", reply);
            data.put("suggestions", List.of("你们诊所地址在哪？", "营业时间是几点到几点？", "怎么预约医生？"));
            data.put("at", OffsetDateTime.now().toString());
            Map<String, Object> meta = new LinkedHashMap<>();
            meta.put("engine", "kb");
            meta.put("matched", hit == null ? "" : hit.topic);
            data.put("meta", meta);
            return data;
        }
        if (message.length() > 500) {
            throw new BizException(40001, "问题请控制在 500 字以内");
        }
        /* 预留：后续图片/视频/音频入参 */
        Object attachments = body.get("attachments");

        Map<String, Object> session = loadSession(sessionId);
        List<Map<String, Object>> messages = session == null
                ? new ArrayList<>() : asList(session.get("messages"));

        String reply;
        List<String> suggestions;
        Map<String, Object> meta = new LinkedHashMap<>();
        if (config.isOpenClaw()) {
            Map<String, Object> res = callOpenClaw(sessionId, patientId, message, attachments, messages);
            reply = FinanceSupport.str(res.get("reply"));
            suggestions = asStringList(res.get("suggestions"));
            meta.put("engine", "openclaw");
            meta.put("agentId", config.getAgentId());
            meta.put("raw", res.get("raw"));
        } else {
            Map<String, Object> res = localReply(message);
            reply = FinanceSupport.str(res.get("reply"));
            suggestions = asStringList(res.get("suggestions"));
            meta.put("engine", "mock");
        }

        Map<String, Object> userMsg = new LinkedHashMap<>();
        userMsg.put("role", "user");
        userMsg.put("content", message);
        userMsg.put("at", OffsetDateTime.now().toString());
        Map<String, Object> botMsg = new LinkedHashMap<>();
        botMsg.put("role", "assistant");
        botMsg.put("content", reply);
        botMsg.put("at", OffsetDateTime.now().toString());
        messages.add(userMsg);
        messages.add(botMsg);

        saveSession(sessionId, patientId, messages);

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("sessionId", sessionId);
        data.put("reply", reply);
        data.put("suggestions", suggestions);
        data.put("at", botMsg.get("at"));
        data.put("meta", meta);
        return data;
    }

    public Map<String, Object> history(Long userId, String sessionId) {
        Long patientId = patientIdOf(userId);
        Map<String, Object> session = loadSession(sessionId);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("sessionId", sessionId);
        data.put("messages", session == null || !patientId.equals(FinanceSupport.longOf(session.get("patientId")))
                ? List.of() : asList(session.get("messages")));
        return data;
    }

    /* ---------------- OpenClaw 对接 ---------------- */

    /**
     * 调用 OpenClaw 智能体。
     * <p>约定的请求体（可按智能体实际协议调整映射）：</p>
     * <pre>
     * POST {baseUrl}{path}    path 支持 {agentId} 占位
     * Authorization: Bearer {apiKey}
     * {
     *   "agentId": "...",
     *   "sessionId": "...",
     *   "input": { "type": "text", "text": "..." },
     *   "attachments": [],            // 预留图片/视频/音频
     *   "history": [{role, content}],
     *   "context": { "patientId": 1, "channel": "member-h5" },
     *   "stream": false
     * }
     * </pre>
     * <p>兼容响应：{reply} / {output.text} / {data.reply} / {choices[0].message.content}</p>
     */
    @SuppressWarnings("unchecked")
    private Map<String, Object> callOpenClaw(String sessionId, Long patientId, String message,
                                             Object attachments, List<Map<String, Object>> history) {
        try {
            String path = config.getPath().replace("{agentId}", config.getAgentId());
            String url = config.getBaseUrl().replaceAll("/$", "") + path;

            Map<String, Object> payload = new LinkedHashMap<>();
            payload.put("agentId", config.getAgentId());
            payload.put("sessionId", sessionId);
            /* 文本消息：input.type=text；后续多模态按 type 扩展 */
            Map<String, Object> input = new LinkedHashMap<>();
            input.put("type", "text");
            input.put("text", message);
            payload.put("input", input);
            payload.put("attachments", attachments == null ? List.of() : attachments);
            payload.put("history", history);
            Map<String, Object> ctx = new LinkedHashMap<>();
            ctx.put("patientId", patientId);
            ctx.put("channel", "member-h5");
            ctx.put("locale", "zh-CN");
            payload.put("context", ctx);
            payload.put("stream", false);

            HttpClient client = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofMillis(Math.min(5000, config.getTimeoutMs())))
                    .build();
            HttpRequest.Builder req = HttpRequest.newBuilder()
                    .uri(URI.create(url))
                    .timeout(Duration.ofMillis(config.getTimeoutMs()))
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(mapper.writeValueAsString(payload)));
            if (config.getApiKey() != null && !config.getApiKey().isBlank()) {
                req.header("Authorization", "Bearer " + config.getApiKey());
            }
            HttpResponse<String> resp = client.send(req.build(), HttpResponse.BodyHandlers.ofString());
            if (resp.statusCode() >= 300) {
                throw new IllegalStateException("智能体返回 HTTP " + resp.statusCode());
            }
            Map<String, Object> json = mapper.readValue(resp.body(),
                    new TypeReference<LinkedHashMap<String, Object>>() {
                    });
            String reply = extractReply(json);
            if (reply == null || reply.isBlank()) {
                throw new IllegalStateException("智能体返回内容为空");
            }
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("reply", reply);
            out.put("suggestions", json.get("suggestions"));
            out.put("raw", json);
            return out;
        } catch (Exception e) {
            log.warn("OpenClaw 调用失败，回退本地回答：{}", e.getMessage());
            Map<String, Object> fallback = localReply(message);
            fallback.put("reply", "抱歉，智能助手暂时不可用，先用本地回答：\n"
                    + FinanceSupport.str(fallback.get("reply")));
            return fallback;
        }
    }

    @SuppressWarnings("unchecked")
    private String extractReply(Map<String, Object> json) {
        Object reply = json.get("reply");
        if (reply != null) {
            return String.valueOf(reply);
        }
        Object output = json.get("output");
        if (output instanceof Map<?, ?> m && m.get("text") != null) {
            return String.valueOf(m.get("text"));
        }
        Object data = json.get("data");
        if (data instanceof Map<?, ?> m && m.get("reply") != null) {
            return String.valueOf(m.get("reply"));
        }
        Object choices = json.get("choices");
        if (choices instanceof List<?> list && !list.isEmpty() && list.get(0) instanceof Map<?, ?> c) {
            Object msg = c.get("message");
            if (msg instanceof Map<?, ?> m && m.get("content") != null) {
                return String.valueOf(m.get("content"));
            }
        }
        return null;
    }

    /* ---------------- 本地规则回答 ---------------- */

    private Map<String, Object> localReply(String raw) {
        String q = raw.replaceAll("\\s+", "");
        Map<String, Object> clinic = support.payload("SELECT payload FROM clinic_profile LIMIT 1");
        String address = clinic == null ? "天津市河西区陵水道云山里" : FinanceSupport.str(clinic.get("address"));
        String phone = clinic == null ? "0571-8888 6666" : FinanceSupport.str(clinic.get("phone"));
        String hours = clinic == null ? "周一至周日 09:00–18:00" : FinanceSupport.str(clinic.get("hours"));

        String reply;
        List<String> sug = new ArrayList<>();
        if (containsAny(q, "地址", "在哪", "怎么走", "导航", "位置")) {
            reply = "诊所地址：**" + address + "**。\n在「我的 - 关于我们」里点地址可以直接唤起百度 / 高德 / 苹果地图导航。";
            sug.add("停车方便吗？");
            sug.add("营业时间是几点？");
        } else if (containsAny(q, "电话", "联系", "拨打", "咨询电话")) {
            reply = "诊所电话：**" + phone + "**，工作时间可以直接拨打。";
            sug.add("营业时间是几点？");
        } else if (containsAny(q, "时间", "几点", "营业", "开门", "关门", "休息")) {
            reply = "营业时间：**" + hours + "**。\n节假日如有调整，会在「系统公告」里提前通知。";
            sug.add("周末有医生吗？");
        } else if (containsAny(q, "预约", "挂号", "怎么约", "改期", "取消")) {
            reply = "预约流程：\n1. 首页点「预约挂号」或直接选医生\n2. 选择就诊日期与时段\n3. 填写就诊目的与症状描述后提交\n4. 医生确认后会在「我的预约」里看到状态\n\n如需改期或取消，可在「我的预约」里自助操作（就诊前 2 小时截止）。";
            sug.add("第一次来需要准备什么？");
        } else if (containsAny(q, "医生", "科室", "专家", "擅长")) {
            reply = "我们有牙体牙髓、正畸、种植、修复、儿牙、牙周等科室，医生列表可以在首页「医生团队」查看，每位医生都有擅长方向和可预约时段。";
            sug.add("怎么预约医生？");
        } else if (containsAny(q, "多少钱", "价格", "收费", "贵", "费用", "洗牙")) {
            reply = "常见项目参考价：超声波洁牙 ¥198、喷砂抛光 ¥120、树脂充填 ¥680、根管治疗 ¥1200 起、全瓷冠 ¥2800、种植牙 ¥9800 起。\n**实际以医生面诊后的方案为准**，初诊检查 ¥50。";
            sug.add("洗牙大概多久？");
        } else if (containsAny(q, "孩子", "儿童", "小孩", "几岁")) {
            reply = "建议第一颗牙萌出后 6 个月内做首次检查。我们设有儿童牙科，可做涂氟、窝沟封闭、乳牙治疗，医生会按孩子配合度安排。";
            sug.add("窝沟封闭有必要做吗？");
        } else if (containsAny(q, "疼", "痛", "出血", "肿", "急诊")) {
            reply = "如果出现持续剧痛、面部肿胀或发热，建议尽快到院处理。可以先在「预约挂号」里选最近的时段，或直接拨打 " + phone + " 说明情况。\n**紧急情况请及时线下就医。**";
            sug.add("怎么预约医生？");
        } else if (containsAny(q, "医保", "报销", "发票")) {
            reply = "支持开具正规发票，就诊结束后可向前台索取。医保报销范围以当地政策和项目性质为准，建议到院前电话确认 " + phone + "。";
        } else if (containsAny(q, "你好", "hi", "hello", "在吗", "谢谢")) {
            reply = "你好呀，我是" + config.getName() + "。可以问我诊所地址、营业时间、预约流程、科室医生或项目价格。";
            sug.addAll(List.of("你们诊所地址在哪？", "怎么预约医生？"));
        } else {
            reply = "这个问题我还在学习。你可以换个说法，或者问我：\n· 诊所地址与营业时间\n· 预约 / 改期流程\n· 科室与医生\n· 常见项目价格\n\n也可以直接拨打 " + phone + " 咨询前台。";
            sug.addAll(List.of("你们诊所地址在哪？", "怎么预约医生？", "洗牙大概多少钱？"));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("reply", reply);
        out.put("suggestions", sug);
        return out;
    }

    private boolean containsAny(String text, String... keys) {
        for (String k : keys) {
            if (text.toLowerCase().contains(k.toLowerCase())) {
                return true;
            }
        }
        return false;
    }

    /* ---------------- 会话存储 ---------------- */

    private Map<String, Object> loadSession(String sessionId) {
        List<String> rows = jdbc.query("SELECT payload FROM ai_session WHERE session_key = ?",
                (rs, i) -> rs.getString(1), sessionId);
        if (rows.isEmpty() || rows.get(0) == null) {
            return null;
        }
        try {
            return mapper.readValue(rows.get(0), new TypeReference<LinkedHashMap<String, Object>>() {
            });
        } catch (Exception e) {
            return null;
        }
    }

    private void saveSession(String sessionId, Long patientId, List<Map<String, Object>> messages) {
        Integer exists = support.queryInt("SELECT COUNT(*) FROM ai_session WHERE session_key = ?", sessionId);
        String now = OffsetDateTime.now().toString();
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("sessionKey", sessionId);
        row.put("patientId", patientId);
        row.put("messages", messages);
        row.put("updatedAt", now);
        String json = toJson(row);
        if (exists != null && exists > 0) {
            jdbc.update("UPDATE ai_session SET payload = ?, updated_at = ? WHERE session_key = ?", json, now, sessionId);
        } else {
            Long id = support.nextId("ai_session");
            row.put("id", id);
            row.put("createdAt", now);
            jdbc.update("INSERT INTO ai_session (id, session_key, patient_id, created_at, updated_at, payload) VALUES (?,?,?,?,?,?)",
                    id, sessionId, patientId, now, now, toJson(row));
        }
    }

    private Long patientIdOf(Long userId) {
        List<Long> ids = jdbc.query("SELECT id FROM patient WHERE user_id = ?", (rs, i) -> rs.getLong(1), userId);
        if (ids.isEmpty()) {
            throw new BizException(40301, "当前账号未绑定患者档案");
        }
        return ids.get(0);
    }

    private List<Map<String, Object>> asList(Object o) {
        List<Map<String, Object>> list = new ArrayList<>();
        if (o instanceof List<?> l) {
            for (Object x : l) {
                if (x instanceof Map<?, ?> m) {
                    Map<String, Object> item = new LinkedHashMap<>();
                    m.forEach((k, v) -> item.put(String.valueOf(k), v));
                    list.add(item);
                }
            }
        }
        return list;
    }

    private List<String> asStringList(Object o) {
        List<String> list = new ArrayList<>();
        if (o instanceof List<?> l) {
            for (Object x : l) {
                if (x != null) {
                    list.add(String.valueOf(x));
                }
            }
        }
        return list;
    }

    private String toJson(Object o) {
        try {
            return mapper.writeValueAsString(o);
        } catch (Exception e) {
            throw new IllegalStateException("JSON 序列化失败", e);
        }
    }
}
