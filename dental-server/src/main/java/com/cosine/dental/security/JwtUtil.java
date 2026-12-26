package com.cosine.dental.security;

import java.nio.charset.StandardCharsets;
import java.util.Date;
import java.util.Map;

import javax.crypto.SecretKey;

import io.jsonwebtoken.Claims;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.security.Keys;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/** JWT 签发与解析（默认未启用，见 app.jwt.enabled） */
@Component
public class JwtUtil {

    @Value("${app.jwt.secret:dental-clinic-demo-secret-please-change-in-production}")
    private String secret;

    @Value("${app.jwt.expire-minutes:120}")
    private long expireMinutes;

    @Value("${app.jwt.refresh-days:7}")
    private long refreshDays;

    private SecretKey key() {
        byte[] bytes = secret.getBytes(StandardCharsets.UTF_8);
        if (bytes.length < 32) {
            byte[] padded = new byte[32];
            System.arraycopy(bytes, 0, padded, 0, bytes.length);
            bytes = padded;
        }
        return Keys.hmacShaKeyFor(bytes);
    }

    public String issue(Long userId, String role, String name) {
        return issue(userId, role, name, "access", expireMinutes);
    }

    /** 签发指定类型的令牌：access（短期）/ refresh（长期） */
    public String issue(Long userId, String role, String name, String type, long minutes) {
        Date now = new Date();
        return Jwts.builder()
                .setSubject(String.valueOf(userId))
                .addClaims(Map.of("role", role, "name", name == null ? "" : name, "type", type))
                .setIssuedAt(now)
                .setExpiration(new Date(now.getTime() + minutes * 60_000))
                .signWith(key())
                .compact();
    }

    public String issueRefresh(Long userId, String role, String name) {
        return issue(userId, role, name, "refresh", refreshDays * 24 * 60);
    }

    public Claims parse(String token) {
        return Jwts.parserBuilder().setSigningKey(key()).build().parseClaimsJws(token).getBody();
    }
}
