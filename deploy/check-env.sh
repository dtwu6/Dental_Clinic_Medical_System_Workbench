#!/usr/bin/env bash
# 环境自检：JDK / Maven / MySQL / 本地服务
# 用法：bash deploy/check-env.sh

green() { printf "\033[32m%s\033[0m" "$1"; }
red()   { printf "\033[31m%s\033[0m" "$1"; }
yellow(){ printf "\033[33m%s\033[0m" "$1"; }

fail=0
ok()   { echo "$(green '✓') $1"; }
bad()  { echo "$(red '✗') $1"; fail=1; }
warn() { echo "$(yellow '!') $1"; }

echo "=== 系统 ==="
echo "$(uname -s) $(uname -r) / $(uname -m)"

echo
echo "=== JDK ==="
if command -v java >/dev/null 2>&1 && java -version >/dev/null 2>&1; then
  ver=$(java -version 2>&1 | head -1)
  ok "$ver"
  major=$(echo "$ver" | sed -E 's/.*version "([0-9]+).*/\1/')
  if [ "$major" = "17" ]; then
    ok "主版本 17"
  elif [ "$major" = "11" ] || [ "$major" = "8" ]; then
    warn "主版本 $major，项目推荐 JDK 17"
  else
    warn "主版本 $major，项目要求 JDK 17"
  fi
  if [ -n "${JAVA_HOME:-}" ] && [ -x "$JAVA_HOME/bin/java" ]; then
    ok "JAVA_HOME=$JAVA_HOME"
  else
    warn "JAVA_HOME 未设置；脚本会尝试使用 PATH 中的 java"
  fi
else
  bad "未找到可用的 java（请安装 JDK 17 并设置 JAVA_HOME）"
fi

echo
echo "=== Maven ==="
if command -v mvn >/dev/null 2>&1; then
  ok "$(mvn -v 2>/dev/null | head -1)"
  if mvn -v 2>/dev/null | grep -q "Java version: 17"; then
    ok "Maven 使用 JDK 17"
  else
    warn "Maven 使用的 Java 版本不是 17，检查 JAVA_HOME"
  fi
else
  bad "未找到 mvn（请安装 Maven 3.8+ 并加入 PATH）"
fi

echo
echo "=== MySQL ==="
if [ -f .env.db ]; then set -a; . ./.env.db; set +a; fi
DB_HOST="${DB_HOST:-127.0.0.1}"
DB_PORT="${DB_PORT:-3306}"
python3 - "$DB_HOST" "$DB_PORT" <<'PY'
import socket, sys
host, port = sys.argv[1], int(sys.argv[2])
s = socket.socket(); s.settimeout(3)
try:
    s.connect((host, port)); print(f"✓ {host}:{port} 可连接")
except Exception as e:
    print(f"✗ {host}:{port} 连接失败：{e}")
finally:
    s.close()
PY

echo
echo "=== 本地服务 ==="
code=$(curl -s -o /dev/null -w "%{http_code}" --max-time 3 http://127.0.0.1:8080/login.html 2>/dev/null || echo 000)
[ "$code" = "200" ] && ok "本地网关 :8080" || warn "本地网关 :8080 未启动（./start.sh 或 python3 static-gateway-server/gateway.py 8080）"
if curl -s --max-time 3 http://127.0.0.1:8081/api/health >/dev/null 2>&1; then
  ok "Spring Boot :8081"
else
  warn "Spring Boot :8081 未启动（cd dental-server && ./run.sh）"
fi

echo
if [ "$fail" = "0" ]; then
  echo "$(green '全部就绪')，可以开始开发/验证。"
else
  echo "$(red '有项目未就绪')，请按上面提示处理。"
fi
exit "$fail"
