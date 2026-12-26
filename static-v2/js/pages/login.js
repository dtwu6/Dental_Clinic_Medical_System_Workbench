import { boot, homeOf, setSession, getSession, clearSession } from "../core/guard.js";
import { API } from "../api/index.js";
import { busy, toast } from "../core/ui.js";
import { DEMO_ACCOUNTS, CLINIC } from "../core/config.js";
import { hydrateIcons } from "../core/partials.js";
import { ensureSeeded } from "../core/seed.js";
import { bootstrap, register, isRemote } from "../core/remote.js";
import { KEYS, read, write } from "../core/store.js";
import { sha256 } from "../core/format.js";
import { friendlyError } from "../core/format.js";
import { USE_REMOTE } from "../core/env.js";
import { createCaptcha } from "../core/captcha.js";
import { icon } from "../core/icons.js";

/* 首次访问必须先完成种子数据；期间给一个骨架，避免白屏 */
const bootSkeleton = document.getElementById("app");
if (bootSkeleton) {
  bootSkeleton.innerHTML = `<div class="boot-loading"><span class="boot-loading__dot"></span><span>正在准备演示数据…</span></div>`;
}
register();
if (!(isRemote && (await bootstrap()))) {
  await ensureSeeded();
}

/* 端侧入口：/admin/login.html 与 /doctor/login.html 只允许对应角色登录 */
const LOGIN_ROLE = document.body.dataset.role || "";
const META = {
  ADMIN: {
    label: "管理员",
    name: CLINIC.systemName,
    sub: "COSINE ADMIN",
    title: "管理员登录",
    desc: "登录后台管理客户、医护、账务与经营数据",
    hint: "请使用登录名（如 admin / admin2），不是姓名",
    userPlaceholder: "管理员账号",
  },
  DOCTOR: {
    label: "医护",
    name: CLINIC.systemName,
    sub: "COSINE CLINIC",
    title: "医护登录",
    desc: "登录医生工作台处理预约、病例与客户",
    hint: "请使用工号/登录名（如 doctor1），不是姓名",
    userPlaceholder: "医护工号（如 doctor1）",
  },
};
const meta = META[LOGIN_ROLE] || {
  label: "会员",
  name: CLINIC.name,
  sub: "COSINE DENTAL",
  title: "欢迎回来",
  desc: "登录后预约就诊、查看病例与复诊提醒",
  userPlaceholder: "手机号 / 工号",
};

/* 端侧登录页：如果当前登录的是其他角色，先清掉旧会话，避免被直接带回旧端 */
if (LOGIN_ROLE) {
  const s = getSession();
  if (s && s.role !== LOGIN_ROLE) clearSession();
}

/* 会员登录页：如果上次是管理员/医护且当前未登录，自动回到对应端登录页；
   想留在会员登录页时用 /login.html?stay=1 */
if (!LOGIN_ROLE) {
  const stay = new URLSearchParams(location.search).get("stay") === "1";
  const lastRole = read(KEYS.LAST_ROLE, "");
  if (!stay && !getSession() && (lastRole === "ADMIN" || lastRole === "DOCTOR")) {
    location.replace(lastRole === "ADMIN" ? "/admin/login.html" : "/doctor/login.html");
  }
}

const demos = LOGIN_ROLE ? DEMO_ACCOUNTS.filter((a) => a.role === LOGIN_ROLE) : DEMO_ACCOUNTS;
const demoHint = demos.map((a) => `${a.label} ${a.username} / ${a.password}`).join(" · ");
const app = document.getElementById("app");

app.innerHTML = `
<div class="auth">
  <div class="auth__brand">
    <div class="auth__logo" data-icon="tooth"></div>
    <div>
      <div class="auth__brand-name">${meta.name}</div>
      <div class="auth__brand-sub">${meta.sub}</div>
    </div>
  </div>

  <div class="auth__spacer"></div>

  <div class="auth__card">
    <div class="auth__title">${meta.title}</div>
    <div class="auth__desc">${meta.desc}</div>
    ${meta.hint ? `<p class="hint" style="margin:6px 0 2px">${meta.hint}</p>` : ""}

    <form class="auth__form" id="loginForm" novalidate>
      <div class="field">
        <div class="input-wrap">
          <span data-icon="user"></span>
          <input class="input" id="username" name="username" placeholder="${meta.userPlaceholder}" autocomplete="username" />
        </div>
      </div>

      <div class="field">
        <div class="input-wrap">
          <span data-icon="lock"></span>
          <input class="input has-eye" id="password" name="password" type="password" placeholder="密码" autocomplete="current-password" />
          <button class="input-eye" id="togglePwd" type="button" aria-label="显示密码">${icon("eye")}</button>
        </div>
      </div>

      <div class="field">
        <div class="auth__row">
          <div class="input-wrap grow">
            <span data-icon="shield"></span>
            <input class="input" id="captcha" name="captcha" placeholder="验证码" maxlength="4" inputmode="text" autocomplete="off" />
          </div>
          <canvas class="captcha" id="captchaCanvas" aria-label="点击刷新验证码"></canvas>
        </div>
      </div>

      <div class="err-text" id="err" role="alert"></div>

      <button class="btn btn--primary btn--lg btn--block auth__submit" type="submit" id="submitBtn">登 录</button>
    </form>

    <div class="auth__links">
      ${
        LOGIN_ROLE
          ? `<a href="/login.html?stay=1">返回会员端登录</a><a href="/index.html">返回主页</a>`
          : `<a href="/index.html">返回主页</a><a href="/register.html">立即注册 ›</a>`
      }
    </div>

    <div class="auth__demo">
      <div class="auth__demo-title">演示账号 · 免验证码快速进入</div>
      <div class="auth__demo-btns">
        ${demos
          .map(
            (a, i) => `<button class="demo-account" type="button" data-demo="${i}"><b>${a.label}</b></button>`
          )
          .join("")}
      </div>
      <p class="hint mt-2">${demoHint}</p>
      ${
        USE_REMOTE
          ? `<p class="hint mt-2">密码由后端校验并签发登录令牌；如需重置密码，请联系管理员在数据库中处理。</p>`
          : `<p class="hint mt-2">登录失败？<button class="auth__reset" id="repairDemo" type="button">恢复默认密码</button>（保留数据） · <button class="auth__reset" id="resetDemo" type="button">重置演示数据</button></p>`
      }
    </div>
  </div>

  <div class="auth__foot">© 2026 ${meta.name} · 演示数据仅存于本机浏览器</div>
</div>`;

hydrateIcons(app);

const form = document.getElementById("loginForm");
const errBox = document.getElementById("err");
const submitBtn = document.getElementById("submitBtn");
const captcha = createCaptcha(document.getElementById("captchaCanvas"));

const pwdInput = document.getElementById("password");
const eyeBtn = document.getElementById("togglePwd");
eyeBtn.addEventListener("click", () => {
  const show = pwdInput.type === "password";
  pwdInput.type = show ? "text" : "password";
  eyeBtn.innerHTML = icon(show ? "eyeOff" : "eye");
  eyeBtn.setAttribute("aria-label", show ? "隐藏密码" : "显示密码");
  pwdInput.focus();
});

document.getElementById("resetDemo")?.addEventListener("click", () => {
  if (!window.confirm("将清空本机演示数据并恢复初始账号（admin / admin2，密码 Admin@123），确定吗？")) return;
  localStorage.clear();
  location.reload();
});

document.getElementById("repairDemo")?.addEventListener("click", async () => {
  const defaults = [
    ["admin", "Admin@123"],
    ["admin2", "Admin@123"],
    ["doctor1", "Doctor@123"],
    ["13800000001", "Patient@123"],
  ];
  const users = read(KEYS.USERS, []);
  let fixed = 0;
  let missing = 0;
  for (const [username, pwd] of defaults) {
    const target = users.find((u) => u.username === username);
    if (!target) {
      missing += 1;
      continue;
    }
    target.password = await sha256(pwd);
    target.status = 1;
    target.failCount = 0;
    target.lockUntil = null;
    fixed += 1;
  }
  write(KEYS.USERS, users);
  toast(`已恢复 ${fixed} 个演示账号的默认密码`);
  if (missing) showErr(`有 ${missing} 个演示账号不存在，请点「重置演示数据」重建`);
  else showErr("");
});

function showErr(msg) {
  errBox.textContent = msg;
}

function targetFor(user) {
  const redirect = new URLSearchParams(location.search).get("redirect");
  const allowed = user.role === "PATIENT" ? "/m/" : user.role === "DOCTOR" ? "/doctor/" : "/admin/";
  return redirect && redirect.startsWith(allowed) ? redirect : homeOf(user.role);
}

function roleMismatch(user) {
  return LOGIN_ROLE && user.role !== LOGIN_ROLE;
}

async function demoLogin(index = 0, btn = null) {
  const account = demos[index] || demos[0];
  if (!account) return;
  if (btn) busy(btn, true);
  try {
    const data = await API.login({ username: account.username, password: account.password });
    if (roleMismatch(data.user)) {
      if (btn) busy(btn, false);
      showErr(`该账号不属于${meta.label}端，请从对应入口登录`);
      return;
    }
    setSession(data.user);
    toast(`正在以${account.label}身份进入`);
    location.replace(targetFor(data.user));
  } catch (e) {
    if (btn) busy(btn, false);
    showErr(e.message || "演示账号登录失败");
  }
}

app.querySelectorAll("[data-demo]").forEach((btn) => {
  btn.addEventListener("click", () => demoLogin(Number(btn.dataset.demo), btn));
});

/* 会员端入口支持 /login.html?demo=1 直接进入演示账号 */
if (!LOGIN_ROLE && new URLSearchParams(location.search).get("demo") === "1") demoLogin(0);

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  showErr("");
  const username = document.getElementById("username").value.trim();
  const password = document.getElementById("password").value;
  const code = document.getElementById("captcha").value.trim();

  if (!username) return showErr("请输入账号");
  if (!password) return showErr("请输入密码");
  if (password !== password.trim()) return showErr("密码前后有空格，请删除后重试");
  if (!code) return showErr("请输入验证码");
  if (!captcha.check(code)) {
    captcha.refresh();
    document.getElementById("captcha").value = "";
    return showErr("验证码不正确，已刷新");
  }

  busy(submitBtn, true);
  try {
    const data = await API.login({ username, password });
    if (roleMismatch(data.user)) {
      busy(submitBtn, false);
      captcha.refresh();
      document.getElementById("captcha").value = "";
      showErr(`该账号不属于${meta.label}端，请从对应入口登录`);
      return;
    }
    setSession(data.user);
    location.replace(targetFor(data.user));
  } catch (err) {
    busy(submitBtn, false);
    captcha.refresh();
    document.getElementById("captcha").value = "";
    showErr(friendlyError(err.message, "登录失败，请稍后重试"));
  }
});

/* 已登录则直接进入对应端 */
boot({ guest: true });
