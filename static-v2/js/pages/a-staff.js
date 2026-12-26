import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import {
  initPcShell,
  pcTable,
  pcPager,
  pcConfirm,
  pcModal,
  maskPhone,
  ageOf,
  icon,
  escapeHTML,
  toast,
  debounce,
} from "../core/pc.js";

const user = await boot({ role: "ADMIN" });
const state = { keyword: "", deptId: 0, status: "", page: 1, size: 10, depts: [], rows: [] };

if (user) {
  await initPcShell({ role: "ADMIN", module: "staff", active: "staff", user });
  renderShell();
  load();
}

function renderShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>医护管理</h1>
        <p>维护医护档案与账号：新增、编辑、停用、重置密码；停用后会员端不再展示</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--primary btn--sm" href="/admin/staff-edit.html">${icon("plus")} 新增医护</a>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field">
        <label>关键字</label>
        <input class="pc-input pc-input--wide" id="fKw" placeholder="姓名 / 手机号 / 登录名" />
      </div>
      <div class="pc-field">
        <label>科室</label>
        <select class="pc-select" id="fDept"><option value="0">全部科室</option></select>
      </div>
      <div class="pc-field">
        <label>状态</label>
        <select class="pc-select" id="fStatus">
          <option value="">全部状态</option>
          <option value="1">在岗</option>
          <option value="0">已停用</option>
        </select>
      </div>
      <div class="pc-filters__actions">
        <button class="btn btn--primary btn--sm" id="searchBtn">${icon("search")} 搜索</button>
        <button class="btn btn--ghost btn--sm" id="resetBtn">重置</button>
      </div>
    </div>

    <div class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">医护列表</div>
        <span class="t-xs" style="color:var(--text-4)" id="countHint"></span>
      </div>
      <div id="tableBox"></div>
      <div id="pagerBox"></div>
    </div>`;

  const search = () => {
    state.keyword = document.getElementById("fKw").value.trim();
    state.deptId = Number(document.getElementById("fDept").value);
    state.status = document.getElementById("fStatus").value;
    state.page = 1;
    load();
  };
  document.getElementById("searchBtn").addEventListener("click", search);
  document.getElementById("fKw").addEventListener("keydown", (e) => e.key === "Enter" && search());
  document.getElementById("fKw").addEventListener("input", debounce(search, 400));
  document.getElementById("fDept").addEventListener("change", search);
  document.getElementById("fStatus").addEventListener("change", search);
  document.getElementById("resetBtn").addEventListener("click", () => {
    document.getElementById("fKw").value = "";
    document.getElementById("fDept").value = "0";
    document.getElementById("fStatus").value = "";
    Object.assign(state, { keyword: "", deptId: 0, status: "", page: 1 });
    load();
  });
  document.getElementById("tableBox").addEventListener("click", onAction);
}

async function load() {
  const box = document.getElementById("tableBox");
  try {
    const data = await API.listStaff({
      keyword: state.keyword,
      deptId: state.deptId,
      status: state.status,
      page: state.page,
      size: state.size,
    });
    state.rows = data.list;
    if (!state.depts.length) {
      state.depts = data.depts || [];
      const sel = document.getElementById("fDept");
      sel.innerHTML =
        `<option value="0">全部科室</option>` +
        state.depts.map((d) => `<option value="${d.id}">${d.name}</option>`).join("");
    }
    document.getElementById("countHint").textContent = `共 ${data.counts.total} 位 · 在岗 ${data.counts.active} · 停用 ${data.counts.inactive}`;

    box.innerHTML = pcTable({
      columns: [
        { label: "ID", render: (r) => `<span class="num" style="color:var(--text-4)">${String(r.id).padStart(4, "0")}</span>` },
        { label: "姓名", render: (r) => `<span class="strong">${escapeHTML(r.name)}</span>` },
        { label: "性别 / 年龄", render: (r) => `${r.gender === 1 ? "男" : r.gender === 2 ? "女" : "—"} · ${ageOf(r.birthday) || "—"}` },
        { label: "科室", render: (r) => escapeHTML(r.deptName) },
        { label: "职称", render: (r) => `<span class="tag tag--brand">${escapeHTML(r.title)}</span>` },
        { label: "手机号", render: (r) => `<span class="num">${maskPhone(r.phone)}</span>` },
        {
          label: "状态",
          render: (r) =>
            r.status === 1 ? `<span class="tag tag--done">在岗</span>` : `<span class="tag tag--cancel">已停用</span>`,
        },
        {
          label: "操作",
          cls: "ops",
          render: (r) => `<div class="ops__inner">
            <a class="pc-link" href="/admin/staff-edit.html?id=${r.id}">编辑</a>
            <button class="pc-link" data-act="reset" data-id="${r.id}">重置密码</button>
            <button class="pc-link ${r.status === 1 ? "pc-link--danger" : ""}" data-act="toggle" data-id="${r.id}">
              ${r.status === 1 ? "停用" : "启用"}
            </button>
          </div>`,
        },
      ],
      rows: data.list,
      empty: { title: "没有匹配的医护", desc: "试试清空筛选条件，或新增一位医护" },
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

async function onAction(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const id = Number(btn.dataset.id);
  const row = state.rows.find((r) => r.id === id);
  if (btn.dataset.act === "reset") {
    const ok = await pcConfirm({
      title: "重置密码？",
      desc: `将把「${escapeHTML(row.name)}」的密码重置为初始密码，并清除锁定状态。`,
      okText: "重置",
    });
    if (!ok) return;
    try {
      const res = await API.resetStaffPassword(id);
      pcModal({
        title: "密码已重置",
        sub: "请将新密码安全地告知该医护，仅展示一次",
        body: `<div class="pc-tip">${icon("shield")}<span>初始密码：<b class="num">${res.password}</b><br>登录后建议立即修改。</span></div>`,
        footer: `<button class="btn btn--primary btn--sm" data-act="ok">我已记录</button>`,
        width: 400,
      }).el.addEventListener("click", (ev) => {
        if (ev.target.closest("[data-act='ok']")) document.querySelector(".pc-mask")?.remove();
      });
    } catch (err) {
      toast(err.message, "err");
    }
    return;
  }
  if (btn.dataset.act === "toggle") {
    const next = row.status === 1 ? 0 : 1;
    const ok = await pcConfirm({
      title: next ? "启用该医护？" : "停用该医护？",
      desc: next
        ? "启用后账号可登录，会员端会重新展示该医生（需有可约号源）。"
        : "停用后该医护无法登录，会员端不再展示；已有预约与病例保留。",
      okText: next ? "启用" : "停用",
      danger: !next,
    });
    if (!ok) return;
    try {
      await API.setStaffStatus(id, next);
      toast(next ? "已启用" : "已停用");
      load();
    } catch (err) {
      toast(err.message, "err");
    }
  }
}
