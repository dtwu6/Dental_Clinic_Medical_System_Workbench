#!/usr/bin/env bash
# 一键启动：Spring Boot 后端(8081) + 本地同源网关(8080)
# 唯一访问入口：http://127.0.0.1:8080（静态页面与 /api 同源）
set -e
cd "$(dirname "$0")"

# 选择 JDK
if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ]; then
  JAVA_BIN="$JAVA_HOME/bin/java"
elif command -v java >/dev/null 2>&1; then
  JAVA_BIN="java"
else
  echo "未找到 java，请安装 JDK 17 或设置 JAVA_HOME" >&2
  exit 1
fi

# 选择 Maven
if [ -n "${MVN:-}" ]; then
  MAVEN_BIN="$MVN"
elif command -v mvn >/dev/null 2>&1; then
  MAVEN_BIN="mvn"
elif [ -x /opt/maven/bin/mvn ]; then
  MAVEN_BIN="/opt/maven/bin/mvn"
else
  echo "未找到 mvn，请安装 Maven 3.8+ 或设置 MVN" >&2
  exit 1
fi

# 清理代理变量：否则 JVM 会把 MySQL 连接也走 SOCKS 代理，导致登录 503
unset ALL_PROXY all_proxy HTTP_PROXY http_proxy HTTPS_PROXY https_proxy SOCKS_PROXY socks_proxy \
      JAVA_TOOL_OPTIONS _JAVA_OPTIONS

# 加载可选环境变量（均不入库）
if [ -f .env.db ]; then
  set -a; . ./.env.db; set +a
  echo "已加载 .env.db（数据库配置）"
fi
if [ -f .env.openclaw ]; then
  set -a; . ./.env.openclaw; set +a
  echo "已加载 .env.openclaw（OpenClaw 配置）"
fi
if [ -f .env.ai ]; then
  set -a; . ./.env.ai; set +a
  echo "已加载 .env.ai（病历 AI 模型配置）"
fi
if [ -f .env.oss ]; then
  set -a; . ./.env.oss; set +a
  echo "已加载 .env.oss（OSS 配置）"
fi

# 1) Spring Boot 后端（登录、业务接口、同步接口）
if ! lsof -nP -iTCP:8081 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "启动 Spring Boot 后端 :8081"
  ( cd dental-server && [ -f target/dental-server.jar ] || \
      "$MAVEN_BIN" -q -DskipTests package )
  nohup "$JAVA_BIN" -Djava.net.useSystemProxies=false -jar dental-server/target/dental-server.jar > /tmp/dental-server.log 2>&1 &
  for i in $(seq 1 40); do
    curl -s --max-time 1 http://127.0.0.1:8081/api/health >/dev/null 2>&1 && break
    sleep 1
  done
else
  echo "Spring Boot 后端已在 8081 运行"
fi

# 2) 本地同源网关（静态 + /api、/ws 反代到 8081）
if ! lsof -nP -iTCP:8080 -sTCP:LISTEN >/dev/null 2>&1; then
  echo "启动本地同源网关 :8080"
  nohup python3 static-gateway-server/gateway.py 8080 > /tmp/dental-gateway.log 2>&1 &
  sleep 1.5
else
  echo "本地同源网关已在 8080 运行"
fi

echo ""
echo "=== 启动完成 ==="
echo "唯一入口  http://127.0.0.1:8080"
echo ""
echo "会员端    http://127.0.0.1:8080/login.html"
echo "医护端    http://127.0.0.1:8080/doctor/login.html"
echo "管理员端  http://127.0.0.1:8080/admin/login.html"
echo ""
echo "MySQL     $(curl -s --max-time 3 http://127.0.0.1:8080/api/health || echo '未连通，请查看 /tmp/dental-server.log')"
echo ""
echo "端口约定：8080 对外（页面 + /api 同源）；8081 仅本机（Spring Boot）。"
echo "日志：/tmp/dental-server.log（后端） · /tmp/dental-gateway.log（网关）"
