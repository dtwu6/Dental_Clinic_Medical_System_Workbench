package com.cosine.dental.biz.ai;

import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** 医护端：AI 智能整理病历 / 知识沉淀 */
@RestController
@RequestMapping("/api/doctor/ai")
public class CaseAiController {

    private final CaseAiService service;

    public CaseAiController(CaseAiService service) {
        this.service = service;
    }

    @GetMapping("/case/config")
    public ApiResponse<Map<String, Object>> config() {
        return ApiResponse.ok(service.settings());
    }

    @PostMapping("/case-optimize")
    public ApiResponse<Map<String, Object>> optimize(@RequestAttribute("userId") Long userId,
                                                     @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(service.optimize(userId, body == null ? Map.of() : body));
    }

    @PostMapping("/case-sync")
    public ApiResponse<Map<String, Object>> sync(@RequestAttribute("userId") Long userId,
                                                 @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(service.syncKnowledge(userId, body == null ? Map.of() : body));
    }
}
