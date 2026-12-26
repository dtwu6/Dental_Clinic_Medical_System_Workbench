package com.cosine.dental.biz.appointment;

import java.util.List;
import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 预约相关接口：会员端 + 医护端 */
@RestController
@RequestMapping("/api")
public class AppointmentController {

    private final AppointmentService service;

    public AppointmentController(AppointmentService service) {
        this.service = service;
    }

    /* ---------- 会员端 ---------- */

    @GetMapping("/member/slots")
    public ApiResponse<Map<String, Object>> slots(@RequestParam Long doctorId,
                                                  @RequestParam(defaultValue = "7") int days) {
        return ApiResponse.ok(service.slots(doctorId, days));
    }

    @PostMapping("/member/appointments")
    public ApiResponse<Map<String, Object>> create(@RequestAttribute("userId") Long userId,
                                                   @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        Map<String, Object> source = new java.util.LinkedHashMap<>();
        for (String k : List.of("source1", "source2", "source3", "source4", "referrerType", "referrer", "note")) {
            if (b.get(k) != null) {
                source.put(k, b.get(k));
            }
        }
        return ApiResponse.ok(service.create(userId,
                num(b.get("scheduleId")),
                str(b.get("purpose")),
                str(b.get("complaint")),
                source));
    }

    @GetMapping("/member/appointments")
    public ApiResponse<Map<String, Object>> mine(@RequestAttribute("userId") Long userId,
                                                 @RequestParam(required = false) String status,
                                                 @RequestParam(defaultValue = "1") int page,
                                                 @RequestParam(defaultValue = "10") int size) {
        return ApiResponse.ok(service.listMine(userId, status, page, size));
    }

    @GetMapping("/member/appointments/{id}")
    public ApiResponse<Map<String, Object>> detail(@RequestAttribute("userId") Long userId, @PathVariable Long id) {
        return ApiResponse.ok(service.detailMine(userId, id));
    }

    @PostMapping("/member/appointments/{id}/cancel")
    public ApiResponse<Map<String, Object>> cancel(@RequestAttribute("userId") Long userId,
                                                   @PathVariable Long id,
                                                   @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(service.cancelMine(userId, id, str(b.get("reason"))));
    }

    /* ---------- 医护端 ---------- */

    @GetMapping("/doctor/appointments")
    public ApiResponse<Map<String, Object>> doctorList(@RequestAttribute("userId") Long userId,
                                                       @RequestParam(required = false) String date,
                                                       @RequestParam(required = false) String status,
                                                       @RequestParam(required = false) String keyword,
                                                       @RequestParam(defaultValue = "1") int page,
                                                       @RequestParam(defaultValue = "10") int size) {
        return ApiResponse.ok(service.listDoctor(userId, date, status, keyword, page, size));
    }

    @PostMapping("/doctor/appointments/{id}/{action}")
    public ApiResponse<Map<String, Object>> action(@RequestAttribute("userId") Long userId,
                                                   @PathVariable Long id,
                                                   @PathVariable String action,
                                                   @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(service.transition(userId, id, action, str(b.get("reason"))));
    }

    @PostMapping("/doctor/appointments/{id}/reschedule")
    public ApiResponse<Map<String, Object>> reschedule(@RequestAttribute("userId") Long userId,
                                                       @PathVariable Long id,
                                                       @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(service.reschedule(userId, id, num(b.get("scheduleId")), str(b.get("reason"))));
    }

    @PostMapping("/doctor/appointments/batch-confirm")
    public ApiResponse<Map<String, Object>> batchConfirm(@RequestAttribute("userId") Long userId,
                                                         @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        List<Long> ids = new java.util.ArrayList<>();
        if (b.get("ids") instanceof List<?> list) {
            for (Object o : list) {
                ids.add(num(o));
            }
        }
        int n = service.batchConfirm(userId, ids);
        return ApiResponse.ok(Map.of("confirmed", n));
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static Long num(Object o) {
        if (o == null) {
            return 0L;
        }
        if (o instanceof Number n) {
            return n.longValue();
        }
        try {
            return Long.parseLong(String.valueOf(o));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }
}
