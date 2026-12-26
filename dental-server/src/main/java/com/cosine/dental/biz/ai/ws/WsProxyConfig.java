package com.cosine.dental.biz.ai.ws;

import java.util.Map;

import com.cosine.dental.security.JwtUtil;

import org.springframework.context.annotation.Configuration;
import org.springframework.http.server.ServerHttpRequest;
import org.springframework.http.server.ServerHttpResponse;
import org.springframework.web.socket.WebSocketHandler;
import org.springframework.web.socket.config.annotation.EnableWebSocket;
import org.springframework.web.socket.config.annotation.WebSocketConfigurer;
import org.springframework.web.socket.config.annotation.WebSocketHandlerRegistry;
import org.springframework.web.socket.server.support.HttpSessionHandshakeInterceptor;
import org.springframework.web.util.UriComponentsBuilder;

import io.jsonwebtoken.Claims;

/**
 * 注册 /ws/ai：浏览器用患者 JWT 建连（query token=...，浏览器 WS 不能自定义请求头）。
 */
@Configuration
@EnableWebSocket
public class WsProxyConfig implements WebSocketConfigurer {

    private final AiWsProxy proxy;
    private final JwtUtil jwtUtil;

    public WsProxyConfig(AiWsProxy proxy, JwtUtil jwtUtil) {
        this.proxy = proxy;
        this.jwtUtil = jwtUtil;
    }

    @Override
    public void registerWebSocketHandlers(WebSocketHandlerRegistry registry) {
        registry.addHandler(proxy, "/ws/ai")
                .addInterceptors(new JwtHandshakeInterceptor(jwtUtil))
                .setAllowedOriginPatterns("*");
    }

    /** 握手阶段校验 JWT，把 userId 放进 session 属性 */
    static class JwtHandshakeInterceptor extends HttpSessionHandshakeInterceptor {

        private final JwtUtil jwtUtil;

        JwtHandshakeInterceptor(JwtUtil jwtUtil) {
            this.jwtUtil = jwtUtil;
        }

        @Override
        public boolean beforeHandshake(ServerHttpRequest request, ServerHttpResponse response,
                                       WebSocketHandler wsHandler, Map<String, Object> attributes) {
            String token = UriComponentsBuilder.fromUri(request.getURI()).build()
                    .getQueryParams().getFirst("token");
            if (token == null || token.isBlank()) {
                response.setStatusCode(org.springframework.http.HttpStatus.UNAUTHORIZED);
                return false;
            }
            try {
                Claims claims = jwtUtil.parse(token);
                if ("refresh".equals(String.valueOf(claims.get("type")))) {
                    response.setStatusCode(org.springframework.http.HttpStatus.UNAUTHORIZED);
                    return false;
                }
                attributes.put("userId", Long.valueOf(claims.getSubject()));
                attributes.put("role", String.valueOf(claims.get("role")));
                return true;
            } catch (Exception e) {
                response.setStatusCode(org.springframework.http.HttpStatus.UNAUTHORIZED);
                return false;
            }
        }
    }
}
