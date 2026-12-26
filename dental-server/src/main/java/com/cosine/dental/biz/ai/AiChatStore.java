package com.cosine.dental.biz.ai;

import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.biz.finance.FinanceSupport;
import com.cosine.dental.common.BizException;

import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import com.fasterxml.jackson.databind.ObjectMapper;

/** 会员端 AI 对话持久化（MySQL），仅保留最近 24 小时 */
@Service
public class AiChatStore {

    /** 保留时长（小时），可用环境变量覆盖 */
    private static final int KEEP_HOURS = 24;

    private final JdbcTemplate jdbc;
    private final FinanceSupport support;

    public AiChatStore(JdbcTemplate jdbc, ObjectMapper mapper) {
        this.jdbc = jdbc;
        this.support = new FinanceSupport(jdbc, mapper);
    }

    @Transactional(rollbackFor = Exception.class)
    public Map<String, Object> append(Long userId, Map<String, Object> body) {
        Long patientId = patientIdOf(userId);
        String role = FinanceSupport.str(body.get("role")).trim();
        String content = FinanceSupport.str(body.get("content")).trim();
        String sessionKey = FinanceSupport.str(body.get("sessionKey")).trim();
        if (!"user".equals(role) && !"assistant".equals(role)) {
            throw new BizException(40001, "role 只能是 user 或 assistant");
        }
        if (content.isEmpty()) {
            throw new BizException(40001, "内容不能为空");
        }
        if (content.length() > 8000) {
            content = content.substring(0, 8000);
        }
        if (sessionKey.isEmpty()) {
            sessionKey = "agent:main:web:" + userId;
        }
        Long id = support.nextId("ai_chat");
        String now = OffsetDateTime.now().toString();
        Map<String, Object> row = new LinkedHashMap<>();
        row.put("id", id);
        row.put("patientId", patientId);
        row.put("sessionKey", sessionKey);
        row.put("role", role);
        row.put("content", content);
        row.put("createdAt", now);
        support.exec("INSERT INTO ai_chat (id, patient_id, session_key, role, content, created_at, payload) "
                        + "VALUES (?,?,?,?,?,?,?)",
                id, patientId, sessionKey, role, content, now, support.json(row));
        /* 顺带清理过期数据（每写一条清一次，成本很低） */
        support.exec("DELETE FROM ai_chat WHERE created_at < ?",
                OffsetDateTime.now().minusHours(KEEP_HOURS).toString());
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("id", id);
        data.put("createdAt", now);
        return data;
    }

    /** 最近 24 小时消息（按时间升序） */
    public Map<String, Object> recent(Long userId, String sessionKey) {
        Long patientId = patientIdOf(userId);
        String from = OffsetDateTime.now().minusHours(KEEP_HOURS).toString();
        List<Map<String, Object>> rows = support.payloads(
                "SELECT payload FROM ai_chat WHERE patient_id = ? AND created_at >= ? ORDER BY id",
                patientId, from);
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("role", FinanceSupport.str(r.get("role")));
            m.put("content", FinanceSupport.str(r.get("content")));
            m.put("at", FinanceSupport.str(r.get("createdAt")));
            list.add(m);
        }
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("sessionKey", sessionKey);
        data.put("messages", list);
        data.put("keepHours", KEEP_HOURS);
        return data;
    }

    private Long patientIdOf(Long userId) {
        List<Long> ids = jdbc.query("SELECT id FROM patient WHERE user_id = ?", (rs, i) -> rs.getLong(1), userId);
        if (ids.isEmpty()) {
            throw new BizException(40301, "当前账号未绑定患者档案");
        }
        return ids.get(0);
    }
}
