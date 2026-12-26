/* 原生 HTTP 调用：返回 mock-adapter 同形的 {code,msg,data} */
import { friendlyError } from "../core/format.js";
import { API_BASE } from "../core/env.js";
import { authHeaders, clearToken, tryRefresh } from "../core/auth.js";

export async function request(path, { method = "GET", body, query } = {}) {
  let url = `${API_BASE}${path}`;
  if (query) {
    const qs = new URLSearchParams(
      Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== "")
    ).toString();
    if (qs) url += `?${qs}`;
  }
  const opts = { method, headers: authHeaders({ "Content-Type": "application/json" }) };
  if (body !== undefined) opts.body = JSON.stringify(body);
  let res;
  try {
    res = await fetch(url, opts);
  } catch (e) {
    return { code: 50000, msg: "网络异常，请检查后端服务是否可用", data: null };
  }
  if (res.status === 401) {
    /* 先尝试用 refresh 令牌续期并重试一次 */
    const newToken = await tryRefresh();
    if (newToken) {
      const retry = await fetch(url, {
        ...opts,
        headers: authHeaders({ "Content-Type": "application/json", ...(opts.headers || {}) }),
      });
      const retryBody = await retry.json().catch(() => null);
      if (retryBody) {
        if (retry.status === 401) {
          clearToken();
          return { code: 40100, msg: "登录已过期，请重新登录", data: null };
        }
        return retryBody;
      }
    }
    clearToken();
    return { code: 40100, msg: "登录已过期，请重新登录", data: null };
  }
  const payload = await res.json().catch(() => null);
  if (!payload) {
    return { code: 50000, msg: `响应异常（HTTP ${res.status}）`, data: null };
  }
  if (payload.code !== 0 && res.status === 403) {
    return {
      code: payload.code || 40300,
      msg: friendlyError(payload.msg, res.status >= 500 ? "服务暂时不可用，请稍后重试" : "无权访问"),
      data: null,
    };
  }
  return payload;
}

/** 下载二进制文件（归档病历 PDF 等）；带 JWT、401 自动续期、解析 Content-Disposition 文件名 */
export async function download(path, fallbackName = "download") {
  const url = `${API_BASE}${path}`;
  let res = await fetch(url, { headers: authHeaders() });
  if (res.status === 401) {
    const newToken = await tryRefresh();
    if (newToken) res = await fetch(url, { headers: authHeaders() });
  }
  if (!res.ok) {
    let msg = `导出失败（HTTP ${res.status}）`;
    try {
      const body = await res.json();
      if (body && body.msg) msg = body.msg;
    } catch {
      /* 非 JSON 错误 */
    }
    if (res.status === 401) {
      clearToken();
      msg = "登录已过期，请重新登录";
    }
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }
  const contentType = (res.headers.get("Content-Type") || "").toLowerCase();
  if (!contentType.includes("application/pdf")) {
    let msg = "导出失败，服务返回内容不是 PDF";
    try {
      const body = await res.json();
      if (body && body.msg) msg = body.msg;
    } catch {
      /* 忽略 */
    }
    throw new Error(msg);
  }
  const blob = await res.blob();
  const cd = res.headers.get("Content-Disposition") || "";
  let name = fallbackName;
  const m = /filename\*=UTF-8''([^;]+)/i.exec(cd) || /filename="?([^";]+)"?/i.exec(cd);
  if (m) {
    try {
      name = decodeURIComponent(m[1]);
    } catch {
      name = m[1];
    }
  }
  const a = document.createElement("a");
  const objectUrl = URL.createObjectURL(blob);
  a.href = objectUrl;
  a.download = name;
  a.style.display = "none";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(objectUrl), 5000);
  return name;
}
