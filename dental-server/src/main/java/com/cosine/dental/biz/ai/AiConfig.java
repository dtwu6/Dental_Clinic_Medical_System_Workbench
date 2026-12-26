package com.cosine.dental.biz.ai;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * AI 助手配置：本地规则 or OpenClaw 智能体。
 * <p>切换只改环境变量，不动代码。</p>
 */
@Component
public class AiConfig {

    /** mock | openclaw */
    @Value("${app.ai.mode:mock}")
    private String mode;

    @Value("${app.ai.name:余小弦}")
    private String name;

    @Value("${app.ai.avatar:/assets/ai-robot.webp}")
    private String avatar;

    @Value("${app.ai.openclaw.base-url:}")
    private String baseUrl;

    @Value("${app.ai.openclaw.agent-id:}")
    private String agentId;

    @Value("${app.ai.openclaw.api-key:}")
    private String apiKey;

    @Value("${app.ai.openclaw.path:/v1/agents/{agentId}/chat}")
    private String path;

    @Value("${app.ai.openclaw.timeout-ms:20000}")
    private int timeoutMs;

    public boolean isOpenClaw() {
        return "openclaw".equalsIgnoreCase(mode) && baseUrl != null && !baseUrl.isBlank()
                && agentId != null && !agentId.isBlank();
    }

    public String getMode() {
        return mode;
    }

    public String getName() {
        return name;
    }

    public String getAvatar() {
        return avatar;
    }

    public String getBaseUrl() {
        return baseUrl;
    }

    public String getAgentId() {
        return agentId;
    }

    public String getApiKey() {
        return apiKey;
    }

    public String getPath() {
        return path;
    }

    public int getTimeoutMs() {
        return timeoutMs;
    }
}
