/* 深色模式（P1）：按账号分别记忆，存在 localStorage 的 dc2.theme.<userId> */
import { NS } from "./config.js";

const PREFIX = `${NS}theme`;
const keyOf = (userId) => `${PREFIX}.${userId == null ? "guest" : userId}`;

/** 读取指定账号的偏好；未设置时默认浅色 */
export function getTheme(userId) {
  try {
    return localStorage.getItem(keyOf(userId)) || "light";
  } catch {
    return "light";
  }
}

function syncToggles(theme) {
  document.querySelectorAll("[data-theme-toggle]").forEach((el) => {
    el.setAttribute("aria-pressed", theme === "dark" ? "true" : "false");
    const label = el.querySelector("[data-theme-label]");
    if (label) label.textContent = theme === "dark" ? "浅色模式" : "深色模式";
  });
}

/**
 * 应用主题并写入该账号的偏好
 * @param {"light"|"dark"} theme
 * @param {number|null} userId 当前登录账号；为空时只应用不持久化
 */
export function applyTheme(theme, userId = null) {
  const t = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", t);
  /* 仅在 PC 后台（body.pc-body）启用深色，避免影响登录页与会员端 */
  if (document.body && document.body.classList.contains("pc-body")) {
    document.body.classList.toggle("theme-dark", t === "dark");
  }
  if (userId != null) {
    try {
      localStorage.setItem(keyOf(userId), t);
    } catch {
      /* 隐私模式写入失败时忽略 */
    }
  }
  syncToggles(t);
  return t;
}

/** 切换当前账号的主题 */
export function toggleTheme(userId = null) {
  const next = getTheme(userId) === "dark" ? "light" : "dark";
  return applyTheme(next, userId);
}

/** 页面加载时尽早执行：只读取、不写入 */
export function initTheme(userId = null) {
  const t = getTheme(userId);
  document.documentElement.setAttribute("data-theme", t);
  return t;
}
