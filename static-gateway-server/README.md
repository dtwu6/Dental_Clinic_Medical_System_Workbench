# static-gateway-server

本地开发用的**同源网关**：在没有 Nginx 的环境下，模拟「静态前端 + `/api` 同源反代」的部署形态。

## 作用

```text
浏览器 :8080
  ├── /            → static-v2 静态文件（HTML / CSS / ES Modules / vendor）
  ├── /api/*       → Spring Boot :8081
  └── /ws/*        → Spring Boot :8081（WebSocket，供 AI 助手使用）
```

## 启动

```bash
# 项目根目录
python3 static-gateway-server/gateway.py 8080
```

或者使用根目录的一键脚本：

```bash
./start.sh
```

`start.sh` 会同时启动 Spring Boot 后端（8081）和本网关（8080）。

## 环境变量

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `API_HOST` | `127.0.0.1` | 后端地址 |
| `API_PORT` | `8081` | 后端端口 |
| 命令行第一个参数 | `8080` | 本网关监听端口 |

## 说明

- 本目录只负责静态托管与反向代理，**不包含**业务接口、数据库访问或登录逻辑；
- 生产环境请使用 Nginx，配置见 `deploy/nginx.conf`；
- 旧版 Python 同步服务已移除，当前唯一业务后端是 Spring Boot（8081）。
