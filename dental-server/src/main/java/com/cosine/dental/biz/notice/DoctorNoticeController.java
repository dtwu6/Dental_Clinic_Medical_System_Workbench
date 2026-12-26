package com.cosine.dental.biz.notice;

import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 医护端公告（与会员端共用可见性规则，但走 /api/doctor/** 便于权限与前端对齐）。
 */
@RestController
@RequestMapping("/api/doctor")
public class DoctorNoticeController {

    private final NoticeService service;

    public DoctorNoticeController(NoticeService service) {
        this.service = service;
    }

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
}
