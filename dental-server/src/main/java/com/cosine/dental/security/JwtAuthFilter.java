package com.cosine.dental.security;

import java.io.IOException;
import java.util.Set;

import javax.servlet.FilterChain;
import javax.servlet.ServletException;
import javax.servlet.http.HttpServletRequest;
import javax.servlet.http.HttpServletResponse;

import com.cosine.dental.common.ApiResponse;
import com.fasterxml.jackson.databind.ObjectMapper;
import io.jsonwebtoken.Claims;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;

/**
 * JWT 校验 + 三角色路由拦截。
 * <p>规则：/api/admin/** 需 ADMIN、/api/doctor/** 需 DOCTOR、/api/member/** 需 PATIENT；
 * 其余 /api/** 只要求已登录。</p>
 */
@Component
public class JwtAuthFilter extends OncePerRequestFilter {

    /** 免登录白名单 */
    private static final Set<String> PUBLIC = Set.of(
            "/api/auth/login",
            "/api/auth/register",
            "/api/auth/refresh",
            "/api/auth/demo",
            "/api/health"
    );

    private final JwtUtil jwtUtil;
    private final ObjectMapper mapper;

    @Value("${app.jwt.enabled:true}")
    private boolean enabled;

    public JwtAuthFilter(JwtUtil jwtUtil, ObjectMapper mapper) {
        this.jwtUtil = jwtUtil;
        this.mapper = mapper;
    }

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        if (!enabled) {
            return true;
        }
        String path = request.getRequestURI();
        if (!path.startsWith("/api/")) {
            return true;
        }
        if ("OPTIONS".equalsIgnoreCase(request.getMethod())) {
            return true;
        }
        return PUBLIC.contains(path);
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String header = request.getHeader("Authorization");
        if (header == null || !header.startsWith("Bearer ")) {
            reject(request, response, 40100, "未登录或登录已过期");
            return;
        }
        Claims claims;
        try {
            claims = jwtUtil.parse(header.substring(7));
        } catch (Exception e) {
            reject(request, response, 40100, "登录已过期，请重新登录");
            return;
        }
        /* refresh 令牌只能调用 /api/auth/refresh，不能访问业务接口 */
        if ("refresh".equals(String.valueOf(claims.get("type")))) {
            reject(request, response, 40100, "请勿使用刷新令牌访问业务接口");
            return;
        }
        Long userId = Long.valueOf(claims.getSubject());
        String role = String.valueOf(claims.get("role"));

        String need = requiredRole(request.getRequestURI());
        if (need != null && !need.equals(role)) {
            reject(request, response, 40300, "当前账号无权访问该接口");
            return;
        }
        request.setAttribute("userId", userId);
        request.setAttribute("role", role);
        chain.doFilter(request, response);
    }

    /** 按路径前缀返回所需角色；null 表示任意已登录角色 */
    private String requiredRole(String path) {
        if (path.startsWith("/api/admin/") || path.equals("/api/users")) {
            return "ADMIN";
        }
        if (path.startsWith("/api/doctor/")) {
            return "DOCTOR";
        }
        if (path.startsWith("/api/member/") || path.startsWith("/api/patient/")) {
            return "PATIENT";
        }
        return null;
    }

    private void reject(HttpServletRequest request, HttpServletResponse response, int code, String msg) throws IOException {
        response.setStatus(code == 40300 ? HttpServletResponse.SC_FORBIDDEN : HttpServletResponse.SC_UNAUTHORIZED);
        response.setContentType("application/json;charset=UTF-8");
        /* 过滤器在 MVC 之前拒绝请求，需手动补 CORS 头，否则浏览器只能看到 Failed to fetch */
        String origin = request.getHeader("Origin");
        if (origin != null && !origin.isBlank()) {
            response.setHeader("Access-Control-Allow-Origin", origin);
            response.setHeader("Vary", "Origin");
            response.setHeader("Access-Control-Allow-Headers", "*");
        }
        response.getWriter().write(mapper.writeValueAsString(ApiResponse.fail(code, msg)));
    }

}
