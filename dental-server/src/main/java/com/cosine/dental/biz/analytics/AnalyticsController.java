package com.cosine.dental.biz.analytics;

import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 经营罗盘接口（管理员） */
@RestController
@RequestMapping("/api/admin")
public class AnalyticsController {

    private final AnalyticsService service;

    public AnalyticsController(AnalyticsService service) {
        this.service = service;
    }

    @GetMapping("/analytics")
    public ApiResponse<Map<String, Object>> analytics(@RequestParam(defaultValue = "6m") String range,
                                                      @RequestParam(defaultValue = "0") long doctorId,
                                                      @RequestParam(defaultValue = "0") long categoryId) {
        return ApiResponse.ok(service.analytics(range, doctorId, categoryId));
    }

    /** V2.51：生成 AI 经营洞察并写入 analytics_insight */
    @PostMapping("/analytics/insights")
    public ApiResponse<Map<String, Object>> insights(@RequestAttribute("userId") Long userId,
                                                     @RequestParam(defaultValue = "6m") String range,
                                                     @RequestParam(defaultValue = "0") long doctorId,
                                                     @RequestParam(defaultValue = "0") long categoryId) {
        return ApiResponse.ok(service.generateInsights(range, doctorId, categoryId, userId));
    }
}
