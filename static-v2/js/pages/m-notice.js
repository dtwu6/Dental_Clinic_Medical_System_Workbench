import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, emptyState, icon } from "../core/ui.js";
import { escapeHTML, param } from "../core/format.js";
import { CLINIC } from "../core/config.js";

const user = await boot({ role: "PATIENT" });
const noticeId = Number(param("id"));

if (user) {
  await initShell({ active: "notice" });
  if (!noticeId) location.replace("/m/notices.html");
  else load();
}

async function load() {
  $("#app").innerHTML = `<div class="topbar"><a class="topbar__btn" href="/m/notices.html">${icon("chevronLeft")}</a><div class="topbar__title">公告详情</div></div>`;
  try {
    const [n, info] = await Promise.all([
      API.getNotice(noticeId),
      API.getClinicInfo().catch(() => ({ phone: CLINIC.phone })),
    ]);
    document.title = `${n.title} · 余弦度口腔诊所`;
    const paragraphs = String(n.content || "")
      .split(/\n{2,}/)
      .map((p) => `<p>${escapeHTML(p).replace(/\n/g, "<br>")}</p>`)
      .join("");

    $("#app").innerHTML = `
      <div class="topbar">
        <a class="topbar__btn" href="/m/notices.html" aria-label="返回">${icon("chevronLeft")}</a>
        <div class="topbar__title">公告详情</div>
      </div>
      <div class="page">
        <div class="notice-detail">
          <div class="notice-detail__title">${escapeHTML(n.title)}</div>
          <div class="notice-detail__meta">
            <span>${escapeHTML((n.publishAt || "").slice(0, 10))}</span>
            <span>·</span>
            <span>${n.views || 0} 次阅读</span>
            ${n.top ? '<span class="tag tag--pending tag--plain">置顶</span>' : ""}
          </div>
          <div class="notice-detail__body">${paragraphs}</div>
        </div>
        <div class="card card--flat card--pad mt-6">
          <div class="row gap-2 t-xs t-muted">${icon("info")}<span>本公告由诊所管理员发布，如有疑问请致电 ${escapeHTML(info.phone)}</span></div>
        </div>
      </div>`;
  } catch (e) {
    $("#app").innerHTML = `
      <div class="topbar"><a class="topbar__btn" href="/m/notices.html">${icon("chevronLeft")}</a><div class="topbar__title">公告详情</div></div>
      ${emptyState({ title: "公告不可用", desc: e.message, action: '<a class="btn btn--soft btn--sm" href="/m/notices.html">返回列表</a>' })}`;
  }
}
