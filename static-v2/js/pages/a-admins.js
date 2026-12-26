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
const state = { keyword: "", status: "", page: 1, size: 10, rows: [], counts: { total: 0, active: 0, disabled: 0 } };

if (user) {
  await initPcShell({ role: "ADMIN", module: "admins", active: "admins", user });
  renderShell();
  load();
}

function renderShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>管理员管理</h1>
        <p>维护诊所管理者账号；所有管理员权限完全相同，可新增、编辑、停用、重置密码与删除</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--primary btn--sm" href="/admin/admin-edit.html">${icon("plus")} 新增管理员</a>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field">
        <label>关键字</label>
        <input class="pc-input pc-input--wide" id="fKw" placeholder="姓名 / 登录名 / 手机号" />
      </div>
      <div class="pc-field">
        <label>状态</label>
        <select class="pc-select" id="fStatus">
          <option value="">全部状态</option>
          <option value="1">启用</option>
          <option value="0">已停用</option>
        </select>
      </div>
      <div class="pc-filters__actions">
        <button class="btn btn--primary btn--sm" id="btnSearch">${icon("search")} 搜索</button>
        <button class="btn btn--ghost btn--sm" id="btnReset">重置</button>
      </div>
    </div>

    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("shield")} 管理员列表</div>
        <span class="t-xs" style="color:var(--text-4)" id="countHint"></span>
      </div>
      <div id="tableBox"></div>
      <div id="pagerBox"></div>
    </section>`;

  const search = () => {
    state.keyword = document.getElementById("fKw").value.trim();
    state.status = document.getElementById("fStatus").value;
    state.page = 1;
    load();
  };
  document.getElementById("btnSearch").addEventListener("click", search);
  document.getElementById("fKw").addEventListener("keydown", (e) => e.key === "Enter" && search());
  document.getElementById("fKw").addEventListener("input", debounce(search, 400));
  document.getElementById("fStatus").addEventListener("change", search);
  document.getElementById("btnReset").addEventListener("click", () => {
    document.getElementById("fKw").value = "";
    document.getElementById("fStatus").value = "";
    state.keyword = "";
    state.status = "";
    state.page = 1;
    load();
  });
  document.getElementById("tableBox").addEventListener("click", onAction);
}

async function load() {
  const box = document.getElementById("tableBox");
  try {
    const data = await API.listAdmins({
      keyword: state.keyword,
      status: state.status,
      page: state.page,
      size: state.size,
    });
    state.rows = data.list;
    state.counts = data.counts;
    document.getElementById("countHint").textContent = `共 ${data.counts.total} 个 · 启用 ${data.counts.active} · 停用 ${data.counts.disabled}`;

    box.innerHTML = pcTable({
      columns: [
        {
          label: "管理员",
          render: (r) => `<span style="display:inline-flex;align-items:center;gap:10px">
            <span class="avatar" style="width:32px;height:32px;font-size:12px">${escapeHTML((r.realName || "?").slice(0, 1))}</span>
            <span>
              <span class="strong">${escapeHTML(r.realName)}</span>
              ${r.isSelf ? `<span class="tag tag--brand" style="margin-left:6px;transform:scale(.86)">当前账号</span>` : ""}
              ${r.isOwner ? `<span class="tag tag--pending" style="margin-left:6px;transform:scale(.86)">超级管理员</span>` : ""}
              ${r.remark ? `<span class="t-sub">${escapeHTML(r.remark)}</span>` : ""}
            </span>
          </span>`,
        },
        { label: "登录名", render: (r) => `<span class="t-num">${escapeHTML(r.username)}</span>` },
        { label: "手机号", render: (r) => `<span class="t-num">${escapeHTML(r.phone)}</span>` },
        {
          label: "状态",
          render: (r) =>
            r.status === 1 ? `<span class="tag tag--done">启用</span>` : `<span class="tag tag--cancel">已停用</span>`,
        },
        { label: "最后登录", render: (r) => (r.lastLoginAt ? `<span class="t-num" style="font-size:12px">${dt(r.lastLoginAt)}</span>` : `<span style="color:var(--text-4)">从未登录</span>`) },
        { label: "创建时间", render: (r) => `<span class="t-num" style="font-size:12px">${(r.createdAt || "").slice(0, 10)}</span>` },
        {
          label: "操作",
          cls: "ops",
          render: (r) => `<div class="ops__inner">${actions(r)}</div>`,
        },
      ],
      rows: data.list,
      empty: { title: "没有匹配的管理员", desc: "试试清空筛选，或新增一个管理员" },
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
    box.innerHTML = `<div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div>`;
    toast(e.message, "err");
  }
}

function actions(r) {
  const canStop = r.status === 1 && !r.isSelf && !r.isOwner && state.counts.active > 1;
  const canStart = r.status !== 1;
  const canDelete = !r.isSelf && !r.isOwner && !(r.status === 1 && state.counts.active <= 1);
  const stopHint = r.isSelf
    ? "不能停用当前登录账号"
    : r.isOwner
      ? "超级管理员不可停用"
      : state.counts.active <= 1
        ? "至少保留一个启用的管理员"
        : "";
  return `
    <a class="pc-link" href="/admin/admin-edit.html?id=${r.id}">编辑</a>
    ${r.isSelf ? "" : `<button class="pc-link" data-reset="${r.id}">重置密码</button>`}
    ${
      r.status === 1
        ? `<button class="pc-link ${canStop ? "pc-link--danger" : ""}" data-stop="${r.id}" ${canStop ? "" : `disabled title="${escapeHTML(stopHint)}"`}>停用</button>`
        : `<button class="pc-link" data-start="${r.id}" ${canStart ? "" : "disabled"}>启用</button>`
    }
    <button class="pc-link pc-link--danger" data-del="${r.id}" ${canDelete ? "" : `disabled title="${escapeHTML(r.isOwner ? "超级管理员不可删除" : r.isSelf ? "不能删除自己" : "至少保留一个启用的管理员")}"`}>删除</button>`;
}

async function onAction(e) {
  const reset = e.target.closest("[data-reset]");
  const stop = e.target.closest("[data-stop]");
  const start = e.target.closest("[data-start]");
  const del = e.target.closest("[data-del]");
  const id = Number((reset || stop || start || del)?.dataset?.[reset ? "reset" : stop ? "stop" : start ? "start" : "del"]);
  if (!id) return;
  const row = state.rows.find((r) => r.id === id);

  if (reset) {
    const ok = await pcConfirm({
      title: "重置该管理员的密码？",
      desc: `将「${escapeHTML(row.realName)}」的密码重置为随机临时密码，并清除锁定状态；请重置后安全告知对方。`,
      okText: "确认重置",
    });
    if (!ok) return;
    try {
      const res = await API.resetAdminPassword(id);
      pcModal({
        title: "密码已重置",
        sub: "临时密码仅展示一次，请立即告知对方并提醒修改",
        body: `<div class="pc-tip">${icon("shield")}<span>临时密码：<b class="t-num">${res.password}</b></span></div>`,
        footer: `<button class="btn btn--primary btn--sm" data-act="ok">我已记录</button>`,
        width: 400,
      }).el.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-act='ok']")) document.querySelector(".pc-mask")?.remove();
      });
      toast("密码已重置");
    } catch (err) {
      toast(err.message, "err");
    }
    return;
  }

  if (stop || start) {
    const next = stop ? 0 : 1;
    const ok = await pcConfirm({
      title: next ? "启用该管理员？" : "停用该管理员？",
      desc: next
        ? "启用后该账号可正常登录，权限与其他管理员完全一致。"
        : "停用后该账号将无法登录；如正在登录，会在下一次操作时失效。",
      okText: next ? "启用" : "停用",
      danger: !next,
    });
    if (!ok) return;
    try {
      await API.setAdminStatus(id, next);
      toast(next ? "已启用" : "已停用");
      load();
    } catch (err) {
      toast(err.message, "err");
    }
    return;
  }

  if (del) {
    const ok = await pcConfirm({
      title: `删除管理员「${escapeHTML(row.realName)}」？`,
      desc: "删除后该账号立即失效且不可恢复；操作会写入日志。",
      okText: "确认删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await API.deleteAdmin(id);
      toast("管理员已删除");
      load();
    } catch (err) {
      toast(err.message, "err");
    }
  }
}
