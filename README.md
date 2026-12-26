# 牙科诊所管理系统 · Dental Clinic Medical System

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)
[![Java](https://img.shields.io/badge/Java-17-orange.svg)](https://adoptium.net/)
[![Spring Boot](https://img.shields.io/badge/Spring%20Boot-2.7.18-brightgreen.svg)](https://spring.io/projects/spring-boot)
[![MySQL](https://img.shields.io/badge/MySQL-8.0-blue.svg)](https://www.mysql.com/)
[![Frontend](https://img.shields.io/badge/frontend-static%20ES%20modules-0ea5e9.svg)](#技术栈)

> 面向中小型口腔诊所的三端一体化诊疗管理系统：**会员端 H5 / 医护端 PC / 管理员端 PC**，以「预约 → 就诊 → 电子病历 → 复诊」为主轴，覆盖客户档案、排班、经营账房、耗材成本、AI 病历与辅助诊断、影像资料 OSS 与 AI 影像分析、经营洞察 AI、CBCT 阅片外链。

> **仓库状态**：已包含可运行的完整代码：Spring Boot 后端、静态前端、本地同源网关、部署配置、OSS 自检脚本与公开文档。本仓库不包含真实患者数据、API Key、数据库密码或生产环境域名。

---

## 目录

- [项目简介](#项目简介)
- [功能亮点](#功能亮点)
- [三端与角色](#三端与角色)
- [技术栈](#技术栈)
- [系统架构](#系统架构)
- [仓库结构](#仓库结构)
- [快速开始](#快速开始)
- [演示账号](#演示账号)
- [文档](#文档)
- [安全与隐私](#安全与隐私)
- [AI 使用声明](#ai-使用声明)
- [已知限制](#已知限制)
- [参与贡献](#参与贡献)
- [维护者](#维护者)
- [开源协议与致谢](#开源协议与致谢)

---

## 项目简介

中小型牙科诊所的日常运营常常卡在几个断点上：预约靠电话和小本子、病历散落在各诊室、库存与耗材靠手工台账、停诊通知靠逐个打电话；患者的预约、就诊记录和复诊安排也缺乏统一视图。

本项目把会员、医护、管理员三类角色的工作收进同一套数据底座：

- **会员端**：手机 H5，预约挂号、查看本人病例、阅读公告、维护个人资料；
- **医护端**：PC 后台，预约处理、电子病历、AI 病历生成、归档 PDF、影像资料、客户档案、CBCT 阅片入口；
- **管理员端**：PC 后台，客户与医护管理、排班、公告、经营账房、经营罗盘、管理员账号、诊所设置；
- **一套数据三个视角**：同一条预约，会员看到「我的预约」，医护看到「待接诊」，管理员看到「客户到访」。

系统按 **三端 · 17 个模块 · 规划 47 个页面** 设计；当前实现 42 个页面，药品管理 5 个页面按 PRD 暂缓。需求基线见 [docs/PRD.md](docs/PRD.md)（V2.51，公开脱敏版）。

## 功能亮点

### 会员端（移动 H5）

- 手机号注册 / 登录，JWT 鉴权；
- 医生列表与详情、号源时段、在线预约、取消预约；
- 我的预约、预约详情、我的病例、病例详情；
- 诊所公告、个人资料、修改密码；
- 可选 AI 助手「余小弦」：基于诊所知识库回答地址、电话、营业时间、预约流程、项目价格等问题，支持 OpenClaw WebSocket 接入与本地规则回退。

### 医护端（PC）

- 今日工作台：待确认预约、今日接诊、快捷入口；
- 预约管理：确认 / 拒绝 / 完成 / 改期、批量确认、停诊申请；
- 病例管理：新建 / 编辑 / 归档 / 历史病例 / 病例详情；
- **AI 病历**：按模板生成与润色，逐项对比后「采用」，不自动写入；
- **AI 辅助诊断候选**：含依据与不确定性提示，医生确认后才写入诊断；
- **归档 PDF 导出**：A4、诊所抬头、患者信息脱敏、医生签名栏、AI 辅助声明；
- **影像资料**：口腔照片 / X 光片 / 病历资料 / 视频上传归档，支持图片灯箱、视频、PDF、Word（docx）预览；照片/X 光片可由 DeepSeek 视觉模型生成 AI 报告并写入 MySQL；
- **影像资料 OSS**：私有 Bucket + 后端预签名 URL 直传，签名 URL 预览/下载，按「患者标识」分文件夹；
- **CBCT 阅片**：侧栏外链入口，新窗口打开独立部署的 CBCT 平台；地址可在管理员端「诊所设置」修改；
- 客户档案与就诊时间线、诊所公告。

### 管理员端（PC）

- 客户管理：查询、启停用、重置密码、查看就诊记录；
- 医护管理：档案、科室、职称、排班；
- 公告管理：撰写、发布、置顶、下架；
- **经营账房**：收入/支出流水、诊疗项目与费用分类、固定支出、月结、导出；
- **耗材成本**：口腔医用耗材库、诊疗项目耗材清单（BOM）、支出自动核算材料成本并扣减库存；
- **经营罗盘**：KPI、趋势、构成、医生/项目排行、DeepSeek AI 经营洞察（结果写入 `analytics_insight`，规则保底），支持下钻到流水；
- **管理员管理**：管理员账号 CRUD、自保护、超管保护、最后管理员保护；
- **诊所设置**：地址、电话、营业时间、患者来源渠道、CBCT 阅片平台地址等；
- 药品管理（PRD 规划 5 页，当前暂缓）。

### 平台能力

- 三端登录、JWT access/refresh、BCrypt 密码、失败锁定、角色路由守卫；
- 医生数据隔离：医护端只看到本人名下的预约、病例与客户；
- 管理员只读查看客户就诊记录，不介入病历编辑；
- 操作审计日志（不含病历正文与文件内容）；
- MySQL 结构化业务列 + `payload JSON`，字段扩展不丢数据；
- 后端异常统一降级为友好提示，不向用户暴露堆栈；
- 图片/视频/PDF/Word 预览；后端不可用时前端可回退本地演示模式；
- 可选 OpenClaw AI 助手与病历智能体。

## 三端与角色

| 角色 | 枚举 | 使用端 | 核心诉求 |
| --- | --- | --- | --- |
| 会员（患者） | `PATIENT` | 会员端 H5 | 约得上、看得懂、查得到 |
| 医护（医生） | `DOCTOR` | 医护端 PC | 少点几下、别漏患者 |
| 管理员 | `ADMIN` | 管理员端 PC | 一屏看清人、货、客 |

权限边界：

- 会员只能查看和操作本人数据；
- 医护只能查看本人名下的预约、病例、客户与影像资料；
- 管理员可以管理客户、医护、排班、公告、经营数据，但**不能新建/编辑病历正文**；管理员查看客户就诊记录为只读；
- 管理员端不提供 CBCT 阅片入口；CBCT 入口在医护端侧栏「资料」分组。

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | 原生 HTML + CSS + ES Modules，**零构建、零 Node 依赖**；ECharts、mammoth 等以本地 vendored 形式引入 |
| 后端 | Java 17 + Spring Boot 2.7.18 + Spring MVC + Spring JDBC/MyBatis-Plus + JWT |
| 数据库 | MySQL 8（业务列 + `payload JSON`），支持阿里云 RDS |
| 本地网关 | Python 3 同源网关（静态文件 + `/api` 反代），本地开发等价于 Nginx |
| 生产入口 | Nginx 托管静态文件并反代 `/api/` |
| 文件存储 | 阿里云 OSS 私有 Bucket，后端预签名 URL 直传 / 签名读取；未配置时回退浏览器 IndexedDB |
| AI 病历 | OpenAI 兼容 Chat Completions（默认 DeepSeek）；失败自动回退本地模板 |
| AI 影像分析 | DeepSeek `deepseek-flash` 视觉输入（OpenAI 兼容 `image_url`）；报告入库 `media_report`，支持重新分析 |
| AI 经营洞察 | DeepSeek `deepseek-flash` 文本生成；洞察入库 `analytics_insight`，当前筛选/周期无结果时自动生成，规则保底 |
| AI 助手 | 本地规则问答 / OpenClaw WebSocket 智能体（可选） |
| 外部阅片 | CBCT 阅片平台外链（仅跳转，不做数据对接） |

## 系统架构

```text
浏览器
  │
  ├── 会员端 H5  /  医护端 PC  /  管理员端 PC
  │
  ▼
Nginx :80/443 或 本地同源网关 :8080
  ├── /            → static-v2 静态文件（HTML / CSS / ES Modules / vendor）
  └── /api/*       → Spring Boot :8081（登录、业务、同步、AI、OSS 签名）
                          │
                          ├── MySQL 8（业务数据 + payload JSON）
                          ├── 阿里云 OSS（影像资料二进制，私有 Bucket）
                          ├── OpenAI 兼容模型（AI 病历 / 影像分析 / 经营洞察，可选）
                          └── OpenClaw Gateway（AI 助手，可选）

医护端侧栏 ──外链──▶ 独立部署的 CBCT 阅片平台（新窗口）
```

请求链路：

1. 浏览器加载静态 HTML/ES Module；
2. 页面通过统一 `API` 适配层调用 `/api/**`；
3. 网关/Nginx 将 `/api/**` 反代到 Spring Boot；
4. Spring Boot 校验 JWT 与数据归属后访问 MySQL / OSS / AI 服务；
5. 影像上传由后端签发预签名 URL，浏览器直接 `PUT` 到 OSS，元数据仍由后端校验与保存。

更详细的模块、数据流、权限与安全设计见 [docs/架构说明.md](docs/架构说明.md)。

## 仓库结构

```text
.
├── README.md
├── LICENSE                    # AGPL-3.0
├── NOTICE.md                  # 第三方参考与许可说明
├── CONTRIBUTING.md
├── CHANGELOG.md
├── .gitignore
├── .env.ai.example            # AI 病历 / 影像分析 / 经营洞察配置示例（不含真实 Key）
├── .env.oss.example           # OSS 配置示例（不含真实 AK/SK）
├── .env.db.example            # MySQL 连接示例
├── .env.openclaw.example      # 可选 OpenClaw 配置示例
├── start.sh                   # 一键启动：Spring Boot + 本地网关
├── docs/
│   ├── PRD.md                 # 完整 PRD（V2.51，公开脱敏版）
│   ├── 产品手册.md
│   ├── 部署指南.md
│   ├── 常见问题.md
│   ├── 架构说明.md
│   ├── 测试与演示数据.md
│   ├── 安全与隐私.md
│   └── assets/                # 截图等静态资源（后续补充）
├── dental-server/             # Spring Boot 2.7 后端
├── static-v2/                 # 静态前端（会员 / 医护 / 管理员）
├── static-gateway-server/     # 本地同源网关（静态 + /api、/ws 代理）
├── deploy/                    # Nginx / 部署配置
├── scripts/                   # OSS 自检、迁移、测试脚本
└── tests/                     # 测试说明与后续端到端用例
```

代码目录已包含实现；`docs/` 提供产品、部署、架构、测试与安全文档。

## 快速开始

> 以下命令可直接使用；请先准备 MySQL 8 并填写 `.env.db`。

### 环境要求

- JDK 17
- Maven 3.8+
- Python 3.9+
- MySQL 8.0
- 现代浏览器（Chrome / Edge / Safari / Firefox）

### 本地启动

```bash
# 1. 准备 MySQL 8，创建数据库 dental_clinic（字符集 utf8mb4）
#    参考 docs/部署指南.md

# 2. 配置环境变量（按需）
cp .env.db.example .env.db          # 填写数据库连接
cp .env.ai.example .env.ai          # 可选：AI 病历 / 影像 AI 分析 / 经营洞察
cp .env.oss.example .env.oss        # 可选：影像资料 OSS

# 3. 一键启动：Spring Boot :8081 + 本地同源网关 :8080
./start.sh
```

打开：

| 端 | 地址 |
| --- | --- |
| 会员端 | `http://127.0.0.1:8080/login.html` |
| 医护端 | `http://127.0.0.1:8080/doctor/login.html` |
| 管理员端 | `http://127.0.0.1:8080/admin/login.html` |

必须通过 HTTP 访问，不能直接双击 HTML（ES Module 与 `fetch` 会被 `file://` 拦截）。

> 没有 MySQL 时可在地址后加 `?mode=local` 退回纯浏览器演示模式（不连数据库，便于看界面）。

完整部署、Nginx、SELinux、OSS、AI、CBCT 配置见 [docs/部署指南.md](docs/部署指南.md)。

## 演示账号

系统内置合成演示数据。演示账号的**默认密码**见 [docs/测试与演示数据.md](docs/测试与演示数据.md)，仅用于本地演示，正式部署前请修改或停用。

| 角色 | 账号 |
| --- | --- |
| 管理员 | `admin` / `admin2` |
| 医护 | `doctor1` ~ `doctor6` |
| 会员 | `13800000001` ~ `13800000012` |

> 登录名不是姓名：管理员用登录名，医护用工号，会员用注册手机号。

## 文档

| 文档 | 内容 |
| --- | --- |
| [docs/PRD.md](docs/PRD.md) | 完整产品需求文档（V2.51，公开脱敏版） |
| [docs/产品手册.md](docs/产品手册.md) | 三端功能说明与操作流程 |
| [docs/部署指南.md](docs/部署指南.md) | 本地启动、MySQL、Nginx、OSS、AI、CBCT 配置 |
| [docs/常见问题.md](docs/常见问题.md) | 登录、数据库、CORS、OSS、AI、CBCT 等排障 |
| [docs/架构说明.md](docs/架构说明.md) | 技术架构、模块、数据流、权限与设计决策 |
| [docs/测试与演示数据.md](docs/测试与演示数据.md) | 演示账号、种子数据、测试现状与回归清单 |
| [docs/安全与隐私.md](docs/安全与隐私.md) | 医疗数据、密钥、OSS、AI 与外部跳转的边界 |
| [CONTRIBUTING.md](CONTRIBUTING.md) | 开发环境、提交规范、PR 检查清单 |
| [tests/README.md](tests/README.md) | 测试现状与后续自动化计划 |
| [CHANGELOG.md](CHANGELOG.md) | 版本变更摘要 |
| [LICENSE](LICENSE) | AGPL-3.0 |

## 安全与隐私

- 本仓库**不提交**任何真实患者数据、API Key、数据库密码、OSS AK/SK、OpenClaw token 或生产域名；`.env.*` 已被 `.gitignore` 排除，只保留 `.example` 示例；
- 演示数据为合成数据；真实使用时请替换为诊所自己的数据，并遵守当地医疗数据与个人信息保护法规；
- 影像资料使用**私有 OSS Bucket**，浏览器只拿短时效预签名 URL，AK/SK 仅存在服务端环境变量；
- AI 病历默认开启脱敏开关；AI 结果不自动写入病历、不自动归档，必须由医生确认；影像 AI 会将图片字节发送给模型服务商，不发送患者姓名/手机号；经营洞察只发送聚合经营数据，不发送患者身份信息；请在部署前评估数据合规；
- CBCT 阅片仅做外链跳转，不携带患者/病例参数、不调用平台 API、不做登录态互通；
- 更多边界与上线检查见 [docs/安全与隐私.md](docs/安全与隐私.md)。

## AI 使用声明

- 本系统**不是医疗器械**，不用于疾病诊断、治疗或预防的自动决策；
- AI 生成的病历内容、辅助诊断候选、影像分析与经营洞察均为**辅助参考**；医疗相关内容必须由具备资质的医生审核、修改并确认，经营洞察请结合真实业务判断；
- AI 病历未配置/失败时回退本地模板；AI 助手回退本地规则；影像 AI 未配置/失败时返回明确错误，不生成伪报告；经营洞察 AI 失败时保留规则结果，可手动重试；
- 使用第三方模型服务时，请自行评估其数据合规、隐私政策与网络可达性。

## 已知限制

- 药品管理 5 个页面按 PRD 暂缓（药品档案、入库、出库、库存记录等）；
- 在线支付、医保结算、电子发票不在本期范围；
- 单诊所部署，不做多门店/连锁隔离（表结构预留扩展位）；
- 会员端为移动 H5，不提供原生 App/小程序；
- 医护端按 PC 设计，1024px 以下仅保证可查看；
- 影像资料上传单文件 ≤ 200MB；旧版 `.doc` 不支持在线预览，仅支持下载；
- 第三方服务（OSS、AI、OpenClaw、CBCT）未配置时，对应功能降级或不显示，不影响基础预约、病历与后台管理；影像 AI 分析需要 OSS 存储与模型配置；经营洞察自动生成需要模型配置，失败时保留规则结果。

## 参与贡献

欢迎提交 Issue 与 Pull Request。开始前请阅读 [CONTRIBUTING.md](CONTRIBUTING.md)，特别是：

- 不要提交真实患者信息、密钥或内部网络地址；
- 变更权限、审计、AI、影像存储或数据库结构时，请同步更新文档与测试；
- 提交前运行相关测试与自检脚本。

## 维护者

- 作者 / 仓库维护者：TODO（请填写 GitHub 用户名与联系方式）
- 仓库：`Dental-Clinic-Medical-System`

## 开源协议与致谢

本项目采用 **GNU Affero General Public License v3.0（AGPL-3.0）**，详见 [LICENSE](LICENSE)。

仓库组织与文档分类参考了 [GD-DentOS](https://github.com/GDguzi/GD-DentOS)（AGPL-3.0）；当前阶段未复制其业务代码，详见 [NOTICE.md](NOTICE.md)。
