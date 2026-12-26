#!/usr/bin/env bash
# 快速冒烟：/api/health → 管理员登录 → /api/snapshot
# 默认对本地 8080；可用环境变量覆盖：BASE / ADMIN_USER / ADMIN_PASSWORD
set -e

BASE="${BASE:-http://127.0.0.1:8080}"
ADMIN_USER="${ADMIN_USER:-admin}"
ADMIN_PASSWORD="${ADMIN_PASSWORD:-Admin@123}"

json_get() {
  python3 -c 'import json,sys; d=json.load(sys.stdin); print(d.get(sys.argv[1], ""))' "$1"
}

echo "1) health"
health=$(curl -fsS --max-time 5 "$BASE/api/health")
echo "$health"
code=$(printf '%s' "$health" | json_get code)
[ "$code" = "0" ] || { echo "health failed"; exit 1; }

echo "2) login (${ADMIN_USER})"
login=$(curl -fsS --max-time 10 -X POST "$BASE/api/auth/login" \
  -H 'Content-Type: application/json' \
  -d "{\"username\":\"${ADMIN_USER}\",\"password\":\"${ADMIN_PASSWORD}\"}")
code=$(printf '%s' "$login" | json_get code)
[ "$code" = "0" ] || { echo "login failed"; exit 1; }
token=$(printf '%s' "$login" | python3 -c 'import json,sys; print(json.load(sys.stdin)["data"]["token"])')
echo "login ok"

echo "3) snapshot"
snap=$(curl -fsS --max-time 10 "$BASE/api/snapshot" \
  -H "Authorization: Bearer ${token}")
code=$(printf '%s' "$snap" | json_get code)
[ "$code" = "0" ] || { echo "snapshot failed"; exit 1; }
echo "snapshot ok"

echo "=== smoke passed ==="
