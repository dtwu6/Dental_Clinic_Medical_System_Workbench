import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import {
  initPcShell,
  pcTable,
  pcPager,
  pcModal,
  pcConfirm,
  icon,
  escapeHTML,
  toast,
  debounce,
  dt,
} from "../core/pc.js";

const user = await boot({ role: "ADMIN" });
const state = { keyword: "", status: "", page: 1, size: 10, rows: [], counts: {} };

if (user) {
  await initPcShell({ role: "ADMIN", module: "notices", active: "notices", user });
  renderShell();
  load();
}

function renderShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>公告管理</h1>
        <p>撰写、发布、置顶与下架公告；置顶在同一目标下最多一条</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--primary btn--sm" href="/admin/notice-edit.html">${icon("plus")} 新建公告</a>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field">
        <label>关键字</label>
        <input class="pc-input pc-input--wide" id="fKw" placeholder="标题 / 摘要" />
      </div>
      <div class="pc-field">
        <label>状态</label>
        <select class="pc-select" id="fStatus">
          <option value="">全部状态</option>
          <option value="DRAFT">草稿</option>
          <option value="PUBLISHED">已发布</option>
          <option value="OFFLINE">已下架</option>
        </select>
      </div>
      <div class="pc-field">
        <label>目标</label>
        <select class="pc-select" id="fTarget">
          <option value="">全部</option>
          <option value="ALL">全部</option>
          <option value="PATIENT">会员</option>
          <option value="DOCTOR">医护</option>
        </select>
      </div>
      <div class="pc-filters__actions">
        <button class="btn btn--primary btn--sm" id="btnSearch">${icon("search")} 搜索</button>
        <button class="btn btn--ghost btn--sm" id="btnReset">重置</button>
      </div>
    </div>

    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("bell")} 公告列表</div>
        <span class="t-xs" style="color:var(--text-4)" id="countHint"></span>
      </div>
      <div id="tableBox"></div>
      <div id="pagerBox"></div>
    </section>`;

  const search = () => {
    state.keyword = document.getElementById("fKw").value.trim();
    state.status = document.getElementById("fStatus").value;
    state.target = document.getElementById("fTarget").value;
    state.page = 1;
    load();
  };
  state.target = "";
  document.getElementById("btnSearch").addEventListener("click", search);
  document.getElementById("fStatus").addEventListener("change", search);
  document.getElementById("fTarget").addEventListener("change", search);
  document.getElementById("fKw").addEventListener("keydown", (e) => e.key === "Enter" && search());
  document.getElementById("fKw").addEventListener("input", debounce(search, 420));
  document.getElementById("btnReset").addEventListener("click", () => {
    document.getElementById("fKw").value = "";
    document.getElementById("fStatus").value = "";
    document.getElementById("fTarget").value = "";
    Object.assign(state, { keyword: "", status: "", target: "", page: 1 });
    load();
  });
  document.getElementById("tableBox").addEventListener("click", onAction);
}

async function load() {
  try {
    const data = await API.listAdminNotices({
      keyword: state.keyword,
      status: state.status,
      target: state.target,
      page: state.page,
      size: state.size,
    });
    state.rows = data.list;
    state.counts = data.counts;
    document.getElementById("countHint").textContent = `共 ${data.counts.total} 条 · 已发布 ${data.counts.published} · 草稿 ${data.counts.draft} · 已下架 ${data.counts.offline}`;

    document.getElementById("tableBox").innerHTML = pcTable({
      columns: [
        {
          label: "标题",
          render: (r) =>
            `<span class="strong">${escapeHTML(r.title)}</span>
             ${r.top ? `<span class="tag tag--pending" style="margin-left:6px">置顶</span>` : ""}
             <span class="t-sub">${escapeHTML((r.summary || "").slice(0, 40))}</span>`,
        },
        { label: "目标", render: (r) => targetText(r.targetList) },
        { label: "状态", render: (r) => statusTag(r.status) },
        {
          label: "发布时间",
          render: (r) =>
            r.publishAt
              ? `<span class="num">${escapeHTML(r.publishAt.slice(0, 10))}</span><span class="t-sub">${escapeHTML(r.publishAt.slice(11, 16))}</span>`
              : `<span style="color:var(--text-4)">—</span>`,
        },
        { label: "阅读", render: (r) => `<span class="num">${r.views || 0}</span>` },
        {
          label: "操作",
          cls: "ops",
          render: (r) => `<div class="ops__inner">${actions(r)}</div>`,
        },
      ],
      rows: data.list,
      empty: { title: "还没有公告", desc: "点右上角「新建公告」开始撰写" },
    });

    const pagerBox = document.getElementById("pagerBox");
    pagerBox.innerHTML = "";
    if (data.total > state.size) {
      pagerBox.appendChild(
        pcPager({
          page: state.page,
          size: state.size,
          total: data.total,
          onChange: (p) => {
            state.page = p;
            load();
          },
        })
      );
    }
  } catch (e) {
    document.getElementById("tableBox").innerHTML = `<div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div>`;
  }
}

function targetText(list) {
  const map = { ALL: "全部", PATIENT: "会员", DOCTOR: "医护" };
  return (list || ["ALL"]).map((t) => `<span class="tag tag--brand" style="margin-right:4px">${map[t] || t}</span>`).join("");
}

function statusTag(s) {
  if (s === "PUBLISHED") return `<span class="tag tag--done">已发布</span>`;
  if (s === "DRAFT") return `<span class="tag tag--slash">草稿</span>`;
  return `<span class="tag tag--cancel">已下架</span>`;
}

function actions(r) {
  const out = [`<a class="pc-link" href="/admin/notice-edit.html?id=${r.id}">编辑</a>`];
  if (r.status === "PUBLISHED") {
    out.push(`<button class="pc-link" data-preview="${r.id}">预览</button>`);
    out.push(`<button class="pc-link ${r.top ? "" : ""}" data-top="${r.id}" data-cur="${r.top}">${r.top ? "取消置顶" : "置顶"}</button>`);
    out.push(`<button class="pc-link pc-link--danger" data-offline="${r.id}">下架</button>`);
  } else {
    out.push(`<button class="pc-link" data-preview="${r.id}">预览</button>`);
    out.push(`<button class="pc-link" data-publish="${r.id}">发布</button>`);
    out.push(`<button class="pc-link pc-link--danger" data-del="${r.id}">删除</button>`);
  }
  return out.join("");
}

async function onAction(e) {
  const hit = (k) => e.target.closest(`[data-${k}]`);
  const publish = hit("publish");
  const offline = hit("offline");
  const del = hit("del");
  const top = hit("top");
  const preview = hit("preview");

  if (preview) return openPreview(Number(preview.dataset.preview));
  if (top) {
    const id = Number(top.dataset.top);
    const cur = top.dataset.cur === "1";
    try {
      await API.setNoticeTop(id, cur ? 0 : 1);
      toast(cur ? "已取消置顶" : "已置顶");
      load();
    } catch (err) {
      toast(err.message, "err");
    }
    return;
  }
  if (publish) {
    try {
      await API.publishNotice(Number(publish.dataset.publish));
      toast("已发布，目标端立即可见");
      load();
    } catch (err) {
      toast(err.message, "err");
    }
    return;
  }
  if (offline) {
    const ok = await pcConfirm({
      title: "下架该公告？",
      desc: "下架后会员/医护端不可见，可随时重新发布。",
      okText: "下架",
      danger: true,
    });
    if (!ok) return;
    try {
      await API.offlineNotice(Number(offline.dataset.offline));
      toast("已下架");
      load();
    } catch (err) {
      toast(err.message, "err");
    }
    return;
  }
  if (del) {
    const ok = await pcConfirm({
      title: "删除该公告？",
      desc: "删除后不可恢复；已发布公告需先下架。",
      okText: "删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await API.deleteNotice(Number(del.dataset.del));
      toast("已删除");
      load();
    } catch (err) {
      toast(err.message, "err");
    }
  }
}

async function openPreview(id) {
  try {
    const n = await API.getAdminNotice(id);
    const mask = document.createElement("div");
    mask.className = "pc-mask";
    mask.innerHTML = `
      <div class="pc-modal" style="max-width:420px;background:transparent;box-shadow:none">
        <div class="notice-preview">
          <div class="notice-preview__head">
            <span class="notice-preview__back">${icon("chevronLeft")}</span>
            <span>公告详情</span>
          </div>
          <div class="notice-preview__body">
            <div class="notice-preview__title">${escapeHTML(n.title)}</div>
            <div class="notice-preview__meta">${escapeHTML((n.publishAt || "").slice(0, 10))} · ${n.views || 0} 次阅读 ${n.top ? '<span class="tag tag--pending tag--plain">置顶</span>' : ""}</div>
            <div class="notice-preview__content">${n.content}</div>
          </div>
        </div>
        <div style="text-align:center;margin-top:12px">
          <button class="btn btn--ghost btn--sm" data-close>关闭预览</button>
        </div>
      </div>`;
    document.body.appendChild(mask);
    requestAnimationFrame(() => mask.classList.add("is-open"));
    const close = () => {
      mask.classList.remove("is-open");
      setTimeout(() => mask.remove(), 180);
    };
    mask.addEventListener("click", (e) => {
      if (e.target === mask || e.target.closest("[data-close]")) close();
    });
  } catch (e) {
    toast(e.message, "err");
  }
}