import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, emptyState, skeletonList, toast } from "../core/ui.js";
import { caseCard } from "../core/views.js";

const user = await boot({ role: "PATIENT" });
const state = { year: "", page: 1, items: [], hasMore: false, years: [], total: 0, loading: false };

if (user) {
  await initShell({ active: "cases" });
  renderShell();
  load(true);
}

function renderShell() {
  $("#app").innerHTML = `
    <div class="page page--tabbar">
      <div class="row row--between" style="padding:18px 2px 6px">
        <div>
          <div class="h1" style="font-size:22px">我的病例</div>
          <div class="t-xs t-muted mt-1" id="subtotal">正在加载…</div>
        </div>
        <a class="btn btn--ghost btn--sm" href="/m/doctors.html">预约就诊</a>
      </div>
      <div class="chip-group mt-3" id="years"></div>
      <div id="list" class="mt-4">${skeletonList(3)}</div>
      <div id="more" class="load-more"></div>
    </div>`;
}

async function load(reset = false) {
  if (state.loading) return;
  state.loading = true;
  const list = $("#list");
  const more = $("#more");
  try {
    const data = await API.listCases({ year: state.year, page: state.page });
    state.years = data.years;
    state.total = data.total;
    state.hasMore = data.hasMore;
    state.items = reset ? data.list : [...state.items, ...data.list];
    renderYears();
    $("#subtotal").textContent = `共 ${data.total} 次就诊记录`;

    if (!state.items.length) {
      list.innerHTML = emptyState({
        title: "还没有病例",
        desc: "完成首次就诊后，医生书写的电子病例会同步到这里",
        art: "file",
        action: '<a class="btn btn--primary btn--sm" href="/m/doctors.html">去预约</a>',
      });
      more.innerHTML = "";
    } else {
      list.innerHTML = `<div class="col gap-3">${state.items.map(caseCard).join("")}</div>`;
      more.innerHTML = state.hasMore ? '<button class="btn btn--ghost btn--sm" id="loadMore">加载更多</button>' : "";
      $("#loadMore")?.addEventListener("click", () => {
        state.page += 1;
        load(false);
      });
    }
  } catch (e) {
    toast(e.message || "加载失败", "err");
    list.innerHTML = emptyState({ title: "加载失败", desc: e.message });
  } finally {
    state.loading = false;
  }
}

function renderYears() {
  const box = $("#years");
  if (!box || !state.years.length) return;
  const items = [["", "全部年份"], ...state.years.map((y) => [y, `${y} 年`])];
  box.innerHTML = items
    .map(
      ([val, label]) =>
        `<button class="chip chip--dept ${state.year === val ? "is-active" : ""}" data-year="${val}">${label}</button>`
    )
    .join("");
  box.onclick = (e) => {
    const btn = e.target.closest("[data-year]");
    if (!btn) return;
    state.year = btn.dataset.year;
    state.page = 1;
    state.items = [];
    load(true);
  };
}
