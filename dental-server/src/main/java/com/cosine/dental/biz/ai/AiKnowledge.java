package com.cosine.dental.biz.ai;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import javax.annotation.PostConstruct;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.core.io.ClassPathResource;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 诊所知识库（对应 OpenClaw 的 MEMORY.md）。
 * <p>会员端只允许用这里的条目作答；匹配不到则返回固定话术，不调用大模型。</p>
 */
@Component
public class AiKnowledge {

    private static final Logger log = LoggerFactory.getLogger(AiKnowledge.class);

    private final List<Entry> entries = new ArrayList<>();
    private final JdbcTemplate jdbc;

    public AiKnowledge(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @Value("${app.ai.kb-file:}")
    private String externalFile;

    @PostConstruct
    public void load() {
        reload();
    }

    /** 应用完全就绪后再重载一次：避免启动早期数据库未就绪导致回退内置文件 */
    @org.springframework.context.event.EventListener(
            org.springframework.boot.context.event.ApplicationReadyEvent.class)
    public void onReady() {
        reload();
    }

    /** 重新加载：优先取 agent 同步来的 ai_kb，空则用内置文件 */
    public synchronized void reload() {
        entries.clear();
        if (loadFromDb()) {
            log.info("知识库来自 agent 同步（ai_kb），条目 {}", entries.size());
            return;
        }
        parseLoad(new ClassPathResource("kb/clinic-kb.md"));
        if (externalFile != null && !externalFile.isBlank()) {
            try {
                parseText(Files.readString(Path.of(externalFile), StandardCharsets.UTF_8));
                log.info("知识库已叠加外部文件：{}", externalFile);
            } catch (IOException e) {
                log.warn("外部知识库读取失败：{}", e.getMessage());
            }
        }
        log.info("诊所知识库加载完成（内置文件），条目 {}", entries.size());
    }

    private boolean loadFromDb() {
        try {
            var rows = jdbc.queryForList("SELECT topic, keywords, answer FROM ai_kb ORDER BY id");
            for (var r : rows) {
                String topic = String.valueOf(r.get("topic"));
                String kw = String.valueOf(r.get("keywords"));
                String ans = String.valueOf(r.get("answer"));
                List<String> kws = new ArrayList<>();
                for (String k : kw.split(",")) {
                    if (!k.isBlank()) {
                        kws.add(k.trim());
                    }
                }
                if (!kws.isEmpty() && ans != null && !ans.isBlank()) {
                    entries.add(new Entry(topic, kws, ans));
                }
            }
            return !entries.isEmpty();
        } catch (Exception e) {
            return false;
        }
    }

    private void parseLoad(ClassPathResource res) {
        try (var in = res.getInputStream()) {
            parseText(new String(in.readAllBytes(), StandardCharsets.UTF_8));
        } catch (IOException e) {
            log.warn("内置知识库读取失败：{}", e.getMessage());
        }
    }

    private void parseText(String text) {
        String[] blocks = text.split("(?m)^### ");
        for (String block : blocks) {
            String b = block.trim();
            if (b.isEmpty()) {
                continue;
            }
            String[] lines = b.split("\n");
            String topic = lines[0].trim();
            List<String> keywords = new ArrayList<>();
            StringBuilder answer = new StringBuilder();
            boolean inAnswer = false;
            for (int i = 1; i < lines.length; i++) {
                String line = lines[i].trim();
                if (line.startsWith("关键词：") || line.startsWith("关键词:")) {
                    for (String k : line.substring(4).split("[,，]")) {
                        if (!k.isBlank()) {
                            keywords.add(k.trim());
                        }
                    }
                    inAnswer = false;
                } else if (line.startsWith("回答：") || line.startsWith("回答:")) {
                    answer.append(line.substring(3).trim());
                    inAnswer = true;
                } else if (inAnswer && !line.isEmpty()) {
                    answer.append("\n").append(line);
                }
            }
            if (!keywords.isEmpty() && answer.length() > 0) {
                entries.add(new Entry(topic, keywords, answer.toString().trim()));
            }
        }
    }

    /** 关键词打分匹配；返回命中的条目或 null */
    public Entry match(String question) {
        if (question == null || question.isBlank()) {
            return null;
        }
        String q = question.replaceAll("\\s+", "");
        Entry best = null;
        int bestScore = 0;
        for (Entry e : entries) {
            int score = 0;
            boolean exactTopic = false;
            for (String k : e.keywords) {
                if (k.isEmpty() || !q.contains(k)) {
                    continue;
                }
                /* 长关键词权重更高；通用词（多少钱/价格/费用）降权，避免全部价格条目同分 */
                boolean generic = k.equals("多少钱") || k.equals("价格") || k.equals("费用") || k.equals("收费");
                score += generic ? 1 : k.length() * 2;
                if (!generic && e.topic.contains(k)) {
                    exactTopic = true;
                }
            }
            if (exactTopic) {
                score += 10;
            }
            /* 专科条目（价格·xxx）优先于大章节 */
            if (e.topic.contains("·") && score > 0) {
                score += 5;
            }
            if (score > bestScore) {
                bestScore = score;
                best = e;
            }
        }
        return bestScore > 0 ? best : null;
    }

    public int size() {
        return entries.size();
    }

    public List<Map<String, Object>> topics() {
        List<Map<String, Object>> list = new ArrayList<>();
        for (Entry e : entries) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("topic", e.topic);
            m.put("keywords", e.keywords);
            list.add(m);
        }
        return list;
    }

    public static class Entry {
        public final String topic;
        public final List<String> keywords;
        public final String answer;

        Entry(String topic, List<String> keywords, String answer) {
            this.topic = topic;
            this.keywords = keywords;
            this.answer = answer;
        }
    }
}
