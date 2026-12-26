package com.cosine.dental.biz.ai;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.time.Duration;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;

import com.cosine.dental.biz.ai.ws.GatewayProps;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

/** 后端直连 Gateway 执行一次性 RPC（目前用于推送 MEMORY.md） */
@Service
public class GatewayRpc {

    private static final Logger log = LoggerFactory.getLogger(GatewayRpc.class);

    private final GatewayProps props;
    private final ObjectMapper mapper = new ObjectMapper();

    @Value("${app.ai.memory-file:MEMORY.md}")
    private String memoryFile;

    @Value("${app.ai.memory-agent:main}")
    private String memoryAgent;

    @Value("${app.ai.memory-name:MEMORY.md}")
    private String memoryName;

    public GatewayRpc(GatewayProps props) {
        this.props = props;
    }

    public String memoryFilePath() {
        return memoryFile;
    }

    /** 读取 agent 工作区的 MEMORY.md 原文 */
    public String fetchMemory() throws Exception {
        try (Session s = connect()) {
            JsonNode got = s.call("agents.files.get", mapper.createObjectNode()
                    .put("agentId", memoryAgent).put("name", memoryName));
            JsonNode payload = got.path("payload");
            String content = payload.path("content").asText("");
            if (content.isBlank() && payload.path("file").path("content").isTextual()) {
                content = payload.path("file").path("content").asText("");
            }
            return content;
        }
    }

    /**
     * 把本地 MEMORY.md 推送到 agent 工作区。
     * 覆盖前会读取远端原文并以分隔线追加，避免丢历史记忆。
     */
    public Map<String, Object> pushMemory(boolean replace) throws Exception {
        String content = Files.readString(Path.of(memoryFile), StandardCharsets.UTF_8);
        try (Session s = connect()) {
            String remote = "";
            try {
                JsonNode got = s.call("agents.files.get", mapper.createObjectNode()
                        .put("agentId", memoryAgent).put("name", memoryName));
                remote = got.path("payload").path("content").asText("");
            } catch (Exception e) {
                log.debug("读取远端 MEMORY.md 失败（忽略）：{}", e.getMessage());
            }
            String finalContent = content;
            if (!replace && !remote.isBlank() && !remote.contains("余弦度口腔诊所 · 知识库")) {
                finalContent = remote.stripTrailing() + "\n\n---\n\n" + content;
            }
            JsonNode res = s.call("agents.files.set", mapper.createObjectNode()
                    .put("agentId", memoryAgent).put("name", memoryName).put("content", finalContent));
            Map<String, Object> data = new java.util.LinkedHashMap<>();
            data.put("ok", res.path("ok").asBoolean(false));
            data.put("agentId", memoryAgent);
            data.put("file", res.path("payload").path("file").path("path").asText(memoryName));
            data.put("size", finalContent.length());
            data.put("merged", !replace && !remote.isBlank());
            return data;
        }
    }

    private Session connect() throws Exception {
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofMillis(props.getConnectTimeoutMs())).build();
        Session session = new Session();
        String url = props.getUrl();
        if (props.getToken() != null && !props.getToken().isBlank()) {
            url = url + (url.contains("?") ? "&" : "?") + "token=" + props.getToken();
        }
        var builder = client.newWebSocketBuilder()
                .connectTimeout(Duration.ofMillis(props.getConnectTimeoutMs()));
        if (props.getOrigin() != null && !props.getOrigin().isBlank()) {
            builder.header("Origin", props.getOrigin());
        }
        session.ws = builder.buildAsync(URI.create(url), session).join();
        /* challenge 由 call 内部跳过，这里直接握手 */
        var params = mapper.createObjectNode();
        params.put("minProtocol", 4);
        params.put("maxProtocol", 4);
        var c = params.putObject("client");
        c.put("id", "openclaw-control-ui");
        c.put("version", "1.0.0");
        c.put("platform", "server");
        c.put("mode", "webchat");
        c.put("instanceId", UUID.randomUUID().toString());
        params.put("role", "operator");
        params.putArray("scopes").add("operator.admin").add("operator.read").add("operator.write");
        params.putArray("caps").add("tool-events");
        params.put("locale", "zh-CN");
        params.putObject("auth").put("token", props.getToken());
        JsonNode hello = session.call("connect", params);
        if (hello == null || !hello.path("ok").asBoolean(false)) {
            throw new IllegalStateException("Gateway 握手失败：" + (hello == null ? "无响应" : hello.path("error").path("message").asText()));
        }
        return session;
    }

    class Session implements WebSocket.Listener, AutoCloseable {
        WebSocket ws;
        final LinkedBlockingQueue<JsonNode> queue = new LinkedBlockingQueue<>();
        final StringBuilder buf = new StringBuilder();

        @Override
        public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
            buf.append(data);
            if (last) {
                try {
                    queue.add(mapper.readTree(buf.toString()));
                } catch (Exception ignored) {
                    /* 忽略非 JSON */
                }
                buf.setLength(0);
            }
            webSocket.request(1);
            return null;
        }

        @Override
        public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
            return null;
        }

        @Override
        public void onError(WebSocket webSocket, Throwable error) {
            log.warn("GatewayRpc 连接异常：{}", error.getMessage());
        }

        JsonNode next(int seconds) throws InterruptedException {
            return queue.poll(seconds, TimeUnit.SECONDS);
        }

        JsonNode call(String method, JsonNode params) throws Exception {
            String id = UUID.randomUUID().toString();
            var req = mapper.createObjectNode();
            req.put("type", "req");
            req.put("id", id);
            req.put("method", method);
            req.set("params", params);
            ws.sendText(mapper.writeValueAsString(req), true);
            long end = System.currentTimeMillis() + 15_000;
            while (System.currentTimeMillis() < end) {
                JsonNode n = next(3);
                if (n == null) {
                    continue;
                }
                if ("res".equals(n.path("type").asText()) && id.equals(n.path("id").asText())) {
                    return n;
                }
                if ("event".equals(n.path("type").asText())
                        && "connect.challenge".equals(n.path("event").asText())) {
                    continue;
                }
            }
            throw new IllegalStateException(method + " 超时");
        }

        @Override
        public void close() {
            try {
                if (ws != null) {
                    ws.sendClose(WebSocket.NORMAL_CLOSURE, "done");
                }
            } catch (Exception ignored) {
                /* 忽略 */
            }
        }
    }
}
