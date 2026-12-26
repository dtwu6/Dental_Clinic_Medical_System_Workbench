# OSS 自检脚本（独立于业务工程）

用 **OSS Java SDK V2**（`com.aliyun:alibabacloud-oss-v2`）验证 Bucket 连通性与权限。
凭证放在项目根目录 `.env.oss`（已加入 `.gitignore`，600 权限），不要提交到仓库。

## 运行

```bash
bash scripts/oss-selftest/run.sh
```

## 检查项

| 检查 | 接口 | 说明 |
| --- | --- | --- |
| Bucket 信息 | GetBucketInfo | 地域、Endpoint、存储类型、ACL、公共访问阻断 |
| 权限范围 | ListBuckets | 该 AK 能列出的 Bucket（越少越最小权限） |
| Bucket ACL | GetBucketAcl | 应为 private |
| CORS | GetBucketCors | 浏览器直传前需配置，未配置会提示 WARN |
| 列举 | ListObjectsV2 (`media/` 前缀) | 列表权限 |
| 写入 | PutObject | 往 `media/_selftest/` 写测试文件 |
| 元数据 | HeadObject | 大小、类型、ETag |
| 读取 | GetObject | 内容与写入一致 |
| 匿名访问 | 直接 HTTPS GET 对象 | 应返回 403（私有） |
| 预签名上传 | presign PutObject + PUT | 验证浏览器直传链路（HTTPS） |
| 预签名下载 | presign GetObject + GET | 验证签名读取链路 |
| 删除 | DeleteObject | 清理测试对象并确认无残留 |

脚本只读写 `{OSS_PREFIX}_selftest/` 下的临时对象，结束时自动删除。

## 迁移旧对象（一次性）

`run.sh` 支持 `--main` 指定入口类。`OssMigrate` 可将旧 Key 复制到新 Key，校验大小一致后删除旧对象：

```bash
bash scripts/oss-selftest/run.sh --main OssMigrate \
  'media/5/202612/old.png' 'media/刘洋-0005/202612/old.png'
```

加 `--delete-old` 时会在校验通过后删除旧对象；不加则只复制、保留旧对象。
