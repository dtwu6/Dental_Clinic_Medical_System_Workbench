import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initPcShell, pcModal, icon, escapeHTML, dt, toast } from "../core/pc.js";

const user = await boot({ role: "DOCTOR" });
const state = { page: 1, size: 10, rows: [], total: 0 };

if (user) {
  await initPcShell({ role: "DOCTOR", active: "notices", user });
  renderShell();
  await load();
}

function renderShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>诊所公告</h1>
        <p>管理员发布的诊所通知，面向全体或医护的公告会显示在这里</p>
      </div>
    </div>
    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("bell")} 公告列表</div>
        <span class="t-xs" style="color:var(--text-4)" id="countHint"></span>
      </div>
      <div id="listBox"></div>
      <div id="pagerBox"></div>
    </section>`;
}

async function load() {
  const box = document.getElementById("listBox");
  try {
    const data = await API.listNotices({ page: state.page, size: state.size });
    state.rows = data.list;
    state.total = data.total;
    document.getElementById("countHint").textContent = `共 ${data.total} 条`;
    if (!data.list.length) {
      box.innerHTML = `<div class="pc-empty" style="padding:64px 24px">
        <div class="pc-empty__title">暂无公告</div>
        <div class="pc-empty__desc">管理员发布面向「医护」或「全部」的公告后会出现在这里</div>
      </div>`;
      document.getElementById("pagerBox").innerHTML = "";
      return;
    }
    box.innerHTML = `<div class="notice-list">${data.list.map(card).join("")}</div>`;
    box.querySelectorAll("[data-open]").forEach((el) =>
      el.addEventListener("click", () => openDetail(Number(el.dataset.open)))
    );
    renderPager(data);
  } catch (e) {
    box.innerHTML = `<div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div>`;
  }
}

function card(n) {
  return `<article class="notice-row" data-open="${n.id}">
    <div class="notice-row__ico">${icon("bell")}</div>
    <div class="notice-row__body">
      <div class="notice-row__title">
        ${escapeHTML(n.title)}
        ${n.top ? '<span class="tag tag--brand tag--plain" style="margin-left:6px">置顶</span>' : ""}
      </div>
      <div class="notice-row__summary">${escapeHTML(n.summary || "")}</div>
      <div class="notice-row__meta">
        <span>${escapeHTML((n.publishAt || "").slice(0, 10))}</span>
        <span>·</span>
        <span>${n.views || 0} 次阅读</span>
      </div>
    </div>
    <span class="notice-row__chev">${icon("chevronRight")}</span>
  </article>`;
}

function renderPager(data) {
  const pagerBox = document.getElementById("pagerBox");
  pagerBox.innerHTML = "";
  if (data.total <= state.size) return;
  const pages = Math.ceil(data.total / state.size);
  pagerBox.innerHTML = `<div class="pc-pager"><span class="pc-pager__total">共 ${data.total} 条</span>
    <button class="pc-page-btn" data-page="${Math.max(1, state.page - 1)}" ${state.page === 1 ? "disabled" : ""}>‹</button>
    <span style="color:var(--text-3)">第 ${state.page} / ${pages} 页</span>
    <button class="pc-page-btn" data-page="${Math.min(pages, state.page + 1)}" ${state.page === pages ? "disabled" : ""}>›</button></div>`;
  pagerBox.querySelectorAll("[data-page]").forEach((b) =>
    b.addEventListener("click", () => {
      if (b.disabled) return;
      state.page = Number(b.dataset.page);
      load();
    })
  );
}

async function openDetail(id) {
  let n;
  try {
    n = await API.getNotice(id);
  } catch (e) {
    return toast(e.message, "err");
  }
  const { el } = pcModal({
    title: escapeHTML(n.title),
    sub: `${(n.publishAt || "").slice(0, 16)} · ${n.views || 0} 次阅读`,
    body: `
      <div class="notice-detail">
        ${n.top ? '<span class="tag tag--brand tag--plain">置顶</span>' : ""}
        <div class="notice-detail__content">${n.content || escapeHTML(n.summary || "")}</div>
        <div class="pc-form__hint" style="margin-top:16px">本公告由诊所管理员发布</div>
      </div>`,
    footer: `<button class="btn btn--primary btn--sm" data-act="ok">知道了</button>`,
    width: 620,
  });
  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-act='ok']")) el.closest(".pc-mask").remove();
  });
}
