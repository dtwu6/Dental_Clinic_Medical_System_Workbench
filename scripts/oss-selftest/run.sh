#!/usr/bin/env bash
# 阿里云 OSS 自检：加载项目根目录 .env.oss，编译并运行 OssSelfTest
set -e
cd "$(dirname "$0")"
ROOT="$(cd ../.. && pwd)"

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

if [ -f "$ROOT/.env.oss" ]; then
  set -a; . "$ROOT/.env.oss"; set +a
fi

# 代理变量清理（避免 JVM 走无效代理）
unset ALL_PROXY all_proxy HTTP_PROXY http_proxy HTTPS_PROXY https_proxy SOCKS_PROXY socks_proxy \
      JAVA_TOOL_OPTIONS _JAVA_OPTIONS

"$MAVEN_BIN" -q -DskipTests \
  compile dependency:build-classpath -Dmdep.outputFile=target/cp.txt

MAIN="OssSelfTest"
if [ "${1:-}" = "--main" ]; then
  MAIN="${2:?--main 需要类名}"
  shift 2
fi
exec "$JAVA_BIN" -Djava.net.useSystemProxies=false \
  -cp "target/classes:$(cat target/cp.txt)" "$MAIN" "$@"
