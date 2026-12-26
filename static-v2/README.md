# static-v2

牙科诊所管理系统的三端前端：**会员端 H5、医护端 PC、管理员端 PC**。

**零构建**：原生 HTML + CSS + ES Modules，不需要 Node.js，也不需要打包；由 Nginx 或本地同源网关直接托管。

## 目录

```text
static-v2/
├── login.html / register.html / error.html / index.html   # 公共入口
├── m/                              # 会员端（移动优先）
├── doctor/                         # 医护端（PC）
├── admin/                          # 管理员端（PC）
├── css/                            # 样式与设计令牌
├── js/
│   ├── pages/                      # 各页面脚本
│   ├── api/                        # API 适配层
│   └── core/                       # 路由、登录态、存储、同步、AI、图表等
├── partials/                       # 公共片段
├── assets/                         # 图片资源
└── vendor/                         # ECharts、mammoth 等
```

## 启动

推荐在项目根目录执行：

```bash
./start.sh
```

然后访问：

| 端 | 地址 |
| --- | --- |
| 会员端 | `http://127.0.0.1:8080/login.html` |
| 医护端 | `http://127.0.0.1:8080/doctor/login.html` |
| 管理员端 | `http://127.0.0.1:8080/admin/login.html` |

本地开发使用 `static-gateway-server/gateway.py`（8080）托管静态文件并反代 `/api`、`/ws` 到 Spring Boot（8081）；生产环境使用 Nginx，配置见 `deploy/nginx.conf`。

> 不要直接双击 HTML 文件打开：ES Module 与 `fetch` 会被 `file://` 拦截。

## 数据模式

- 默认：`mysql` 模式，所有数据通过同源 `/api` 访问 Spring Boot；影像 AI 报告由后端调用 DeepSeek 并写入 `media_report`；经营洞察由后端调用 DeepSeek 并写入 `analytics_insight`；
- 地址后加 `?mode=local`：退回浏览器本地演示模式（不连 MySQL），用于离线看界面；此时影像 AI 使用前端规则演示，经营洞察只显示规则结果；
- 临时指定后端：`?api=http://host:port`；
- 默认同源，不需要 CORS；生产环境通过 Nginx 将 `/api` 反代到后端。

## 演示账号

演示账号与默认密码见 [测试与演示数据](../docs/测试与演示数据.md)。这些账号仅用于本地演示，请勿用于生产。

## 主要功能入口

- 会员端：预约挂号、我的预约、我的病例、公告、医生介绍、个人资料、AI 助手；
- 医护端：工作台、预约管理、病例管理、AI 病历、归档 PDF、影像资料、客户管理、诊所公告、CBCT 阅片；
- 管理员端：客户管理、医护管理、排班、公告管理、经营账房、经营罗盘、管理员管理、诊所设置。

## 相关文档

- [部署指南](../docs/部署指南.md)
- [架构说明](../docs/架构说明.md)
- [产品手册](../docs/产品手册.md)
- [常见问题](../docs/常见问题.md)
- [PRD](../docs/PRD.md)
