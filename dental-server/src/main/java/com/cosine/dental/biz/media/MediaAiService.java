package com.cosine.dental.biz.media;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.ArrayList;
import java.util.Base64;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.biz.finance.FinanceSupport;
import com.cosine.dental.common.BizException;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 医护端影像资料 AI 分析（V2.50）。
 * <p>仅支持口腔照片 / X 光片；从 OSS 读取图片字节，调用 OpenAI 兼容视觉接口（默认复用
 * {@code app.ai.case.*} 的 DeepSeek 配置，可用 {@code app.ai.media.*} 单独覆盖），
 * 由 {@link MediaController} 将结果写入 {@code media_report} 并更新 {@code media.reportId}。</p>
 * <p>本服务负责调用与解析，不负责数据库持久化；不记录图片内容、API Key 或患者身份信息。</p>
 */
@Service
public class MediaAiService {

    private static final String SYSTEM_PROMPT = "你是口腔门诊影像辅助分析助手。只依据图片中可见信息回答，不得编造；不能替代医生诊断。"
            + "请只输出一个 JSON 对象，不要 Markdown、不要解释。字段："
            + "findings（字符串数组，影像所见，逐条）；"
            + "impression（字符串，初步印象）；"
            + "suggestions（字符串数组，建议）；"
            + "riskLevel（低/中/高/不确定）；"
            + "confidence（低/中/高）；"
            + "limitations（字符串数组，图像质量、非真实影像、无法判断等局限）。"
            + "如不是真实的口腔影像、画面模糊或无法判断，请明确写入 limitations，impression 不要给出确定诊断。"
            + "不要输出患者姓名、手机号等身份信息。";

    private static final String DISCLAIMER = "本报告由 AI 模型生成，仅供辅助参考，不能作为临床诊断依据；请由医生结合临床检查确认。";

    private final ObjectMapper mapper;
    private final OssService oss;

    @Value("${app.ai.media.enabled:true}")
    private boolean enabled;

    @Value("${app.ai.media.base-url:}")
    private String mediaBaseUrl;

    @Value("${app.ai.media.api-key:}")
    private String mediaApiKey;

    @Value("${app.ai.media.model:}")
    private String mediaModel;

    @Value("${app.ai.media.openai-path:}")
    private String mediaOpenAiPath;

    @Value("${app.ai.media.timeout-ms:60000}")
    private int mediaTimeoutMs;

    @Value("${app.ai.media.temperature:0.2}")
    private double mediaTemperature;

    @Value("${app.ai.media.max-tokens:8192}")
    private int mediaMaxTokens;

    @Value("${app.ai.media.max-image-bytes:20971520}")
    private long maxImageBytes;

    @Value("${app.ai.media.deidentify:true}")
    private boolean deidentify;

    @Value("${app.ai.media.prompt-version:media-v1}")
    private String promptVersion;

    /* 复用病历 AI 的 DeepSeek / OpenAI 兼容配置 */
    @Value("${app.ai.case.base-url:}")
    private String caseBaseUrl;

    @Value("${app.ai.case.api-key:}")
    private String caseApiKey;

    @Value("${app.ai.case.model:}")
    private String caseModel;

    @Value("${app.ai.case.openai-path:/chat/completions}")
    private String caseOpenAiPath;

    public MediaAiService(ObjectMapper mapper, OssService oss) {
        this.mapper = mapper;
        this.oss = oss;
    }

    public boolean isConfigured() {
        return enabled
                && notBlank(resolvedBaseUrl())
                && notBlank(resolvedApiKey())
                && notBlank(resolvedModel());
    }

    public String resolvedModel() {
        return notBlank(mediaModel) ? mediaModel.trim() : FinanceSupport.str(caseModel).trim();
    }

    /**
     * 调用视觉模型分析图片，返回报告草稿（不写数据库）。
     *
     * @param media media 表 payload（必须包含 kind、fileKey、storage 等）
     */
    public Map<String, Object> analyze(Map<String, Object> media) {
        if (!enabled) {
            throw new BizException(50301, "影像 AI 分析已关闭");
        }
        String kind = FinanceSupport.str(media.get("kind")).trim().toUpperCase();
        if (!List.of("PHOTO", "XRAY").contains(kind)) {
            throw new BizException(40001, "仅口腔照片与 X 光片支持 AI 影像分析");
        }
        if (!isConfigured()) {
            throw new BizException(50301, "影像 AI 分析未配置，请检查 AI_MEDIA_* 或 AI_CASE_* 配置");
        }

        String storage = FinanceSupport.str(media.get("storage")).trim();
        if (storage.isBlank()) {
            storage = FinanceSupport.str(media.get("fileKey")).startsWith("media/") ? "oss" : "local";
        }
        if (!"oss".equals(storage) || !oss.enabled()) {
            throw new BizException(40001, "该资料未存储在 OSS，无法调用服务端 AI 分析");
        }
        String fileKey = FinanceSupport.str(media.get("fileKey")).trim();
        if (fileKey.isBlank()) {
            throw new BizException(40001, "影像文件 Key 缺失，无法分析");
        }

        String mime = imageMime(media);
        if (mime.isBlank()) {
            throw new BizException(40001, "该文件不是支持的图片格式，无法进行 AI 影像分析");
        }

        long declaredSize = FinanceSupport.longOf(media.get("size"));
        if (declaredSize > maxImageBytes) {
            throw new BizException(40001, "图片超过 " + (maxImageBytes / 1048576) + "MB，暂不支持 AI 分析");
        }

        byte[] bytes = oss.getBytes(fileKey);
        if (bytes == null || bytes.length == 0) {
            throw new BizException(40001, "影像文件内容为空，无法分析");
        }
        if (bytes.length > maxImageBytes) {
            throw new BizException(40001, "图片超过 " + (maxImageBytes / 1048576) + "MB，暂不支持 AI 分析");
        }

        String dataUrl = "data:" + mime + ";base64," + Base64.getEncoder().encodeToString(bytes);
        Map<String, Object> textPart = new LinkedHashMap<>();
        textPart.put("type", "text");
        textPart.put("text", "请分析这张" + (("XRAY".equals(kind)) ? "口腔 X 光片" : "口腔照片")
                + "，只输出一个 JSON 对象；如无法判断请如实说明。不要输出患者身份信息。");
        Map<String, Object> imagePart = new LinkedHashMap<>();
        imagePart.put("type", "image_url");
        Map<String, Object> imageUrl = new LinkedHashMap<>();
        imageUrl.put("url", dataUrl);
        imageUrl.put("detail", "XRAY".equals(kind) ? "high" : "auto");
        imagePart.put("image_url", imageUrl);

        Map<String, Object> body = new LinkedHashMap<>();
        body.put("model", resolvedModel());
        body.put("temperature", mediaTemperature);
        body.put("max_tokens", mediaMaxTokens);
        body.put("stream", false);
        List<Map<String, Object>> messages = new ArrayList<>();
        messages.add(Map.of("role", "system", "content", SYSTEM_PROMPT));
        messages.add(Map.of("role", "user", "content", List.of(textPart, imagePart)));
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

        List<String> findings = stringList(parsed.get("findings"));
        if (findings.isEmpty()) {
            findings = List.of("模型未返回明确的影像所见，请结合临床检查确认");
        }
        String impression = FinanceSupport.str(parsed.get("impression")).trim();
        if (impression.isEmpty()) {
            impression = "模型未给出明确印象，请结合临床检查确认";
        }
        List<String> suggestions = stringList(parsed.get("suggestions"));
        if (suggestions.isEmpty()) {
            suggestions = List.of("建议结合临床检查，由医生综合判断");
        }
        String riskLevel = FinanceSupport.str(parsed.get("riskLevel")).trim();
        if (riskLevel.isEmpty()) {
            riskLevel = "不确定";
        }
        String confidence = FinanceSupport.str(parsed.get("confidence")).trim();
        if (confidence.isEmpty()) {
            confidence = "未评估";
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("engine", engineName());
        out.put("provider", providerName());
        out.put("model", resolvedModel());
        out.put("findings", findings);
        out.put("impression", impression);
        out.put("suggestions", suggestions);
        out.put("riskLevel", riskLevel);
        out.put("confidence", confidence);
        out.put("limitations", stringList(parsed.get("limitations")));
        out.put("usage", apiResp.get("usage"));
        out.put("latencyMs", latencyMs);
        out.put("promptVersion", promptVersion);
        out.put("deidentified", deidentify);
        out.put("imageMime", mime);
        out.put("imageBytes", bytes.length);
        out.put("disclaimer", DISCLAIMER);
        out.put("degraded", false);
        return out;
    }

    /* ---------------- OpenAI 兼容 HTTP ---------------- */

    private Map<String, Object> postOpenAi(Map<String, Object> body) {
        String url = joinUrl(resolvedBaseUrl(), resolvedPath());
        try {
            HttpResponse<String> resp = send(url, body);
            int code = resp.statusCode();
            if (code >= 300) {
                throw httpError(code);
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
            throw new BizException(50302, "AI 模型分析超时，请稍后重试");
        } catch (InterruptedException e) {
            Thread.currentThread().interrupt();
            throw new BizException(50302, "AI 分析被中断，请重试");
        } catch (Exception e) {
            throw new BizException(50302, "AI 影像分析失败，请稍后重试");
        }
    }

    private HttpResponse<String> send(String url, Map<String, Object> body) throws Exception {
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.min(5000, Math.max(1000, mediaTimeoutMs))))
                .build();
        HttpRequest.Builder req = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofMillis(Math.max(1000, mediaTimeoutMs)))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(toJson(body)));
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

    private List<String> stringList(Object o) {
        List<String> list = new ArrayList<>();
        if (o instanceof List<?> l) {
            for (Object x : l) {
                if (x == null) {
                    continue;
                }
                String s = String.valueOf(x).trim();
                if (!s.isEmpty()) {
                    list.add(s);
                }
            }
        } else if (o instanceof String s) {
            for (String part : s.split("\\r?\\n|；|;")) {
                String t = part.trim();
                if (!t.isEmpty()) {
                    list.add(t);
                }
            }
        }
        return list;
    }

    private String imageMime(Map<String, Object> media) {
        String mime = FinanceSupport.str(media.get("mime")).trim().toLowerCase();
        if (mime.startsWith("image/")) {
            return mime;
        }
        String ext = FinanceSupport.str(media.get("ext")).trim().toLowerCase();
        if (ext.isBlank()) {
            String name = FinanceSupport.str(media.get("name"));
            int dot = name.lastIndexOf('.');
            if (dot >= 0) {
                ext = name.substring(dot).toLowerCase();
            }
        }
        return switch (ext) {
            case ".jpg", ".jpeg" -> "image/jpeg";
            case ".png" -> "image/png";
            case ".webp" -> "image/webp";
            case ".gif" -> "image/gif";
            case ".bmp" -> "image/bmp";
            default -> "";
        };
    }

    private String providerName() {
        String base = resolvedBaseUrl().toLowerCase();
        return base.contains("deepseek.com") ? "DeepSeek" : "OpenAI 兼容";
    }

    private String engineName() {
        return providerName() + "（" + resolvedModel() + "）";
    }

    private String resolvedBaseUrl() {
        return notBlank(mediaBaseUrl) ? mediaBaseUrl.trim() : FinanceSupport.str(caseBaseUrl).trim();
    }

    private String resolvedApiKey() {
        return notBlank(mediaApiKey) ? mediaApiKey.trim() : FinanceSupport.str(caseApiKey).trim();
    }

    private String resolvedPath() {
        if (notBlank(mediaOpenAiPath)) {
            return mediaOpenAiPath.trim();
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

    private static boolean notBlank(String s) {
        return s != null && !s.isBlank();
    }
}
