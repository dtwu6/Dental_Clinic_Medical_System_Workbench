package com.cosine.dental.sync;

import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;

/** 启动时确保 21 张表存在 */
@Component
public class SchemaInitializer implements ApplicationRunner {

    private static final Logger log = LoggerFactory.getLogger(SchemaInitializer.class);

    private final SyncService syncService;

    @Value("${app.schema.init:true}")
    private boolean init;

    public SchemaInitializer(SyncService syncService) {
        this.syncService = syncService;
    }

    @Override
    public void run(org.springframework.boot.ApplicationArguments args) {
        if (!init) {
            return;
        }
        try {
            syncService.ensureTables();
            log.info("表结构检查完成（同步表，含 analytics_insight）");
        } catch (Exception e) {
            log.warn("表结构初始化失败：{}", e.getMessage());
        }
    }
}
