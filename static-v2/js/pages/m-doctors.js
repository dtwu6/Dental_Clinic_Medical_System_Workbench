import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, debounce, emptyState, icon, skeletonList, toast } from "../core/ui.js";
import { doctorCard } from "../core/views.js";

const user = await boot({ role: "PATIENT" });
const state = { keyword: "", deptId: 0, depts: [] };

if (user) {
  await initShell({ active: "doctors" });
  renderShell();
  load();
}

function renderShell() {
  $("#app").innerHTML = `
    <div class="topbar">
      <a class="topbar__btn" href="/m/home.html" aria-label="返回">${icon("chevronLeft")}</a>
      <div class="topbar__title">医生团队</div>
    </div>
    <div class="page" style="padding-top:4px">
      <div class="search">
        ${icon("search")}
        <input id="kw" placeholder="搜索医生 / 科室 / 擅长" autocomplete="off" />
      </div>
      <div class="row" style="justify-content:space-between;margin:16px 2px 8px">
        <div class="h3">全部医生</div>
        <span class="t-xs t-faint" id="countHint"></span>
      </div>
      <div class="chip-group" id="deptChips" style="margin-bottom:14px"></div>
      <div id="list">${skeletonList(4)}</div>
    </div>`;

  $("#kw").addEventListener(
    "input",
    debounce((e) => {
      state.keyword = e.target.value.trim();
      load();
    }, 260)
  );
}

async function load() {
  const list = $("#list");
  if (!list) return;
  list.innerHTML = skeletonList(3);
  try {
    const data = await API.listDoctors({ keyword: state.keyword, deptId: state.deptId });
    state.depts = data.depts;
    renderDepts();
    $("#countHint").textContent = `共 ${data.list.length} 位`;
    if (!data.list.length) {
      list.innerHTML = emptyState({
        title: "没有找到相关医生",
        desc: "换个关键词或科室试试",
        art: "calendar",
        action: `<button class="btn btn--soft btn--sm" id="clearFilter">清除筛选</button>`,
      });
      $("#clearFilter")?.addEventListener("click", () => {
        state.keyword = "";
        state.deptId = 0;
        $("#kw").value = "";
        load();
      });
      return;
    }
    list.innerHTML = `<div class="col gap-3">${data.list.map(doctorCard).join("")}</div>`;
  } catch (e) {
    list.innerHTML = emptyState({ title: "加载失败", desc: e.message });
    toast(e.message || "加载失败", "err");
  }
}

function renderDepts() {
  const box = $("#deptChips");
  if (!box) return;
  const items = [{ id: 0, name: "全部" }, ...state.depts];
  box.innerHTML = items
    .map(
      (d) =>
        `<button class="chip chip--dept ${state.deptId === d.id ? "is-active" : ""}" data-dept="${d.id}">${d.name}</button>`
    )
    .join("");
  box.onclick = (e) => {
    const btn = e.target.closest("[data-dept]");
    if (!btn) return;
    state.deptId = Number(btn.dataset.dept);
    load();
  };
}
