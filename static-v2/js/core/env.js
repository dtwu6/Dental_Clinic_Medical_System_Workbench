/* 运行环境开关：数据源与后端地址
   规则：
   - 所有访问入口（本地网关 :8080 / Nginx :80/:443）统一同源请求 /api/*
   - 可用 ?api=http://host:port 或 ?mode=local 覆盖
*/
const params = new URLSearchParams(location.search);

export const DATA_MODE = window.__DATA_MODE__ || params.get("mode") || "mysql"; // "local" | "mysql"
export const API_BASE = window.__API_BASE__ ?? params.get("api") ?? "";
export const USE_REMOTE = DATA_MODE === "mysql";

/* 便于排查：控制台显示当前数据源与后端地址 */
if (typeof console !== "undefined") {
  console.info(`[env] mode=${DATA_MODE} api=${API_BASE || location.origin + " (同源 /api)"}`);
}
