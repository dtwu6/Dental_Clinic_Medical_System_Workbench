import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, emptyState, skeletonList, toast } from "../core/ui.js";
import { openCancelSheet } from "../core/appointment-actions.js";
import { appointmentCard } from "../core/views.js";

const user = await boot({ role: "PATIENT" });
const TABS = [
  ["ALL", "全部"],
  ["PENDING", "待确认"],
  ["CONFIRMED", "已确认"],
  ["COMPLETED", "已完成"],
  ["CANCELLED", "已取消"],
  ["EXPIRED", "已过期"],
];
const state = { status: "ALL", page: 1, items: [], total: 0, counts: {}, hasMore: false, loading: false };

if (user) {
  await initShell({ active: "appointments" });
  renderShell();
  load(true);
}

function renderShell() {
  $("#app").innerHTML = `
    <div class="page page--tabbar">
      <div class="row row--between" style="padding:18px 2px 14px">
        <div>
          <div class="h1" style="font-size:22px">我的预约</div>
          <div class="t-xs t-muted mt-1" id="subtotal">正在加载…</div>
        </div>
        <a class="btn btn--soft btn--sm" href="/m/doctors.html">+ 新建预约</a>
      </div>
      <div class="seg" id="tabs"></div>
      <div id="list" class="mt-4">${skeletonList(3)}</div>
      <div id="more" class="load-more"></div>
    </div>`;

  $("#tabs").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-status]");
    if (!btn || btn.dataset.status === state.status) return;
    state.status = btn.dataset.status;
    state.page = 1;
    state.items = [];
    renderTabs();
    load(true);
  });

  $("#list").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cancel]");
    if (!btn) return;
    const appt = state.items.find((a) => a.id === Number(btn.dataset.cancel));
    if (appt) openCancelSheet(appt, () => load(true));
  });

  renderTabs();
}

function renderTabs() {
  const counts = state.counts;
  $("#tabs").innerHTML = TABS.map(([key, label]) => {
    const n = counts[key] || 0;
    return `<button class="seg__item ${state.status === key ? "is-active" : ""}" data-status="${key}">${label}${
      n ? ` · ${n}` : ""
    }</button>`;
  }).join("");
}

async function load(reset = false) {
  if (state.loading) return;
  state.loading = true;
  const list = $("#list");
  const more = $("#more");
  if (reset) list.innerHTML = skeletonList(2);
  try {
    const data = await API.listAppointments({ status: state.status, page: state.page });
    state.counts = data.counts;
    state.total = data.total;
    state.hasMore = data.hasMore;
    state.items = reset ? data.list : [...state.items, ...data.list];
    renderTabs();
    $("#subtotal").textContent = `共 ${data.counts.ALL || 0} 条预约 · 待确认 ${data.counts.PENDING || 0} 条`;

    if (!state.items.length) {
      list.innerHTML = emptyState({
        title: state.status === "ALL" ? "还没有预约" : "该状态下暂无记录",
        desc: state.status === "ALL" ? "选一位医生，开始你的第一次预约" : "切换其他状态看看",
        art: "calendar",
        action:
          state.status === "ALL"
            ? '<a class="btn btn--primary btn--sm" href="/m/doctors.html">去预约</a>'
            : '<button class="btn btn--soft btn--sm" id="resetTab">查看全部</button>',
      });
      const rb = $("#resetTab");
      if (rb)
        rb.addEventListener("click", () => {
          state.status = "ALL";
          load(true);
        });
      more.innerHTML = "";
    } else {
      list.innerHTML = `<div class="col gap-3">${state.items.map((a) => appointmentCard(a)).join("")}</div>`;
      more.innerHTML = state.hasMore
        ? `<button class="btn btn--ghost btn--sm" id="loadMore">加载更多</button>`
        : state.items.length > 4
          ? "没有更多了"
          : "";
      $("#loadMore")?.addEventListener("click", () => {
        state.page += 1;
        load(false);
      });
    }
  } catch (e) {
    toast(e.message || "加载失败", "err");
    if (!state.items.length) list.innerHTML = emptyState({ title: "加载失败", desc: e.message });
  } finally {
    state.loading = false;
  }
}
