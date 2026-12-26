package com.cosine.dental.biz.customer;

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

/** 客户管理接口：管理员端维护全部客户，医护端看本人客户 */
@RestController
@RequestMapping("/api")
public class CustomerController {

    private final CustomerService service;

    public CustomerController(CustomerService service) {
        this.service = service;
    }

    /* ---------- 管理员端 ---------- */

    @GetMapping("/admin/customers")
    public ApiResponse<Map<String, Object>> list(@RequestParam(required = false) String keyword,
                                                 @RequestParam(required = false) String status,
                                                 @RequestParam(defaultValue = "1") int page,
                                                 @RequestParam(defaultValue = "10") int size) {
        return ApiResponse.ok(service.listAll(keyword, status, page, size));
    }

    @GetMapping("/admin/customers/{id}")
    public ApiResponse<Map<String, Object>> detail(@PathVariable Long id) {
        return ApiResponse.ok(service.detail(id));
    }

    @PostMapping("/admin/customers")
    public ApiResponse<Map<String, Object>> create(@RequestAttribute("userId") Long userId,
                                                   @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(service.create(userId, body == null ? Map.of() : body));
    }

    @PostMapping("/admin/customers/{id}")
    public ApiResponse<Boolean> update(@PathVariable Long id,
                                       @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(service.update(id, body == null ? Map.of() : body));
    }

    @PostMapping("/admin/customers/{id}/status")
    public ApiResponse<Map<String, Object>> status(@PathVariable Long id,
                                                   @RequestBody(required = false) Map<String, Object> body) {
        Map<String, Object> b = body == null ? Map.of() : body;
        Integer status = b.get("status") == null ? 1 : ((Number) b.get("status")).intValue();
        return ApiResponse.ok(service.setStatus(id, status, b.get("reason") == null ? "" : String.valueOf(b.get("reason"))));
    }

    @PostMapping("/admin/customers/{id}/reset-password")
    public ApiResponse<Map<String, Object>> resetPassword(@PathVariable Long id) {
        return ApiResponse.ok(service.resetPassword(id));
    }

    @GetMapping("/admin/customers/{id}/logs")
    public ApiResponse<List<Map<String, Object>>> logs(@PathVariable Long id) {
        return ApiResponse.ok(service.logs(id));
    }

    /* ---------- 医护端 ---------- */

    @GetMapping("/doctor/customers")
    public ApiResponse<Map<String, Object>> doctorList(@RequestAttribute("userId") Long userId,
                                                       @RequestParam(required = false) String keyword,
                                                       @RequestParam(defaultValue = "1") int page,
                                                       @RequestParam(defaultValue = "10") int size) {
        return ApiResponse.ok(service.listDoctor(userId, keyword, page, size));
    }

    @GetMapping("/doctor/customers/{id}")
    public ApiResponse<Map<String, Object>> doctorDetail(@RequestAttribute("userId") Long userId,
                                                         @PathVariable Long id) {
        return ApiResponse.ok(service.detailDoctor(userId, id));
    }

    @GetMapping("/doctor/patient-options")
    public ApiResponse<List<Map<String, Object>>> options(@RequestAttribute("userId") Long userId,
                                                          @RequestParam(required = false) String keyword) {
        return ApiResponse.ok(service.patientOptions(userId, keyword));
    }
}
