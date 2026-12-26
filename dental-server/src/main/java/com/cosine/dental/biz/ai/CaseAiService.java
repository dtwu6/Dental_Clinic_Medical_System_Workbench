package com.cosine.dental.biz.ai;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.Period;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import com.cosine.dental.biz.finance.FinanceSupport;
import com.cosine.dental.common.BizException;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

/**
 * 医护端「AI 生成/整理病历 + AI 辅助诊断 + 知识沉淀」。
 * <p>mock：本地模板规则；openclaw：病历专用智能体；openai：OpenAI 兼容 Chat Completions（默认主方案）。</p>
 * <p>V2.43/2.44：调用前脱敏、失败自动回退、AI 结果不自动归档。</p>
 */
@Service
public class CaseAiService {

    private static final Logger log = LoggerFactory.getLogger(CaseAiService.class);

    private static final List<String> TEMPLATES = List.of("初诊病历", "复诊记录", "术后随访");

    /** 与病例表单/接口统一的字段键 */
    public static final List<String> AI_FIELDS = List.of(
            "chiefComplaint", "pastHistory", "allergyHistory", "oralExam", "imagingExam",
            "diagnosis", "clinicalDiagnosis", "treatmentPlan", "treatmentRecord", "advice");

    private static final Map<String, String> FIELD_LABELS = Map.ofEntries(
            Map.entry("chiefComplaint", "主诉"),
            Map.entry("pastHistory", "既往史"),
            Map.entry("allergyHistory", "过敏史"),
            Map.entry("oralExam", "口腔检查"),
            Map.entry("imagingExam", "影像学检查"),
            Map.entry("diagnosis", "诊断"),
            Map.entry("clinicalDiagnosis", "临床诊断"),
            Map.entry("treatmentPlan", "治疗计划"),
            Map.entry("treatmentRecord", "处置记录"),
            Map.entry("advice", "医嘱"),
            Map.entry("nextVisitDate", "复诊时间"),
            Map.entry("template", "模板"));

    private static final Map<String, Integer> FIELD_MAX = Map.of(
            "chiefComplaint", 300,
            "pastHistory", 500,
            "allergyHistory", 500,
            "oralExam", 800,
            "imagingExam", 500,
            "diagnosis", 100,
            "clinicalDiagnosis", 500,
            "treatmentPlan", 800,
            "treatmentRecord", 800,
            "advice", 500);

    private static final String SYSTEM_PROMPT = "你是口腔门诊病历书写助手。只允许基于医生提供的关键描述、已填字段和患者年龄/性别/过敏信息做整理、润色与格式化；不得补充未提供的事实（检查所见、既往史、用药等）；缺失信息输出空字符串或\"【待补充】\"并列入 missing；不得编造诊断，但可基于上述信息给出 1-3 个辅助诊断候选（含依据与不确定性说明），必须标注为建议、不能自动成为最终诊断；diagnosisCandidates[].name 只写诊断名称（可含牙位），不要附加“（建议）”“（未确诊）”等说明，依据与不确定性放到 rationale/confidence；医嘱仅可基于已给治疗计划做常规术后注意事项的模板化整理；只输出 JSON。";

    private static final String OUTPUT_SCHEMA = "{\"fields\":{\"chiefComplaint\":\"\",\"pastHistory\":\"\",\"allergyHistory\":\"\",\"oralExam\":\"\",\"imagingExam\":\"\",\"diagnosis\":\"\",\"clinicalDiagnosis\":\"\",\"treatmentPlan\":\"\",\"treatmentRecord\":\"\",\"advice\":\"\"},\"analysis\":{\"template\":\"初诊病历\",\"diagnosisCandidates\":[{\"name\":\"\",\"rationale\":\"\",\"confidence\":\"低/中/高\"}],\"risks\":[\"\"],\"suggestions\":[\"\"],\"missing\":[\"\"]}}";

    private final JdbcTemplate jdbc;
    private final ObjectMapper mapper;
    private final AiConfig config;
    private final FinanceSupport support;

    /* ---------------- 旧 OpenClaw 病历智能体配置（保留兼容） ---------------- */
    @Value("${app.ai.case.agent-id:}")
    private String caseAgentId;

    @Value("${app.ai.case.path:/v1/agents/{agentId}/case-optimize}")
    private String casePath;

    @Value("${app.ai.case.sync-path:/v1/agents/{agentId}/knowledge}")
    private String syncPath;

    @Value("${app.ai.case.mode:}")
    private String caseMode;

    /* ---------------- OpenAI 兼容配置（V2.43/2.44） ---------------- */
    @Value("${app.ai.case.base-url:}")
    private String caseBaseUrl;

    @Value("${app.ai.case.api-key:}")
    private String caseApiKey;

    @Value("${app.ai.case.model:}")
    private String caseModel;

    @Value("${app.ai.case.openai-path:/chat/completions}")
    private String caseOpenAiPath;

    @Value("${app.ai.case.timeout-ms:30000}")
    private int caseTimeoutMs;

    @Value("${app.ai.case.temperature:0.2}")
    private double caseTemperature;

    @Value("${app.ai.case.max-tokens:8192}")
    private int caseMaxTokens;

    @Value("${app.ai.case.deidentify:true}")
    private boolean caseDeidentify;

    @Value("${app.ai.case.prompt-version:case-v1}")
    private String casePromptVersion;

    @Value("${app.ai.case.log-audit:true}")
    private boolean caseLogAudit;

    public CaseAiService(JdbcTemplate jdbc, ObjectMapper mapper, AiConfig config) {
        this.jdbc = jdbc;
        this.mapper = mapper;
        this.config = config;
        this.support = new FinanceSupport(jdbc, mapper);
    }

    public Map<String, Object> settings() {
        String requested = resolvedMode();
        boolean configured = "openai".equals(requested) ? openAiConfigured()
                : ("openclaw".equals(requested) && openClawEnabled());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("enabled", true);
        data.put("mode", configured ? requested : "mock");
        data.put("requestedMode", requested);
        data.put("configured", configured);
        data.put("model", "openai".equals(requested) && configured ? caseModel : "");
        data.put("agentId", "openclaw".equals(requested) && configured ? agentId() : "");
        data.put("templates", TEMPLATES);
        data.put("deidentify", caseDeidentify);
        data.put("disclaimer", "AI 结果与辅助诊断候选仅供参考，需医生确认；不能替代医生诊断。");
        return data;
    }

    /* ---------------- 生成/整理 + 辅助诊断 ---------------- */

    public Map<String, Object> optimize(Long userId, Map<String, Object> body) {
        Long doctorId = doctorIdOf(userId);
        Map<String, Object> fields = stringFields(asMap(body.get("fields")));
        Long patientId = FinanceSupport.longOf(body.get("patientId"));
        Long caseId = FinanceSupport.longOf(body.get("caseId"));
        int age = ageOf(patientId);
        String sex = genderOf(patientId);
        String patientAllergy = allergyOf(patientId);

        /* 患者档案过敏史自动带入（前端也会带入，这里兜底） */
        if (FinanceSupport.str(fields.get("allergyHistory")).isBlank()
                && patientAllergy != null && !patientAllergy.isBlank()) {
            fields.put("allergyHistory", patientAllergy);
        }

        String keyPoints = FinanceSupport.str(body.get("keyPoints")).trim();
        String template = FinanceSupport.str(body.get("template")).trim();
        if (template.isBlank()) {
            template = pickTemplate(fields);
        }

        if (FinanceSupport.str(fields.get("chiefComplaint")).isBlank()
                && FinanceSupport.str(fields.get("diagnosis")).isBlank()
                && FinanceSupport.str(fields.get("treatmentPlan")).isBlank()
                && keyPoints.isBlank()) {
            throw new BizException(40001, "请至少填写主诉、诊断、治疗计划或快速描述后再让 AI 生成");
        }

        Map<String, Object> original = new LinkedHashMap<>(fields);
        Map<String, Object> modelFields = deidentifyFields(fields);
        String modelKeyPoints = caseDeidentify ? maskText(keyPoints) : keyPoints;
        String modelAllergy = caseDeidentify ? maskText(patientAllergy) : patientAllergy;

        String requested = resolvedMode();
        long started = System.currentTimeMillis();
        Map<String, Object> result;
        String used;
        String degradeReason = null;

        if ("openai".equals(requested) && openAiConfigured()) {
            used = "openai";
            result = callOpenAi(modelFields, modelKeyPoints, age, sex, modelAllergy, template, original);
        } else if ("openclaw".equals(requested) && openClawEnabled()) {
            used = "openclaw";
            result = callAgent(userId, doctorId, original, modelFields, modelKeyPoints, age, sex, modelAllergy, template);
        } else {
            used = "mock";
            result = localOptimize(fields, original, age, patientAllergy, template, keyPoints);
            if ("openai".equals(requested) || "openclaw".equals(requested)) {
                degradeReason = "openai".equals(requested) ? "AI 模型未配置完整" : "OpenClaw 未配置完整";
            }
        }

        if (result == null) {
            result = localOptimize(fields, original, age, patientAllergy, template, keyPoints);
            used = "mock";
            degradeReason = "AI 服务暂不可用，已使用本地模板";
        }
        if (Boolean.TRUE.equals(result.get("degraded")) && result.get("degradeReason") != null) {
            degradeReason = FinanceSupport.str(result.get("degradeReason"));
        }
        if (degradeReason != null) {
            result.put("degraded", true);
            result.put("degradeReason", degradeReason);
        }
        if (Boolean.TRUE.equals(result.get("degraded"))) {
            /* 实际内容来自本地模板；requestedMode 仍保留原始请求 */
            used = "mock";
        }

        result.put("engine", used);
        result.put("model", "openai".equals(used) ? caseModel : ("openclaw".equals(used) ? "openclaw" : "local"));
        result.put("requestedMode", requested);
        result.put("at", OffsetDateTime.now().toString());

        if (caseLogAudit) {
            auditCall(userId, doctorId, caseId, patientId, requested, used, result,
                    System.currentTimeMillis() - started);
        }
        return result;
    }

    /* ---------------- 知识沉淀 ---------------- */

    public Map<String, Object> syncKnowledge(Long userId, Map<String, Object> body) {
        Long doctorId = doctorIdOf(userId);
        Long caseId = FinanceSupport.longOf(body.get("caseId"));
        Map<String, Object> caseData = caseId > 0
                ? support.payload("SELECT payload FROM medical_case WHERE id = ?", caseId)
                : asMap(body.get("case"));
        if (caseData == null || caseData.isEmpty()) {
            throw new BizException(40401, "病例不存在");
        }
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("caseId", caseId);
        payload.put("doctorId", doctorId);
        payload.put("patientAge", ageOf(FinanceSupport.longOf(caseData.get("patientId"))));
        payload.put("allergy", allergyOf(FinanceSupport.longOf(caseData.get("patientId"))));
        for (String k : List.of("chiefComplaint", "pastHistory", "allergyHistory", "oralExam", "imagingExam",
                "diagnosis", "clinicalDiagnosis", "treatmentPlan", "treatmentRecord", "advice", "visitDate")) {
            payload.put(k, FinanceSupport.str(caseData.get(k)));
        }
        payload.put("source", "clinic-case");
        payload.put("at", OffsetDateTime.now().toString());

        boolean ok = true;
        String mode = openClawEnabled() ? "openclaw" : "queue";
        if (openClawEnabled()) {
            try {
                postAgent(syncPath, payload);
            } catch (Exception e) {
                ok = false;
                log.warn("病例知识沉淀失败：{}", e.getMessage());
            }
        }
        /* 本地留痕：无论是否推送成功都记一笔，便于后续重放 */
        Map<String, Object> log = new LinkedHashMap<>();
        log.put("userId", userId);
        log.put("username", "");
        log.put("role", "DOCTOR");
        log.put("module", "病例AI");
        log.put("action", "SYNC_KNOWLEDGE");
        log.put("target", "case#" + caseId);
        log.put("detail", (ok ? "已推送" : "推送失败待重试") + " · " + mode);
        log.put("createdAt", OffsetDateTime.now().toString());
        insertOpLog(log);

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("synced", ok);
        data.put("mode", mode);
        data.put("caseId", caseId);
        return data;
    }

    /* ---------------- OpenAI 兼容调用 ---------------- */

    private Map<String, Object> callOpenAi(Map<String, Object> modelFields, String keyPoints, int age, String sex,
                                           String allergy, String template, Map<String, Object> original) {
        try {
            Map<String, Object> ctx = new LinkedHashMap<>();
            ctx.put("template", template);
            ctx.put("keyPoints", keyPoints);
            Map<String, Object> patient = new LinkedHashMap<>();
            patient.put("age", age);
            patient.put("sex", sex);
            patient.put("allergy", allergy == null ? "" : allergy);
            ctx.put("patient", patient);
            ctx.put("fields", modelFields);
            ctx.put("outputSchema", OUTPUT_SCHEMA);

            Map<String, Object> body = new LinkedHashMap<>();
            body.put("model", caseModel);
            body.put("temperature", caseTemperature);
            body.put("max_tokens", caseMaxTokens);
            body.put("stream", false);
            List<Map<String, Object>> messages = new ArrayList<>();
            messages.add(Map.of("role", "system", "content", SYSTEM_PROMPT));
            messages.add(Map.of("role", "user", "content",
                    "请根据以下信息生成规范口腔门诊病历，只输出 JSON：" + toJson(ctx)));
            body.put("messages", messages);

            Map<String, Object> apiResp = postOpenAi(body);
            String content = extractContent(apiResp);
            Map<String, Object> parsed;
            try {
                parsed = parseJsonObject(content);
            } catch (Exception e) {
                throw new IllegalStateException("模型返回内容不是有效 JSON");
            }

            Map<String, Object> rawFields = parsed.get("fields") instanceof Map<?, ?>
                    ? asMap(parsed.get("fields")) : parsed;
            Map<String, Object> rawAnalysis = parsed.get("analysis") instanceof Map<?, ?>
                    ? asMap(parsed.get("analysis")) : new LinkedHashMap<>();

            Map<String, Object> outFields = mergeFields(original, rawFields);
            /* AI 不自动写入诊断：诊断只作为候选，由医生手动采用 */
            outFields.put("diagnosis", FinanceSupport.str(original.get("diagnosis")));

            List<Map<String, Object>> candidates = diagnosisCandidates(rawAnalysis.get("diagnosisCandidates"));
            if (candidates.isEmpty()) {
                candidates = diagnosisCandidates(parsed.get("diagnosisCandidates"));
            }
            String resolvedTemplate = template.isBlank()
                    ? FinanceSupport.str(rawAnalysis.get("template")).trim() : template;
            if (resolvedTemplate.isBlank()) {
                resolvedTemplate = pickTemplate(outFields);
            }

            Map<String, Object> analysis = evaluate(outFields, original, age, allergy, resolvedTemplate, candidates);
            mergeStrings(analysis, "risks", rawAnalysis.get("risks"));
            mergeStrings(analysis, "suggestions", rawAnalysis.get("suggestions"));
            mergeMissing(analysis, rawAnalysis.get("missing"));

            Map<String, Object> out = new LinkedHashMap<>();
            out.put("fields", outFields);
            out.put("analysis", analysis);
            out.put("original", original);
            out.put("degraded", false);
            out.put("usage", apiResp.get("usage"));
            return out;
        } catch (Exception e) {
            log.warn("AI 病历生成失败，回退本地模板：{}", e.getMessage());
            Map<String, Object> fallback = localOptimize(original, original, age,
                    FinanceSupport.str(original.get("allergyHistory")), template, keyPoints);
            fallback.put("degraded", true);
            fallback.put("degradeReason", degradeReason(e));
            return fallback;
        }
    }

    private Map<String, Object> postOpenAi(Map<String, Object> body) throws Exception {
        String url = joinUrl(caseBaseUrl, caseOpenAiPath);
        Map<String, Object> payload = new LinkedHashMap<>(body);
        payload.put("response_format", Map.of("type", "json_object"));
        HttpResponse<String> resp = sendOpenAi(url, payload);
        /* 兼容不支持 response_format 的 OpenAI 兼容服务 */
        if (resp.statusCode() == 400 || resp.statusCode() == 422) {
            payload.remove("response_format");
            resp = sendOpenAi(url, payload);
        }
        if (resp.statusCode() >= 300) {
            throw new IllegalStateException("AI 接口返回 HTTP " + resp.statusCode());
        }
        try {
            return mapper.readValue(resp.body(), new TypeReference<LinkedHashMap<String, Object>>() {
            });
        } catch (Exception e) {
            throw new IllegalStateException("AI 接口响应异常");
        }
    }

    private HttpResponse<String> sendOpenAi(String url, Map<String, Object> payload) throws Exception {
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.min(5000, Math.max(1000, caseTimeoutMs))))
                .build();
        HttpRequest.Builder req = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofMillis(Math.max(1000, caseTimeoutMs)))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(toJson(payload)));
        if (caseApiKey != null && !caseApiKey.isBlank()) {
            req.header("Authorization", "Bearer " + caseApiKey);
        }
        return client.send(req.build(), HttpResponse.BodyHandlers.ofString());
    }

    private String extractContent(Map<String, Object> apiResp) {
        Object choicesObj = apiResp.get("choices");
        if (!(choicesObj instanceof List<?> choices) || choices.isEmpty()) {
            throw new IllegalStateException("AI 返回缺少 choices");
        }
        Object first = choices.get(0);
        Map<String, Object> choice = first instanceof Map<?, ?> ? asMap(first) : new LinkedHashMap<>();
        Object messageObj = choice.get("message");
        Map<String, Object> message = messageObj instanceof Map<?, ?> ? asMap(messageObj) : new LinkedHashMap<>();
        Object content = message.get("content");
        if (content == null) {
            content = choice.get("text");
        }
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
        throw new IllegalStateException("AI 返回内容为空");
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

    /* ---------------- OpenClaw（兼容保留） ---------------- */

    private Map<String, Object> callAgent(Long userId, Long doctorId, Map<String, Object> original,
                                          Map<String, Object> modelFields, String keyPoints, int age, String sex,
                                          String allergy, String template) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("agentId", agentId());
        payload.put("task", "case-optimize");
        payload.put("doctorId", doctorId);
        Map<String, Object> patient = new LinkedHashMap<>();
        patient.put("age", age);
        patient.put("sex", sex);
        patient.put("allergy", allergy == null ? "" : allergy);
        payload.put("patient", patient);
        payload.put("template", template);
        payload.put("keyPoints", keyPoints);
        payload.put("fields", modelFields);
        payload.put("templates", TEMPLATES);
        payload.put("locale", "zh-CN");
        payload.put("returnAnalysis", true);
        try {
            Map<String, Object> res = postAgent(casePath, payload);
            Map<String, Object> rawFields = res.get("fields") instanceof Map<?, ?>
                    ? asMap(res.get("fields")) : new LinkedHashMap<>();
            Map<String, Object> rawAnalysis = res.get("analysis") instanceof Map<?, ?>
                    ? asMap(res.get("analysis")) : new LinkedHashMap<>();
            Map<String, Object> outFields = mergeFields(original, rawFields);
            outFields.put("diagnosis", FinanceSupport.str(original.get("diagnosis")));
            List<Map<String, Object>> candidates = diagnosisCandidates(rawAnalysis.get("diagnosisCandidates"));
            Map<String, Object> analysis = evaluate(outFields, original, age, allergy, template, candidates);
            mergeStrings(analysis, "risks", rawAnalysis.get("risks"));
            mergeStrings(analysis, "suggestions", rawAnalysis.get("suggestions"));
            mergeMissing(analysis, rawAnalysis.get("missing"));
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("fields", outFields);
            out.put("analysis", analysis);
            out.put("original", original);
            out.put("degraded", false);
            return out;
        } catch (Exception e) {
            log.warn("病历智能体调用失败，回退本地模板：{}", e.getMessage());
            Map<String, Object> fallback = localOptimize(original, original, age,
                    FinanceSupport.str(original.get("allergyHistory")), template, keyPoints);
            fallback.put("degraded", true);
            fallback.put("degradeReason", degradeReason(e));
            return fallback;
        }
    }

    private Map<String, Object> postAgent(String pathTemplate, Map<String, Object> payload) throws Exception {
        String path = pathTemplate.replace("{agentId}", agentId());
        String url = config.getBaseUrl().replaceAll("/$", "") + path;
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(Math.min(5000, config.getTimeoutMs())))
                .build();
        HttpRequest.Builder req = HttpRequest.newBuilder()
                .uri(URI.create(url))
                .timeout(Duration.ofMillis(config.getTimeoutMs()))
                .header("Content-Type", "application/json")
                .POST(HttpRequest.BodyPublishers.ofString(toJson(payload)));
        if (config.getApiKey() != null && !config.getApiKey().isBlank()) {
            req.header("Authorization", "Bearer " + config.getApiKey());
        }
        HttpResponse<String> resp = client.send(req.build(), HttpResponse.BodyHandlers.ofString());
        if (resp.statusCode() >= 300) {
            throw new IllegalStateException("智能体返回 HTTP " + resp.statusCode());
        }
        return mapper.readValue(resp.body(), new TypeReference<LinkedHashMap<String, Object>>() {
        });
    }

    /* ---------------- 本地模板（降级/演示） ---------------- */

    private Map<String, Object> localOptimize(Map<String, Object> fields, Map<String, Object> original,
                                              int age, String patientAllergy, String template, String keyPoints) {
        Map<String, Object> outFields = new LinkedHashMap<>();
        String chief = FinanceSupport.str(fields.get("chiefComplaint")).trim();
        /* 降级模式下，快速描述可作为主诉草稿，避免「填了关键描述却什么都没生成」 */
        if (chief.isEmpty() && keyPoints != null && !keyPoints.isBlank()) {
            chief = keyPoints.trim();
        }
        String past = FinanceSupport.str(fields.get("pastHistory")).trim();
        String allergy = FinanceSupport.str(fields.get("allergyHistory")).trim();
        String oral = FinanceSupport.str(fields.get("oralExam")).trim();
        String imaging = FinanceSupport.str(fields.get("imagingExam")).trim();
        String diag = FinanceSupport.str(fields.get("diagnosis")).trim();
        String clinical = FinanceSupport.str(fields.get("clinicalDiagnosis")).trim();
        String plan = FinanceSupport.str(fields.get("treatmentPlan")).trim();
        String record = FinanceSupport.str(fields.get("treatmentRecord")).trim();
        String advice = FinanceSupport.str(fields.get("advice")).trim();

        if (allergy.isEmpty() && patientAllergy != null) {
            allergy = patientAllergy.trim();
        }
        String adviceOut = advice.isEmpty() ? localAdvice(plan) : normalizePunct(advice);

        outFields.put("chiefComplaint", normalizePunct(chief));
        outFields.put("pastHistory", normalizePunct(past));
        outFields.put("allergyHistory", normalizePunct(allergy));
        outFields.put("oralExam", normalizePunct(oral));
        outFields.put("imagingExam", normalizePunct(imaging));
        outFields.put("diagnosis", diag);
        outFields.put("clinicalDiagnosis", normalizePunct(clinical));
        outFields.put("treatmentPlan", formatNumbered(plan));
        outFields.put("treatmentRecord", formatNumbered(record));
        outFields.put("advice", adviceOut);

        /* 本地降级时使用规则给出候选诊断，明确标注为本地规则；真实模型路径由模型给出 */
        List<Map<String, Object>> candidates = localDiagnosisCandidates(diag, chief, clinical, oral, imaging, keyPoints);
        Map<String, Object> analysis = evaluate(outFields, original, age, allergy, template, candidates);
        if (candidates.size() > 0) {
            analysis.put("diagnosisLocalRule", true);
        }

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("fields", outFields);
        out.put("analysis", analysis);
        out.put("original", original);
        out.put("degraded", Boolean.FALSE);
        return out;
    }

    /* ---------------- 质量检查 ---------------- */

    private Map<String, Object> evaluate(Map<String, Object> fields, Map<String, Object> original, int age,
                                         String patientAllergy, String template,
                                         List<Map<String, Object>> candidates) {
        List<Map<String, Object>> checks = new ArrayList<>();
        int score = 0;
        score += check(checks, "主诉", fields.get("chiefComplaint"), 20);
        score += check(checks, "既往史", fields.get("pastHistory"), 5);
        score += check(checks, "过敏史", fields.get("allergyHistory"), 5);
        score += check(checks, "口腔检查", fields.get("oralExam"), 15);
        score += check(checks, "诊断", fields.get("diagnosis"), 20);
        score += check(checks, "治疗计划", fields.get("treatmentPlan"), 25);
        score += check(checks, "医嘱", fields.get("advice"), 10);

        List<String> missing = new ArrayList<>();
        for (Map<String, Object> c : checks) {
            if (Boolean.FALSE.equals(c.get("ok"))) {
                missing.add(String.valueOf(c.get("name")));
            }
        }

        List<String> risks = new ArrayList<>();
        String allergy = FinanceSupport.str(fields.get("allergyHistory")).trim();
        if (allergy.isEmpty()) {
            allergy = patientAllergy == null ? "" : patientAllergy.trim();
        }
        if (!allergy.isEmpty() && !"无".equals(allergy) && !"未登记".equals(allergy)) {
            risks.add("患者有过敏史（" + allergy.replaceAll("[。；;\\s]+$", "") + "），用药与材料选择需规避");
        }
        if (age >= 65) {
            risks.add("高龄患者，注意全身用药与心血管风险，必要时监测血压");
        }
        String plan = FinanceSupport.str(fields.get("treatmentPlan"));
        if (containsAny(plan, "拔牙", "种植", "手术")) {
            risks.add("涉及有创操作，术前需确认凝血功能与感染控制");
        }

        List<String> suggestions = new ArrayList<>();
        for (String m : missing) {
            suggestions.add("「" + m + "」为空，建议补充");
        }
        if (FinanceSupport.str(fields.get("imagingExam")).isBlank()) {
            suggestions.add("建议补充影像学检查所见（X光/CBCT）");
        }
        if (FinanceSupport.str(fields.get("treatmentRecord")).isBlank()) {
            suggestions.add("建议补充本次处置记录");
        }
        if (containsAny(plan, "根管")) {
            suggestions.add("根管治疗建议记录工作长度、锉号与充填材料");
        }
        if (containsAny(plan, "冠", "修复")) {
            suggestions.add("修复前建议确认咬合空间与对颌牙情况");
        }
        if (containsAny(plan, "拔牙", "种植", "手术")
                && FinanceSupport.str(fields.get("imagingExam")).isBlank()) {
            suggestions.add("有创操作前建议确认影像学检查结果");
        }
        if (!plan.isBlank() && !containsAny(plan, "复诊", "随访", "复查")) {
            suggestions.add("治疗计划缺少复诊安排，建议补充时间节点");
        }

        List<String> aiFilled = new ArrayList<>();
        for (String key : AI_FIELDS) {
            String before = FinanceSupport.str(original.get(key)).trim();
            String after = FinanceSupport.str(fields.get(key)).trim();
            if (!hasText(before) && hasText(after)) {
                aiFilled.add(key);
            }
        }

        Map<String, Object> analysis = new LinkedHashMap<>();
        analysis.put("completeness", score);
        analysis.put("template", template);
        analysis.put("checks", checks);
        analysis.put("missing", missing);
        analysis.put("risks", risks);
        analysis.put("suggestions", suggestions);
        analysis.put("aiFilled", aiFilled);
        analysis.put("diagnosisCandidates", candidates);
        return analysis;
    }

    private int check(List<Map<String, Object>> list, String name, Object value, int weight) {
        boolean ok = hasText(value);
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("name", name);
        item.put("ok", ok);
        item.put("weight", weight);
        list.add(item);
        return ok ? weight : 0;
    }

    /* ---------------- 辅助诊断候选（本地规则 + 规范化） ---------------- */

    private List<Map<String, Object>> localDiagnosisCandidates(String diag, String chief, String clinical,
                                                               String oral, String imaging, String keyPoints) {
        String text = String.join(" ", safe(chief), safe(clinical), safe(oral), safe(imaging), safe(keyPoints));
        List<Map<String, Object>> list = new ArrayList<>();
        if (containsAny(text, "夜间痛", "自发痛", "冷热", "激发痛", "穿髓", "牙髓")) {
            addCandidate(list, "牙髓炎", "存在牙髓受累相关表现（冷热/自发痛、夜间痛、穿髓等），建议结合牙髓活力测试", "中", "local-rule");
        }
        if (containsAny(text, "根尖", "叩痛", "瘘管")) {
            addCandidate(list, "根尖周炎", "存在根尖周相关表现（叩痛、瘘管等），建议结合影像学确认", "中", "local-rule");
        }
        if (containsAny(text, "松动", "牙周", "探诊深度", "牙龈出血", "牙周袋")) {
            addCandidate(list, "牙周炎", "存在牙周相关表现，建议记录探诊深度与松动度", "中", "local-rule");
        }
        if (containsAny(text, "龋", "龋坏", "龋洞")) {
            addCandidate(list, "龋病", "存在龋坏相关描述，建议结合影像学判断深度", "中", "local-rule");
        }
        if (containsAny(text, "智齿", "冠周")) {
            addCandidate(list, "智齿冠周炎", "存在智齿/冠周相关描述，建议结合口内检查确认", "中", "local-rule");
        }
        if (containsAny(text, "缺失", "缺牙", "牙列缺损")) {
            addCandidate(list, "牙列缺损", "存在牙列缺损相关描述，建议结合修复评估", "中", "local-rule");
        }
        if (containsAny(text, "不齐", "拥挤", "错颌", "错牙合")) {
            addCandidate(list, "错颌畸形", "存在错颌/拥挤相关描述，建议结合正畸评估", "中", "local-rule");
        }
        if (list.isEmpty() && diag != null && !diag.isBlank()) {
            addCandidate(list, diag, "医生已填写诊断，建议结合检查确认", "高", "doctor");
        }
        return list;
    }

    private void addCandidate(List<Map<String, Object>> list, String name, String rationale,
                              String confidence, String source) {
        if (name == null || name.isBlank() || list.size() >= 3) {
            return;
        }
        String clean = cleanCandidateName(name);
        if (clean.isBlank()) {
            return;
        }
        for (Map<String, Object> existing : list) {
            if (clean.equals(existing.get("name"))) {
                return;
            }
        }
        Map<String, Object> item = new LinkedHashMap<>();
        item.put("name", clean);
        item.put("rationale", rationale == null ? "" : rationale);
        item.put("confidence", confidence == null || confidence.isBlank() ? "未标注" : confidence);
        item.put("source", source == null ? "local-rule" : source);
        list.add(item);
    }

    private List<Map<String, Object>> diagnosisCandidates(Object raw) {
        List<Map<String, Object>> list = new ArrayList<>();
        if (raw == null) {
            return list;
        }
        List<Object> items = new ArrayList<>();
        if (raw instanceof List<?> l) {
            items.addAll(l);
        } else {
            items.add(raw);
        }
        for (Object item : items) {
            if (list.size() >= 3) {
                break;
            }
            if (item instanceof Map<?, ?> m) {
                Map<String, Object> mm = asMap(m);
                String name = FinanceSupport.str(mm.get("name"));
                if (name.isBlank()) {
                    name = FinanceSupport.str(mm.get("diagnosis"));
                }
                String rationale = FinanceSupport.str(mm.get("rationale"));
                if (rationale.isBlank()) {
                    rationale = FinanceSupport.str(mm.get("reason"));
                }
                String confidence = FinanceSupport.str(mm.get("confidence"));
                addCandidate(list, name, rationale, confidence, "ai");
            } else if (item != null) {
                addCandidate(list, String.valueOf(item), "", "未标注", "ai");
            }
        }
        return list;
    }

    private String cleanCandidateName(String name) {
        if (name == null) {
            return "";
        }
        String s = name.trim();
        s = s.replaceFirst("^(初步诊断|辅助诊断|诊断|考虑|拟诊)\\s*[:：]?\\s*", "");
        s = s.replaceAll("\\s*[（(][^（）()]*(建议|未确诊|辅助|待排|排除|可能)[^（）()]*[）)]\\s*", "");
        s = s.trim();
        return s.length() > 100 ? s.substring(0, 100) : s;
    }

    /* ---------------- 本地格式化 ---------------- */

    private String localAdvice(String plan) {
        String p = plan == null ? "" : plan;
        if (containsAny(p, "拔牙", "种植", "手术")) {
            return "1. 术后 24 小时内避免漱口、吸吮及剧烈运动；\n2. 避免烟酒与辛辣饮食；\n3. 出血不止、肿胀加重或发热请及时就诊。";
        }
        if (containsAny(p, "根管")) {
            return "1. 治疗期间避免患侧咀嚼硬物；\n2. 按约定时间复诊；\n3. 如出现肿胀、发热请及时就诊。";
        }
        if (containsAny(p, "洁牙", "洗牙")) {
            return "1. 洁牙后 24 小时内避免深色饮食，当天不要用力漱口；\n2. 保持口腔卫生，按时刷牙、使用牙线。";
        }
        return "1. 保持口腔卫生，餐后漱口；\n2. 如出现明显肿痛、发热，请及时复诊。";
    }

    private String formatNumbered(String text) {
        String s = normalizePunct(text);
        if (s.isEmpty() || s.matches("(?s).*\\d\\s*[.、].*")) {
            return s;
        }
        String[] parts = s.split("[；;。\\n]+");
        List<String> items = new ArrayList<>();
        for (String part : parts) {
            String t = part.trim();
            if (!t.isEmpty()) {
                items.add(t);
            }
        }
        if (items.size() <= 1) {
            return s;
        }
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < items.size(); i++) {
            if (i > 0) {
                sb.append('\n');
            }
            sb.append(i + 1).append(". ").append(items.get(i));
        }
        return sb.toString();
    }

    private String pickTemplate(Map<String, Object> fields) {
        String diag = FinanceSupport.str(fields.get("diagnosis"));
        String plan = FinanceSupport.str(fields.get("treatmentPlan"));
        if (containsAny(plan, "复诊", "随访") && !containsAny(plan, "根管", "拔牙")) {
            return "复诊记录";
        }
        if (containsAny(diag + plan, "拔牙", "种植", "手术")) {
            return "术后随访";
        }
        return "初诊病历";
    }

    /* ---------------- 脱敏 ---------------- */

    private Map<String, Object> stringFields(Map<String, Object> src) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (String key : AI_FIELDS) {
            out.put(key, truncate(FinanceSupport.str(src.get(key)).trim(), FIELD_MAX.getOrDefault(key, 800)));
        }
        return out;
    }

    private Map<String, Object> deidentifyFields(Map<String, Object> fields) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (String key : AI_FIELDS) {
            String v = FinanceSupport.str(fields.get(key));
            if (caseDeidentify) {
                v = maskText(v);
            }
            out.put(key, v);
        }
        return out;
    }

    private String maskText(String text) {
        if (text == null) {
            return "";
        }
        String s = text.replaceAll("1[3-9]\\d{9}", "[手机号]");
        s = s.replaceAll("\\d{17}[\\dXx]", "[证件号]");
        return s;
    }

    private Map<String, Object> mergeFields(Map<String, Object> original, Map<String, Object> aiFields) {
        Map<String, Object> out = new LinkedHashMap<>();
        for (String key : AI_FIELDS) {
            String before = FinanceSupport.str(original.get(key)).trim();
            String after = FinanceSupport.str(aiFields.get(key)).trim();
            if (isPlaceholder(after)) {
                after = before.isEmpty() ? "" : before;
            } else if (after.isEmpty() && !before.isEmpty()) {
                after = before;
            }
            out.put(key, truncate(after, FIELD_MAX.getOrDefault(key, 800)));
        }
        return out;
    }

    private void mergeStrings(Map<String, Object> analysis, String key, Object add) {
        Set<String> merged = new LinkedHashSet<>();
        Object current = analysis.get(key);
        if (current instanceof List<?> l) {
            for (Object o : l) {
                if (o != null && !String.valueOf(o).isBlank()) {
                    merged.add(String.valueOf(o));
                }
            }
        }
        if (add instanceof List<?> l) {
            for (Object o : l) {
                if (o != null && !String.valueOf(o).isBlank()) {
                    merged.add(String.valueOf(o));
                }
            }
        } else if (add != null && !String.valueOf(add).isBlank()) {
            merged.add(String.valueOf(add));
        }
        analysis.put(key, new ArrayList<>(merged));
    }

    /** 模型可能把 missing 写成字段键（如 imagingExam），统一映射为中文标签。 */
    private void mergeMissing(Map<String, Object> analysis, Object add) {
        Set<String> merged = new LinkedHashSet<>();
        for (String s : toStringList(analysis.get("missing"))) {
            String t = localizeFieldKeys(s);
            if (!t.isBlank()) {
                merged.add(t);
            }
        }
        for (String s : toStringList(add)) {
            String t = localizeFieldKeys(s == null ? "" : s.trim());
            if (t.isBlank()) {
                continue;
            }
            merged.add(t);
        }
        analysis.put("missing", new ArrayList<>(merged));
    }

    /** 将模型 missing 中出现的字段键替换为中文显示名（长键优先，避免子串误替换）。 */
    private String localizeFieldKeys(String text) {
        if (text == null) {
            return "";
        }
        String s = text;
        List<String> keys = new ArrayList<>(FIELD_LABELS.keySet());
        keys.sort((a, b) -> b.length() - a.length());
        for (String k : keys) {
            s = s.replace(k, FIELD_LABELS.get(k));
        }
        return s.trim();
    }

    private List<String> toStringList(Object o) {
        List<String> list = new ArrayList<>();
        if (o instanceof List<?> l) {
            for (Object x : l) {
                if (x != null) {
                    list.add(String.valueOf(x));
                }
            }
        } else if (o != null) {
            list.add(String.valueOf(o));
        }
        return list;
    }

    /* ---------------- 审计 ---------------- */

    private void auditCall(Long userId, Long doctorId, Long caseId, Long patientId, String requested,
                           String used, Map<String, Object> result, long latencyMs) {
        try {
            Map<String, Object> analysis = asMap(result.get("analysis"));
            Object usage = result.get("usage");
            String tokens = "";
            if (usage instanceof Map<?, ?> m) {
                Map<String, Object> um = asMap(m);
                if (um.get("total_tokens") != null) {
                    tokens = " tokens=" + um.get("total_tokens");
                } else if (um.get("prompt_tokens") != null || um.get("completion_tokens") != null) {
                    tokens = " tokens=" + FinanceSupport.str(um.get("prompt_tokens")) + "+"
                            + FinanceSupport.str(um.get("completion_tokens"));
                }
            }
            String target = caseId != null && caseId > 0
                    ? "case#" + caseId : (patientId != null && patientId > 0 ? "patient#" + patientId : "case-new");
            boolean degraded = Boolean.TRUE.equals(result.get("degraded"));
            String detail = "engine=" + used
                    + " requested=" + requested
                    + " model=" + ("openai".equals(used) ? caseModel : used)
                    + " degraded=" + degraded
                    + " " + latencyMs + "ms"
                    + (analysis.get("completeness") != null ? " score=" + analysis.get("completeness") : "")
                    + " template=" + FinanceSupport.str(analysis.get("template"))
                    + tokens;
            if (degraded) {
                detail += " reason=" + FinanceSupport.str(result.get("degradeReason"));
            }
            if (detail.length() > 240) {
                detail = detail.substring(0, 240);
            }
            Map<String, Object> audit = new LinkedHashMap<>();
            audit.put("doctorId", doctorId);
            audit.put("caseId", caseId == null ? 0 : caseId);
            audit.put("patientId", patientId == null ? 0 : patientId);
            audit.put("requestedMode", requested);
            audit.put("requestedModel", caseModel);
            audit.put("engine", used);
            audit.put("model", "openai".equals(used) ? caseModel : used);
            audit.put("promptVersion", casePromptVersion);
            audit.put("degraded", degraded);
            if (degraded) {
                audit.put("degradeReason", FinanceSupport.str(result.get("degradeReason")));
            }
            audit.put("latencyMs", latencyMs);
            audit.put("usage", usage == null ? Map.of() : usage);
            audit.put("template", FinanceSupport.str(analysis.get("template")));
            audit.put("completeness", analysis.get("completeness"));
            Object dx = analysis.get("diagnosisCandidates");
            audit.put("diagnosisCandidateCount", dx instanceof List<?> l ? l.size() : 0);
            Map<String, Object> log = new LinkedHashMap<>();
            log.put("userId", userId);
            log.put("username", "");
            log.put("role", "DOCTOR");
            log.put("module", "病例AI");
            log.put("action", "CASE_OPTIMIZE");
            log.put("target", target);
            log.put("detail", detail);
            log.put("createdAt", OffsetDateTime.now().toString());
            log.put("payload", audit);
            insertOpLog(log);
        } catch (Exception e) {
            log.warn("AI 病历审计写入失败：{}", e.getMessage());
        }
    }

    private void insertOpLog(Map<String, Object> log) {
        Long id = support.nextId("op_log");
        jdbc.update("INSERT INTO op_log (id, user_id, username, role, module, action, target, detail, created_at, payload) "
                        + "VALUES (?,?,?,?,?,?,?,?,?,?)",
                id,
                FinanceSupport.longOf(log.get("userId")),
                FinanceSupport.str(log.get("username")),
                FinanceSupport.str(log.get("role")),
                FinanceSupport.str(log.get("module")),
                FinanceSupport.str(log.get("action")),
                FinanceSupport.str(log.get("target")),
                FinanceSupport.str(log.get("detail")),
                FinanceSupport.str(log.get("createdAt")),
                toJson(log));
    }

    /* ---------------- 配置/工具 ---------------- */

    private String resolvedMode() {
        String mode = (caseMode == null || caseMode.isBlank()) ? config.getMode() : caseMode;
        if (mode == null || mode.isBlank()) {
            return "mock";
        }
        mode = mode.trim().toLowerCase();
        if ("openai".equals(mode) || "openclaw".equals(mode)) {
            return mode;
        }
        return "mock";
    }

    private boolean openAiConfigured() {
        return caseBaseUrl != null && !caseBaseUrl.isBlank()
                && caseApiKey != null && !caseApiKey.isBlank()
                && caseModel != null && !caseModel.isBlank();
    }

    private boolean openClawEnabled() {
        String mode = resolvedMode();
        return "openclaw".equals(mode)
                && config.getBaseUrl() != null && !config.getBaseUrl().isBlank()
                && !agentId().isBlank();
    }

    private String agentId() {
        return caseAgentId == null || caseAgentId.isBlank() ? config.getAgentId() : caseAgentId;
    }

    private String joinUrl(String base, String path) {
        String b = base == null ? "" : base.replaceAll("/+$", "");
        String p = path == null || path.isBlank() ? "/chat/completions" : path;
        if (!p.startsWith("/")) {
            p = "/" + p;
        }
        return b + p;
    }

    private String degradeReason(Exception e) {
        if (e instanceof java.net.http.HttpTimeoutException) {
            return "模型请求超时，请稍后重试";
        }
        String m = e.getMessage() == null ? "" : e.getMessage();
        if (m.contains("HTTP 401")) {
            return "模型服务鉴权失败，请联系管理员检查 API Key";
        }
        if (m.contains("HTTP 403")) {
            return "模型服务无权限，请联系管理员";
        }
        if (m.contains("HTTP 404")) {
            return "模型或接口地址不正确，请联系管理员";
        }
        if (m.contains("HTTP 429")) {
            return "模型服务繁忙，请稍后重试";
        }
        if (m.matches(".*HTTP 5\\d\\d.*")) {
            return "模型服务暂时不可用，请稍后重试";
        }
        if (m.contains("有效 JSON")) {
            return "模型返回内容格式异常，已使用本地模板";
        }
        if (m.contains("缺少 choices") || m.contains("内容为空") || m.contains("响应异常")) {
            return "模型服务返回异常，已使用本地模板";
        }
        if (m.isBlank()) {
            return "AI 服务暂不可用";
        }
        return m.length() > 120 ? m.substring(0, 120) : m;
    }

    private String normalizePunct(String text) {
        if (text == null) {
            return "";
        }
        String s = text.trim().replaceAll("[，,、]+", "，").replaceAll("。+", "。");
        if (!s.isEmpty() && !s.endsWith("。") && !s.endsWith("；") && !s.endsWith("：")) {
            s += "。";
        }
        return s;
    }

    private boolean containsAny(String text, String... keys) {
        if (text == null) {
            return false;
        }
        for (String k : keys) {
            if (text.contains(k)) {
                return true;
            }
        }
        return false;
    }

    private static String safe(String s) {
        return s == null ? "" : s;
    }

    private static boolean isPlaceholder(String s) {
        if (s == null) {
            return false;
        }
        String t = s.trim();
        return t.equals("【待补充】") || t.equals("待补充")
                || t.startsWith("【待补充】") || t.startsWith("待补充");
    }

    private static boolean hasText(Object value) {
        if (value == null) {
            return false;
        }
        String s = String.valueOf(value).trim();
        return !s.isEmpty() && !isPlaceholder(s);
    }

    private String truncate(String s, int max) {
        if (s == null) {
            return "";
        }
        return s.length() > max ? s.substring(0, max) : s;
    }

    private Long doctorIdOf(Long userId) {
        List<Long> ids = jdbc.query("SELECT id FROM doctor WHERE user_id = ?", (rs, i) -> rs.getLong(1), userId);
        if (ids.isEmpty()) {
            throw new BizException(40301, "当前账号未绑定医生档案");
        }
        return ids.get(0);
    }

    private int ageOf(Long patientId) {
        if (patientId == null || patientId <= 0) {
            return 0;
        }
        List<String> rows = jdbc.query("SELECT birthday FROM patient WHERE id = ?",
                (rs, i) -> rs.getString(1), patientId);
        if (rows.isEmpty() || rows.get(0) == null || rows.get(0).isBlank()) {
            return 0;
        }
        try {
            LocalDate b = LocalDate.parse(rows.get(0));
            return Period.between(b, LocalDate.now()).getYears();
        } catch (Exception e) {
            return 0;
        }
    }

    private String genderOf(Long patientId) {
        if (patientId == null || patientId <= 0) {
            return "未知";
        }
        List<Integer> rows = jdbc.query("SELECT gender FROM patient WHERE id = ?",
                (rs, i) -> rs.getInt(1), patientId);
        if (rows.isEmpty()) {
            return "未知";
        }
        int g = rows.get(0);
        return g == 1 ? "男" : (g == 2 ? "女" : "未知");
    }

    private String allergyOf(Long patientId) {
        if (patientId == null || patientId <= 0) {
            return "";
        }
        List<String> rows = jdbc.query("SELECT allergy FROM patient WHERE id = ?",
                (rs, i) -> rs.getString(1), patientId);
        return rows.isEmpty() || rows.get(0) == null ? "" : rows.get(0);
    }

    private Map<String, Object> asMap(Object o) {
        Map<String, Object> m = new LinkedHashMap<>();
        if (o instanceof Map<?, ?> src) {
            src.forEach((k, v) -> m.put(String.valueOf(k), v));
        }
        return m;
    }

    private String toJson(Object o) {
        try {
            return mapper.writeValueAsString(o);
        } catch (Exception e) {
            throw new IllegalStateException("JSON 序列化失败", e);
        }
    }
}
