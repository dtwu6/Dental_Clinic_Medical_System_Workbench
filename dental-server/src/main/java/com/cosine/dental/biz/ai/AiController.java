package com.cosine.dental.biz.ai;

import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 会员端 AI 助手接口 */
@RestController
@RequestMapping("/api")
public class AiController {

    private final AiService service;
    private final AiChatStore chatStore;
    private final GatewayRpc gatewayRpc;
    private final MemorySyncService memorySync;

    public AiController(AiService service, AiChatStore chatStore, GatewayRpc gatewayRpc,
                        MemorySyncService memorySync) {
        this.service = service;
        this.chatStore = chatStore;
        this.gatewayRpc = gatewayRpc;
        this.memorySync = memorySync;
    }

    @GetMapping("/member/ai/config")
    public ApiResponse<Map<String, Object>> config() {
        return ApiResponse.ok(service.settings());
    }

    @PostMapping("/admin/ai/memory/pull")
    public ApiResponse<Map<String, Object>> pullMemory() {
        try {
            return ApiResponse.ok(memorySync.pull());
        } catch (Exception e) {
            return ApiResponse.fail(50301, "无法从 AI 拉取记忆（网关不可达或未配置）：" + e.getMessage());
        }
    }

    @GetMapping("/admin/ai/memory/status")
    public ApiResponse<Map<String, Object>> memoryStatus() {
        return ApiResponse.ok(memorySync.status());
    }

    @PostMapping("/admin/ai/memory/push")
    public ApiResponse<Map<String, Object>> pushMemory(@RequestParam(defaultValue = "false") boolean replace)
            throws Exception {
        return ApiResponse.ok(gatewayRpc.pushMemory(replace));
    }

    @PostMapping("/member/ai/guard")
    public ApiResponse<Map<String, Object>> guard(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(service.checkQuestion(String.valueOf(b.getOrDefault("message", ""))));
    }

    @PostMapping("/member/ai/sanitize")
    public ApiResponse<Map<String, Object>> sanitize(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(service.sanitize(String.valueOf(b.getOrDefault("reply", ""))));
    }

    @PostMapping("/member/ai/kb")
    public ApiResponse<Map<String, Object>> kb(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(service.kbAnswer(String.valueOf(b.getOrDefault("message", ""))));
    }

    @GetMapping("/member/ai/messages")
    public ApiResponse<Map<String, Object>> messages(@RequestAttribute("userId") Long userId,
                                                     @RequestParam(required = false) String sessionKey) {
        return ApiResponse.ok(chatStore.recent(userId, sessionKey == null ? "" : sessionKey));
    }

    @PostMapping("/member/ai/messages")
    public ApiResponse<Map<String, Object>> appendMessage(@RequestAttribute("userId") Long userId,
                                                          @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(chatStore.append(userId, body == null ? Map.of() : body));
    }

    @GetMapping("/member/ai/health")
    public ApiResponse<Map<String, Object>> health() {
        return ApiResponse.ok(service.gatewayHealth());
    }

    @PostMapping("/member/ai/chat")
    public ApiResponse<Map<String, Object>> chat(@RequestAttribute("userId") Long userId,
                                                 @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(service.chat(userId, body == null ? Map.of() : body));
    }

    @GetMapping("/member/ai/history")
    public ApiResponse<Map<String, Object>> history(@RequestAttribute("userId") Long userId,
                                                    @RequestParam String sessionId) {
        return ApiResponse.ok(service.history(userId, sessionId));
    }
}
