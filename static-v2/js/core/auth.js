/* JWT 令牌存取与登录接口调用（M4-A） */
import { API_BASE, USE_REMOTE } from "./env.js";
import { friendlyError } from "./format.js";

const TOKEN_KEY = "dc2.token";
const REFRESH_KEY = "dc2.refresh";

export function getToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setToken(token, refreshToken) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
    if (refreshToken) localStorage.setItem(REFRESH_KEY, refreshToken);
    else if (refreshToken === "") localStorage.removeItem(REFRESH_KEY);
  } catch {
    /* 忽略 */
  }
}

export function getRefreshToken() {
  try {
    return localStorage.getItem(REFRESH_KEY) || "";
  } catch {
    return "";
  }
}

export function clearToken() {
  setToken("");
  try {
    localStorage.removeItem(REFRESH_KEY);
  } catch {
    /* 忽略 */
  }
}

export function authHeaders(extra = {}) {
  const t = getToken();
  return t ? { ...extra, Authorization: `Bearer ${t}` } : { ...extra };
}

async function call(path, opts = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...opts,
    headers: authHeaders({ "Content-Type": "application/json", ...(opts.headers || {}) }),
  });
  const body = await res.json().catch(() => null);
  if (!body) throw new Error(`接口异常 ${res.status}`);
  if (body.code !== 0) {
    const err = new Error(friendlyError(body.msg, "请求失败"));
    err.code = body.code;
    err.status = res.status;
    throw err;
  }
  return body.data;
}

/** 会员注册：成功返回 {token, user} 并自动登录 */
export async function register(phone, name, password) {
  const data = await call("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({ phone, name, password }),
  });
  setToken(data.token);
  return data;
}

/** 登录：成功返回 {token, refreshToken, user} */
export async function login(username, password) {
  const data = await call("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ username, password }),
  });
  setToken(data.token, data.refreshToken);
  return data;
}

/** 跨端身份切换：由后端签发目标角色令牌 */
export async function switchRole(payload) {
  const data = await call("/api/auth/switch", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  setToken(data.token, data.refreshToken);
  return data;
}

/** 用 refresh 令牌换新令牌对；失败返回 null */
export async function tryRefresh() {
  const rt = getRefreshToken();
  if (!rt) return null;
  try {
    const res = await fetch(`${API_BASE}/api/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: rt }),
    });
    const body = await res.json().catch(() => null);
    if (!res.ok || !body || body.code !== 0) return null;
    setToken(body.data.token, body.data.refreshToken);
    return body.data.token;
  } catch {
    return null;
  }
}

export function logout() {
  clearToken();
}

/** 带自动刷新的请求：401 时先尝试 refresh，再重试一次 */
export async function callWithRefresh(path, opts = {}) {
  try {
    return await call(path, opts);
  } catch (e) {
    if (e.code !== 40100) throw e;
    const newToken = await tryRefresh();
    if (!newToken) throw e;
    return await call(path, opts);
  }
}

export async function me() {
  const data = await call("/api/auth/me");
  return data.user;
}

export function isRemoteAuth() {
  return USE_REMOTE;
}
