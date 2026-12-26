import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, busy, emptyState, icon, successDialog, toast } from "../core/ui.js";
import { escapeHTML, initials, md, param, weekday } from "../core/format.js";

const user = await boot({ role: "PATIENT" });
const scheduleId = Number(param("scheduleId"));
const PURPOSES = ["检查", "洗牙", "补牙", "拔牙", "正畸咨询", "种植咨询", "复诊", "其他"];
const state = {
  schedule: null,
  profile: null,
  purpose: "检查",
  sources: { level1: [], level2: [], level3: [], all: [] },
  source: { source1: "", source2: "", source3: "", source4: "", referrerType: "STAFF", referrer: "", note: "" },
};

if (user) {
  await initShell({ active: "booking" });
  if (!scheduleId) location.replace("/m/doctors.html");
  else load();
}

async function load() {
  $("#app").innerHTML = `
    <div class="topbar">
      <a class="topbar__btn" href="javascript:history.back()" aria-label="返回">${icon("chevronLeft")}</a>
      <div class="topbar__title">确认预约</div>
    </div>`;

  try {
    const [schedule, profile, sources] = await Promise.all([
      API.getSchedule(scheduleId),
      API.getProfile(),
      API.getSources().catch(() => ({ level1: [], level2: [], level3: [], all: [] })),
    ]);
    state.schedule = schedule;
    state.profile = profile;
    state.sources = sources || { level1: [], level2: [], level3: [], all: [] };

    if (!["avail", "few"].includes(schedule.state)) {
      renderInvalid(schedule);
      return;
    }
    render();
  } catch (e) {
    $("#app").innerHTML = `
      <div class="topbar"><a class="topbar__btn" href="/m/doctors.html">${icon("chevronLeft")}</a><div class="topbar__title">确认预约</div></div>
      ${emptyState({
        title: "该时段不可预约",
        desc: e.message,
        art: "calendar",
        action: '<a class="btn btn--soft btn--sm" href="/m/doctors.html">重新选择医生</a>',
      })}`;
  }
}

function renderInvalid(s) {
  $("#app").innerHTML = `
    <div class="topbar"><a class="topbar__btn" href="/m/doctors.html">${icon("chevronLeft")}</a><div class="topbar__title">确认预约</div></div>
    ${emptyState({
      title: "该时段已不可预约",
      desc: s.state === "full" ? "号源刚被约满，请选择其他时段" : s.state === "off" ? "医生该时段停诊" : "该时段已过期",
      art: "calendar",
      action: '<a class="btn btn--soft btn--sm" href="/m/doctors.html">重新选择</a>',
    })}`;
}

function render() {
  const s = state.schedule;
  const doctor = s.doctor;
  const allergy = state.profile?.allergy && state.profile.allergy !== "无" ? state.profile.allergy : "";

  $("#app").innerHTML = `
    <div class="topbar">
      <a class="topbar__btn" href="javascript:history.back()" aria-label="返回">${icon("chevronLeft")}</a>
      <div class="topbar__title">确认预约</div>
    </div>

    <div class="page page--cta" style="padding-top:6px">
      <div class="card card--pad">
        <div class="row gap-3">
          <div class="avatar avatar--lg avatar--c${(doctor.id % 5) + 1}">${escapeHTML(initials(doctor.name))}</div>
          <div class="grow">
            <div class="h3">${escapeHTML(doctor.name)} <span class="t-xs t-muted">${escapeHTML(doctor.title)}</span></div>
            <div class="t-sm t-muted mt-1">${escapeHTML(doctor.deptName)}</div>
          </div>
        </div>
        <div class="divider"></div>
        <div class="row row--between">
          <div>
            <div class="t-xs t-faint">就诊时间</div>
            <div class="t-strong mt-1" style="font-size:16px">${md(s.date)} ${weekday(s.date)} ${s.start}–${s.end}</div>
          </div>
          <div style="text-align:right">
            <div class="t-xs t-faint">号源</div>
            <div class="tag tag--brand mt-1">剩余 ${s.remain}</div>
          </div>
        </div>
      </div>

      <div class="sec-head"><div class="sec-head__title">就诊目的</div><span class="t-xs t-faint">必选</span></div>
      <div class="chip-group" id="purposeChips">
        ${PURPOSES.map(
          (p) => `<button class="chip ${p === state.purpose ? "is-active" : ""}" data-p="${p}">${p}</button>`
        ).join("")}
      </div>

      <div class="sec-head"><div class="sec-head__title">接诊与来源</div><span class="t-xs t-faint">选填 · 帮助诊所了解你的来源</span></div>
      <div class="src-form">
        <div class="src-row">
          <label class="src-label">责任医生</label>
          <div class="src-static">${escapeHTML(doctor.name)} · ${escapeHTML(doctor.deptName)}</div>
        </div>
        <div class="src-row">
          <label class="src-label">患者来源</label>
          <select class="src-select" id="srcMain">
            <option value="">请选择患者来源</option>
            ${(state.sources.names || state.sources.all || [])
              .map((n) => `<option value="${escapeHTML(n)}" ${state.source.source1 === n ? "selected" : ""}>${escapeHTML(n)}</option>`)
              .join("")}
          </select>
        </div>
        <div class="src-row">
          <label class="src-label">介绍人</label>
          <div class="src-ref">
            <select class="src-select" id="referrerType">
              ${[
                ["STAFF", "员工介绍"],
                ["PATIENT", "患者介绍"],
                ["FRIEND", "朋友介绍"],
                ["OTHER", "其他"],
              ]
                .map(([v, l]) => `<option value="${v}">${l}</option>`)
                .join("")}
            </select>
            <input class="input" id="referrer" maxlength="20" placeholder="输入搜索介绍人" />
          </div>
        </div>
        <div class="src-row">
          <label class="src-label">备注</label>
          <textarea class="textarea" id="srcNote" maxlength="100" placeholder="本次主诉 / 需要提醒前台的事项等"></textarea>
        </div>
      </div>

      <div class="sec-head"><div class="sec-head__title">症状描述</div><span class="t-xs t-faint">选填</span></div>
      <textarea class="textarea" id="complaint" maxlength="200" placeholder="例如：右下后牙冷热刺激痛 3 天，夜间加重"></textarea>
      <div class="row row--between mt-2">
        <span class="hint">描述越具体，医生准备越充分</span>
        <span class="hint num" id="counter">0 / 200</span>
      </div>

      ${
        allergy
          ? `<div class="notice-line mt-4">${icon("alert")}<span>你的过敏史：<b>${escapeHTML(allergy)}</b>，医生接诊时会重点核对。</span></div>`
          : ""
      }

      <div class="card card--flat card--pad mt-4">
        <div class="row gap-2 t-sm">
          ${icon("shield")}
          <span class="t-muted">预约信息仅用于本次就诊，不会对外公开</span>
        </div>
      </div>
    </div>

    <div class="sticky-cta">
      <div class="sticky-cta__info">
        <span class="sticky-cta__label">${md(s.date)} ${weekday(s.date)} ${s.start}</span>
        <span class="sticky-cta__val" id="ctaPurpose">${state.purpose}</span>
      </div>
      <button class="btn btn--primary btn--lg btn--block" id="submit">提交预约</button>
    </div>`;

  const textarea = $("#complaint");
  textarea.addEventListener("input", () => {
    $("#counter").textContent = `${textarea.value.length} / 200`;
  });

  /* 接诊与来源（仅一个来源） */
  $("#srcMain").addEventListener("change", (e) => {
    state.source.source1 = e.target.value;
  });
  $("#referrerType").addEventListener("change", (e) => {
    state.source.referrerType = e.target.value;
  });
  $("#referrer").addEventListener("input", (e) => {
    state.source.referrer = e.target.value.trim();
  });
  $("#srcNote").addEventListener("input", (e) => {
    state.source.note = e.target.value.trim();
  });

  $("#purposeChips").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-p]");
    if (!btn) return;
    state.purpose = btn.dataset.p;
    $("#purposeChips").querySelectorAll("[data-p]").forEach((b) => b.classList.toggle("is-active", b === btn));
    const pv = document.getElementById("ctaPurpose");
    if (pv) pv.textContent = state.purpose;
  });

  $("#submit").addEventListener("click", submit);
}

async function submit() {
  const btn = $("#submit");
  const complaint = $("#complaint").value.trim();
  busy(btn, true);
  try {
    const appt = await API.createAppointment({
      scheduleId,
      purpose: state.purpose,
      complaint,
      ...state.source,
    });
    await successDialog({
      title: "预约提交成功",
      desc: `单号 <b class="num">${appt.no}</b><br>医生确认后会第一时间通知你，请留意「我的预约」。`,
      okText: "查看我的预约",
    });
    location.replace("/m/appointments.html");
  } catch (e) {
    busy(btn, false);
    if (e.code === 40901 || e.code === 40905) {
      toast(e.message, "warn", 3200);
      setTimeout(() => location.replace("/m/doctors.html"), 1200);
    } else {
      toast(e.message || "提交失败", "err", 3200);
    }
  }
}
