import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import {
  initPcShell,
  pcTable,
  pcPager,
  pcModal,
  pcConfirm,
  statusTag,
  maskPhone,
  ageOf,
  icon,
  escapeHTML,
  toast,
  debounce,
} from "../core/pc.js";

const user = await boot({ role: "DOCTOR" });
const state = { date: "week", status: "ALL", keyword: "", page: 1, size: 10, counts: {}, rows: [] };

if (user) {
  await initPcShell({ role: "DOCTOR", active: "appointments", user });
  renderShell();
  load();
}

function renderShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>预约管理</h1>
        <p>处理本人号源下的预约：确认、拒绝、接诊、完成与取消</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/doctor/workbench.html">返回工作台</a>
        <button class="btn btn--ghost btn--sm" id="batchBtn" disabled>批量确认</button>
        <button class="btn btn--ghost btn--sm" id="leaveBtn">${icon("calendar")} 停诊申请</button>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field">
        <label>日期</label>
        <select class="pc-select" id="fDate">
          <option value="today">今天</option>
          <option value="tomorrow">明天</option>
          <option value="week">近 7 天</option>
          <option value="">全部日期</option>
        </select>
      </div>
      <div class="pc-field">
        <label>状态</label>
        <select class="pc-select" id="fStatus">
          <option value="ALL">全部</option>
          <option value="PENDING">待确认</option>
          <option value="CONFIRMED">已确认</option>
          <option value="COMPLETED">已完成</option>
          <option value="CANCELLED">已取消 / 已拒绝</option>
        </select>
      </div>
      <div class="pc-field">
        <label>关键字</label>
        <input class="pc-input pc-input--wide" id="fKw" placeholder="患者姓名 / 手机号 / 预约号" />
      </div>
      <div class="pc-filters__actions">
        <button class="btn btn--primary btn--sm" id="searchBtn">${icon("search")} 搜索</button>
        <button class="btn btn--ghost btn--sm" id="resetBtn">重置</button>
      </div>
    </div>

    <div class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">预约列表</div>
        <span class="t-xs" style="color:var(--text-4)" id="countHint"></span>
      </div>
      <div id="tableBox"></div>
      <div id="pagerBox"></div>
    </div>`;

  document.getElementById("fDate").value = state.date;
  document.getElementById("fDate").addEventListener("change", (e) => {
    state.date = e.target.value;
    state.page = 1;
    load();
  });
  document.getElementById("fStatus").addEventListener("change", (e) => {
    state.status = e.target.value;
    state.page = 1;
    load();
  });
  const doSearch = () => {
    state.keyword = document.getElementById("fKw").value.trim();
    state.page = 1;
    load();
  };
  document.getElementById("searchBtn").addEventListener("click", doSearch);
  document.getElementById("fKw").addEventListener(
    "keydown",
    (e) => e.key === "Enter" && doSearch()
  );
  document.getElementById("fKw").addEventListener("input", debounce(doSearch, 400));
  document.getElementById("resetBtn").addEventListener("click", () => {
    state.date = "week";
    state.status = "ALL";
    state.keyword = "";
    state.page = 1;
    document.getElementById("fDate").value = "week";
    document.getElementById("fStatus").value = "ALL";
    document.getElementById("fKw").value = "";
    load();
  });

  document.getElementById("tableBox").addEventListener("click", onAction);
  document.getElementById("tableBox").addEventListener("change", onCheck);
  document.getElementById("batchBtn").addEventListener("click", batchConfirm);
  document.getElementById("leaveBtn").addEventListener("click", openLeaveRequest);
}

function onCheck(e) {
  if (e.target.id === "checkAll") {
    document.querySelectorAll(".row-check").forEach((c) => (c.checked = e.target.checked));
  }
  syncBatch();
}

function syncBatch() {
  const n = document.querySelectorAll(".row-check:checked").length;
  const btn = document.getElementById("batchBtn");
  if (!btn) return;
  btn.disabled = n === 0;
  btn.textContent = n ? `批量确认（${n}）` : "批量确认";
}

async function batchConfirm() {
  const ids = [...document.querySelectorAll(".row-check:checked")].map((c) => Number(c.dataset.check));
  if (!ids.length) return;
  const ok = await pcConfirm({
    title: `确认选中的 ${ids.length} 条预约？`,
    desc: "确认后患者会收到通知，号源保持占用。",
    okText: "批量确认",
  });
  if (!ok) return;
  try {
    const res = await API.batchConfirmAppointments(ids);
    toast(`已确认 ${res.confirmed} 条${res.skipped ? `，跳过 ${res.skipped} 条` : ""}`);
    load();
  } catch (e) {
    toast(e.message, "err");
  }
}

async function openLeaveRequest() {
  let slots = [];
  try {
    slots = await API.listMySlots({ days: 14 });
  } catch (e) {
    return toast(e.message, "err");
  }
  if (!slots.length) return toast("近 14 天没有可停诊的号源", "warn");
  const byDate = new Map();
  slots.forEach((s) => {
    if (!byDate.has(s.date)) byDate.set(s.date, []);
    byDate.get(s.date).push(s);
  });
  const dates = [...byDate.keys()];
  const { el } = pcModal({
    title: "停诊申请",
    sub: "提交后由管理员审批，通过后自动停诊并通知患者",
    body: `
      <div class="pc-field"><label>停诊日期</label>
        <select class="pc-select" id="lvDate">
          ${dates.map((d) => `<option value="${d}">${d}</option>`).join("")}
        </select>
      </div>
      <div class="pc-field"><label>停诊时段 <span style="color:var(--text-4);font-weight:400">（可多选）</span></label>
        <div class="pc-chip-group" id="lvSlots"></div>
        <div class="pc-form__hint" id="lvHint">未选择时段</div>
      </div>
      <div class="pc-field"><label>原因 <span style="color:#d92d20">*</span></label>
        <textarea class="pc-input" id="lvReason" rows="2" maxlength="100" placeholder="如：参加学术会议"></textarea>
      </div>
      <div class="pc-form__err" id="lvErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--primary btn--sm" data-act="ok">提交申请</button>`,
    width: 480,
  });
  /* 按日期记住已选时段，切换日期不丢选择 */
  const picked = new Map();
  const pickedOf = (date) => {
    if (!picked.has(date)) picked.set(date, new Set());
    return picked.get(date);
  };
  const syncHint = () => {
    let total = 0;
    picked.forEach((set) => (total += set.size));
    const cur = pickedOf(el.querySelector("#lvDate").value).size;
    el.querySelector("#lvHint").textContent = total
      ? `已选 ${total} 个时段（当前日期 ${cur} 个）`
      : "未选择时段，点上方时间胶囊选择";
  };
  const drawSlots = () => {
    const date = el.querySelector("#lvDate").value;
    const chosen = pickedOf(date);
    el.querySelector("#lvSlots").innerHTML = (byDate.get(date) || [])
      .map(
        (s) =>
          `<button type="button" class="pc-chip ${chosen.has(s.start) ? "is-active" : ""}" data-slot="${s.start}" aria-pressed="${chosen.has(s.start)}">${s.start}</button>`
      )
      .join("");
    syncHint();
  };
  el.querySelector("#lvDate").addEventListener("change", drawSlots);
  el.querySelector("#lvSlots").addEventListener("click", (e) => {
    const b = e.target.closest("[data-slot]");
    if (!b) return;
    const date = el.querySelector("#lvDate").value;
    const set = pickedOf(date);
    if (set.has(b.dataset.slot)) set.delete(b.dataset.slot);
    else set.add(b.dataset.slot);
    b.classList.toggle("is-active", set.has(b.dataset.slot));
    b.setAttribute("aria-pressed", set.has(b.dataset.slot) ? "true" : "false");
    syncHint();
  });
  drawSlots();
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act !== "ok") return;
    const err = el.querySelector("#lvErr");
    err.textContent = "";
    /* 汇总所有日期的选择；接口按单日提交，多日则逐条提交 */
    const groups = [...picked.entries()].filter(([, set]) => set.size);
    if (!groups.length) return (err.textContent = "请至少选择一个停诊时段");
    const reason = el.querySelector("#lvReason").value.trim();
    if (!reason) return (err.textContent = "请填写停诊原因");
    try {
      for (const [date, set] of groups) {
        await API.submitLeaveRequest({ date, slots: [...set], reason });
      }
      el.closest(".pc-mask").remove();
      toast(groups.length > 1 ? `已提交 ${groups.length} 天的停诊申请，等待审批` : "已提交，等待管理员审批");
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
}

async function load() {
  const box = document.getElementById("tableBox");
  try {
    const data = await API.listDoctorAppointments({
      date: state.date,
      status: state.status,
      keyword: state.keyword,
      page: state.page,
      size: state.size,
    });
    state.counts = data.counts;
    state.rows = data.list;
    document.getElementById("countHint").textContent = `待确认 ${data.counts.PENDING} · 已确认 ${data.counts.CONFIRMED}`;

    box.innerHTML = pcTable({
      columns: [
        {
          label: '<input type="checkbox" id="checkAll" />',
          width: "36px",
          render: (r) =>
            r.status === "PENDING"
              ? `<input type="checkbox" class="row-check" data-check="${r.id}" />`
              : "",
        },
        { label: "预约号", render: (r) => `<span class="num" style="color:var(--text-4)">${r.no}</span>` },
        {
          label: "患者",
          render: (r) =>
            `<span class="strong">${escapeHTML(r.patientName)}</span>
             <span style="color:var(--text-4);font-size:12px;margin-left:6px">${r.patientGender === 1 ? "男" : r.patientGender === 2 ? "女" : ""} ${ageOf(r.patientBirthday)}</span>`,
        },
        { label: "手机号", render: (r) => `<span class="num">${maskPhone(r.patientPhone)}</span>` },
        {
          label: "就诊时间",
          render: (r) => `<span class="num strong">${r.date} ${r.start}</span>`,
        },
        { label: "目的", render: (r) => escapeHTML(r.purpose) },
        { label: "状态", render: (r) => statusTag(r.status) },
        {
          label: "操作",
          cls: "ops",
          render: (r) => `<div class="ops__inner">${actions(r)}</div>`,
        },
      ],
      rows: data.list,
      empty: { title: "没有符合条件的预约", desc: "换一个日期或状态试试" },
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
    toast(e.message || "加载失败", "err");
  }
}

function actions(r) {
  if (r.status === "PENDING") {
    return `
      <button class="pc-link" data-act="confirm" data-id="${r.id}">确认</button>
      <button class="pc-link" data-act="reschedule" data-id="${r.id}">改期</button>
      <button class="pc-link pc-link--danger" data-act="reject" data-id="${r.id}">拒绝</button>`;
  }
  if (r.status === "CONFIRMED") {
    return `
      <button class="pc-link" data-act="checkin" data-id="${r.id}">接诊</button>
      <button class="pc-link" data-act="reschedule" data-id="${r.id}">改期</button>
      <button class="pc-link" data-act="complete" data-id="${r.id}">完成</button>
      <button class="pc-link pc-link--danger" data-act="cancel" data-id="${r.id}">取消</button>`;
  }
  return `<button class="pc-link" data-act="view" data-id="${r.id}">查看</button>`;
}

async function onAction(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const id = Number(btn.dataset.id);
  const act = btn.dataset.act;
  const appt = state.rows.find((a) => a.id === id);
  if (act === "view") {
    openViewModal(appt);
    return;
  }
  if (act === "reschedule") {
    openReschedule(appt);
    return;
  }
  if (act === "checkin") {
    try {
      await API.checkinAppointment(id);
      toast("已接诊，正在打开病历");
      setTimeout(() => location.assign(`/doctor/case-edit.html?appointmentId=${id}&patientId=${appt.patientId}`), 300);
    } catch (err) {
      toast(err.message, "err");
    }
    return;
  }
  if (act === "complete") {
    const ok = await pcConfirm({
      title: "标记为已完成？",
      desc: "将把该预约置为「已完成」。如果尚未填写病例，稍后可在「病例管理」补写。",
      okText: "确认完成",
    });
    if (!ok) return;
  }
  if (act === "reject" || act === "cancel") {
    openReasonModal(act, id);
    return;
  }
  if (act === "confirm") {
    btn.disabled = true;
    try {
      await API.confirmAppointment(id);
      toast("已确认预约");
      load();
    } catch (err) {
      btn.disabled = false;
      toast(err.message, "err");
    }
    return;
  }
  // complete
  btn.disabled = true;
  try {
    await API.completeAppointment(id);
    toast("已标记完成");
    load();
  } catch (err) {
    btn.disabled = false;
    toast(err.message, "err");
  }
}

function openViewModal(a) {
  if (!a) return;
  pcModal({
    title: "预约详情",
    sub: `${a.no} · ${a.date} ${a.start}-${a.end}`,
    body: `
      <dl class="pc-kv">
        <dt>患者</dt><dd>${escapeHTML(a.patientName)}（${a.patientGender === 1 ? "男" : a.patientGender === 2 ? "女" : "未知"} · ${ageOf(a.patientBirthday)}）</dd>
        <dt>手机号</dt><dd class="num">${maskPhone(a.patientPhone)}</dd>
        <dt>就诊目的</dt><dd>${escapeHTML(a.purpose || "—")}</dd>
        <dt>症状描述</dt><dd>${escapeHTML(a.complaint || "未填写")}</dd>
        <dt>当前状态</dt><dd>${statusTag(a.status)}</dd>
        <dt>创建时间</dt><dd class="num">${(a.createdAt || "").replace("T", " ").slice(0, 16)}</dd>
        ${a.cancelReason ? `<dt>取消原因</dt><dd>${escapeHTML(a.cancelReason)}</dd>` : ""}
      </dl>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="close">关闭</button>`,
    width: 460,
  }).el.addEventListener("click", (e) => {
    if (e.target.closest("[data-act='close']")) document.querySelector(".pc-mask")?.remove();
  });
}

function openReasonModal(act, id) {
  const isReject = act === "reject";
  const { el, close } = pcModal({
    title: isReject ? "拒绝预约" : "取消预约",
    sub: isReject ? "患者会收到拒绝原因，号源将释放" : "取消后号源释放，患者端显示取消原因",
    body: `
      <div class="pc-field">
        <label>${isReject ? "拒绝原因（必填）" : "取消原因（必填）"}</label>
        <textarea class="pc-input" id="reason" rows="3" maxlength="100" placeholder="${
          isReject ? "如：医生外出学习，暂停接诊" : "如：临时停诊，已与患者沟通改期"
        }"></textarea>
      </div>
      <div class="pc-form__err" id="reasonErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">放弃</button>
             <button class="btn ${isReject ? "btn--danger" : "btn--danger"} btn--sm" data-act="ok">${isReject ? "确认拒绝" : "确认取消"}</button>`,
    width: 440,
  });
  el.addEventListener("click", async (e) => {
    const a = e.target.closest("[data-act]")?.dataset.act;
    if (a === "cancel") return close();
    if (a !== "ok") return;
    const reason = el.querySelector("#reason").value.trim();
    const err = el.querySelector("#reasonErr");
    if (!reason) return (err.textContent = "请填写原因");
    const btn = el.querySelector("[data-act='ok']");
    btn.disabled = true;
    btn.textContent = "提交中…";
    try {
      if (isReject) await API.rejectAppointment(id, reason);
      else await API.cancelDoctorAppointment(id, reason);
      close();
      toast(isReject ? "已拒绝预约" : "已取消预约");
      load();
    } catch (e2) {
      btn.disabled = false;
      btn.textContent = isReject ? "确认拒绝" : "确认取消";
      err.textContent = e2.message || "操作失败";
    }
  });
}


async function openReschedule(appt) {
  if (!appt) return;
  let slots = [];
  try {
    slots = await API.listMySlots({ days: 21 });
  } catch (e) {
    return toast(e.message, "err");
  }
  if (!slots.length) return toast("近 21 天没有可改期的号源", "warn");
  const { el } = pcModal({
    title: "预约改期",
    sub: `${escapeHTML(appt.patientName)} · 原 ${appt.date} ${appt.start}`,
    body: `
      <div class="pc-tip" style="margin-bottom:12px">${icon("info")}<span>原预约将置为「已取消（改期）」，新预约直接为「已确认」。</span></div>
      <div class="pc-field"><label>新时段</label>
        <select class="pc-select" id="rsSel" style="width:100%">
          ${slots
            .map(
              (s) => `<option value="${s.id}">${s.date} ${s.start}（余 ${s.remain}）</option>`
            )
            .join("")}
        </select>
      </div>
      <div class="pc-field"><label>改期原因（可选）</label>
        <input class="pc-input" id="rsReason" maxlength="100" placeholder="如：患者临时有事" />
      </div>
      <div class="pc-form__err" id="rsErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--primary btn--sm" data-act="ok">确认改期</button>`,
    width: 460,
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act !== "ok") return;
    const err = el.querySelector("#rsErr");
    err.textContent = "";
    try {
      await API.rescheduleAppointment(appt.id, {
        scheduleId: Number(el.querySelector("#rsSel").value),
        reason: el.querySelector("#rsReason").value.trim(),
      });
      el.closest(".pc-mask").remove();
      toast("已改期，新预约已确认");
      load();
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
}
