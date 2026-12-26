package com.cosine.dental.biz.ai.ws;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.time.Duration;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.UUID;
import java.util.concurrent.CompletionStage;

import com.fasterxml.jackson.databind.ObjectMapper;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.socket.CloseStatus;
import org.springframework.web.socket.TextMessage;
import org.springframework.web.socket.WebSocketSession;
import org.springframework.web.socket.handler.TextWebSocketHandler;

/**
 * 浏览器 ↔ 本服务 ↔ OpenClaw Gateway 代理。
 *
 * <p>OpenClaw 协议（protocol=4）：</p>
 * <pre>
 * 服务端 → {"type":"event","event":"connect.challenge","payload":{"nonce","ts"}}
 * 客户端 → {"type":"req","id","method":"connect","params":{minProtocol,maxProtocol,client,role,scopes,caps,auth:{token}}}
 * 服务端 → {"type":"res","id","ok":true,"payload":{"type":"hello-ok",...}}
 * 之后： {"type":"req","id","method":"chat.send","params":{...}} → {"type":"res","id","ok","payload"}
 * </pre>
 *
 * <p>握手由本服务完成，Gateway token 不下发浏览器；浏览器帧在握手完成后原样转发。</p>
 */
@Component
public class AiWsProxy extends TextWebSocketHandler {

    private static final Logger log = LoggerFactory.getLogger(AiWsProxy.class);

    private final GatewayProps props;
    private final ObjectMapper mapper = new ObjectMapper();

    public AiWsProxy(GatewayProps props) {
        this.props = props;
    }

    @Override
    public void afterConnectionEstablished(WebSocketSession session) {
        Long userId = (Long) session.getAttributes().get("userId");
        if (!props.enabled()) {
            send(session, "{\"type\":\"proxy-error\",\"code\":50300,\"message\":\"后端未配置 OpenClaw Gateway 地址\"}");
            close(session, CloseStatus.SERVICE_RESTARTED);
            return;
        }
        try {
            Upstream upstream = new Upstream(session, props, mapper);
            session.getAttributes().put("upstream", upstream);
            upstream.connect();
            log.info("WS 代理建立：user#{} → {}", userId, props.safeUrl());
        } catch (Exception e) {
            log.warn("WS 代理连接 Gateway 失败：{}", e.getMessage());
            send(session, "{\"type\":\"proxy-error\",\"code\":50200,\"message\":\"无法连接智能体网关\"}");
            close(session, CloseStatus.SERVER_ERROR);
        }
    }

    @Override
    protected void handleTextMessage(WebSocketSession session, TextMessage message) {
        Object up = session.getAttributes().get("upstream");
        if (up instanceof Upstream upstream) {
            upstream.sendToGateway(message.getPayload());
        }
    }

    @Override
    public void afterConnectionClosed(WebSocketSession session, CloseStatus status) {
        Object up = session.getAttributes().get("upstream");
        if (up instanceof Upstream upstream) {
            upstream.close();
        }
    }

    private void send(WebSocketSession session, String payload) {
        try {
            if (session.isOpen()) {
                session.sendMessage(new TextMessage(payload));
            }
        } catch (Exception e) {
            log.debug("回写浏览器失败：{}", e.getMessage());
        }
    }

    private void close(WebSocketSession session, CloseStatus status) {
        try {
            session.close(status);
        } catch (Exception ignored) {
            /* 忽略 */
        }
    }

    /** 一条到 Gateway 的上行连接 */
    static class Upstream implements WebSocket.Listener {

        private final WebSocketSession browser;
        private final GatewayProps props;
        private final ObjectMapper mapper;
        private final StringBuilder buffer = new StringBuilder();
        private final Deque<String> pending = new ArrayDeque<>();
        private WebSocket ws;
        private volatile boolean ready = false;

        Upstream(WebSocketSession browser, GatewayProps props, ObjectMapper mapper) {
            this.browser = browser;
            this.props = props;
            this.mapper = mapper;
        }

        void connect() throws Exception {
            HttpClient client = HttpClient.newBuilder()
                    .connectTimeout(Duration.ofMillis(props.getConnectTimeoutMs()))
                    .build();
            String url = props.getUrl();
            if (props.getToken() != null && !props.getToken().isBlank()) {
                url = url + (url.contains("?") ? "&" : "?") + "token=" + props.getToken();
            }
            Exception last = null;
            for (int attempt = 0; attempt < 2; attempt++) {
                try {
                    buildAndConnect(client, url);
                    return;
                } catch (Exception e) {
                    last = e;
                    Thread.sleep(300L * (attempt + 1));
                }
            }
            throw last == null ? new IllegalStateException("连接失败") : last;
        }

        private void buildAndConnect(HttpClient client, String url) throws Exception {
            var builder = client.newWebSocketBuilder()
                    .connectTimeout(Duration.ofMillis(props.getConnectTimeoutMs()));
            String origin = props.getOrigin();
            if (origin != null && !origin.isBlank()) {
                builder.header("Origin", origin);
            }
            this.ws = builder.buildAsync(URI.create(url), this).join();
        }

        void sendToGateway(String payload) {
            if (ready && ws != null) {
                ws.sendText(payload, true);
            } else {
                pending.add(payload);
            }
        }

        void close() {
            try {
                if (ws != null) {
                    ws.sendClose(WebSocket.NORMAL_CLOSURE, "bye");
                }
            } catch (Exception ignored) {
                /* 忽略 */
            }
        }

        private void reply(String json) {
            try {
                if (browser.isOpen()) {
                    browser.sendMessage(new TextMessage(json));
                }
            } catch (Exception e) {
                log.debug("转发到浏览器失败：{}", e.getMessage());
            }
        }

        /** 收到 connect.challenge → 发 connect 请求（带 token） */
        private void handleChallenge() {
            var params = mapper.createObjectNode();
            params.put("minProtocol", 4);
            params.put("maxProtocol", 4);
            var client = params.putObject("client");
            client.put("id", props.getClientId());
            client.put("version", "1.0.0");
            client.put("platform", "server");
            client.put("mode", "webchat");
            client.put("instanceId", UUID.randomUUID().toString());
            params.put("role", "operator");
            var scopes = params.putArray("scopes");
            for (String s : props.getScopes().split(",")) {
                if (!s.isBlank()) {
                    scopes.add(s.trim());
                }
            }
            params.putArray("caps").add("tool-events");
            params.put("locale", "zh-CN");
            if (props.getToken() != null && !props.getToken().isBlank()) {
                params.putObject("auth").put("token", props.getToken());
            }
            var req = mapper.createObjectNode();
            req.put("type", "req");
            req.put("id", UUID.randomUUID().toString());
            req.put("method", "connect");
            req.set("params", params);
            try {
                ws.sendText(mapper.writeValueAsString(req), true);
            } catch (Exception e) {
                reply("{\"type\":\"proxy-error\",\"code\":50200,\"message\":\"网关握手失败\"}");
            }
        }

        private void flushPending() {
            while (!pending.isEmpty() && ws != null) {
                ws.sendText(pending.poll(), true);
            }
        }

        @Override
        public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
            buffer.append(data);
            if (last) {
                String payload = buffer.toString();
                buffer.setLength(0);
                handleGatewayFrame(payload);
            }
            webSocket.request(1);
            return null;
        }

        private void handleGatewayFrame(String payload) {
            try {
                var node = mapper.readTree(payload);
                String type = node.path("type").asText("");
                if ("event".equals(type)) {
                    String event = node.path("event").asText("");
                    if ("connect.challenge".equals(event)) {
                        handleChallenge();
                        return;
                    }
                    /* 心跳类事件不必透传，减少噪音 */
                    if ("health".equals(event) || "heartbeat".equals(event)) {
                        return;
                    }
                    reply(payload);
                    return;
                }
                if ("res".equals(type)) {
                    String method = node.path("id").asText("");
                    boolean ok = node.path("ok").asBoolean(false);
                    if (!ready) {
                        /* 握手响应 */
                        if (ok) {
                            ready = true;
                            var hello = mapper.createObjectNode();
                            hello.put("type", "proxy-ready");
                            hello.put("protocol", node.path("payload").path("protocol").asInt(4));
                            hello.put("server", node.path("payload").path("server").path("version").asText(""));
                            hello.put("scopes", node.path("payload").path("auth").path("scopes").toString());
                            reply(mapper.writeValueAsString(hello));
                            flushPending();
                        } else {
                            var err = mapper.createObjectNode();
                            err.put("type", "proxy-error");
                            err.put("code", 40100);
                            err.put("message", node.path("error").path("message").asText("网关鉴权失败"));
                            reply(mapper.writeValueAsString(err));
                        }
                        return;
                    }
                    reply(payload);
                    return;
                }
                reply(payload);
            } catch (Exception e) {
                reply(payload);
            }
        }

        @Override
        public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
            ready = false;
            reply("{\"type\":\"proxy-error\",\"code\":50201,\"message\":\"智能体网关已断开（" + statusCode + "）\"}");
            try {
                if (browser.isOpen()) {
                    browser.close(CloseStatus.SERVER_ERROR);
                }
            } catch (Exception ignored) {
                /* 忽略 */
            }
            return null;
        }

        @Override
        public void onError(WebSocket webSocket, Throwable error) {
            ready = false;
            log.warn("Gateway 连接异常：{}", error.getMessage());
            reply("{\"type\":\"proxy-error\",\"code\":50200,\"message\":\"智能体网关连接异常\"}");
        }
    }
}
