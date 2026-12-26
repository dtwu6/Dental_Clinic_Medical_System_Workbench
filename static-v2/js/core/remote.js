/* ===========================================================
   remote.js — MySQL 同步层（M4-C：行级增量写入）
   页面启动：GET /api/snapshot 回填 localStorage（MySQL 为权威数据源）
   数据写入：write() 钩子对比上次同步快照，按行增量 POST /api/rows/{key}
   非行集合（标量/单例）仍走整表 PUT /api/table/{key}
   =========================================================== */
import { API_BASE, USE_REMOTE } from "./env.js";
import { KEYS, read, setWriteHook, writeLocal } from "./store.js";
import { authHeaders, clearToken, getToken, tryRefresh } from "./auth.js";

const KEY_OF = Object.fromEntries(Object.entries(KEYS).map(([k, v]) => [v, k]));
const SYNC_KEYS = new Set(
  Object.values(KEYS).filter((v) => v !== KEYS.SESSION && v !== KEYS.LAST_ROLE)
);
/* 值为「带 id 的对象数组」的集合 → 增量写入；其余走整表 */
const NON_ROW_KEYS = new Set([
  KEYS.FINANCE_CONSUMABLE_CATS,
  KEYS.CLINIC_PROFILE,
  KEYS.META,
]);

const pending = new Map();
let timer = null;
let flushing = null;

/** 上次成功同步的行快照：key → Map(id → JSON) */
const syncedRows = new Map();

let refreshing = null;

async function rawApi(path, opts) {
  const res = await fetch(`${API_BASE}${path}`, {
    ...opts,
    headers: authHeaders({ "Content-Type": "application/json", ...(opts.headers || {}) }),
  });
  const body = await res.json().catch(() => null);
  if (res.status === 401) {
    const err = new Error(body?.msg || "登录已过期，请重新登录");
    err.code = 40100;
    throw err;
  }
  if (!res.ok || !body || body.code !== 0) {
    const err = new Error(body?.msg || `接口异常 ${res.status}`);
    err.code = body?.code;
    throw err;
  }
  return body.data;
}

/** 401 时先静默刷新令牌再重试一次，仍失败才踢回登录 */
async function api(path, opts = {}) {
  try {
    return await rawApi(path, opts);
  } catch (e) {
    if (e.code !== 40100) throw e;
    if (!refreshing) {
      refreshing = tryRefresh().finally(() => {
        refreshing = null;
      });
    }
    const ok = await refreshing;
    if (ok) {
      return await rawApi(path, opts);
    }
    clearToken();
    throw e;
  }
}

/* ---------------- 差异计算 ---------------- */

function indexRows(value) {
  const map = new Map();
  if (Array.isArray(value)) {
    value.forEach((r) => {
      if (r && r.id !== undefined && r.id !== null) {
        map.set(String(r.id), JSON.stringify(r));
      }
    });
  }
  return map;
}

/** 对比上次同步快照，返回 {upserts, deletes} */
function diffRows(key, value) {
  const prev = syncedRows.get(key) || new Map();
  const next = indexRows(value);
  const upserts = [];
  const deletes = [];
  next.forEach((json, id) => {
    if (prev.get(id) !== json) {
      try {
        upserts.push(JSON.parse(json));
      } catch {
        /* 跳过异常行 */
      }
    }
  });
  prev.forEach((json, id) => {
    if (!next.has(id)) {
      deletes.push(id);
    }
  });
  return { upserts, deletes, next };
}

/* ---------------- 启动回填 ---------------- */

/** 读取 MySQL 快照并回填本地缓存；返回是否拿到了数据 */
export async function bootstrap() {
  if (!USE_REMOTE) return false;
  /* 未登录（登录页/注册页）不拉库，避免 401 噪音 */
  if (!getToken()) return false;
  try {
    const snap = await api("/api/snapshot");
    if (!snap || !snap[KEYS.META] || !snap[KEYS.META].schemaVersion) {
      /* 服务端还是空的：交给调用方本地播种，播种时会通过钩子写回 MySQL */
      return false;
    }
    Object.entries(snap).forEach(([suffix, value]) => {
      if (!SYNC_KEYS.has(suffix)) return;
      if (value === null || value === undefined) return;
      writeLocal(suffix, value);
      if (!NON_ROW_KEYS.has(suffix)) {
        syncedRows.set(suffix, indexRows(value));
      }
    });
    return true;
  } catch (e) {
    console.warn("[remote] 快照读取失败，回退本地缓存：", e.message);
    window.dispatchEvent(new CustomEvent("dc:remote-error", { detail: e.message }));
    return false;
  }
}

function schedule() {
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    flush().catch((e) => console.warn("[remote] 同步失败：", e.message));
  }, 300);
}

function onWrite(key, value) {
  if (!USE_REMOTE || !SYNC_KEYS.has(key)) return;
  if (!getToken()) return;
  pending.set(key, value);
  schedule();
}

/* ---------------- 推送 ---------------- */

/** 推送单个集合：行集合走增量，失败回退整表；非行集合走整表 */
async function pushKey(key, value) {
  if (NON_ROW_KEYS.has(key)) {
    await api(`/api/table/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify({ rows: value }),
    });
    return;
  }
  const { upserts, deletes, next } = diffRows(key, value);
  if (!upserts.length && !deletes.length) {
    /* 无变化：仅刷新本地快照索引 */
    syncedRows.set(key, next);
    return;
  }
  try {
    await api(`/api/rows/${encodeURIComponent(key)}`, {
      method: "POST",
      body: JSON.stringify({ upserts, deletes }),
    });
    syncedRows.set(key, next);
  } catch (e) {
    console.warn(`[remote] 增量写入 ${key} 失败（${e.message}），回退整表`);
    await api(`/api/table/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify({ rows: value }),
    });
    syncedRows.set(key, next);
  }
}

/** 立即推送所有待同步集合 */
export async function flush() {
  if (flushing) return flushing;
  if (!pending.size) return;
  const batch = [...pending.entries()];
  pending.clear();
  flushing = (async () => {
    for (const [key, value] of batch) {
      await pushKey(key, value);
    }
  })();
  try {
    await flushing;
  } finally {
    flushing = null;
  }
  if (pending.size) schedule();
}

/** 全量推送（首次接入 / 手动重推） */
export async function pushAll() {
  const keys = [...SYNC_KEYS];
  const results = [];
  for (const key of keys) {
    const value = read(key, null);
    if (value === null) continue;
    await api(`/api/table/${encodeURIComponent(key)}`, {
      method: "PUT",
      body: JSON.stringify({ rows: value }),
    });
    if (!NON_ROW_KEYS.has(key)) {
      syncedRows.set(key, indexRows(value));
    }
    results.push(key);
  }
  return results;
}

export async function health() {
  return api("/api/health");
}

export async function stats() {
  return api("/api/stats");
}

export function register() {
  if (!USE_REMOTE) return;
  setWriteHook(onWrite);
  window.addEventListener("beforeunload", () => {
    if (!pending.size) return;
    /* 尽力同步：fetch keepalive 可携带 Authorization（sendBeacon 不能） */
    [...pending.entries()].forEach(([key, value]) => {
      try {
        const url = `${API_BASE}/api/rows/${encodeURIComponent(key)}`;
        const { upserts, deletes } = diffRows(key, value);
        if (!upserts.length && !deletes.length) return;
        fetch(url, {
          method: "POST",
          keepalive: true,
          headers: authHeaders({ "Content-Type": "application/json" }),
          body: JSON.stringify({ upserts, deletes }),
        }).catch(() => {});
      } catch {
        /* 忽略 */
      }
    });
  });
}

export const REMOTE_KEY_LABEL = KEY_OF;
export const isRemote = USE_REMOTE;
