/* ===========================================================
   store.js — localStorage 统一读写层
   规则：页面禁止直接操作 localStorage；写操作走 transaction；
        写成功后广播 dc:changed，并监听 storage 实现多标签同步
   =========================================================== */
import { NS } from "./config.js";

export const KEYS = {
  META: "meta",
  USERS: "users",
  PATIENTS: "patients",
  DOCTORS: "doctors",
  DEPARTMENTS: "departments",
  SCHEDULES: "schedules",
  APPOINTMENTS: "appointments",
  CASES: "cases",
  NOTICES: "notices",
  OP_LOGS: "opLogs",
  SESSION: "session",
  LAST_ROLE: "lastRole",
  CLINIC_PROFILE: "clinicProfile",
  LEAVE_REQUESTS: "leaveRequests",
  FINANCE_LOCKS: "financeLocks",
  COUNTERS: "counters",
  FINANCE_CATEGORIES: "financeCategories",
  FINANCE_ITEMS: "financeItems",
  FINANCE_BILLS: "financeBills",
  FINANCE_RECURRING: "financeRecurring",
  FINANCE_CONSUMABLES: "financeConsumables",
  FINANCE_BOMS: "financeBoms",
  FINANCE_CONSUMABLE_CATS: "financeConsumableCats",
  MEDIA: "media",
  MEDIA_REPORTS: "mediaReports",
};

export const SCHEMA_VERSION = 19;

const k = (key) => NS + key;

export function read(key, fallback = null) {
  try {
    const raw = localStorage.getItem(k(key));
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch (e) {
    console.error("[store] 读取失败", key, e);
    return fallback;
  }
}

let writeHook = null;

/** 注册写钩子（远程同步层使用） */
export function setWriteHook(fn) {
  writeHook = fn;
}

/** 只写本地，不触发钩子（远程快照回填用） */
export function writeLocal(key, value) {
  try {
    localStorage.setItem(k(key), JSON.stringify(value));
    return true;
  } catch (e) {
    console.error("[store] 写入失败", key, e);
    return false;
  }
}

export function write(key, value) {
  try {
    localStorage.setItem(k(key), JSON.stringify(value));
    if (writeHook) {
      try {
        writeHook(key, value);
      } catch (err) {
        console.error("[store] 同步钩子异常", key, err);
      }
    }
    return true;
  } catch (e) {
    console.error("[store] 写入失败", key, e);
    if (e && (e.name === "QuotaExceededError" || e.code === 22)) {
      window.dispatchEvent(
        new CustomEvent("dc:quota", {
          detail: "浏览器本地存储空间不足，请在「演示工具」中导出数据后重置。",
        })
      );
    }
    return false;
  }
}

let txDepth = 0;

/** 事务：异常时回滚到进入事务前的快照 */
export function transaction(fn) {
  if (txDepth > 0) return fn();
  txDepth++;
  const snapshot = new Map();
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(NS) && !key.startsWith(`${NS}seq.`)) {
      snapshot.set(key, localStorage.getItem(key));
    }
  }
  try {
    const result = fn();
    return result;
  } catch (e) {
    const current = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(NS) && !key.startsWith(`${NS}seq.`)) current.push(key);
    }
    current.forEach((key) => {
      if (!snapshot.has(key)) localStorage.removeItem(key);
    });
    snapshot.forEach((val, key) => localStorage.setItem(key, val));
    throw e;
  } finally {
    txDepth--;
  }
}

export function broadcast(detail = {}) {
  window.dispatchEvent(new CustomEvent("dc:changed", { detail }));
}

/** 数据变化订阅（含跨标签页） */
export function onDataChange(cb) {
  const local = (e) => cb(e.detail || {});
  const cross = (e) => {
    if (e.key && e.key.startsWith(NS)) cb({ cross: true, key: e.key });
  };
  window.addEventListener("dc:changed", local);
  window.addEventListener("storage", cross);
  return () => {
    window.removeEventListener("dc:changed", local);
    window.removeEventListener("storage", cross);
  };
}

export function storageSize() {
  let bytes = 0;
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(NS)) bytes += (key.length + (localStorage.getItem(key) || "").length) * 2;
  }
  return bytes;
}

export function clearAll() {
  const keys = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(NS)) keys.push(key);
  }
  keys.forEach((key) => localStorage.removeItem(key));
}

export function exportAll() {
  const data = {};
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (key && key.startsWith(NS) && !key.startsWith(`${NS}seq.`)) {
      data[key.slice(NS.length)] = JSON.parse(localStorage.getItem(key));
    }
  }
  return data;
}

export function importAll(data) {
  if (!data || typeof data !== "object") throw new Error("数据格式不正确");
  clearAll();
  Object.entries(data).forEach(([key, value]) => write(key, value));
  broadcast({ imported: true });
}
