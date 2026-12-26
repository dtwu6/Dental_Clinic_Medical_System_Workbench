import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, emptyState, icon, skeletonList, toast } from "../core/ui.js";
import { noticeItem } from "../core/views.js";

const user = await boot({ role: "PATIENT" });
const state = { page: 1, items: [], hasMore: false, loading: false };

if (user) {
  await initShell({ active: "notices" });
  renderShell();
  load(true);
}

function renderShell() {
  $("#app").innerHTML = `
    <div class="topbar">
      <a class="topbar__btn" href="/m/home.html" aria-label="返回首页">${icon("chevronLeft")}</a>
      <div class="topbar__title">系统公告</div>
    </div>
    <div class="page" style="padding-top:2px">
      <div id="list">${skeletonList(3)}</div>
      <div id="more" class="load-more"></div>
    </div>`;
}

async function load(reset = false) {
  if (state.loading) return;
  state.loading = true;
  try {
    const data = await API.listNotices({ page: state.page });
    state.hasMore = data.hasMore;
    state.items = reset ? data.list : [...state.items, ...data.list];
    if (!state.items.length) {
      $("#list").innerHTML = emptyState({ title: "暂无公告", desc: "诊所的通知会第一时间发布在这里" });
      $("#more").innerHTML = "";
      return;
    }
    $("#list").innerHTML = `<div class="col gap-3">${state.items.map(noticeItem).join("")}</div>`;
    $("#more").innerHTML = state.hasMore ? '<button class="btn btn--ghost btn--sm" id="loadMore">加载更多</button>' : "";
    $("#loadMore")?.addEventListener("click", () => {
      state.page += 1;
      load(false);
    });
  } catch (e) {
    toast(e.message || "加载失败", "err");
    $("#list").innerHTML = emptyState({ title: "加载失败", desc: e.message });
  } finally {
    state.loading = false;
  }
}
