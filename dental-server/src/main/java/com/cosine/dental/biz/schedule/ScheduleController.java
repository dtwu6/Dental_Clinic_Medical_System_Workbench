package com.cosine.dental.biz.schedule;

import java.util.ArrayList;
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

/** 排班接口：管理员排班与审批，医生查看可停诊时段并提交申请 */
@RestController
@RequestMapping("/api")
public class ScheduleController {

    private final ScheduleService service;

    public ScheduleController(ScheduleService service) {
        this.service = service;
    }

    /* ---------- 管理员端 ---------- */

    @GetMapping("/admin/schedule/grid")
    public ApiResponse<Map<String, Object>> grid(@RequestParam(required = false) Long doctorId,
                                                 @RequestParam(required = false) String startDate,
                                                 @RequestParam(defaultValue = "14") int days) {
        return ApiResponse.ok(service.grid(doctorId, startDate, days));
    }

    @PostMapping("/admin/schedule/generate")
    public ApiResponse<Map<String, Object>> generate(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        List<Integer> weekdays = new ArrayList<>();
        if (b.get("weekdays") instanceof List<?> list) {
            for (Object o : list) {
                weekdays.add(num(o));
            }
        }
        List<String> times = new ArrayList<>();
        if (b.get("times") instanceof List<?> list) {
            for (Object o : list) {
                times.add(String.valueOf(o));
            }
        }
        return ApiResponse.ok(service.generate(longOf(b.get("doctorId")), str(b.get("startDate")),
                b.get("days") == null ? 14 : num(b.get("days")), weekdays, times,
                b.get("capacity") == null ? 1 : num(b.get("capacity"))));
    }

    @PostMapping("/admin/schedule/toggle")
    public ApiResponse<Map<String, Object>> toggle(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        boolean suspended = Boolean.TRUE.equals(b.get("suspended")) || "true".equals(String.valueOf(b.get("suspended")));
        return ApiResponse.ok(service.toggle(longOf(b.get("doctorId")), str(b.get("date")), str(b.get("start")), suspended));
    }

    @PostMapping("/admin/schedule/capacity")
    public ApiResponse<Map<String, Object>> capacity(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        return ApiResponse.ok(service.capacity(longOf(b.get("doctorId")), str(b.get("date")),
                str(b.get("start")), b.get("capacity") == null ? 1 : num(b.get("capacity"))));
    }

    @PostMapping("/admin/schedule/batch-suspend")
    public ApiResponse<Map<String, Object>> batchSuspend(@RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        boolean force = Boolean.TRUE.equals(b.get("force")) || "true".equals(String.valueOf(b.get("force")));
        return ApiResponse.ok(service.batchSuspend(longOf(b.get("doctorId")), str(b.get("from")),
                str(b.get("to")), str(b.get("reason")), force));
    }

    @GetMapping("/admin/leave-requests")
    public ApiResponse<Map<String, Object>> leaves(@RequestParam(required = false) String status) {
        return ApiResponse.ok(service.listLeave(status));
    }

    @PostMapping("/admin/leave-requests/{id}/review")
    public ApiResponse<Map<String, Object>> review(@PathVariable Long id,
                                                   @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        boolean approve = Boolean.TRUE.equals(b.get("approve")) || "true".equals(String.valueOf(b.get("approve")));
        return ApiResponse.ok(service.reviewLeave(id, approve, str(b.get("remark"))));
    }

    /* ---------- 医护端 ---------- */

    @GetMapping("/doctor/my-slots")
    public ApiResponse<List<Map<String, Object>>> mySlots(@RequestAttribute("userId") Long userId,
                                                          @RequestParam(defaultValue = "14") int days) {
        return ApiResponse.ok(service.mySlots(userId, days));
    }

    @PostMapping("/doctor/leave-requests")
    public ApiResponse<Map<String, Object>> submitLeave(@RequestAttribute("userId") Long userId,
                                                        @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        List<String> slots = new ArrayList<>();
        if (b.get("slots") instanceof List<?> list) {
            for (Object o : list) {
                slots.add(String.valueOf(o));
            }
        }
        return ApiResponse.ok(service.submitLeave(userId, str(b.get("date")), slots, str(b.get("reason"))));
    }

    private static String str(Object o) {
        return o == null ? "" : String.valueOf(o);
    }

    private static int num(Object o) {
        return o == null ? 0 : ((Number) o).intValue();
    }

    private static Long longOf(Object o) {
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
