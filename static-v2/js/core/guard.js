/* 会话与路由守卫 */
import { POLICY } from "./config.js";
import { KEYS, read, write } from "./store.js";
import { ensureSeeded } from "./seed.js";
import { initTheme } from "./theme.js";
import { bootstrap, register, isRemote } from "./remote.js";
import { clearToken } from "./auth.js";

let dataReady = null;

/** 首次进入：先读 MySQL 快照；服务端为空时本地播种并回写 */
function prepareData() {
  if (dataReady) return dataReady;
  dataReady = (async () => {
    register();
    if (isRemote) {
      const loaded = await bootstrap();
      if (loaded) return;
    }
    await ensureSeeded();
  })();
  return dataReady;
}

export function getSession() {
  const s = read(KEYS.SESSION, null);
  if (!s) return null;
  if (s.lastActiveAt && Date.now() - s.lastActiveAt > POLICY.idleMinutes * 60 * 1000) {
    clearSession();
    return null;
  }
  return s;
}

export function setSession(user) {
  write(KEYS.SESSION, {
    userId: user.id,
    role: user.role,
    name: user.realName,
    loginAt: Date.now(),
    lastActiveAt: Date.now(),
  });
  /* 记录上次身份，退出后即使落到 /login.html 也能回到对应端登录页 */
  write(KEYS.LAST_ROLE, user.role);
}

export function clearSession() {
  write(KEYS.SESSION, null);
  clearToken();
}

export function touch() {
  const s = read(KEYS.SESSION, null);
  if (!s) return;
  s.lastActiveAt = Date.now();
  write(KEYS.SESSION, s);
}

/** 当前登录用户（含角色档案） */
export function currentUser() {
  const s = getSession();
  if (!s) return null;
  const users = read(KEYS.USERS, []);
  const user = users.find((u) => u.id === s.userId) || null;
  if (!user) return null;
  if (user.status !== 1) {
    clearSession();
    return null;
  }
  if (user.role === "PATIENT") {
    user.patient = read(KEYS.PATIENTS, []).find((p) => p.userId === user.id) || null;
  }
  if (user.role === "DOCTOR") {
    user.doctor = read(KEYS.DOCTORS, []).find((d) => d.userId === user.id) || null;
  }
  return user;
}

export function redirectToLogin() {
  const p = location.pathname;
  const prefix = p.startsWith("/admin") ? "/admin" : p.startsWith("/doctor") ? "/doctor" : "";
  const back = encodeURIComponent(location.pathname + location.search);
  location.replace(`${prefix}/login.html?redirect=${back}`);
}

/**
 * 页面入口：等待种子数据 → 校验登录态与角色
 * @param {{role?: 'PATIENT'|'DOCTOR'|'ADMIN', guest?: boolean}} opts
 */
export async function boot(opts = {}) {
  await prepareData();
  const user = currentUser();
  if (opts.guest) {
    initTheme(user ? user.id : null);
    if (user) {
      location.replace(homeOf(user.role));
      return null;
    }
    return null;
  }
  if (!user) {
    redirectToLogin();
    return null;
  }
  if (opts.role && user.role !== opts.role) {
    location.replace(`/error.html?code=403&from=${encodeURIComponent(location.pathname)}`);
    return null;
  }
  initTheme(user.id);
  touch();
  let last = Date.now();
  const onAct = () => {
    if (Date.now() - last > 60000) {
      last = Date.now();
      touch();
    }
  };
  ["click", "keydown", "scroll", "touchstart"].forEach((ev) =>
    window.addEventListener(ev, onAct, { passive: true })
  );
  return user;
}

export function homeOf(role) {
  if (role === "DOCTOR") return "/doctor/workbench.html";
  if (role === "ADMIN") return "/admin/staff.html";
  return "/m/home.html";
}
