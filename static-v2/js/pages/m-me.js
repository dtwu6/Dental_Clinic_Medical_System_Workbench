import { boot, clearSession } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, confirmDialog, icon, sheet, toast } from "../core/ui.js";
import { escapeHTML, initials, maskPhone, prettyDate } from "../core/format.js";
import { openChangePassword } from "../core/account.js";
import { openDemoPanel } from "../core/demo-tools.js";
import { CLINIC } from "../core/config.js";

const user = await boot({ role: "PATIENT" });

if (user) {
  await initShell({ active: "me" });
  load();
}

async function load() {
  try {
    const [stats, profile] = await Promise.all([API.getMeStats(), API.getProfile()]);
    render(stats, profile);
  } catch (e) {
    toast(e.message || "加载失败", "err");
  }
}

function render(stats, profile) {
  const next = stats.nextVisit ? prettyDate(stats.nextVisit.slice(0, 10)) : "暂无";

  $("#app").innerHTML = `
    <section class="me-hero">
      <div class="me-hero__row">
        <div class="me-hero__avatar">${escapeHTML(initials(profile.name))}</div>
        <div class="grow">
          <div class="me-hero__name">${escapeHTML(profile.name)}</div>
          <div class="me-hero__phone">${escapeHTML(maskPhone(profile.phone))}</div>
        </div>
        <a class="me-hero__edit" href="/m/profile.html">${icon("edit")} 编辑</a>
      </div>
    </section>

    <div class="page page--tabbar" style="padding-top:0">
      <div class="me-stats">
        <div class="me-stat" data-go="/m/appointments.html">
          <div class="me-stat__v">${stats.appointments}</div>
          <div class="me-stat__l">预约记录</div>
        </div>
        <div class="me-stat" data-go="/m/cases.html">
          <div class="me-stat__v">${stats.visits}</div>
          <div class="me-stat__l">就诊次数</div>
        </div>
        <div class="me-stat" data-go="/m/cases.html">
          <div class="me-stat__v">${stats.records}</div>
          <div class="me-stat__l">电子病例</div>
        </div>
      </div>

      <div class="card mt-4">
        <a class="cell" href="/m/appointments.html">
          <span class="cell__ico">${icon("calendar")}</span>
          <span class="cell__label">我的预约</span>
          <span class="cell__value">${stats.appointments} 条</span>
          <span class="chevron">${icon("chevronRight")}</span>
        </a>
        <a class="cell" href="/m/cases.html">
          <span class="cell__ico cell__ico--blue">${icon("file")}</span>
          <span class="cell__label">我的病例</span>
          <span class="cell__value">${stats.records} 份</span>
          <span class="chevron">${icon("chevronRight")}</span>
        </a>
        <a class="cell" href="/m/profile.html">
          <span class="cell__ico">${icon("user")}</span>
          <span class="cell__label">个人资料</span>
          <span class="cell__value">${escapeHTML(profile.allergy || "未填写过敏史")}</span>
          <span class="chevron">${icon("chevronRight")}</span>
        </a>
        <button class="cell" id="pwdCell" type="button">
          <span class="cell__ico cell__ico--blue">${icon("lock")}</span>
          <span class="cell__label">修改密码</span>
          <span class="chevron">${icon("chevronRight")}</span>
        </button>
      </div>

      <div class="card mt-3">
        <button class="cell" id="demoCell" type="button">
          <span class="cell__ico cell__ico--slate">${icon("sparkle")}</span>
          <span class="cell__label">演示工具</span>
          <span class="cell__value">数据 / 重置</span>
          <span class="chevron">${icon("chevronRight")}</span>
        </button>
        <button class="cell" id="aboutCell" type="button">
          <span class="cell__ico">${icon("info")}</span>
          <span class="cell__label">关于我们</span>
          <span class="chevron">${icon("chevronRight")}</span>
        </button>
        <button class="cell" id="logoutCell" type="button">
          <span class="cell__ico" style="background:#fef0ef;color:#d92d20">${icon("logout")}</span>
          <span class="cell__label" style="color:#b42318">退出登录</span>
          <span class="chevron">${icon("chevronRight")}</span>
        </button>
      </div>

      <p class="t-xs t-faint" style="text-align:center;margin-top:20px;line-height:1.8">
        余弦度口腔诊所 · 会员中心<br />
        v2.0 · M1 会员端预览版 · 下次复诊 ${escapeHTML(next)}
      </p>
    </div>`;

  $("#app").querySelectorAll("[data-go]").forEach((el) => {
    el.addEventListener("click", () => (location.href = el.dataset.go));
  });

  $("#pwdCell").addEventListener("click", () => openChangePassword());
  $("#demoCell").addEventListener("click", () => openDemoPanel());

  $("#aboutCell").addEventListener("click", async () => {
    const info = await API.getClinicInfo().catch(() => ({
      name: CLINIC.name,
      address: CLINIC.address,
      phone: CLINIC.phone,
      hours: "周一至周日 09:00–18:00",
    }));
    const about = sheet({
      title: "关于我们",
      sub: `${info.name} · 让每一次就诊都有迹可循`,
      body: `
        <div class="card card--flat card--pad">
          <div class="row gap-2 t-sm t-muted">${icon("pin")}<span>${escapeHTML(info.address)}</span></div>
          <div class="divider" style="margin:12px 0"></div>
          <div class="row gap-2 t-sm t-muted">${icon("phone")}<span>${escapeHTML(info.phone)}</span></div>
          <div class="divider" style="margin:12px 0"></div>
          <div class="row gap-2 t-sm t-muted">${icon("clock")}<span>${escapeHTML(info.hours)}</span></div>
        </div>
        <p class="hint mt-3" style="line-height:1.7">
          当前为 M1 阶段预览版，仅包含会员端 12 个页面。医护端与管理员端将在后续阶段接入，
          数据暂存于本机浏览器 localStorage，清缓存会丢失。
        </p>`,
      footer: '<button class="btn btn--primary" type="button" data-close>知道了</button>',
    });
    about.el.addEventListener("click", (e) => {
      if (e.target.closest("[data-close]")) about.close();
    });
  });

  $("#logoutCell").addEventListener("click", async () => {
    const ok = await confirmDialog({
      title: "退出登录？",
      desc: "退出后需要重新输入账号密码。",
      okText: "退出",
      danger: true,
    });
    if (!ok) return;
    await API.logout().catch(() => {});
    clearSession();
    location.replace("/login.html");
  });
}
