#!/usr/bin/env bash
# 编译并启动后端（:8081）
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

# 加载项目根目录配置（均不入库）
for f in ../.env.db ../.env.openclaw ../.env.ai ../.env.oss; do
  if [ -f "$f" ]; then set -a; . "$f"; set +a; fi
done

[ -f target/dental-server.jar ] || "$MAVEN_BIN" -q -DskipTests package

exec "$JAVA_BIN" -Djava.net.useSystemProxies=false -jar target/dental-server.jar "$@"
