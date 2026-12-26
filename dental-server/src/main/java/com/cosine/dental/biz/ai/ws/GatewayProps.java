package com.cosine.dental.biz.ai.ws;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** OpenClaw Gateway 连接参数（仅后端可见，token 不下发前端） */
@Component
public class GatewayProps {

    @Value("${app.ai.gateway.url:}")
    private String url;

    @Value("${app.ai.gateway.token:}")
    private String token;

    /** 鉴权方式：bearer（HTTP 头）| frame（首帧）| both */
    @Value("${app.ai.gateway.auth-mode:bearer}")
    private String authMode;

    /** 首帧鉴权的 JSON 模板，{token} 会被替换 */
    @Value("${app.ai.gateway.auth-frame:{\"type\":\"auth\",\"token\":\"{token}\"}}")
    private String authFrame;

    @Value("${app.ai.gateway.connect-timeout-ms:8000}")
    private int connectTimeoutMs;

    /** OpenClaw 允许的 client.id：webchat / cli / openclaw-control-ui */
    @Value("${app.ai.gateway.client-id:openclaw-control-ui}")
    private String clientId;

    /** 申请的 operator 权限范围（网关若未授权，会在响应里报 missing scope） */
    @Value("${app.ai.gateway.scopes:operator.admin,operator.read,operator.write}")
    private String scopes;

    public boolean enabled() {
        return url != null && !url.isBlank();
    }

    public String getUrl() {
        return url;
    }

    public String getToken() {
        return token;
    }

    public String getAuthMode() {
        return authMode;
    }

    public String getAuthFrame() {
        return authFrame;
    }

    public int getConnectTimeoutMs() {
        return connectTimeoutMs;
    }

    /** Gateway 校验 Origin，必须是 allowedOrigins 之一（默认网关自身地址） */
    @Value("${app.ai.gateway.origin:}")
    private String origin;

    public String getOrigin() {
        if (origin != null && !origin.isBlank()) {
            return origin;
        }
        try {
            var u = java.net.URI.create(url);
            return u.getScheme() + "://" + u.getHost() + ":" + u.getPort();
        } catch (Exception e) {
            return "";
        }
    }

    public String getClientId() {
        return clientId;
    }

    public String getScopes() {
        return scopes;
    }

    /** 脱敏后的地址，用于日志与前端提示 */
    public String safeUrl() {
        if (url == null) {
            return "";
        }
        return url.replaceAll("(?i)(token|key|secret)=[^&]*", "$1=***");
    }
}
