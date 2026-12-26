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
  maskPhone,
  ageOf,
  dt,
} from "../core/pc.js";

const user = await boot({ role: "ADMIN" });
const state = { keyword: "", status: "", page: 1, size: 10, rows: [], counts: {} };

if (user) {
  await initPcShell({ role: "ADMIN", module: "customers", active: "customers", user });
  renderShell();
  load();
}

function renderShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>客户管理</h1>
        <p>全量会员账户：查询、代录、编辑、启停用与重置密码</p>
      </div>
      <div class="pc-page-head__actions">
        <button class="btn btn--ghost btn--sm" id="btnExport">${icon("download")} 导出</button>
        <button class="btn btn--primary btn--sm" id="btnCreate">${icon("plus")} 新增客户</button>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field" style="min-width:220px">
        <label>关键字</label>
        <input class="pc-input pc-input--wide" id="fKw" placeholder="客户ID（精确）/ 姓名 / 手机号后四位" />
      </div>
      <div class="pc-field">
        <label>状态</label>
        <select class="pc-select" id="fStatus">
          <option value="">全部状态</option>
          <option value="1">正常</option>
          <option value="0">已禁用</option>
        </select>
      </div>
      <div class="pc-filters__actions">
        <button class="btn btn--primary btn--sm" id="btnSearch">${icon("search")} 搜索</button>
        <button class="btn btn--ghost btn--sm" id="btnReset">重置</button>
      </div>
    </div>

    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("user")} 客户列表</div>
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
  document.getElementById("fStatus").addEventListener("change", search);
  document.getElementById("fKw").addEventListener("keydown", (e) => e.key === "Enter" && search());
  document.getElementById("fKw").addEventListener("input", debounce(search, 420));
  document.getElementById("btnReset").addEventListener("click", () => {
    document.getElementById("fKw").value = "";
    document.getElementById("fStatus").value = "";
    Object.assign(state, { keyword: "", status: "", page: 1 });
    load();
  });
  document.getElementById("btnCreate").addEventListener("click", () => openCustomerForm(null));
  document.getElementById("btnExport").addEventListener("click", exportCsv);
  document.getElementById("tableBox").addEventListener("click", onAction);
}

async function load() {
  try {
    const data = await API.listCustomers({
      keyword: state.keyword,
      status: state.status,
      page: state.page,
      size: state.size,
    });
    state.rows = data.list;
    state.counts = data.counts;
    document.getElementById("countHint").textContent = `共 ${data.counts.total} 位 · 正常 ${data.counts.active} · 禁用 ${data.counts.disabled}`;

    document.getElementById("tableBox").innerHTML = pcTable({
      columns: [
        { label: "客户ID", render: (r) => `<span class="num" style="color:var(--text-4)">${String(r.id).padStart(6, "0")}</span>` },
        { label: "姓名", render: (r) => `<span class="strong">${escapeHTML(r.name)}</span>` },
        { label: "性别 / 年龄", render: (r) => `${r.gender === 1 ? "男" : r.gender === 2 ? "女" : "—"} · ${ageOf(r.birthday) || "—"}` },
        { label: "手机号", render: (r) => `<span class="num">${maskPhone(r.phone)}</span>` },
        { label: "最近就诊", render: (r) => (r.lastVisit ? `<span class="num">${r.lastVisit}</span>` : `<span style="color:var(--text-4)">—</span>`) },
        { label: "就诊次数", render: (r) => `<span class="num strong">${r.visits}</span>` },
        {
          label: "状态",
          render: (r) => (r.status === 1 ? `<span class="tag tag--done">正常</span>` : `<span class="tag tag--cancel">已禁用</span>`),
        },
        {
          label: "操作",
          cls: "ops",
          render: (r) => `<div class="ops__inner">
            <a class="pc-link" href="/admin/customer.html?id=${r.id}">详情</a>
            <button class="pc-link" data-edit="${r.id}">编辑</button>
            <button class="pc-link" data-reset="${r.id}">重置密码</button>
            <button class="pc-link ${r.status === 1 ? "pc-link--danger" : ""}" data-toggle="${r.id}" data-cur="${r.status}">
              ${r.status === 1 ? "禁用" : "启用"}
            </button>
          </div>`,
        },
      ],
      rows: data.list,
      empty: { title: "没有匹配的客户", desc: "试试清空条件，或点右上角「新增客户」代录" },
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

async function onAction(e) {
  const edit = e.target.closest("[data-edit]");
  const reset = e.target.closest("[data-reset]");
  const toggle = e.target.closest("[data-toggle]");

  if (edit) {
    const row = state.rows.find((r) => r.id === Number(edit.dataset.edit));
    openCustomerForm(row);
    return;
  }
  if (reset) {
    const row = state.rows.find((r) => r.id === Number(reset.dataset.reset));
    const ok = await pcConfirm({
      title: "重置该客户密码？",
      desc: `将为「${escapeHTML(row.name)}」生成一次性密码，请当面或电话告知；管理员不保存明文。`,
      okText: "重置",
    });
    if (!ok) return;
    try {
      const res = await API.resetCustomerPassword(row.id);
      pcModal({
        title: "密码已重置",
        sub: "一次性密码仅展示一次，请提醒客户登录后修改",
        body: `<div class="pc-tip">${icon("shield")}<span>新密码：<b class="t-num">${res.password}</b></span></div>`,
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
  if (toggle) {
    const row = state.rows.find((r) => r.id === Number(toggle.dataset.toggle));
    const enable = row.status !== 1;
    if (enable) {
      const ok = await pcConfirm({
        title: "启用该客户？",
        desc: "启用后该手机号可正常登录会员端。",
        okText: "启用",
      });
      if (!ok) return;
      try {
        await API.setCustomerStatus(row.id, 1, "");
        toast("已启用");
        load();
      } catch (err) {
        toast(err.message, "err");
      }
      return;
    }
    openDisable(row);
  }
}

function openDisable(row) {
  const { el } = pcModal({
    title: `禁用「${escapeHTML(row.name)}」？`,
    sub: "禁用后该客户无法登录会员端，已有预约与病例保留",
    body: `
      <div class="pc-field">
        <label>禁用原因 <span style="color:#d92d20">*</span></label>
        <textarea class="pc-input" id="disReason" rows="2" maxlength="100" placeholder="如：账户异常、客户申请注销"></textarea>
      </div>
      <div class="pc-form__err" id="disErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--danger btn--sm" data-act="ok">确认禁用</button>`,
    width: 420,
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act !== "ok") return;
    const reason = el.querySelector("#disReason").value.trim();
    if (!reason) return (el.querySelector("#disErr").textContent = "请填写禁用原因");
    try {
      await API.setCustomerStatus(row.id, 0, reason);
      el.closest(".pc-mask").remove();
      toast("已禁用");
      load();
    } catch (err) {
      el.querySelector("#disErr").textContent = err.message;
    }
  });
}

function openCustomerForm(row) {
  const isEdit = !!row;
  const { el } = pcModal({
    title: isEdit ? "编辑客户" : "新增客户（代录）",
    sub: isEdit ? "修改手机号会同步会员登录名" : "适合到店不便自助注册的老人 / 儿童",
    body: `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="pc-field"><label>姓名 <span style="color:#d92d20">*</span></label><input class="pc-input" id="cName" maxlength="16" value="${escapeHTML(row?.name || "")}" /></div>
        <div class="pc-field"><label>手机号 <span style="color:#d92d20">*</span></label><input class="pc-input" id="cPhone" maxlength="11" value="${escapeHTML(row?.phone || "")}" placeholder="会员登录名" /></div>
        <div class="pc-field"><label>性别</label>
          <select class="pc-select" id="cGender">
            <option value="0" ${!row?.gender ? "selected" : ""}>未填写</option>
            <option value="1" ${row?.gender === 1 ? "selected" : ""}>男</option>
            <option value="2" ${row?.gender === 2 ? "selected" : ""}>女</option>
          </select>
        </div>
        <div class="pc-field"><label>出生日期</label><input class="pc-input" type="date" id="cBirthday" max="${new Date().toISOString().slice(0, 10)}" value="${escapeHTML(row?.birthday || "")}" /></div>
      </div>
      <div class="pc-field"><label>过敏史</label><input class="pc-input" id="cAllergy" maxlength="200" value="${escapeHTML(row?.allergy || "")}" placeholder="如：青霉素过敏；医生端会高亮提示" /></div>
      <div class="pc-field"><label>既往史</label><textarea class="pc-input" id="cHistory" rows="2" maxlength="500">${escapeHTML(row?.history || "")}</textarea></div>
      ${isEdit ? "" : `<div class="pc-tip">${icon("info")}<span>初始密码为 <b>Patient@123</b>，创建后请提醒客户首次登录修改。</span></div>`}
      <div class="pc-form__err" id="cErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--primary btn--sm" data-act="ok">${isEdit ? "保存修改" : "创建客户"}</button>`,
    width: 520,
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act !== "ok") return;
    const err = el.querySelector("#cErr");
    err.textContent = "";
    const payload = {
      realName: el.querySelector("#cName").value.trim(),
      phone: el.querySelector("#cPhone").value.trim(),
      gender: Number(el.querySelector("#cGender").value),
      birthday: el.querySelector("#cBirthday").value,
      allergy: el.querySelector("#cAllergy").value.trim(),
      history: el.querySelector("#cHistory").value.trim(),
    };
    if (!payload.realName) return (err.textContent = "请输入姓名");
    if (!/^1\d{10}$/.test(payload.phone)) return (err.textContent = "请输入 11 位手机号");
    try {
      if (isEdit) {
        await API.updateCustomer(row.id, payload);
        toast("已保存");
      } else {
        const res = await API.createCustomer(payload);
        toast("客户已创建");
        pcModal({
          title: "客户已创建",
          sub: "请把初始密码告知客户",
          body: `<div class="pc-tip">${icon("shield")}<span>登录手机号：<b class="t-num">${escapeHTML(payload.phone)}</b><br>初始密码：<b class="t-num">${res.initialPassword}</b></span></div>`,
          footer: `<button class="btn btn--primary btn--sm" data-act="ok">我已记录</button>`,
          width: 400,
        }).el.addEventListener("click", (ev) => {
          if (ev.target.closest("[data-act='ok']")) document.querySelector(".pc-mask")?.remove();
        });
      }
      el.closest(".pc-mask").remove();
      load();
    } catch (err2) {
      err.textContent = err2.message;
    }
  });
}

async function exportCsv() {
  try {
    const data = await API.listCustomers({ keyword: state.keyword, status: state.status, page: 1, size: 100000 });
    const head = ["客户ID", "姓名", "性别", "年龄", "手机号", "注册时间", "最近就诊", "就诊次数", "状态"];
    const lines = [head.join(",")];
    data.list.forEach((c) => {
      lines.push(
        [
          c.id,
          c.name,
          c.gender === 1 ? "男" : c.gender === 2 ? "女" : "",
          ageOf(c.birthday),
          maskPhone(c.phone),
          (c.createdAt || "").slice(0, 10),
          c.lastVisit,
          c.visits,
          c.status === 1 ? "正常" : "已禁用",
        ]
          .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
          .join(",")
      );
    });
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `客户列表-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast(`已导出 ${data.total} 条`);
  } catch (e) {
    toast(e.message, "err");
  }
}