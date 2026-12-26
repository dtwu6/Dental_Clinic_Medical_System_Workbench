/* 格式化与通用工具 */

const W = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

export function pad2(n) {
  return String(n).padStart(2, "0");
}

export function toDateStr(d = new Date()) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

export function parseDate(str) {
  const [y, m, d] = str.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function addDays(str, n) {
  const d = parseDate(str);
  d.setDate(d.getDate() + n);
  return toDateStr(d);
}

export function dateTime(dateStr, timeStr) {
  return new Date(`${dateStr}T${timeStr || "00:00"}:00`);
}

export function weekday(str) {
  return W[parseDate(str).getDay()];
}

export function weekdayShort(str) {
  return weekday(str).replace("周", "");
}

/** 11-20 */
export function md(str) {
  return str.slice(5);
}

/** 11月20日 周四 */
export function prettyDate(str) {
  const d = parseDate(str);
  return `${d.getMonth() + 1}月${d.getDate()}日 ${weekday(str)}`;
}

/** 今天 / 明天 / 后天 / 11-20 */
export function relativeDay(str) {
  const today = toDateStr();
  if (str === today) return "今天";
  if (str === addDays(today, 1)) return "明天";
  if (str === addDays(today, 2)) return "后天";
  return md(str);
}

export function nowHM() {
  const d = new Date();
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function maskPhone(p) {
  if (!p) return "";
  return p.length === 11 ? `${p.slice(0, 3)}****${p.slice(7)}` : p;
}

export function maskIdCard(s) {
  if (!s || s.length < 8) return s || "";
  return `${s.slice(0, 4)}**********${s.slice(-2)}`;
}

export function ageFrom(birthday) {
  if (!birthday) return "";
  const b = parseDate(birthday);
  const now = new Date();
  let age = now.getFullYear() - b.getFullYear();
  const m = now.getMonth() - b.getMonth();
  if (m < 0 || (m === 0 && now.getDate() < b.getDate())) age--;
  return age >= 0 && age < 130 ? `${age} 岁` : "";
}

export function greeting() {
  const h = new Date().getHours();
  if (h < 6) return "夜深了";
  if (h < 11) return "早上好";
  if (h < 14) return "中午好";
  if (h < 18) return "下午好";
  return "晚上好";
}

/** 今天：2026年11月17日 周一 */
export function todayLabel() {
  const d = new Date();
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日 ${W[d.getDay()]}`;
}

export function escapeHTML(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c]));
}

/** 仅保留安全标签，用于公告/病例的轻量富文本 */
export function safeRichText(s) {
  const allowed = /<\/?(b|strong|i|em|br|p|ul|ol|li|h3|h4)(\s[^>]*)?>/gi;
  const src = String(s ?? "");
  let out = "";
  let last = 0;
  let depth = 0;
  src.replace(allowed, (m, tag, _, idx) => {
    out += escapeHTML(src.slice(last, idx)) + m;
    last = idx + m.length;
    const name = tag.toLowerCase();
    if (m.startsWith("</")) depth = Math.max(0, depth - 1);
    else if (name !== "br") depth++;
    return m;
  });
  out += escapeHTML(src.slice(last));
  return out;
}

export function uid(key, start = 1) {
  const n = Number(localStorage.getItem(`dc2.seq.${key}`) || start - 1) + 1;
  localStorage.setItem(`dc2.seq.${key}`, String(n));
  return n;
}

export function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

export async function sha256(str) {
  if (window.crypto?.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(str));
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  /* 非安全上下文兜底（仅演示） */
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return `fallback${(h2 >>> 0).toString(16)}${(h1 >>> 0).toString(16)}`;
}

export function initials(name = "") {
  const s = String(name).trim();
  if (!s) return "·";
  return /[\u4e00-\u9fa5]/.test(s) ? s.slice(-2) : s.slice(0, 1).toUpperCase();
}

export function param(name) {
  return new URLSearchParams(location.search).get(name);
}

export function todayStr() {
  return toDateStr();
}


/** 把后端/网络的技术性报错转成用户能看懂的话（避免把 Java 异常甩给用户） */
export function friendlyError(msg, fallback = "服务暂时不可用，请稍后重试") {
  const text = String(msg || "").trim();
  if (!text) return fallback;
  const looksTechnical =
    /Exception|HikariPool|JDBC|SQLTransient|java\.|org\.springframework|at\s+[\w.$]+\(/.test(text) ||
    /Connection is not available|request timed out|Communications link failure/i.test(text);
  if (!looksTechnical) return text;
  if (/HikariPool|JDBC|SQLTransient|Connection is not available|request timed out/i.test(text)) {
    return "数据库连接超时，请稍后重试";
  }
  return fallback;
}
