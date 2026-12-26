# 更新日志

本项目的版本号沿用 PRD 的版本号，不等同于语义化版本（SemVer）。完整历史与验收项见 [docs/PRD.md](docs/PRD.md)。

## [Unreleased] — 第二阶段：代码整理

### 新增

- 仓库根文件：`README.md`、`LICENSE`（AGPL-3.0）、`NOTICE.md`、`CONTRIBUTING.md`、`CHANGELOG.md`、`.gitignore`
- 环境变量示例：`.env.ai.example`、`.env.oss.example`、`.env.db.example`、`.env.openclaw.example`
- 公开文档：产品手册、部署指南、常见问题、架构说明、测试与演示数据、安全与隐私
- `docs/PRD.md`：V2.51 完整 PRD 的公开脱敏版（替换示例域名、内网地址、Bucket 名称与演示密码）
- 代码目录：`dental-server/`、`static-v2/`、`static-gateway-server/`、`deploy/`、`scripts/`、`tests/`
- 接口冒烟脚本：`scripts/smoke-test.sh`
- 公开代码已脱敏：数据库默认值改为 `127.0.0.1` / `change-me`，CBCT 与 CORS 示例改为 `example.com`，启动脚本改为跨平台探测
- 已排除：`.env.*` 真实文件、`dental-server/.m2repo`、`dental-server/target`、`static-v2/preview`、`archive/`、`.research/`、`MEMORY.md`、`OpenClaw对接部署方案.md`、`.DS_Store` 等

### 说明

- 本仓库包含业务代码；不包含真实患者数据、真实密钥、数据库密码或生产域名；演示账号密码为合成演示凭据，文档在 `docs/测试与演示数据.md`，种子数据使用同一组合成账号，生产必须修改或关闭；
- 业务代码、测试与演示数据已整理进仓库；旧版 Python 同步服务已移除，`server/` 已重命名为 `static-gateway-server/`。

## V2.51 — 2026-12-26

- 管理员端经营罗盘「经营洞察」接入真实 DeepSeek 文本模型（默认 `deepseek-flash`），后端基于聚合经营数据生成 3–4 条结构化洞察；
- 结果写入 MySQL `analytics_insight`（列 + payload：insights/summary/meta/snapshot）；新增 `POST /api/admin/analytics/insights`；
- `GET /api/admin/analytics` 优先返回当前筛选/周期最近 AI 结果与 `insightMeta`；无 AI 结果时返回规则洞察并标记 `source=rule`；
- 前端当前筛选/周期无 AI 结果时自动生成一次，支持「AI 生成 / 重新生成」；并显示引擎、生成时间与免责声明；
- 生成失败返回明确错误，不保存伪结果；规则结果仅作保底，不冒充 AI；
- 新增 16.36、REQ-A-92~93、验收 F-131~F-135；已用真实 DeepSeek 调用、入库与 UI 验证。

## V2.50 — 2026-12-26

- 影像资料 AI 分析接入真实 DeepSeek 视觉模型（默认 `deepseek-flash`），后端从 OSS 读取照片/X 光片字节并生成结构化报告；
- 报告写入 MySQL `media_report`，同时更新 `media.reportId`；`POST /api/doctor/media/{id}/analyze`、`GET /api/doctor/media/{id}/report`；
- 报告弹窗显示模型引擎、置信度、分析局限，并支持「重新分析」；重新分析复用同一报告行；
- 旧版规则报告保留，可在报告弹窗点击「重新分析」替换；本地演示模式（`?mode=local`）仍使用前端规则；
- 新增 REQ-D-70~72、验收 F-126~F-130、PRD 16.35；已用合成图完成真实 DeepSeek 视觉调用、入库与 UI 验证。

## V2.49 — 2026-12-25

- 移除旧版 Python 同步服务与旧端口相关脚本/文档；
- `server/` 重命名为 `static-gateway-server/`，仅保留本地同源网关；
- `start.sh`、`env.js`、`deploy/`、`dental-server/README.md`、`OpenClaw` 文档同步更新；
- 删除废弃的纯静态部署文档 `DEPLOY-Rocky9.md`；
- PRD 升级 V2.49，16.11 / 16.13 / 16.14 改为当前 Spring Boot 单后端架构。

## V2.48 — 2026-12-24

- 影像资料卡片新增「患者标识」胶囊（姓名-手机尾号，如「徐婷-0011」），查看器标题同步；
- OSS 对象 Key 改为 `media/{患者标识}/{yyyyMM}/{uuid}.{ext}`，一个患者一个独立文件夹；
- 后端列表补全 `patientName / patientPhoneTail / patientLabel / kindLabel / sizeText`，关键字支持按患者姓名与患者标识匹配；
- 后端保存元数据时按患者标识校验 objectKey 前缀；
- 迁移历史对象，旧 `media/{patientId}/...` 迁移到患者标识目录并清理旧对象；
- 新增 REQ-D-67~69 与验收 F-123~F-125。

## V2.47 — 2026-12-24

- 影像资料二进制接入阿里云 OSS：私有 Bucket + 后端预签名 URL 直传；
- 元数据保存前 `HeadObject` 校验对象存在与大小一致；
- 预览/下载使用短时效签名 URL；删除时联动删除 OSS 对象；
- 前端 `filestore.js` 支持 OSS 模式与 IndexedDB 降级；
- 新增 OSS 自检脚本（连通性、权限、CORS、预签名、删除清理）；
- 新增 14.3 接口 `upload-url` / `{id}/url` 与验收 F-117~F-122。

## V2.46 — 2026-12-22

- 管理员端「诊所设置」新增「CBCT 阅片平台地址」输入框；
- 地址保存到 `clinicProfile.cbctUrl`，校验 `http(s)://` 与长度，留空回退默认值；
- 医护端侧栏优先读取该配置，未配置时回退 `config.js` 的默认地址；
- 修复诊所设置保存按钮调用不存在方法的问题，改用 `updateClinicProfile`。

## V2.45 — 2026-12-20

- 医护端侧栏新增「CBCT 阅片」外链入口，带外链图标与悬停提示；
- 新窗口打开独立部署的 CBCT 阅片平台；只做跳转，不传患者/病例参数；
- 新增 8.6 与验收 F-111~F-113。

## V2.44 — 2026-12-17

- AI 病历新增辅助诊断候选（含依据与不确定性），医生确认后才写入；
- 接入 OpenAI 兼容接口（默认 DeepSeek），API Key 仅存服务端环境变量；
- AI 结果不自动写入、不自动归档；
- 新增/更新验收 F-103、F-110。

## V2.43 — 2026-12-17

- 病例编辑增强：过敏史、口腔检查、影像学检查、处置记录与模板；
- 新增「AI 快速生成 / AI 生成病历」，逐项对比后采用；
- 归档病例支持 A4 PDF 导出（诊所抬头、患者信息脱敏、医生签名栏、AI 辅助声明）；
- 模型失败/未配置时回退本地模板，不阻断保存。

## V2.34 — 2026-12-12

- AI 助手链路与协议约束、会话隔离、Gateway token 不进前端；
- 聊天记录 24h 持久化、常问推荐、断线自动重连；
- 汇总多项 AI 助手缺陷修复。

## V2.30 — 2026-12-08

- 会员端 AI 助手接入 OpenClaw Gateway（WebSocket）；
- 后端代理 `/ws/ai`，完成协议握手并注入 Gateway token；
- 回复异步事件；WebSocket 不可用时回退 REST。

## V2.28 — 2026-11-30

- 会员端新增悬浮 AI 助手「余小弦」；
- 支持地址、电话、营业时间、预约流程、科室医生、项目价格等知识库问答。

## V2.13 — 2026-11-22

- 确定前后端分离部署形态：静态前端 + Spring Boot REST + MySQL；
- Nginx 托管静态并反代 `/api/`；
- 移除 Thymeleaf 服务端渲染。

## V2.12 — 2026-11-22

- 结构化数据迁移到 MySQL 8；
- 通过同步服务实现「启动拉取快照 + 写操作回推」；
- 预留增量写入与阿里云 RDS 适配。

## V2.4 — 2026-11-19

- 经营账房新增口腔医用耗材库与诊疗项目耗材清单（BOM）；
- 支出可按项目自动核算材料成本并扣减库存，作废自动回补。

## V2.3 — 2026-11-19

- 管理员端新增经营账房与经营罗盘；
- 新增收入/支出分类、流水、经营看板、趋势、构成与洞察。

## V2.0 — 2026-11-17

- 按三端 12 模块重构：会员端 5 模块、医护端 3 模块、管理员端 4 模块；
- 补齐病例、客户、药品、排班、公告等完整需求与数据模型。

---

未在本页列出的其他版本（V1.x、V2.1~V2.2、V2.5~V2.11、V2.14~V2.42 等）请查看 [docs/PRD.md](docs/PRD.md) 的修订历史与版本记录。
