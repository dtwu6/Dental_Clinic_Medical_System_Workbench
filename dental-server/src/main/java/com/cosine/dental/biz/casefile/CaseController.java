package com.cosine.dental.biz.casefile;

import java.nio.charset.StandardCharsets;
import java.util.Map;

import com.cosine.dental.common.ApiResponse;

import org.springframework.http.ContentDisposition;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestAttribute;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/** 病例接口：会员端只读归档病例，医护端读写本人病例 */
@RestController
@RequestMapping("/api")
public class CaseController {

    private final CaseService service;

    public CaseController(CaseService service) {
        this.service = service;
    }

    @GetMapping("/member/cases")
    public ApiResponse<Map<String, Object>> myCases(@RequestAttribute("userId") Long userId,
                                                    @RequestParam(required = false) String year,
                                                    @RequestParam(defaultValue = "1") int page,
                                                    @RequestParam(defaultValue = "10") int size) {
        return ApiResponse.ok(service.listMine(userId, year, page, size));
    }

    @GetMapping("/member/cases/{id}")
    public ApiResponse<Map<String, Object>> myCase(@RequestAttribute("userId") Long userId, @PathVariable Long id) {
        return ApiResponse.ok(service.detailMine(userId, id));
    }

    @GetMapping("/doctor/cases")
    public ApiResponse<Map<String, Object>> doctorCases(@RequestAttribute("userId") Long userId,
                                                        @RequestParam(required = false) String status,
                                                        @RequestParam(required = false) String keyword,
                                                        @RequestParam(defaultValue = "1") int page,
                                                        @RequestParam(defaultValue = "10") int size) {
        return ApiResponse.ok(service.listDoctor(userId, status, keyword, page, size));
    }

    @GetMapping("/doctor/cases/{id}")
    public ApiResponse<Map<String, Object>> doctorCase(@RequestAttribute("userId") Long userId, @PathVariable Long id) {
        return ApiResponse.ok(service.detailDoctor(userId, id));
    }

    @PostMapping("/doctor/cases")
    public ApiResponse<Map<String, Object>> save(@RequestAttribute("userId") Long userId,
                                                 @RequestBody(required = false) Map<String, Object> body) {
        return ApiResponse.ok(service.save(userId, body == null ? Map.of() : body));
    }

    /** 导出归档病例 PDF（仅 ARCHIVED、仅本人、写审计） */
    @GetMapping("/doctor/cases/{id}/pdf")
    public ResponseEntity<byte[]> pdf(@RequestAttribute("userId") Long userId, @PathVariable Long id) {
        CaseService.PdfFile file = service.exportPdf(userId, id);
        String disposition = ContentDisposition.attachment()
                .filename(file.filename(), StandardCharsets.UTF_8)
                .build().toString();
        return ResponseEntity.ok()
                .header(HttpHeaders.CONTENT_DISPOSITION, disposition)
                .header(HttpHeaders.CACHE_CONTROL, "no-store")
                .contentType(MediaType.APPLICATION_PDF)
                .body(file.bytes());
    }

    @PostMapping("/doctor/cases/{id}/archive")
    public ApiResponse<Map<String, Object>> archive(@RequestAttribute("userId") Long userId, @PathVariable Long id) {
        return ApiResponse.ok(service.archive(userId, id));
    }

    @DeleteMapping("/doctor/cases/{id}")
    public ApiResponse<Boolean> delete(@RequestAttribute("userId") Long userId, @PathVariable Long id) {
        return ApiResponse.ok(service.delete(userId, id));
    }
}
