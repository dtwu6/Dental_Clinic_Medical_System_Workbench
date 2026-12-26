package com.cosine.dental.common;

/** 业务异常：code 与前端错误码表对应 */
public class BizException extends RuntimeException {

    private final int code;

    public BizException(int code, String message) {
        super(message);
        this.code = code;
    }

    public int getCode() {
        return code;
    }
}
