import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, emptyState, icon, toast } from "../core/ui.js";
import { escapeHTML, initials, md, param, weekday } from "../core/format.js";

const user = await boot({ role: "PATIENT" });
const doctorId = Number(param("id"));
const state = { doctor: null, days: [], activeDate: "", selected: null };

if (user) {
  await initShell({ active: "doctor" });
  if (!doctorId) {
    location.replace("/m/doctors.html");
  } else {
    load();
  }
}

async function load() {
  $("#app").innerHTML = `
    <div class="topbar">
      <a class="topbar__btn" href="/m/doctors.html" aria-label="返回">${icon("chevronLeft")}</a>
      <div class="topbar__title">医生详情</div>
    </div>
    <div class="page page--cta" style="padding-top:2px">
      <div class="card card--pad" id="docCard">
        <div class="row gap-3">
          <div class="sk" style="width:56px;height:56px;border-radius:19px"></div>
          <div class="grow col gap-2"><div class="sk" style="height:14px;width:40%"></div><div class="sk" style="height:10px;width:60%"></div></div>
        </div>
      </div>
    </div>`;

  try {
    const [doctor, slots] = await Promise.all([API.getDoctor(doctorId), API.getSlots(doctorId, 7)]);
    state.doctor = doctor;
    state.days = slots.days;
    const firstOpen = slots.days.find((d) => d.available > 0) || slots.days[0];
    state.activeDate = firstOpen?.date || "";
    render();
  } catch (e) {
    $("#app").innerHTML = `
      <div class="topbar"><a class="topbar__btn" href="/m/doctors.html">${icon("chevronLeft")}</a><div class="topbar__title">医生详情</div></div>
      ${emptyState({ title: "医生信息不可用", desc: e.message, action: '<a class="btn btn--soft btn--sm" href="/m/doctors.html">返回列表</a>' })}`;
  }
}

function render() {
  const d = state.doctor;
  const tags = (d.specialty || [])
    .map((s) => `<span class="tag tag--brand tag--plain">${escapeHTML(s)}</span>`)
    .join("");

  $("#app").innerHTML = `
    <div class="topbar">
      <a class="topbar__btn" href="/m/doctors.html" aria-label="返回">${icon("chevronLeft")}</a>
      <div class="topbar__title">医生详情</div>
    </div>

    <div class="page page--cta" style="padding-top:2px">
      <div class="card card--pad">
        <div class="row gap-3">
          <div class="avatar avatar--xl avatar--c${(d.id % 5) + 1}">${escapeHTML(initials(d.name))}</div>
          <div class="grow">
            <div class="row row--gap" style="gap:8px">
              <span class="h2">${escapeHTML(d.name)}</span>
              <span class="tag tag--brand tag--plain">${escapeHTML(d.title)}</span>
            </div>
            <div class="t-sm t-muted mt-1">${escapeHTML(d.deptName)} · 从业 ${d.years} 年 · ${escapeHTML(d.education)}</div>
            <div class="doc-card__tags mt-2">${tags}</div>
          </div>
        </div>
        <p class="t-sm t-muted mt-3" style="line-height:1.75">${escapeHTML(d.intro)}</p>
        <div class="divider" style="margin:14px 0 12px"></div>
        <div class="row gap-4 t-xs t-faint">
          <span class="row gap-1">${icon("star")} 好评率 98%</span>
          <span class="row gap-1">${icon("clock")} 平均候诊 5 分钟</span>
        </div>
      </div>

      <div class="sec-head">
        <div class="sec-head__title">选择就诊时间</div>
        <span class="t-xs t-faint">未来 7 天 · 30 分钟/次</span>
      </div>
      <div class="dates" id="dates"></div>
      <div id="slotArea" class="mt-3"></div>
      <div class="notice-line mt-4">${icon("info")}<span>每个时段仅接待 1 位患者，请按预约时间提前 10 分钟到店。</span></div>
    </div>

    <div class="sticky-cta">
      <div class="sticky-cta__info">
        <span class="sticky-cta__label" id="selLabel">请选择就诊时段</span>
        <span class="sticky-cta__val" id="selVal">—</span>
      </div>
      <button class="btn btn--primary btn--lg btn--block" id="cta" disabled>立即预约</button>
    </div>`;

  renderDates();
  renderSlots();

  $("#dates").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-date]");
    if (!btn) return;
    state.activeDate = btn.dataset.date;
    state.selected = null;
    renderDates();
    renderSlots();
    updateCta();
  });

  $("#slotArea").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-slot]");
    if (!btn) return;
    const st = btn.dataset.state;
    if (st === "full") return toast("该时段已约满", "warn");
    if (st === "off") return toast("医生该时段停诊", "warn");
    if (st === "past") return toast("该时段已过，请选择其他时间", "warn");
    state.selected = Number(btn.dataset.slot);
    renderSlots();
    updateCta();
  });

  $("#cta").addEventListener("click", () => {
    if (!state.selected) return;
    location.href = `/m/booking.html?scheduleId=${state.selected}`;
  });
}

function renderDates() {
  const box = $("#dates");
  if (!box) return;
  box.innerHTML = state.days
    .map((d) => {
      const dd = d.date.slice(8, 10);
      return `<button class="date ${d.date === state.activeDate ? "is-active" : ""} ${d.available === 0 ? "is-off" : ""}" data-date="${d.date}">
        <div class="date__w">${weekday(d.date)}</div>
        <div class="date__d">${dd}</div>
        <div class="date__n">${d.available > 0 ? `${d.available} 可约` : "—"}</div>
      </button>`;
    })
    .join("");
}

function slotHTML(s) {
  let cls = "slot";
  let tip = "";
  if (s.state === "few") {
    cls += " slot--few";
    tip = `余${s.remain}`;
  } else if (s.state === "full") {
    cls += " slot--full";
    tip = "满";
  } else if (s.state === "off") {
    cls += " slot--off";
    tip = "停";
  } else if (s.state === "past") {
    cls += " slot--past";
  }
  if (s.id === state.selected) cls += " is-active";
  return `<button class="${cls}" data-slot="${s.id}" data-state="${s.state}">${s.start}${
    tip ? `<span class="slot__tip">${tip}</span>` : ""
  }</button>`;
}

function renderSlots() {
  const box = $("#slotArea");
  if (!box) return;
  const day = state.days.find((d) => d.date === state.activeDate);
  if (!day) {
    box.innerHTML = "";
    return;
  }
  const am = day.slots.filter((s) => s.start < "12:00");
  const pm = day.slots.filter((s) => s.start >= "12:00");
  if (!day.slots.length) {
    box.innerHTML = emptyState({ title: "当日无出诊安排", desc: "请切换其他日期", art: "calendar" });
    return;
  }
  box.innerHTML = `
    ${am.length ? `<div class="slot-group"><div class="slot-group__title">上午</div><div class="slots">${am.map(slotHTML).join("")}</div></div>` : ""}
    ${pm.length ? `<div class="slot-group" style="margin-top:16px"><div class="slot-group__title">下午</div><div class="slots">${pm.map(slotHTML).join("")}</div></div>` : ""}`;
}

function updateCta() {
  const cta = $("#cta");
  const label = $("#selLabel");
  const val = $("#selVal");
  if (!cta) return;
  if (!state.selected) {
    cta.disabled = true;
    label.textContent = "请选择就诊时段";
    val.textContent = "—";
    return;
  }
  const day = state.days.find((d) => d.date === state.activeDate);
  const slot = day?.slots.find((s) => s.id === state.selected);
  if (!slot) return;
  cta.disabled = false;
  label.textContent = "已选时段";
  val.textContent = `${md(day.date)} ${weekday(day.date)} ${slot.start}`;
}
