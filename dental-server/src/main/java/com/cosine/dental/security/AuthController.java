package com.cosine.dental.security;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 登录与当前用户 */
@RestController
@RequestMapping("/api/auth")
public class AuthController {

    private final AuthService authService;

    @Value("${app.demo.enabled:true}")
    private boolean demoEnabled;

    public AuthController(AuthService authService) {
        this.authService = authService;
    }

    @PostMapping("/login")
    public ApiResponse<Map<String, Object>> login(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        String username = b.get("username") == null ? "" : String.valueOf(b.get("username"));
        String password = b.get("password") == null ? "" : String.valueOf(b.get("password"));
        return ApiResponse.ok(authService.login(username, password));
    }

    @PostMapping("/switch")
    public ApiResponse<Map<String, Object>> switchRole(@RequestAttribute("userId") Long userId,
                                                       @RequestAttribute("role") String role,
                                                       @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        String toRole = b.get("toRole") == null ? "" : String.valueOf(b.get("toRole"));
        String username = b.get("username") == null ? "" : String.valueOf(b.get("username"));
        String password = b.get("password") == null ? "" : String.valueOf(b.get("password"));
        Long doctorId = b.get("doctorId") == null ? null : Long.valueOf(String.valueOf(b.get("doctorId")));
        return ApiResponse.ok(authService.switchRole(userId, role, toRole, username, password, doctorId));
    }

    @PostMapping("/refresh")
    public ApiResponse<Map<String, Object>> refresh(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        String token = b.get("refreshToken") == null ? "" : String.valueOf(b.get("refreshToken"));
        return ApiResponse.ok(authService.refresh(token));
    }

    @PostMapping("/register")
    public ApiResponse<Map<String, Object>> register(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(authService.register(
                b.get("phone") == null ? "" : String.valueOf(b.get("phone")),
                b.get("name") == null ? "" : String.valueOf(b.get("name")),
                b.get("password") == null ? "" : String.valueOf(b.get("password"))));
    }

    @GetMapping("/me")
    public ApiResponse<Map<String, Object>> me(@RequestAttribute("userId") Long userId) {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("user", authService.me(userId));
        return ApiResponse.ok(data);
    }

    /** 演示账号列表：仅 app.demo.enabled=true 时返回，生产必须关闭 */
    @GetMapping("/demo")
    public ApiResponse<List<Map<String, Object>>> demo() {
        if (!demoEnabled) {
            return ApiResponse.ok(List.of());
        }
        return ApiResponse.ok(authService.demoAccounts());
    }
}
