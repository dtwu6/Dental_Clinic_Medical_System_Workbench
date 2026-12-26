package com.cosine.dental;

import org.mybatis.spring.annotation.MapperScan;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;

/**
 * 余弦度口腔诊所运营管理系统 · 后端服务
 * <p>与前端静态站点分离部署：Nginx 托管页面，/api/** 反代到本服务。</p>
 */
@SpringBootApplication
@org.springframework.scheduling.annotation.EnableScheduling
@MapperScan("com.cosine.dental.domain.mapper")
public class DentalServerApplication {

    public static void main(String[] args) {
        SpringApplication.run(DentalServerApplication.class, args);
    }
}
