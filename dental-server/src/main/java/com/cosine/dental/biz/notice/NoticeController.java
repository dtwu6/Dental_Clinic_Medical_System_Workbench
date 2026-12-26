package com.cosine.dental.biz.notice;

import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 公告接口：/api/notices 按登录角色可见；/api/admin/notices 供管理员维护 */
@RestController
@RequestMapping("/api")
public class NoticeController {

    private final NoticeService service;

    public NoticeController(NoticeService service) {
        this.service = service;
    }

    /* ---------- 会员端 / 医护端 ---------- */

    @GetMapping("/notices")
    public ApiResponse<Map<String, Object>> list(@RequestAttribute("role") String role,
                                                 @RequestParam(defaultValue = "1") int page,
                                                 @RequestParam(defaultValue = "10") int size) {
        return ApiResponse.ok(service.listVisible(role, page, size));
    }

    @GetMapping("/notices/{id}")
    public ApiResponse<Map<String, Object>> detail(@RequestAttribute("role") String role, @PathVariable Long id) {
        return ApiResponse.ok(service.detailVisible(role, id));
    }

    /* ---------- 管理员端 ---------- */

    @GetMapping("/admin/notices")
    public ApiResponse<Map<String, Object>> adminList(@RequestParam(required = false) String keyword,
                                                      @RequestParam(required = false) String status,
                                                      @RequestParam(required = false) String target,
                                                      @RequestParam(defaultValue = "1") int page,
                                                      @RequestParam(defaultValue = "10") int size) {
        return ApiResponse.ok(service.listAdmin(keyword, status, target, page, size));
    }

    @GetMapping("/admin/notices/{id}")
    public ApiResponse<Map<String, Object>> adminDetail(@PathVariable Long id) {
        return ApiResponse.ok(service.adminDetail(id));
    }

    @PostMapping("/admin/notices")
    public ApiResponse<Map<String, Object>> save(@RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(service.save(body == null ? Map.of() : body));
    }

    @PostMapping("/admin/notices/{id}/publish")
    public ApiResponse<Map<String, Object>> publish(@PathVariable Long id) {
        return ApiResponse.ok(service.publish(id));
    }

    @PostMapping("/admin/notices/{id}/offline")
    public ApiResponse<Map<String, Object>> offline(@PathVariable Long id) {
        return ApiResponse.ok(service.offline(id));
    }

    @PostMapping("/admin/notices/{id}/top")
    public ApiResponse<Map<String, Object>> top(@PathVariable Long id,
                                                @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        int top = b.get("top") == null ? 1 : ((Number) b.get("top")).intValue();
        return ApiResponse.ok(service.setTop(id, top));
    }

    @DeleteMapping("/admin/notices/{id}")
    public ApiResponse<Boolean> delete(@PathVariable Long id) {
        return ApiResponse.ok(service.delete(id));
    }
}
