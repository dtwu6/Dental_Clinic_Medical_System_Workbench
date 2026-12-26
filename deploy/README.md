# 前后端分离部署（Nginx）

当前代码是**纯静态前端 + REST API**，Nginx 只做两件事：托静态、反代 `/api/`。

```
浏览器
  │  https://dental.example.com
  ▼
Nginx :80/443
  ├── /                → /var/www/dental（static-v2 内容，直接发文件）
  └── /api/*           → http://127.0.0.1:8081（Spring Boot）
                                        ↓
                                 MySQL 8 / 阿里云 RDS
```

## 请求路由归属（先搞清楚谁管什么）

| 请求路径 | 处理方 | 返回内容 |
| --- | --- | --- |
| `/login.html`、`/doctor/*.html`、`/admin/*.html`、`/m/*.html` | **Nginx** | HTML 文件原文 |
| `/css/*`、`/js/**/*.js`、`/vendor/*` | **Nginx** | CSS / JS / 字体 |
| `/preview/*.png` 等静态资源 | **Nginx** | 图片字节 |
| `/` | **Nginx** | `302` → `/login.html` |
| 不存在的页面 `/xxx.html` | **Nginx** | `404` + `error.html` |
| `/api/**` | **Spring Boot :8081** | JSON |
| 不存在的接口 `/api/xxx` | **Spring Boot** | `404` + `{"code":40400,...}` |

> 三个层次别混淆：**Nginx 只搬文件**（不解析 HTML/JS）、**Spring Boot 只产 JSON**（不渲染页面）、**浏览器负责解析与渲染**。

一次页面访问：

```
浏览器 → Nginx（返回 HTML）→ 浏览器解析并加载 JS → JS fetch /api/snapshot
      → Nginx 转发 Spring Boot → MySQL → JSON 回浏览器 → 渲染
```

验证命令：

```bash
curl -I http://<host>/login.html      # 200 text/html，Server: nginx
curl -I http://<host>/js/core/store.js # 200 application/javascript
curl -I http://<host>/api/health       # 200 application/json
curl -I http://<host>/no-such.html     # 404 text/html（error.html）
curl    http://<host>/api/nope         # 404 application/json
```

## 一、本机验证（无 Nginx 时）

项目带了一个等价网关，行为与 Nginx 配置一致（静态 + `/api` 同源反代）：

```bash
# 推荐：Spring Boot 后端（含登录与业务接口）
cd dental-server && ./run.sh          # :8081

# 同源网关：静态 + /api 代理到 8081
python3 static-gateway-server/gateway.py 8080
# 打开 http://127.0.0.1:8080/admin/login.html
```

验证要点：地址栏是 **8080 单一源**，Network 里所有 `/api/*` 请求都发往 8080，不再跨域。

## 二、部署到 Linux（Rocky 9 / Ubuntu）

### 1. 安装

```bash
# Rocky / 麒麟
dnf install -y nginx
# Ubuntu / Debian
apt update && apt install -y nginx
```

### 2. 放静态文件

```bash
mkdir -p /var/www/dental
rsync -a --delete static-v2/ /var/www/dental/
chown -R nginx:nginx /var/www/dental      # Ubuntu 用 www-data:www-data
```

### 3. 放配置

```bash
cp deploy/nginx.conf /etc/nginx/conf.d/dental.conf
# 改 server_name 为你的域名或服务器 IP
nginx -t && systemctl reload nginx
```

### 4. 起后端

```bash
# Spring Boot
cd /opt/dental && nohup java -jar dental-server.jar --server.port=8081 > /var/log/dental-api.log 2>&1 &
```

> 后端只监听内网，不要对公网开放 8081；数据库更不要暴露。

### 5. SELinux（Rocky 必做，否则 502）

```bash
setsebool -P httpd_can_network_connect 1
semanage fcontext -a -t httpd_sys_content_t "/var/www/dental(/.*)?"
restorecon -Rv /var/www/dental
```

### 6. 防火墙

```bash
firewall-cmd --permanent --add-service=http --add-service=https
firewall-cmd --reload
```

## 三、验证清单

| 检查 | 命令 / 方式 | 期望 |
| --- | --- | --- |
| 静态可达 | `curl -I http://IP/login.html` | 200，`Cache-Control: no-cache` |
| 长缓存 | `curl -I http://IP/js/core/store.js` | `max-age=3600` 以上 |
| 接口同源 | 浏览器 Network | `/api/snapshot` 请求发往当前域名 |
| 不再跨域 | Console | 没有 CORS 报错 |
| 上传大小 | 传一个 50MB 视频 | 不出现 413 |
| 后端故障 | 停掉 8081 后端后刷新 | 页面正常打开，仅数据加载失败并提示 |

## 四、性能与缓存策略

| 资源 | 策略 | 原因 |
| --- | --- | --- |
| `*.html` | `no-cache` | 发版立即生效，避免用户看到旧页面 |
| `/css/`、`/js/`、`/preview/` | 7 天 | 版本号不变时走缓存 |
| `/vendor/`（ECharts、mammoth） | 30 天 | 文件大且极少变 |
| `/api/` | `no-store` | 数据不缓存 |

> 更稳的做法：给静态资源加哈希文件名（如 `store.a1b2c3.js`）后改成 1 年缓存。当前零构建方案用 7 天折中。

## 五、换成 Spring Boot 后端

1. 改 `deploy/nginx.conf` 里的 `upstream dental_api` 指向 `127.0.0.1:8081`；
2. Spring Boot 里接口路径保持 `/api/**` 前缀，不要额外加 context-path；
3. 前端不用改：`env.js` 在网关/Nginx 端口时自动用相对路径 `/api`；
4. 打开 CORS 白名单可关掉（同源后不再需要），鉴权改为 JWT 放在 `Authorization` 头。

## 六、HTTPS

证书就绪后启用配置文件末尾注释的 443 server 块，并把 80 跳转到 443：

```nginx
server {
    listen 80;
    server_name dental.example.com;
    return 301 https://$host$request_uri;
}
```

## 七、常见问题

| 现象 | 原因 | 处理 |
| --- | --- | --- |
| 502 Bad Gateway | SELinux 未放行 / 后端没起 | `setsebool -P httpd_can_network_connect 1`，`curl 127.0.0.1:8081/api/health` |
| 413 Request Entity Too Large | 未设置上传大小 | `client_max_body_size 200m` |
| 页面 200 但没数据 | `/api` 被静态规则命中 | 确认 `location /api/` 在 `location /` 之前 |
| 改了代码不生效 | HTML 被缓存 | 强制刷新，或确认 `Cache-Control: no-cache` |
| 刷新子路径 404 | 多页静态站点正常现象 | 本系统是 MPA，直接访问具体 `.html` 即可 |
