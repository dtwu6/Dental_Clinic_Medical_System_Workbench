#!/usr/bin/env bash
# 重启后端：等待端口释放后再启动，避免 "Port already in use"
set -e
cd "$(dirname "$0")"
PORT="${PORT:-8081}"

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

# 清理代理变量：避免 JVM 把 MySQL 连接走 SOCKS/HTTP 代理
unset ALL_PROXY all_proxy HTTP_PROXY http_proxy HTTPS_PROXY https_proxy SOCKS_PROXY socks_proxy \
      JAVA_TOOL_OPTIONS _JAVA_OPTIONS

# 加载项目根目录配置（均不入库）
for f in ../.env.db ../.env.openclaw ../.env.ai ../.env.oss; do
  if [ -f "$f" ]; then set -a; . "$f"; set +a; fi
done

pkill -f "dental-server.jar" 2>/dev/null || true
for i in $(seq 1 30); do
  if ! lsof -nP -iTCP:"$PORT" -sTCP:LISTEN >/dev/null 2>&1; then break; fi
  sleep 0.5
done

[ -f target/dental-server.jar ] || "$MAVEN_BIN" -q -DskipTests package

nohup "$JAVA_BIN" -Djava.net.useSystemProxies=false -jar target/dental-server.jar --server.port="$PORT" > /tmp/dental-server.log 2>&1 &
for i in $(seq 1 40); do
  if curl -s --max-time 1 "http://127.0.0.1:$PORT/api/health" >/dev/null 2>&1; then
    echo "后端已启动：http://127.0.0.1:$PORT"
    curl -s "http://127.0.0.1:$PORT/api/health"; echo
    exit 0
  fi
  sleep 1
done
echo "启动超时，查看 /tmp/dental-server.log"; tail -20 /tmp/dental-server.log; exit 1
