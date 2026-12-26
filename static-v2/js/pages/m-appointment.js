import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, emptyState, icon, statusLabel, statusTag, toast } from "../core/ui.js";
import { canCancel, cancelHint, openCancelSheet } from "../core/appointment-actions.js";
import { escapeHTML, initials, md, param, weekday } from "../core/format.js";
import { CLINIC } from "../core/config.js";
import { openMapSheet, openPhoneSheet } from "../core/contact.js";

const user = await boot({ role: "PATIENT" });
const apptId = Number(param("id"));
let appt = null;
let clinic = { address: CLINIC.address, phone: CLINIC.phone };

if (user) {
  await initShell({ active: "appointment" });
  if (!apptId) location.replace("/m/appointments.html");
  else load();
}

async function load() {
  $("#app").innerHTML = `<div class="topbar"><a class="topbar__btn" href="/m/appointments.html">${icon("chevronLeft")}</a><div class="topbar__title">预约详情</div></div>`;
  try {
    const [a, info] = await Promise.all([
      API.getAppointment(apptId),
      API.getClinicInfo().catch(() => ({ address: CLINIC.address, phone: CLINIC.phone })),
    ]);
    appt = a;
    clinic = info;
    render();
  } catch (e) {
    $("#app").innerHTML = `
      <div class="topbar"><a class="topbar__btn" href="/m/appointments.html">${icon("chevronLeft")}</a><div class="topbar__title">预约详情</div></div>
      ${emptyState({ title: "无法查看该预约", desc: e.message, action: '<a class="btn btn--soft btn--sm" href="/m/appointments.html">返回列表</a>' })}`;
  }
}

function render() {
  const a = appt;
  const cancellable = canCancel(a);
  const hint = cancelHint(a);
  const showCancel = ["PENDING", "CONFIRMED"].includes(a.status);

  $("#app").innerHTML = `
    <div class="topbar">
      <a class="topbar__btn" href="/m/appointments.html" aria-label="返回">${icon("chevronLeft")}</a>
      <div class="topbar__title">预约详情</div>
    </div>

    <div class="page" style="padding-top:2px">
      <div class="card card--pad" style="text-align:center;padding:22px 16px">
        <div class="row" style="justify-content:center">${statusTag(a.status)}</div>
        <div class="num mt-3" style="font-size:30px;font-weight:700;color:var(--text-1);letter-spacing:-.02em">${md(a.date)} ${a.start}</div>
        <div class="t-sm t-muted mt-1">${weekday(a.date)} · ${a.end} 结束</div>
        <div class="t-xs t-faint mt-3">预约单号 ${escapeHTML(a.no)}</div>
      </div>

      <div class="card card--pad mt-3">
        <div class="row gap-3">
          <div class="avatar avatar--c${(a.doctorId % 5) + 1}">${escapeHTML(initials(a.doctorName))}</div>
          <div class="grow">
            <div class="t-strong">${escapeHTML(a.doctorName)} · ${escapeHTML(a.doctorTitle)}</div>
            <div class="t-xs t-muted mt-1">${escapeHTML(a.deptName)}</div>
          </div>
          <a class="btn btn--soft btn--sm" href="/m/doctor.html?id=${a.doctorId}">医生主页</a>
        </div>
      </div>

      <div class="card card--pad mt-3">
        <dl class="kv">
          <dt>就诊目的</dt><dd>${escapeHTML(a.purpose)}</dd>
          <dt>症状描述</dt><dd>${a.complaint ? escapeHTML(a.complaint) : "未填写"}</dd>
          <dt>预约来源</dt><dd>${a.source === "ONLINE" ? "线上预约" : a.source === "WALK_IN" ? "现场就诊" : "电话预约"}</dd>
          <dt>创建时间</dt><dd class="num">${escapeHTML((a.createdAt || "").replace("T", " ").slice(0, 16))}</dd>
          ${a.cancelReason ? `<dt>取消原因</dt><dd>${escapeHTML(a.cancelReason)}</dd>` : ""}
        </dl>
      </div>

      <div class="card mt-3" style="overflow:hidden">
        <button class="cell" type="button" id="addressRow">
          <span class="cell__ico">${icon("pin")}</span>
          <span class="cell__label">${escapeHTML(clinic.address)}</span>
          <span class="cell__value">导航 ${icon("chevronRight", "chevron")}</span>
        </button>
        <button class="cell" type="button" id="phoneRow">
          <span class="cell__ico cell__ico--blue">${icon("phone")}</span>
          <span class="cell__label">${escapeHTML(clinic.phone)}</span>
          <span class="cell__value">拨打 ${icon("chevronRight", "chevron")}</span>
        </button>
      </div>

      ${
        showCancel
          ? `<div class="mt-5">
              <button class="btn btn--danger btn--lg btn--block" id="cancelBtn" ${cancellable ? "" : "disabled"}>取消预约</button>
              ${hint ? `<p class="hint mt-2" style="text-align:center">${escapeHTML(hint)}</p>` : ""}
            </div>`
          : ""
      }
    </div>`;

  $("#addressRow")?.addEventListener("click", openMapSheet);
  $("#phoneRow")?.addEventListener("click", openPhoneSheet);

  $("#cancelBtn")?.addEventListener("click", () => {
    if (!canCancel(appt)) return toast(hint || "当前不可取消", "warn", 3200);
    openCancelSheet(appt, () => load());
  });
}
