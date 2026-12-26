import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, emptyState, icon, toast } from "../core/ui.js";
import { escapeHTML, initials, md, param, prettyDate, weekday } from "../core/format.js";

const user = await boot({ role: "PATIENT" });
const caseId = Number(param("id"));
let data = null;

if (user) {
  await initShell({ active: "case" });
  if (!caseId) location.replace("/m/cases.html");
  else load();
}

async function load() {
  $("#app").innerHTML = `<div class="topbar"><a class="topbar__btn" href="/m/cases.html">${icon("chevronLeft")}</a><div class="topbar__title">病例详情</div></div>`;
  try {
    data = await API.getCase(caseId);
    render();
  } catch (e) {
    $("#app").innerHTML = `
      <div class="topbar"><a class="topbar__btn" href="/m/cases.html">${icon("chevronLeft")}</a><div class="topbar__title">病例详情</div></div>
      ${emptyState({ title: "无法查看该病例", desc: e.message, action: '<a class="btn btn--soft btn--sm" href="/m/cases.html">返回列表</a>' })}`;
  }
}

function block(title, body, highlight = false) {
  if (!body) return "";
  return `
    <section class="card case-block">
      <div class="case-block__title">${escapeHTML(title)}</div>
      <div class="case-block__body ${highlight ? "is-highlight" : ""}">${escapeHTML(body)}</div>
    </section>`;
}

function render() {
  const c = data;
  const next = c.nextVisit ? c.nextVisit.split(" ") : null;

  $("#app").innerHTML = `
    <div class="topbar">
      <a class="topbar__btn" href="/m/cases.html" aria-label="返回">${icon("chevronLeft")}</a>
      <div class="topbar__title">病例详情</div>
    </div>

    <div class="page" style="padding-top:2px">
      <div class="card card--pad">
        <div class="row row--between" style="align-items:flex-start">
          <div>
            <div class="t-xs t-faint">${escapeHTML(c.visitDate)} ${weekday(c.visitDate)}</div>
            <div class="h2 mt-1">${escapeHTML(c.diagnosis)}</div>
          </div>
          <span class="tag tag--done">已归档</span>
        </div>
        <div class="divider"></div>
        <div class="row gap-3">
          <div class="avatar avatar--sm avatar--c${(c.doctorId % 5) + 1}">${escapeHTML(initials(c.doctorName))}</div>
          <div class="grow">
            <div class="t-sm t-strong">${escapeHTML(c.doctorName)} · ${escapeHTML(c.doctorTitle)}</div>
            <div class="t-xs t-muted">${escapeHTML(c.deptName)} · 第 ${c.visitCount} 次就诊</div>
          </div>
          <span class="t-xs t-faint num">${escapeHTML(c.caseNo)}</span>
        </div>
      </div>

      <div class="mt-3 col gap-2">
        ${block("主诉症状", c.chiefComplaint, true)}
        ${block("既往史", c.pastHistory)}
        ${block("临床诊断", c.clinicalDiagnosis)}
        ${block("治疗计划", c.treatmentPlan)}
        ${block("医嘱", c.advice)}
      </div>

      ${
        next
          ? `<div class="card card--pad mt-3">
              <div class="row gap-3">
                <div class="cell__ico">${icon("clock")}</div>
                <div class="grow">
                  <div class="t-xs t-faint">建议复诊时间</div>
                  <div class="t-strong mt-1">${prettyDate(next[0])} ${next[1]}</div>
                </div>
                <a class="btn btn--primary btn--sm" href="/m/doctor.html?id=${c.doctorId}">预约复诊</a>
              </div>
            </div>`
          : ""
      }

      <p class="hint mt-4" style="text-align:center">病例内容由接诊医生填写，如有疑问请联系诊所</p>
    </div>`;
}
