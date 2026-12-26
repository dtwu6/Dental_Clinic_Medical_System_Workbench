package com.cosine.dental.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.common.BizException;
import com.fasterxml.jackson.core.type.TypeReference;
import com.fasterxml.jackson.databind.ObjectMapper;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

/**
 * 登录鉴权：密码规则与前端一致 —— 数据库存 sha256(明文) 的 hex。
 */
@Service
public class AuthService {

    private final JdbcTemplate jdbc;
    private final JwtUtil jwtUtil;
    private final ObjectMapper mapper;
    private final PasswordService passwords;

    public AuthService(JdbcTemplate jdbc, JwtUtil jwtUtil, ObjectMapper mapper, PasswordService passwords) {
        this.jdbc = jdbc;
        this.jwtUtil = jwtUtil;
        this.mapper = mapper;
        this.passwords = passwords;
    }

    /** 登录：校验密码（BCrypt/SHA-256 兼容并自动升级），失败锁定，返回双令牌 */
    public Map<String, Object> login(String username, String password) {
        String input = username == null ? "" : username.trim();
        if (input.isEmpty() || password == null || password.isEmpty()) {
            throw new BizException(40001, "请输入账号和密码");
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, username, password, role, real_name, phone, status, payload FROM sys_user WHERE username = ?", input);
        if (rows.isEmpty()) {
            throw new BizException(40102, "用户名或密码错误");
        }
        Map<String, Object> user = rows.get(0);
        int status = user.get("status") == null ? 1 : ((Number) user.get("status")).intValue();
        if (status != 1) {
            throw new BizException(40106, "账号已停用，请联系诊所前台");
        }
        Long id = ((Number) user.get("id")).longValue();
        Map<String, Object> payload = parsePayload(user.get("payload"));
        if (payload == null) {
            payload = new LinkedHashMap<>();
        }

        /* 失败锁定：5 次错误锁定 15 分钟 */
        long lockUntil = longOf(payload.get("lockUntil"));
        if (lockUntil > System.currentTimeMillis()) {
            long mins = (lockUntil - System.currentTimeMillis() + 59_999) / 60_000;
            throw new BizException(40103, "密码错误次数过多，请 " + mins + " 分钟后重试");
        }

        String stored = String.valueOf(user.get("password"));
        if (!passwords.matches(password, stored)) {
            int failCount = ((Number) valueOf(payload.get("failCount"), 0)).intValue() + 1;
            payload.put("failCount", failCount);
            if (failCount >= 5) {
                payload.put("lockUntil", System.currentTimeMillis() + 15 * 60_000);
                payload.put("failCount", 0);
                updateUser(id, user, payload);
                throw new BizException(40103, "密码错误次数过多，已锁定 15 分钟");
            }
            updateUser(id, user, payload);
            int left = 5 - failCount;
            throw new BizException(40102, left > 0 ? "用户名或密码错误，还可尝试 " + left + " 次" : "密码错误次数过多，已锁定 15 分钟");
        }

        /* 旧 SHA-256 自动升级为 BCrypt */
        if (passwords.needsUpgrade(stored)) {
            String upgraded = passwords.encode(password);
            jdbc.update("UPDATE sys_user SET password = ? WHERE id = ?", upgraded, id);
            payload.put("password", upgraded);
        }

        /* 登录成功：清零失败计数并更新 payload */
        payload.put("failCount", 0);
        payload.put("lockUntil", 0);
        payload.put("lastLoginAt", OffsetDateTime.now().toString());
        jdbc.update("UPDATE sys_user SET last_login_at = ? WHERE id = ?", OffsetDateTime.now().toString(), id);
        updateUser(id, user, payload);

        String role = String.valueOf(user.get("role"));
        String name = user.get("real_name") == null ? "" : String.valueOf(user.get("real_name"));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("token", jwtUtil.issue(id, role, name));
        data.put("refreshToken", jwtUtil.issueRefresh(id, role, name));
        data.put("expiresIn", 7200);
        data.put("user", profile(user));
        return data;
    }

    /** 用 refresh 令牌换新令牌对 */
    public Map<String, Object> refresh(String refreshToken) {
        io.jsonwebtoken.Claims claims;
        try {
            claims = jwtUtil.parse(refreshToken);
        } catch (Exception e) {
            throw new BizException(40100, "刷新令牌无效或已过期，请重新登录");
        }
        if (!"refresh".equals(String.valueOf(claims.get("type")))) {
            throw new BizException(40100, "请使用刷新令牌（refresh token）调用本接口");
        }
        Long userId = Long.valueOf(claims.getSubject());
        Map<String, Object> user = jdbc.queryForList(
                "SELECT id, username, role, real_name, phone, status FROM sys_user WHERE id = ?", userId)
                .stream().findFirst().orElse(null);
        if (user == null || ((Number) valueOf(user.get("status"), 1)).intValue() != 1) {
            throw new BizException(40100, "账号不存在或已停用");
        }
        String role = String.valueOf(user.get("role"));
        String name = user.get("real_name") == null ? "" : String.valueOf(user.get("real_name"));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("token", jwtUtil.issue(userId, role, name));
        data.put("refreshToken", jwtUtil.issueRefresh(userId, role, name));
        data.put("expiresIn", 7200);
        return data;
    }

    private void updateUser(Long id, Map<String, Object> row, Map<String, Object> payload) {
        jdbc.update("UPDATE sys_user SET payload = ? WHERE id = ?", json(payload), id);
    }

    private Map<String, Object> parsePayload(Object raw) {
        if (raw == null || String.valueOf(raw).isBlank()) {
            return null;
        }
        try {
            return mapper.readValue(String.valueOf(raw), new TypeReference<LinkedHashMap<String, Object>>() {
            });
        } catch (Exception e) {
            return null;
        }
    }

    private Object valueOf(Object o, Object def) {
        return o == null ? def : o;
    }

    private long longOf(Object o) {
        if (o == null) {
            return 0;
        }
        if (o instanceof Number n) {
            return n.longValue();
        }
        try {
            return (long) Double.parseDouble(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private String json(Object o) {
        try {
            return mapper.writeValueAsString(o);
        } catch (Exception e) {
            throw new IllegalStateException("JSON 序列化失败", e);
        }
    }

    /** 跨端身份切换：管理员→医护（免密，指定医生）/ 任一→会员（患者凭据） */
    public Map<String, Object> switchRole(Long currentUserId, String currentRole, String toRole,
                                          String username, String password, Long doctorId) {
        if (!List.of("DOCTOR", "ADMIN").contains(currentRole)) {
            throw new BizException(40302, "当前端不支持身份切换");
        }
        if (toRole == null || toRole.equals(currentRole)) {
            throw new BizException(40001, "目标端与当前端相同");
        }

        if ("DOCTOR".equals(toRole)) {
            if (!"ADMIN".equals(currentRole)) {
                throw new BizException(40302, "仅管理员可免密切换到医护端");
            }
            List<Map<String, Object>> rows = jdbc.queryForList(
                    "SELECT d.id, d.status, d.user_id FROM doctor d WHERE d.id = ?", doctorId);
            if (rows.isEmpty()) {
                throw new BizException(40302, "所选医生不存在或已停用");
            }
            Map<String, Object> d = rows.get(0);
            if (((Number) d.get("status")).intValue() != 1) {
                throw new BizException(40106, "该医生账号已停用");
            }
            Long doctorUserId = ((Number) d.get("user_id")).longValue();
            Map<String, Object> u = jdbc.queryForList(
                    "SELECT id, username, role, real_name, phone, status FROM sys_user WHERE id = ?", doctorUserId)
                    .stream().findFirst().orElse(null);
            if (u == null || ((Number) u.get("status")).intValue() != 1) {
                throw new BizException(40106, "该医生账号已停用");
            }
            return switchResult(u, "DOCTOR", currentUserId, currentRole, toRole);
        }

        if ("PATIENT".equals(toRole) || "ADMIN".equals(toRole)) {
            if (username == null || username.isBlank() || password == null || password.isEmpty()) {
                throw new BizException(40001, "请输入账号和密码");
            }
            Map<String, Object> login = login(username, password);
            @SuppressWarnings("unchecked")
            Map<String, Object> user = (Map<String, Object>) login.get("user");
            if (!toRole.equals(String.valueOf(user.get("role")))) {
                throw new BizException(40102, "该账号不属于目标端");
            }
            Map<String, Object> u = jdbc.queryForList(
                    "SELECT id, username, role, real_name, phone, status FROM sys_user WHERE id = ?",
                    Long.valueOf(String.valueOf(user.get("id")))).stream().findFirst().orElse(null);
            Map<String, Object> res = switchResult(u, toRole, currentUserId, currentRole, toRole);
            res.put("token", login.get("token"));
            res.put("refreshToken", login.get("refreshToken"));
            return res;
        }
        throw new BizException(40001, "目标端不正确");
    }

    private Map<String, Object> switchResult(Map<String, Object> u, String role, Long fromUserId,
                                             String fromRole, String toRole) {
        Long uid = ((Number) u.get("id")).longValue();
        String name = u.get("real_name") == null ? "" : String.valueOf(u.get("real_name"));
        Long logId = jdbc.queryForObject("SELECT COALESCE(MAX(id),0)+1 FROM op_log", Long.class);
        Map<String, Object> logPayload = new LinkedHashMap<>();
        logPayload.put("id", logId);
        logPayload.put("userId", fromUserId);
        logPayload.put("username", String.valueOf(u.get("username")));
        logPayload.put("role", fromRole);
        logPayload.put("module", "身份切换");
        logPayload.put("action", "SWITCH_ROLE");
        logPayload.put("target", fromRole + "→" + toRole);
        logPayload.put("detail", "成功");
        logPayload.put("createdAt", OffsetDateTime.now().toString());
        jdbc.update("INSERT INTO op_log (id, user_id, username, role, module, action, target, detail, created_at, payload) "
                        + "VALUES (?,?,?,?,?,?,?,?,?,?)",
                logId, fromUserId, String.valueOf(u.get("username")), fromRole,
                "身份切换", "SWITCH_ROLE", fromRole + "→" + toRole, "成功",
                String.valueOf(logPayload.get("createdAt")), json(logPayload));
        Map<String, Object> user = new LinkedHashMap<>();
        user.put("id", uid);
        user.put("username", u.get("username"));
        user.put("role", role);
        user.put("realName", name);
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("user", user);
        data.put("token", jwtUtil.issue(uid, role, name));
        data.put("refreshToken", jwtUtil.issueRefresh(uid, role, name));
        data.put("redirect", switchHome(role));
        return data;
    }

    private String switchHome(String role) {
        return switch (role) {
            case "DOCTOR" -> "/doctor/workbench.html";
            case "ADMIN" -> "/admin/staff.html";
            default -> "/m/home.html";
        };
    }

    /** 会员注册：创建 sys_user + patient，签发双令牌 */
    public Map<String, Object> register(String phone, String name, String password) {
        String p = phone == null ? "" : phone.trim();
        String nm = name == null ? "" : name.trim();
        String pw = password == null ? "" : password;
        if (!p.matches("^1[3-9]\\d{9}$")) {
            throw new BizException(40001, "请输入正确的手机号");
        }
        if (nm.isEmpty() || nm.length() > 20) {
            throw new BizException(40001, "请输入 1–20 个字符的姓名");
        }
        if (pw.length() < 8 || !pw.matches(".*[A-Za-z].*") || !pw.matches(".*\\d.*")) {
            throw new BizException(40001, "密码至少 8 位，且需同时包含字母和数字");
        }
        Integer exists = jdbc.queryForObject("SELECT COUNT(*) FROM sys_user WHERE username = ?", Integer.class, p);
        if (exists != null && exists > 0) {
            throw new BizException(40901, "该手机号已注册，请直接登录");
        }

        Long userId = nextId("sys_user");
        Long patientId = nextId("patient");
        String now = OffsetDateTime.now().toString();
        String hash = passwords.encode(pw);
        jdbc.update("INSERT INTO sys_user (id, username, password, role, real_name, phone, status, is_owner, created_at, payload) "
                        + "VALUES (?, ?, ?, 'PATIENT', ?, ?, 1, 0, ?, ?)",
                userId, p, hash, nm, p, now,
                json(Map.of("id", userId, "username", p, "password", hash, "role", "PATIENT",
                        "realName", nm, "phone", p, "status", 1, "createdAt", now)));
        jdbc.update("INSERT INTO patient (id, user_id, gender, created_at, payload) VALUES (?, ?, 0, ?, ?)",
                patientId, userId, now,
                json(Map.of("id", patientId, "userId", userId, "gender", 0, "createdAt", now)));

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("token", jwtUtil.issue(userId, "PATIENT", nm));
        data.put("refreshToken", jwtUtil.issueRefresh(userId, "PATIENT", nm));
        data.put("expiresIn", 7200);
        data.put("user", Map.of("id", userId, "username", p, "role", "PATIENT", "realName", nm, "phone", p));
        return data;
    }

    private Long nextId(String table) {
        Long max = jdbc.queryForObject("SELECT COALESCE(MAX(id), 0) FROM `" + table + "`", Long.class);
        return (max == null ? 0 : max) + 1;
    }

    /** 校验 token 并返回最新用户信息 */
    public Map<String, Object> me(Long userId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT id, username, role, real_name, phone, status FROM sys_user WHERE id = ?", userId);
        if (rows.isEmpty()) {
            throw new BizException(40101, "登录状态已失效");
        }
        Map<String, Object> user = rows.get(0);
        int status = user.get("status") == null ? 1 : ((Number) user.get("status")).intValue();
        if (status != 1) {
            throw new BizException(40106, "账号已停用");
        }
        return profile(user);
    }

    /** 演示账号（仅演示环境开启） */
    public List<Map<String, Object>> demoAccounts() {
        List<Map<String, Object>> list = jdbc.queryForList(
                "SELECT id, username, role, real_name FROM sys_user WHERE status = 1 ORDER BY id");
        list.forEach(u -> {
            String role = String.valueOf(u.get("role"));
            u.put("label", switch (role) {
                case "ADMIN" -> "管理员";
                case "DOCTOR" -> "医护";
                default -> "会员";
            });
            u.put("password", demoPassword(String.valueOf(u.get("username"))));
        });
        return list;
    }

    private String demoPassword(String username) {
        return switch (username) {
            case "admin", "admin2" -> "Admin@123";
            case "doctor1" -> "Doctor@123";
            default -> "Patient@123";
        };
    }

    private Map<String, Object> profile(Map<String, Object> user) {
        Map<String, Object> p = new LinkedHashMap<>();
        p.put("id", ((Number) user.get("id")).longValue());
        p.put("username", user.get("username"));
        p.put("role", user.get("role"));
        p.put("realName", user.get("real_name"));
        p.put("phone", user.get("phone"));
        return p;
    }

    public static String sha256(String raw) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(raw.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format("%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            throw new IllegalStateException("SHA-256 不可用", e);
        }
    }
}
