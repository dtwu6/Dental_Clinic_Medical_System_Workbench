package com.cosine.dental.security;

import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.stereotype.Service;

/**
 * 密码服务：新口令用 BCrypt；登录时兼容旧 SHA-256 并自动升级。
 * <p>旧格式：64 位十六进制（sha256）；新格式：$2a$ 开头（bcrypt）。</p>
 */
@Service
public class PasswordService {

    private final BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(10);

    public String encode(String raw) {
        return encoder.encode(raw);
    }

    public boolean matches(String raw, String stored) {
        if (stored == null || stored.isBlank()) {
            return false;
        }
        if (stored.startsWith("$2")) {
            return encoder.matches(raw, stored);
        }
        return AuthService.sha256(raw).equalsIgnoreCase(stored);
    }

    /** 是否需要从 SHA-256 升级到 BCrypt */
    public boolean needsUpgrade(String stored) {
        return stored != null && !stored.isBlank() && !stored.startsWith("$2");
    }
}
