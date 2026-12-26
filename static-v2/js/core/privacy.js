/* ===========================================================
   privacy.js — 金额隐私模式（按账号记忆）
   开启后金额统一显示为 ¥••••，页面重新渲染即生效。
   =========================================================== */
import { read } from "./store.js";

const KEY_PREFIX = "dc2.privacy.";

function keyOf(userId) {
  return `${KEY_PREFIX}${userId == null ? "guest" : userId}`;
}

/** 当前是否隐藏金额 */
export function isHidden(userId) {
  if (userId == null) return false;
  try {
    return localStorage.getItem(keyOf(userId)) === "1";
  } catch {
    return false;
  }
}

/** 切换/设置隐藏状态 */
export function setHidden(userId, hidden) {
  if (userId == null) return false;
  try {
    if (hidden) localStorage.setItem(keyOf(userId), "1");
    else localStorage.removeItem(keyOf(userId));
  } catch {
    /* 忽略 */
  }
  broadcast();
  return !!hidden;
}

export function toggle(userId) {
  const next = !isHidden(userId);
  setHidden(userId, next);
  return next;
}

/** 隐藏时替换任意数值文本 */
export function masked(text) {
  return "¥••••";
}

/* 简单的同页通知：各页面监听后自行重渲染 */
function broadcast() {
  window.dispatchEvent(new CustomEvent("dc:privacy-change"));
}

/** 页面注册重渲染回调 */
export function onPrivacyChange(fn) {
  window.addEventListener("dc:privacy-change", fn);
}

/** 顶部「小眼睛」按钮 HTML */
export function privacyButton(icon, hidden) {
  return `<button class="btn btn--ghost btn--sm privacy-toggle" id="btnPrivacy"
    title="${hidden ? "显示金额" : "隐藏金额"}" aria-pressed="${hidden}">
    ${icon(hidden ? "eyeOff" : "eye")} <span>${hidden ? "显示金额" : "隐藏金额"}</span>
  </button>`;
}

/** 绑定按钮（幂等） */
export function bindPrivacyButton(userId, icon, rerender) {
  const btn = document.getElementById("btnPrivacy");
  if (!btn) return;
  btn.addEventListener("click", () => {
    const hidden = toggle(userId);
    btn.innerHTML = `${icon(hidden ? "eyeOff" : "eye")} <span>${hidden ? "显示金额" : "隐藏金额"}</span>`;
    btn.setAttribute("aria-pressed", hidden ? "true" : "false");
    btn.title = hidden ? "显示金额" : "隐藏金额";
    rerender();
  });
}

/** 供页面取当前用户 id（会话里读） */
export function currentUserId() {
  const s = read("session", null);
  return s ? s.userId : null;
}
