package com.cosine.dental.system;

import java.util.LinkedHashMap;
import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
public class HealthController {

    private final JdbcTemplate jdbc;

    @Value("${spring.datasource.url:}")
    private String datasourceUrl;

    public HealthController(JdbcTemplate jdbc) {
        this.jdbc = jdbc;
    }

    @GetMapping("/api/health")
    public ApiResponse<Map<String, Object>> health() {
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("mysql", jdbc.queryForObject("SELECT VERSION()", String.class));
        data.put("database", jdbc.queryForObject("SELECT DATABASE()", String.class));
        data.put("host", host());
        data.put("port", port());
        data.put("runtime", "spring-boot");
        return ApiResponse.ok(data);
    }

    private String host() {
        String url = datasourceUrl == null ? "" : datasourceUrl;
        int at = url.indexOf("//");
        if (at < 0) {
            return "unknown";
        }
        String rest = url.substring(at + 2);
        int colon = rest.indexOf(':');
        return colon < 0 ? rest.split("/")[0] : rest.substring(0, colon);
    }

    private int port() {
        String url = datasourceUrl == null ? "" : datasourceUrl;
        int at = url.indexOf("//");
        if (at < 0) {
            return 3306;
        }
        String rest = url.substring(at + 2);
        int colon = rest.indexOf(':');
        if (colon < 0) {
            return 3306;
        }
        int slash = rest.indexOf('/');
        try {
            return Integer.parseInt(rest.substring(colon + 1, slash < 0 ? rest.length() : slash));
        } catch (NumberFormatException e) {
            return 3306;
        }
    }
}
