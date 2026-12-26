package com.cosine.dental.biz.analytics;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.cosine.dental.biz.finance.FinanceSupport;
import com.cosine.dental.common.BizException;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 管理员端「经营罗盘 / 经营洞察」AI 生成（V2.51）。
 * <p>基于经营数据摘要调用 OpenAI 兼容模型（默认复用 AI_CASE_* 的 DeepSeek 配置），
 * 只输出结构化经营洞察；由 {@link AnalyticsService} 写入 analytics_insight。</p>
 */
@Service
public class AnalyticsAiService {

    private static final String SYSTEM_PROMPT = "你是口腔诊所经营分析助手。只能基于提供的数据分析，不得编造数字或事实。"
            + "只输出一个 JSON 对象，不要 Markdown、不要解释。格式："
            + "{\"summary\":\"一句话总结\",\"insights\":[{\"level\":\"warn|info\",\"title\":\"简短标题\","
            + "\"desc\":\"具体数据与可执行建议\",\"action\":\"categoryId=<分类ID> 或空字符串\"}]}。"
            + "输出 3-4 条 insights，优先指出重要异常与变化：环比变化、支出上涨、项目集中度、客单价/客流、渠道结构。"
            + "desc 必须引用数据中的具体数字；建议要可执行；不要给出医疗诊断；不要输出患者身份信息。"
            + "action 只能引用 composition.income / composition.expense 中出现的分类 id，格式 categoryId=<数字>；不相关则空。";

    private static final String DISCLAIMER = "本经营洞察由 AI 基于当前账房数据生成，仅供经营参考；请结合真实业务判断。";

    private final ObjectMapper mapper;

    @Value("${app.ai.analytics.enabled:true}")
    private boolean enabled;

    @Value("${app.ai.analytics.base-url:}")
    private String analyticsBaseUrl;

    @Value("${app.ai.analytics.api-key:}")
    private String analyticsApiKey;

    @Value("${app.ai.analytics.model:}")
    private String analyticsModel;

    @Value("${app.ai.analytics.openai-path:}")
    private String analyticsOpenAiPath;

    @Value("${app.ai.analytics.timeout-ms:60000}")
    private int analyticsTimeoutMs;

    @Value("${app.ai.analytics.temperature:0.2}")
    private double analyticsTemperature;

    @Value("${app.ai.analytics.max-tokens:4096}")
    private int analyticsMaxTokens;

    @Value("${app.ai.analytics.prompt-version:insight-v1}")
    private String promptVersion;

    /* 复用病历 / 影像 AI 的 DeepSeek / OpenAI 兼容配置 */
    @Value("${app.ai.case.base-url:}")
    private String caseBaseUrl;

    @Value("${app.ai.case.api-key:}")
    private String caseApiKey;

    @Value("${app.ai.case.model:}")
    private String caseModel;

    @Value("${app.ai.case.openai-path:/chat/completions}")
    private String caseOpenAiPath;

    public AnalyticsAiService(ObjectMapper mapper) {
        this.mapper = mapper;
    }

    public boolean isConfigured() {
        return enabled
                && notBlank(resolvedBaseUrl())
                && notBlank(resolvedApiKey())
                && notBlank(resolvedModel());
    }

    public String resolvedModel() {
        return notBlank(analyticsModel) ? analyticsModel.trim() : FinanceSupport.str(caseModel).trim();
    }

    /**
     * 生成经营洞察，返回 { insights, summary, engine, model, provider, usage, latencyMs, promptVersion, generatedAt }。
     */
    public Map<String, Object> generate(Map<String, Object> data) {
        if (!enabled) {
            throw new BizException(50301, "经营洞察 AI 已关闭");
        }
        if (!isConfigured()) {
            throw new BizException(50301, "经营洞察 AI 未配置，请检查 AI_ANALYTICS_* 或 AI_CASE_* 配置");
        }

        Map<String, Object> input = new LinkedHashMap<>();
        input.put("range", data.get("range"));
        input.put("kpi", data.get("kpi"));
        input.put("compare", data.get("compare"));
        input.put("trend", data.get("trend"));
        input.put("composition", data.get("composition"));
        input.put("doctorRanking", data.get("doctorRanking"));
        input.put("items", data.get("items"));
        input.put("daily", data.get("daily"));
        input.put("sources", data.get("sources"));
        input.put("existingInsights", data.get("insights"));

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", resolvedModel());
        body.put("temperature", analyticsTemperature);
        body.put("max_tokens", analyticsMaxTokens);
        body.put("stream", false);
        List<Map<String, Object>> messages = new ArrayList<>();
        messages.add(Map.of("role", "system", "content", SYSTEM_PROMPT));
        messages.add(Map.of("role", "user", "content",
                "请基于以下经营罗盘数据生成经营洞察，只输出 JSON：\n" + toJson(input)));
        body.put("messages", messages);

        long started = System.currentTimeMillis();
        Map<String, Object> apiResp = postOpenAi(body);
        long latencyMs = System.currentTimeMillis() - started;
        String content = extractContent(apiResp);
        Map<String, Object> parsed;
        try {
            parsed = parseJsonObject(content);
        } catch (Exception e) {
            throw new BizException(50302, "AI 返回内容无法解析，请稍后重试");
        }

        Set<Long> categoryIds = categoryIds(data);
        List<Map<String, Object>> insights = normalizeInsights(parsed.get("insights"), categoryIds);
        if (insights.isEmpty()) {
            throw new BizException(50302, "AI 未返回有效经营洞察，请稍后重试");
        }
        String summary = truncate(FinanceSupport.str(parsed.get("summary")).trim(), 500);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("insights", insights);
        out.put("summary", summary);
        out.put("engine", engineName());
        out.put("provider", providerName());
        out.put("model", resolvedModel());
        out.put("usage", apiResp.get("usage"));
        out.put("latencyMs", latencyMs);
        out.put("promptVersion", promptVersion);
        out.put("disclaimer", DISCLAIMER);
        out.put("generatedAt", java.time.OffsetDateTime.now().toString());
        return out;
    }

    /* ---------------- OpenAI 兼容 HTTP ---------------- */

    private Map<String, Object> postOpenAi(Map<String, Object> body) {
        String url = joinUrl(resolvedBaseUrl(), resolvedPath());
        Map<String, Object> payload = new LinkedHashMap<>(body);
        payload.put("response_format", Map.of("type", "json_object"));
        try {
            HttpResponse<String> resp = send(url, payload);
            if (resp.statusCode() == 400 || resp.statusCode() == 422) {
                payload.remove("response_format");
                resp = send(url, payload);
            }
            if (resp.statusCode() >= 300) {
                throw httpError(resp.statusCode());
            }
            try {
                return mapper.readValue(resp.body(), new TypeReference<LinkedHashMap<String, Object>>() {
                });
            } catch (Exception e) {
                throw new BizException(50302, "AI 接口响应异常");
            }
        } catch (BizException e) {
            throw e;
        } catch (java.net.http.HttpTimeoutException e) {
            throw new BizException(50302, "AI 经营分析超时，请稍后重试");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BizException(50302, "AI 经营分析被中断，请重试");
        } catch (Exception e) {
            throw new BizException(50302, "AI 经营分析失败，请稍后重试");
        }
    }

    private HttpResponse<String> send(String url, Map<String, Object> payload) throws Exception {
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.min(5000, Math.max(1000, analyticsTimeoutMs))))
                .build();
        HttpRequest.Builder req = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofMillis(Math.max(1000, analyticsTimeoutMs)))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(toJson(payload)));
        String key = resolvedApiKey();
        if (notBlank(key)) {
            req.header("Authorization", "Bearer " + key);
        }
        return client.send(req.build(), HttpResponse.BodyHandlers.ofString());
    }

    private BizException httpError(int code) {
        if (code == 401 || code == 403) {
            return new BizException(50302, "AI 模型鉴权失败，请联系管理员检查 API Key");
        }
        if (code == 404) {
            return new BizException(50302, "AI 模型或接口地址不正确，请联系管理员");
        }
        if (code == 400 || code == 422) {
            return new BizException(50302, "AI 模型请求参数异常，请稍后重试");
        }
        if (code == 429) {
            return new BizException(50302, "AI 模型服务繁忙，请稍后重试");
        }
        if (code >= 500) {
            return new BizException(50302, "AI 模型服务暂时不可用，请稍后重试");
        }
        return new BizException(50302, "AI 模型服务返回异常（HTTP " + code + "）");
    }

    private String extractContent(Map<String, Object> apiResp) {
        Object choicesObj = apiResp.get("choices");
        if (!(choicesObj instanceof List<?> choices) || choices.isEmpty()) {
            throw new BizException(50302, "AI 返回缺少 choices");
        }
        Object first = choices.get(0);
        Map<String, Object> choice = first instanceof Map<?, ?> ? asMap(first) : new LinkedHashMap<>();
        Object messageObj = choice.get("message");
        Map<String, Object> message = messageObj instanceof Map<?, ?> ? asMap(messageObj) : new LinkedHashMap<>();
        Object content = message.get("content");
        if (content instanceof String s) {
            return s;
        }
        if (content instanceof List<?> parts) {
            StringBuilder sb = new StringBuilder();
            for (Object part : parts) {
                if (part instanceof Map<?, ?> pm) {
                    Map<String, Object> p = asMap(pm);
                    Object text = p.get("text") != null ? p.get("text") : p.get("content");
                    if (text != null) {
                        sb.append(text);
                    }
                } else if (part != null) {
                    sb.append(part);
                }
            }
            return sb.toString();
        }
        throw new BizException(50302, "AI 返回内容为空");
    }

    private Map<String, Object> parseJsonObject(String content) throws Exception {
        String s = content == null ? "" : content.trim();
        if (s.startsWith("```")) {
            s = s.replaceFirst("^```(?:json)?\\s*", "");
            s = s.replaceFirst("\\s*```$", "");
        }
        int start = s.indexOf('{');
        int end = s.lastIndexOf('}');
        if (start >= 0 && end > start) {
            s = s.substring(start, end + 1);
        }
        return mapper.readValue(s, new TypeReference<LinkedHashMap<String, Object>>() {
        });
    }

    private List<Map<String, Object>> normalizeInsights(Object raw, Set<Long> categoryIds) {
        List<Map<String, Object>> out = new ArrayList<>();
        if (!(raw instanceof List<?> list)) {
            return out;
        }
        for (Object item : list) {
            if (!(item instanceof Map<?, ?> m)) {
                continue;
            }
            Map<String, Object> src = asMap(m);
            String title = truncate(FinanceSupport.str(src.get("title")).trim(), 40);
            String desc = truncate(FinanceSupport.str(src.get("desc")).trim(), 300);
            if (title.isEmpty() || desc.isEmpty()) {
                continue;
            }
            String levelRaw = FinanceSupport.str(src.get("level")).trim().toLowerCase();
            String level = (levelRaw.contains("warn") || levelRaw.contains("风险") || levelRaw.contains("警告"))
                    ? "warn" : "info";
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("level", level);
            row.put("title", title);
            row.put("desc", desc);
            row.put("action", normalizeAction(FinanceSupport.str(src.get("action")).trim(), categoryIds));
            out.add(row);
            if (out.size() >= 4) {
                break;
            }
        }
        return out;
    }

    private String normalizeAction(String action, Set<Long> categoryIds) {
        if (action == null || action.isBlank() || !action.startsWith("categoryId=")) {
            return "";
        }
        String num = action.substring("categoryId=".length()).trim();
        if (!num.matches("\\d+")) {
            return "";
        }
        long id = Long.parseLong(num);
        return categoryIds.contains(id) ? "categoryId=" + id : "";
    }

    private Set<Long> categoryIds(Map<String, Object> data) {
        Set<Long> ids = new HashSet<>();
        Object compObj = data.get("composition");
        if (!(compObj instanceof Map<?, ?> comp)) {
            return ids;
        }
        for (String key : List.of("income", "expense")) {
            Object listObj = comp.get(key);
            if (listObj instanceof List<?> list) {
                for (Object item : list) {
                    if (item instanceof Map<?, ?> m) {
                        long id = FinanceSupport.longOf(m.get("id"));
                        if (id > 0) {
                            ids.add(id);
                        }
                    }
                }
            }
        }
        return ids;
    }

    private String providerName() {
        String base = resolvedBaseUrl().toLowerCase();
        return base.contains("deepseek.com") ? "DeepSeek" : "OpenAI 兼容";
    }

    private String engineName() {
        return providerName() + "（" + resolvedModel() + "）";
    }

    private String resolvedBaseUrl() {
        return notBlank(analyticsBaseUrl) ? analyticsBaseUrl.trim() : FinanceSupport.str(caseBaseUrl).trim();
    }

    private String resolvedApiKey() {
        return notBlank(analyticsApiKey) ? analyticsApiKey.trim() : FinanceSupport.str(caseApiKey).trim();
    }

    private String resolvedPath() {
        if (notBlank(analyticsOpenAiPath)) {
            return analyticsOpenAiPath.trim();
        }
        String p = FinanceSupport.str(caseOpenAiPath).trim();
        return p.isBlank() ? "/chat/completions" : p;
    }

    private String joinUrl(String base, String path) {
        String b = base == null ? "" : base.replaceAll("/+$", "");
        String p = path == null || path.isBlank() ? "/chat/completions" : path;
        if (!p.startsWith("/")) {
            p = "/" + p;
        }
        return b + p;
    }

    private String toJson(Object o) {
        try {
            return mapper.writeValueAsString(o);
        } catch (Exception e) {
            throw new IllegalStateException("JSON 序列化失败");
        }
    }

    private Map<String, Object> asMap(Object o) {
        Map<String, Object> out = new LinkedHashMap<>();
        if (o instanceof Map<?, ?> m) {
            m.forEach((k, v) -> out.put(String.valueOf(k), v));
        }
        return out;
    }

    private static String truncate(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() > max ? s.substring(0, max) : s;
    }

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }
}
