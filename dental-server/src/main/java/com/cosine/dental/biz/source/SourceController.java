package com.cosine.dental.biz.source;

import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 患者来源渠道：全员可读（预约页），管理员可维护 */
@RestController
@RequestMapping("/api")
public class SourceController {

    private final SourceService service;

    public SourceController(SourceService service) {
        this.service = service;
    }

    @GetMapping("/sources")
    public ApiResponse<Map<String, Object>> list() {
        return ApiResponse.ok(service.list());
    }

    @PostMapping("/admin/sources")
    public ApiResponse<Map<String, Object>> add(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        int level = b.get("level") == null ? 1 : ((Number) b.get("level")).intValue();
        return ApiResponse.ok(service.add(level, b.get("name") == null ? "" : String.valueOf(b.get("name"))));
    }

    @DeleteMapping("/admin/sources/{id}")
    public ApiResponse<Boolean> delete(@PathVariable Long id) {
        return ApiResponse.ok(service.delete(id));
    }
}
