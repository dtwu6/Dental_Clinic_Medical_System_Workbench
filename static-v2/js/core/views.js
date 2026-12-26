/* 业务视图片段：医生卡 / 预约卡 / 病例卡 / 公告项 */
import { escapeHTML, initials, md, relativeDay, toDateStr, weekday } from "./format.js";
import { icon } from "./icons.js";
import { statusTag } from "./ui.js";

export function doctorCard(d) {
  const tags = (d.specialty || [])
    .slice(0, 3)
    .map((s) => `<span class="tag tag--outline tag--plain">${escapeHTML(s)}</span>`)
    .join("");
  return `
  <a class="doc-card" href="/m/doctor.html?id=${d.id}">
    <div class="avatar avatar--lg avatar--c${(d.id % 5) + 1}">${escapeHTML(initials(d.name))}</div>
    <div class="grow">
      <div class="row row--between">
        <div class="doc-card__name">${escapeHTML(d.name)}<span class="doc-card__title">${escapeHTML(d.title)}</span></div>
      </div>
      <div class="doc-card__meta">${escapeHTML(d.deptName)} · 从业 ${d.years} 年</div>
      <div class="doc-card__tags">${tags}</div>
      <div class="doc-card__foot">
        <span class="doc-card__avail">近 7 天 <b>${d.available}</b> 个可约时段</span>
        <span class="btn btn--soft btn--sm">去预约</span>
      </div>
    </div>
  </a>`;
}

export function appointmentCard(a, { actions = true } = {}) {
  const cancellable = actions && ["PENDING", "CONFIRMED"].includes(a.status);
  const rel = relativeDay(a.date);
  const relLabel = ["今天", "明天", "后天"].includes(rel) ? ` · ${rel}` : "";
  const reason =
    (a.status === "CANCELLED" || a.status === "REJECTED") && a.cancelReason
      ? `<div class="appt-card__cancel-reason">取消原因：${escapeHTML(a.cancelReason)}</div>`
      : "";
  return `
  <article class="appt-card card ${a.status === "CANCELLED" || a.status === "REJECTED" ? "is-dim" : ""}" data-id="${a.id}">
    <div class="appt-card__head">
      <div class="appt-card__date">${md(a.date)} <small>${weekday(a.date)}${relLabel}</small></div>
      ${statusTag(a.status)}
    </div>
    <div class="appt-card__body">
      <div class="appt-card__doc">${escapeHTML(a.doctorName)} · ${escapeHTML(a.doctorTitle)}</div>
      <div class="appt-card__meta">${a.start}–${a.end} · ${escapeHTML(a.deptName)}</div>
      <div class="appt-card__purpose">${icon("clipboard")} 就诊目的：${escapeHTML(a.purpose)}</div>
    </div>
    ${reason}
    <div class="appt-card__foot">
      <span class="appt-card__no">${escapeHTML(a.no)}</span>
      <div class="row row--gap">
        <a class="btn btn--ghost btn--sm" href="/m/appointment.html?id=${a.id}">详情</a>
        ${cancellable ? `<button class="btn btn--danger btn--sm" data-cancel="${a.id}">取消</button>` : ""}
      </div>
    </div>
  </article>`;
}

export function caseCard(c) {
  const [y, m, d] = c.visitDate.split("-");
  const next =
    c.nextVisit && c.nextVisit.slice(0, 10) >= toDateStr() ? c.nextVisit.slice(5, 10) : "";
  return `
  <a class="card case-card" href="/m/case.html?id=${c.id}">
    <div class="case-card__date">
      <div class="case-card__day">${d}</div>
      <div class="case-card__ym">${y}.${m}</div>
    </div>
    <div class="grow">
      <div class="row row--between" style="gap:8px;align-items:flex-start">
        <div class="case-card__diag grow">${escapeHTML(c.diagnosis)}</div>
        ${next ? `<span class="tag tag--brand tag--plain" style="flex:0 0 auto">复诊 ${next}</span>` : ""}
      </div>
      <div class="case-card__meta">${escapeHTML(c.doctorName)} · ${escapeHTML(c.deptName)}</div>
      <div class="case-card__excerpt clamp-2">${escapeHTML(c.chiefComplaint)}</div>
    </div>
    <span class="chevron" style="align-self:center">${icon("chevronRight")}</span>
  </a>`;
}

export function noticeItem(n) {
  return `
  <a class="card notice-item ${n.top ? "is-top" : ""}" href="/m/notice.html?id=${n.id}">
    <div class="notice-item__ico">${icon("bell")}</div>
    <div class="grow">
      <div class="notice-item__title">${escapeHTML(n.title)}</div>
      <div class="notice-item__summary clamp-2">${escapeHTML(n.summary)}</div>
      <div class="notice-item__meta">
        <span>${escapeHTML((n.publishAt || "").slice(0, 10))}</span>
        ${n.top ? '<span class="tag tag--brand tag--plain">置顶</span>' : ""}
      </div>
    </div>
    <span class="chevron" style="align-self:center">${icon("chevronRight")}</span>
  </a>`;
}

export function sectionHead(title, moreHref, moreText = "查看全部") {
  return `<div class="sec-head">
    <div class="sec-head__title">${escapeHTML(title)}</div>
    ${moreHref ? `<a class="sec-head__more" href="${moreHref}">${escapeHTML(moreText)} ${icon("chevronRight")}</a>` : ""}
  </div>`;
}
