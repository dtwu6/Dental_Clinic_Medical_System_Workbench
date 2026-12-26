package com.cosine.dental.common;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.dao.DataAccessException;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.NoHandlerFoundException;

@RestControllerAdvice
public class GlobalExceptionHandler {

    private static final Logger log = LoggerFactory.getLogger(GlobalExceptionHandler.class);

    @ExceptionHandler(BizException.class)
    public ResponseEntity<ApiResponse<Void>> handleBiz(BizException e) {
        return ResponseEntity.status(HttpStatus.OK).body(ApiResponse.fail(e.getCode(), e.getMessage()));
    }

    /** 页面路径不归后端管：明确返回 404 JSON，避免误报 500 */
    @ExceptionHandler(NoHandlerFoundException.class)
    public ResponseEntity<ApiResponse<Void>> handleNotFound(NoHandlerFoundException e) {
        return ResponseEntity.status(HttpStatus.NOT_FOUND)
                .body(ApiResponse.fail(40400, "接口不存在：" + e.getRequestURL()
                        + "（页面由 Nginx 托管，后端只提供 /api/**）"));
    }

    @ExceptionHandler(IllegalArgumentException.class)
    public ResponseEntity<ApiResponse<Void>> handleIllegalArgument(IllegalArgumentException e) {
        return ResponseEntity.ok(ApiResponse.fail(40001, e.getMessage()));
    }

    /** 数据库不可用（连接池拿不到连接 / 超时）：给前端可读提示，细节只进日志 */
    @ExceptionHandler(DataAccessException.class)
    public ResponseEntity<ApiResponse<Void>> handleDb(DataAccessException e) {
        log.error("数据库访问失败", e);
        String hint = "数据库暂时不可用，请稍后重试";
        String raw = String.valueOf(e.getMessage());
        if (raw.contains("Connection is not available") || raw.contains("request timed out")) {
            hint = "数据库连接超时，请稍后重试（若持续出现请检查数据库服务）";
        }
        return ResponseEntity.status(HttpStatus.SERVICE_UNAVAILABLE)
                .body(ApiResponse.fail(50300, hint));
    }

    @ExceptionHandler(Exception.class)
    public ResponseEntity<ApiResponse<Void>> handleOther(Exception e) {
        log.error("接口异常", e);
        return ResponseEntity.status(HttpStatus.INTERNAL_SERVER_ERROR)
                .body(ApiResponse.fail(50000, "服务暂时不可用，请稍后重试"));
    }
}
