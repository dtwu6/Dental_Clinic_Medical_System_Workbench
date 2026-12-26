import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, emptyState, icon, toast } from "../core/ui.js";
import { escapeHTML, greeting, initials, md, todayLabel, weekday } from "../core/format.js";
import { doctorCard, sectionHead } from "../core/views.js";
import { openDemoPanel } from "../core/demo-tools.js";

const user = await boot({ role: "PATIENT" });
let noticeTimer = null;

if (user) {
  await initShell({ active: "home" });
  load();
}

async function load() {
  const app = $("#app");
  app.innerHTML = `
    <section class="hero">
      <div class="hero__top">
        <div class="row" style="gap:8px">
          <div class="hero__brand">
            <span class="hero__logo">${icon("tooth")}</span>余弦度口腔诊所
          </div>
          <button class="hero__pill" id="demoPill" type="button">${icon("sparkle")}演示</button>
        </div>
        <div class="hero__actions">
          <a class="hero__btn" href="/m/notices.html" aria-label="公告">${icon("bell")}<span class="dot-red"></span></a>
          <a class="hero__user" href="/m/me.html">${escapeHTML(user.realName.slice(-2))}</a>
        </div>
      </div>
      <div class="hero__greet">
        <div class="hero__hi">${greeting()}，${escapeHTML(user.realName)}</div>
        <div class="hero__date">${todayLabel()}</div>
      </div>
      <div class="hero__deco"></div>
      <div class="hero__deco2"></div>
    </section>
    <div class="page page--tabbar">
      <div class="quick-grid">
        <a class="quick-card" href="/m/doctors.html">
          <div class="quick-card__ico">${icon("calendar")}</div>
          <div class="quick-card__title">预约挂号</div>
          <div class="quick-card__desc">选医生 · 选时段</div>
          <span class="quick-card__arrow">${icon("chevronRight")}</span>
        </a>
        <a class="quick-card" href="/m/cases.html">
          <div class="quick-card__ico quick-card__ico--blue">${icon("file")}</div>
          <div class="quick-card__title">我的病例</div>
          <div class="quick-card__desc">诊断 · 医嘱 · 复诊</div>
          <span class="quick-card__arrow">${icon("chevronRight")}</span>
        </a>
      </div>
      <div id="remindSlot"></div>
      <div id="noticeSlot"></div>
      <div id="doctorSlot"></div>
    </div>`;

  try {
    const data = await API.getHome();
    renderRemind(data);
    renderNotice(data.notices);
    renderDoctors(data.doctors);
    document.getElementById("demoPill")?.addEventListener("click", () => openDemoPanel());
  } catch (e) {
    toast(e.message || "加载失败", "err");
  }
}

function renderRemind(data) {
  const slot = $("#remindSlot");
  if (!slot) return;
  if (data.reminder) {
    const r = data.reminder;
    const [date, time] = r.nextVisit.split(" ");
    slot.innerHTML = `
      <div class="remind">
        <div class="remind__ico">${icon("clock")}</div>
        <div class="grow">
          <div class="remind__label">下次复诊提醒</div>
          <div class="remind__time">${md(date)} ${weekday(date)} ${time} · ${escapeHTML(r.doctorName)}</div>
        </div>
        <a class="remind__btn" href="/m/doctor.html?id=${r.doctorId}">去预约</a>
      </div>`;
    return;
  }
  if (data.upcoming) {
    const a = data.upcoming;
    slot.innerHTML = `
      <a class="remind" href="/m/appointment.html?id=${a.id}">
        <div class="remind__ico">${icon("calendar")}</div>
        <div class="grow">
          <div class="remind__label">最近一次预约</div>
          <div class="remind__time">${md(a.date)} ${weekday(a.date)} ${a.start} · ${escapeHTML(a.doctorName)}</div>
        </div>
        <span class="remind__btn">查看</span>
      </a>`;
  }
}

function renderNotice(notices) {
  const slot = $("#noticeSlot");
  if (!slot) return;
  if (!notices.length) return;
  slot.innerHTML = `
    <a class="notice-bar" href="/m/notices.html">
      <span class="notice-bar__tag">${icon("bell")}公告</span>
      <span class="notice-bar__text" id="noticeText">${escapeHTML(notices[0].title)}</span>
      <span class="chevron">${icon("chevronRight")}</span>
    </a>`;

  if (notices.length > 1) {
    let i = 0;
    clearInterval(noticeTimer);
    noticeTimer = setInterval(() => {
      const el = $("#noticeText");
      if (!el) return clearInterval(noticeTimer);
      el.classList.add("is-fading");
      setTimeout(() => {
        i = (i + 1) % notices.length;
        el.textContent = notices[i].title;
        el.classList.remove("is-fading");
      }, 280);
    }, 4200);
  }
}

function renderDoctors(doctors) {
  const slot = $("#doctorSlot");
  if (!slot) return;
  slot.innerHTML = `
    ${sectionHead("推荐医生", "/m/doctors.html", "全部医生")}
    ${
      doctors.length
        ? `<div class="col gap-3">${doctors.map(doctorCard).join("")}</div>`
        : emptyState({ title: "暂无出诊医生", desc: "医生排班正在更新，请稍后再来" })
    }`;
}
