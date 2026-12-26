import { boot, homeOf, setSession } from "../core/guard.js";
import { API } from "../api/index.js";
import { busy, toast } from "../core/ui.js";
import { hydrateIcons } from "../core/partials.js";
import { ensureSeeded } from "../core/seed.js";
import { bootstrap, register, isRemote } from "../core/remote.js";
import { createCaptcha } from "../core/captcha.js";

/* 首次访问必须先完成种子数据，否则演示登录/注册会读到空用户表 */
const bootSkeleton = document.getElementById("app");
if (bootSkeleton) {
  bootSkeleton.innerHTML = `<div class="boot-loading"><span class="boot-loading__dot"></span><span>正在准备演示数据…</span></div>`;
}
register();
if (!(isRemote && (await bootstrap()))) {
  await ensureSeeded();
}

const app = document.getElementById("app");

app.innerHTML = `
<div class="auth">
  <div class="auth__brand">
    <div class="auth__logo" data-icon="tooth"></div>
    <div>
      <div class="auth__brand-name">余弦度口腔诊所</div>
      <div class="auth__brand-sub">COSINE DENTAL</div>
    </div>
  </div>

  <div class="auth__spacer"></div>

  <div class="auth__card">
    <div class="auth__title">注册会员</div>
    <div class="auth__desc">30 秒完成注册，随时随地在线预约</div>

    <form class="auth__form" id="regForm" novalidate>
      <div class="field">
        <div class="input-wrap">
          <span data-icon="phone"></span>
          <input class="input" id="phone" placeholder="手机号" inputmode="numeric" maxlength="11" autocomplete="tel" />
        </div>
      </div>

      <div class="field">
        <div class="input-wrap">
          <span data-icon="user"></span>
          <input class="input" id="name" placeholder="真实姓名" maxlength="16" autocomplete="name" />
        </div>
      </div>

      <div class="field">
        <div class="input-wrap">
          <span data-icon="lock"></span>
          <input class="input" id="password" type="password" placeholder="设置密码（8–20 位）" autocomplete="new-password" />
        </div>
      </div>

      <div class="field">
        <div class="input-wrap">
          <span data-icon="lock"></span>
          <input class="input" id="confirm" type="password" placeholder="确认密码" autocomplete="new-password" />
        </div>
      </div>

      <div class="field">
        <div class="auth__row">
          <div class="input-wrap grow">
            <span data-icon="shield"></span>
            <input class="input" id="captcha" placeholder="验证码" maxlength="4" autocomplete="off" />
          </div>
          <canvas class="captcha" id="captchaCanvas" aria-label="点击刷新验证码"></canvas>
        </div>
      </div>

      <label class="row gap-2 t-xs t-muted" style="align-items:flex-start">
        <input type="checkbox" id="agree" style="margin-top:3px" />
        <span>我已阅读并同意《用户协议》与《隐私政策》，授信诊所管理我的就诊信息</span>
      </label>

      <div class="err-text" id="err" role="alert"></div>

      <button class="btn btn--primary btn--lg btn--block" type="submit" id="submitBtn">注 册</button>
    </form>

    <div class="auth__links">
      <a href="/index.html">返回主页</a>
      <a href="/login.html">已有账号，去登录 ›</a>
    </div>
  </div>

  <div class="auth__foot">© 2026 余弦度口腔诊所 · 演示数据仅存于本机浏览器</div>
</div>`;

hydrateIcons(app);

const form = document.getElementById("regForm");
const errBox = document.getElementById("err");
const submitBtn = document.getElementById("submitBtn");
const captcha = createCaptcha(document.getElementById("captchaCanvas"));

function showErr(msg, field) {
  errBox.textContent = msg;
  if (field) {
    const el = document.getElementById(field);
    el.classList.add("is-error");
    el.focus();
    setTimeout(() => el.classList.remove("is-error"), 1600);
  }
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  showErr("");
  const phone = document.getElementById("phone").value.trim();
  const name = document.getElementById("name").value.trim();
  const password = document.getElementById("password").value;
  const confirm = document.getElementById("confirm").value;
  const code = document.getElementById("captcha").value.trim();

  if (!/^1\d{10}$/.test(phone)) return showErr("请输入 11 位手机号", "phone");
  if (name.length < 2) return showErr("请输入真实姓名（至少 2 个字）", "name");
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return showErr("密码需 8–20 位，且同时包含字母与数字", "password");
  }
  if (password !== confirm) return showErr("两次输入的密码不一致", "confirm");
  if (!captcha.check(code)) {
    captcha.refresh();
    document.getElementById("captcha").value = "";
    return showErr("验证码不正确，已刷新", "captcha");
  }
  if (!document.getElementById("agree").checked) return showErr("请先阅读并同意用户协议");

  busy(submitBtn, true);
  try {
    const data = await API.register({ phone, name, password });
    setSession(data.user);
    toast("注册成功，正在进入");
    setTimeout(() => location.replace(homeOf("PATIENT")), 400);
  } catch (err) {
    busy(submitBtn, false);
    captcha.refresh();
    document.getElementById("captcha").value = "";
    showErr(err.message || "注册失败，请稍后重试");
  }
});

boot({ guest: true });
