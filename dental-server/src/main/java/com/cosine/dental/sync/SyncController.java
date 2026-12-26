package com.cosine.dental.sync;

import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/**
 * 与 Python 版同步接口一一对应：
 * GET  /api/snapshot
 * PUT  /api/table/{key}
 * POST /api/table/{key}   （兼容 navigator.sendBeacon）
 */
@RestController
@RequestMapping("/api")
public class SyncController {

    private final SyncService syncService;

    public SyncController(SyncService syncService) {
        this.syncService = syncService;
    }

    @GetMapping("/snapshot")
    public ApiResponse<Map<String, Object>> snapshot() {
        return ApiResponse.ok(syncService.snapshot());
    }

    @PutMapping("/table/{key}")
    public ApiResponse<Map<String, Object>> putTable(@PathVariable String key,
                                                     @RequestBody(required = false) Map<String, Object> body) {
        return write(key, body);
    }

    /** M4-C：行级增量写入 {upserts:[...], deletes:[id...]} */
    @PostMapping("/rows/{key}")
    public ApiResponse<Map<String, Object>> postRows(@PathVariable String key,
                                                     @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        if (!b.containsKey("upserts") && !b.containsKey("deletes")) {
            throw new IllegalArgumentException("缺少 upserts 或 deletes");
        }
        return ApiResponse.ok(syncService.applyRows(key,
                b.get("upserts") instanceof List<?> l ? l : List.of(),
                b.get("deletes") instanceof List<?> d ? d : List.of()));
    }

    @PostMapping("/table/{key}")
    public ApiResponse<Map<String, Object>> postTable(@PathVariable String key,
                                                      @RequestBody(required = false) Map<String, Object> body) {
        return write(key, body);
    }

    private ApiResponse<Map<String, Object>> write(String key, Map<String, Object> body) {
        if (body == null || !body.containsKey("rows")) {
            throw new IllegalArgumentException("缺少 rows");
        }
        int n = syncService.saveTable(key, body.get("rows"));
        Map<String, Object> data = new LinkedHashMap<>();
        data.put("key", key);
        data.put("rows", n);
        return ApiResponse.ok(data);
    }
}
