# dental-server

牙科诊所管理系统的 Spring Boot 后端服务。

**技术栈**：Java 17 · Spring Boot 2.7.18 · Spring MVC · Spring JDBC / MyBatis-Plus · MySQL 8 · JWT · OSS Java SDK V2。

## 快速开始

```bash
cd dental-server

# 编译
mvn -DskipTests package

# 启动（默认 8081）
./run.sh
# 或
java -jar target/dental-server.jar
```

健康检查：

```bash
curl http://127.0.0.1:8081/api/health
```

> 推荐在项目根目录使用 `./start.sh`，它会同时启动后端（8081）和本地同源网关（8080）。

## 配置

后端读取环境变量；本地开发可复制项目根目录的示例文件：

```bash
cd ..
cp .env.db.example .env.db
cp .env.ai.example .env.ai          # 可选：AI 病历 / 影像 AI
cp .env.oss.example .env.oss        # 可选：影像资料 OSS
```

| 变量 | 说明 |
| --- | --- |
| `SERVER_PORT` | 服务端口，默认 `8081` |
| `DB_HOST` / `DB_PORT` / `DB_NAME` | MySQL 地址、端口、库名 |
| `DB_USER` / `DB_PASSWORD` | MySQL 账号/密码，**不要在代码中写死** |
| `JWT_SECRET` | JWT 签名密钥，生产必须使用长随机值 |
| `JWT_ENABLED` | 是否启用 JWT 校验，默认 `true` |
| `DEMO_ENABLED` | 是否开放演示账号列表，生产设为 `false` |
| `SCHEMA_INIT` | 启动时幂等建表，默认 `true`；生产初始化后建议 `false` |
| `APP_PDF_FONT` | 归档 PDF 中文字体路径（Linux 建议显式配置） |
| `AI_CASE_*` | AI 病历（OpenAI 兼容）配置，见 `.env.ai.example` |
| `AI_MEDIA_*` | 影像 AI 分析配置；为空时复用 `AI_CASE_*`（含 API Key/模型/Base URL） |
| `AI_ANALYTICS_*` | 经营洞察 AI 配置；为空时复用 `AI_CASE_*` |
| `OSS_*` | 阿里云 OSS 配置，见 `.env.oss.example` |
| `OPENCLAW_WS_*` | 可选：会员端 AI 助手 WebSocket 配置 |

详细说明见 [部署指南](../docs/部署指南.md)。

## 主要接口

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/health` | 健康检查 |
| POST | `/api/auth/login` | 三端登录，返回 JWT |
| GET | `/api/snapshot` | 全量结构化数据快照 |
| POST | `/api/rows/{key}` | 行级增量 upsert/delete |
| PUT/POST | `/api/table/{key}` | 整表事务替换 |
| GET | `/api/doctor/media` | 医护端影像资料列表 |
| POST | `/api/doctor/media/upload-url` | 获取 OSS 预签名上传地址 |
| POST | `/api/doctor/media` | 保存影像元数据（`HeadObject` 校验） |
| GET | `/api/doctor/media/{id}/url` | 获取短时效签名访问地址 |
| DELETE | `/api/doctor/media/{id}` | 删除资料、其全部报告与 OSS 对象 |
| POST | `/api/doctor/media/{id}/analyze` | 调用 DeepSeek 视觉模型分析照片/X 光片，写入 `media_report` |
| GET | `/api/doctor/media/{id}/report` | 读取该资料最新报告（无报告返回 null） |
| GET | `/api/admin/analytics` | 经营罗盘数据；优先返回当前筛选/周期最近 AI 洞察 |
| POST | `/api/admin/analytics/insights` | 调用 DeepSeek 生成经营洞察并写入 `analytics_insight` |

## 影像 AI 分析

- 仅 `PHOTO` / `XRAY` 支持；后端从 OSS 读取图片字节，调用 OpenAI 兼容视觉模型（默认 DeepSeek `deepseek-flash`）；
- 报告写入 `media_report`（payload JSON），并更新 `media.reportId`；重新分析复用同一报告行；
- 模型未配置、OSS 不可用、图片非支持格式/超限、超时或返回非 JSON 时返回明确错误，不生成伪报告；
- 本地演示模式（`?mode=local`）仍使用前端规则分析。

## 经营洞察 AI

- 仅管理员端；后端基于当前筛选/周期的聚合经营数据调用 DeepSeek，生成 3–4 条 `{level,title,desc,action}`；
- 结果写入 `analytics_insight`（列 + payload：insights/summary/meta/snapshot），重新生成保留历史行；
- `GET /api/admin/analytics` 按 range/doctor/category/period 返回最近 AI 结果与 `insightMeta`；无 AI 结果时返回规则结果与 `source=rule`；
- 失败返回明确错误，不保存伪结果；前端保留规则保底，可手动重试。

## 测试

```bash
mvn test
```

当前包含 Spring Boot 上下文加载测试；完整测试与演示数据说明见 [测试与演示数据](../docs/测试与演示数据.md)。

## OSS 自检

```bash
bash scripts/oss-selftest/run.sh
```

（在项目根目录执行；脚本会读取根目录 `.env.oss`，编译并运行 `scripts/oss-selftest`。）

## 相关文档

- [部署指南](../docs/部署指南.md)
- [架构说明](../docs/架构说明.md)
- [常见问题](../docs/常见问题.md)
- [安全与隐私](../docs/安全与隐私.md)
- [产品手册](../docs/产品手册.md)
