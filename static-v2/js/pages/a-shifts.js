import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import {
  initPcShell,
  pcModal,
  pcConfirm,
  icon,
  escapeHTML,
  toast,
  dt,
} from "../core/pc.js";

const user = await boot({ role: "ADMIN" });
const state = {
  doctors: [],
  doctorId: 0,
  startDate: "",
  days: 14,
  grid: null,
  leaves: [],
};

if (user) {
  await initPcShell({ role: "ADMIN", module: "staff", active: "shifts", user });
  await initPage();
}

async function initPage() {
  const params = new URLSearchParams(location.search);
  const preset = Number(params.get("doctorId")) || 0;
  try {
    state.doctors = await API.listDoctorOptions();
    state.doctorId = state.doctors.some((d) => d.id === preset) ? preset : state.doctors[0]?.id || 0;
    renderShell();
    await Promise.all([loadGrid(), loadLeaves()]);
  } catch (e) {
    document.getElementById("content").innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div></div>`;
  }
}

function renderShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>排班管理</h1>
        <p>维护医生号源：周模板批量生成、单格出诊/停诊、批量停诊与停诊审批</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/admin/staff.html">返回医护列表</a>
        <button class="btn btn--ghost btn--sm" id="btnSuspend">${icon("alert")} 批量停诊</button>
        <button class="btn btn--primary btn--sm" id="btnGenerate">${icon("plus")} 按周模板生成</button>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field" style="min-width:180px">
        <label>医生</label>
        <select class="pc-select" id="fDoctor">
          ${state.doctors.map((d) => `<option value="${d.id}" ${d.id === state.doctorId ? "selected" : ""}>${escapeHTML(d.name)} · ${escapeHTML(d.deptName)}</option>`).join("")}
        </select>
      </div>
      <div class="pc-field">
        <label>起始日期</label>
        <input class="pc-input" type="date" id="fDate" value="${state.startDate || today()}" />
      </div>
      <div class="pc-field">
        <label>显示天数</label>
        <select class="pc-select" id="fDays">
          ${[7, 14, 21, 28].map((d) => `<option value="${d}" ${d === state.days ? "selected" : ""}>${d} 天</option>`).join("")}
        </select>
      </div>
      <div class="pc-filters__actions">
        <button class="btn btn--primary btn--sm" id="btnQuery">${icon("search")} 查询</button>
      </div>
    </div>

    <div class="pc-stats" id="stats"></div>

    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("calendar")} 号源日历</div>
        <span class="t-xs" style="color:var(--text-4)">
          <span class="shift-legend"><i class="on"></i>出诊</span>
          <span class="shift-legend"><i class="off"></i>停诊</span>
          <span class="shift-legend"><i class="none"></i>未排</span>
          　点击格子切换出诊/停诊，点数字改容量
        </span>
      </div>
      <div id="gridBox"></div>
    </section>

    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("bell")} 停诊申请</div>
        <span class="t-xs" style="color:var(--text-4)">医生提交的停诊申请，审批通过后自动停诊并取消相关预约</span>
      </div>
      <div id="leaveBox"></div>
    </section>`;

  document.getElementById("fDoctor").addEventListener("change", (e) => {
    state.doctorId = Number(e.target.value);
    loadGrid();
  });
  document.getElementById("fDays").addEventListener("change", (e) => {
    state.days = Number(e.target.value);
    loadGrid();
  });
  document.getElementById("btnQuery").addEventListener("click", () => {
    state.startDate = document.getElementById("fDate").value || today();
    loadGrid();
  });
  document.getElementById("btnGenerate").addEventListener("click", openGenerate);
  document.getElementById("btnSuspend").addEventListener("click", openSuspend);
  document.getElementById("gridBox").addEventListener("click", onGridClick);
  document.getElementById("leaveBox").addEventListener("click", onLeaveClick);
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

async function loadGrid() {
  try {
    state.grid = await API.getScheduleGrid({
      doctorId: state.doctorId,
      startDate: state.startDate || document.getElementById("fDate")?.value || "",
      days: state.days,
    });
    renderStats();
    renderGrid();
  } catch (e) {
    document.getElementById("gridBox").innerHTML = `<div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div>`;
  }
}

function renderStats() {
  const s = state.grid.stats;
  const doc = state.grid.doctor;
  document.getElementById("stats").innerHTML = `
    <div class="pc-stat">
      <div class="pc-stat__label">${icon("user")} 当前医生</div>
      <div class="pc-stat__value" style="font-size:20px">${escapeHTML(doc.name)}</div>
      <div class="pc-stat__delta">${escapeHTML(doc.title)} · ${escapeHTML(doc.deptName)}</div>
    </div>
    <div class="pc-stat">
      <div class="pc-stat__label">${icon("calendar")} 已排时段</div>
      <div class="pc-stat__value">${s.total}<small>个</small></div>
      <div class="pc-stat__delta">出诊 ${s.on} · 停诊 ${s.off}</div>
    </div>
    <div class="pc-stat">
      <div class="pc-stat__label">${icon("user")} 已预约</div>
      <div class="pc-stat__value">${s.booked}<small>人</small></div>
      <div class="pc-stat__delta">总容量 ${s.capacity}</div>
    </div>
    <div class="pc-stat ${s.total === 0 ? "pc-stat--warn" : ""}">
      <div class="pc-stat__label">${icon("info")} 号源覆盖</div>
      <div class="pc-stat__value">${s.total === 0 ? "未排班" : Math.round((s.on / s.total) * 100) + "%"}</div>
      <div class="pc-stat__delta">${state.grid.from} 起 ${state.grid.days} 天</div>
    </div>`;
}

function renderGrid() {
  const g = state.grid;
  const box = document.getElementById("gridBox");
  box.innerHTML = `
    <div class="pc-table-wrap">
      <table class="shift-table">
        <thead>
          <tr>
            <th class="shift-table__time">时段</th>
            ${g.dates
              .map(
                (d) => `<th class="${d.today ? "is-today" : ""} ${[0, 6].includes(d.weekday) ? "is-weekend" : ""}">
                  <div class="shift-th__w">${d.label}</div>
                  <div class="shift-th__d">${d.short}</div>
                </th>`
              )
              .join("")}
          </tr>
        </thead>
        <tbody>
          ${g.rows
            .map(
              (r) => `<tr>
                <td class="shift-table__time"><span class="num">${r.start}</span><span class="t-sub">${r.end}</span></td>
                ${r.cells
                  .map((c) => {
                    if (!c.exists) {
                      return `<td><button class="shift-cell is-none" data-date="${c.date}" data-start="${c.start}" data-exists="0" title="点击生成该时段">—</button></td>`;
                    }
                    const cls = c.suspended ? "is-off" : c.booked >= c.capacity ? "is-full" : "is-on";
                    const label = c.suspended ? "停诊" : `${c.booked}/${c.capacity}`;
                    return `<td>
                      <button class="shift-cell ${cls}" data-date="${c.date}" data-start="${c.start}" data-exists="1" data-suspended="${c.suspended ? 1 : 0}" title="${c.date} ${c.start} ${c.suspended ? "停诊" : "出诊"}，已约 ${c.booked}/${c.capacity}">
                        ${label}
                      </button>
                      <button class="shift-cap" data-cap-date="${c.date}" data-cap-start="${c.start}" data-cap="${c.capacity}" data-booked="${c.booked}" title="设置容量">${c.capacity}</button>
                    </td>`;
                  })
                  .join("")}
              </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>`;
}

async function onGridClick(e) {
  const cap = e.target.closest("[data-cap-date]");
  if (cap) {
    openCapacity(cap.dataset.capDate, cap.dataset.capStart, Number(cap.dataset.cap), Number(cap.dataset.booked));
    return;
  }
  const cell = e.target.closest(".shift-cell");
  if (!cell) return;
  const { date, start, exists } = cell.dataset;
  if (exists === "0") {
    await generateQuick(date, start);
    return;
  }
  const suspended = cell.dataset.suspended === "1";
  cell.disabled = true;
  try {
    await API.toggleScheduleCell({ doctorId: state.doctorId, date, start, suspended: !suspended });
    toast(!suspended ? "已停诊该时段" : "已恢复出诊");
    await loadGrid();
  } catch (err) {
    cell.disabled = false;
    toast(err.message, "err", 3200);
  }
}

async function generateQuick(date, start) {
  try {
    const res = await API.generateSchedules({
      doctorId: state.doctorId,
      startDate: date,
      days: 1,
      weekdays: [new Date(`${date}T00:00:00`).getDay()],
      times: [start],
      capacity: 1,
    });
    toast(res.created ? "已生成该时段号源" : "该时段已存在");
    await loadGrid();
  } catch (e) {
    toast(e.message, "err");
  }
}

function openCapacity(date, start, capacity, booked) {
  const { el } = pcModal({
    title: "设置单时段容量",
    sub: `${date} ${start}，已预约 ${booked} 人`,
    body: `
      <div class="pc-field">
        <label>每时段可约人数（1–3）</label>
        <div class="seg" id="capSeg">
          ${[1, 2, 3].map((n) => `<button type="button" data-cap="${n}" class="${n === capacity ? "is-active" : ""}" ${n < booked ? "disabled" : ""}>${n} 人</button>`).join("")}
        </div>
      </div>
      <div class="pc-form__err" id="capErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--primary btn--sm" data-act="ok">保存</button>`,
    width: 400,
    onMount: (modal) => {
      modal.querySelector("#capSeg").addEventListener("click", (e) => {
        const b = e.target.closest("[data-cap]");
        if (!b || b.disabled) return;
        modal.querySelectorAll("[data-cap]").forEach((x) => x.classList.toggle("is-active", x === b));
      });
    },
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act !== "ok") return;
    const val = Number(el.querySelector("[data-cap].is-active")?.dataset.cap || capacity);
    try {
      await API.updateScheduleCapacity({ doctorId: state.doctorId, date, start, capacity: val });
      el.closest(".pc-mask").remove();
      toast("容量已更新");
      await loadGrid();
    } catch (err) {
      el.querySelector("#capErr").textContent = err.message;
    }
  });
}

function openGenerate() {
  const g = state.grid;
  const weekdayOrder = [1, 2, 3, 4, 5, 6, 0];
  const { el } = pcModal({
    title: "按周模板生成号源",
    sub: "已存在的号源会自动跳过，不会覆盖已有预约",
    body: `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="pc-field"><label>起始日期</label><input class="pc-input" type="date" id="gFrom" value="${document.getElementById("fDate").value || today()}" /></div>
        <div class="pc-field"><label>生成天数</label><input class="pc-input" type="number" id="gDays" min="1" max="31" value="${state.days}" /></div>
      </div>
      <div class="pc-field">
        <label>出诊日</label>
        <div class="pc-chip-group" id="gWeek">
          ${weekdayOrder.map((w) => `<button type="button" class="pc-chip ${[1, 2, 3, 4, 5].includes(w) ? "is-active" : ""}" data-w="${w}">${["周日", "周一", "周二", "周三", "周四", "周五", "周六"][w]}</button>`).join("")}
        </div>
      </div>
      <div class="pc-field">
        <label>时段</label>
        <div class="pc-chip-group" id="gTimes">
          ${["09:00", "09:30", "10:00", "14:00", "14:30", "15:00"].map((t) => `<button type="button" class="pc-chip is-active" data-t="${t}">${t}</button>`).join("")}
        </div>
      </div>
      <div class="pc-field">
        <label>单时段容量</label>
        <div class="seg" id="gCap">
          ${[1, 2, 3].map((n) => `<button type="button" data-cap="${n}" class="${n === 1 ? "is-active" : ""}">${n} 人</button>`).join("")}
        </div>
      </div>
      <div class="pc-form__err" id="gErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--primary btn--sm" data-act="ok">生成号源</button>`,
    width: 520,
    onMount: (modal) => {
      modal.querySelector("#gWeek").addEventListener("click", (e) => {
        const b = e.target.closest("[data-w]");
        if (b) b.classList.toggle("is-active");
      });
      modal.querySelector("#gTimes").addEventListener("click", (e) => {
        const b = e.target.closest("[data-t]");
        if (b) b.classList.toggle("is-active");
      });
      modal.querySelector("#gCap").addEventListener("click", (e) => {
        const b = e.target.closest("[data-cap]");
        if (!b) return;
        modal.querySelectorAll("#gCap [data-cap]").forEach((x) => x.classList.toggle("is-active", x === b));
      });
    },
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act !== "ok") return;
    const err = el.querySelector("#gErr");
    err.textContent = "";
    const weekdays = [...el.querySelectorAll("#gWeek .is-active")].map((b) => Number(b.dataset.w));
    const times = [...el.querySelectorAll("#gTimes .is-active")].map((b) => b.dataset.t);
    const capacity = Number(el.querySelector("#gCap .is-active")?.dataset.cap || 1);
    if (!weekdays.length) return (err.textContent = "请至少选择一个出诊日");
    if (!times.length) return (err.textContent = "请至少选择一个时段");
    try {
      const res = await API.generateSchedules({
        doctorId: state.doctorId,
        startDate: el.querySelector("#gFrom").value,
        days: Number(el.querySelector("#gDays").value),
        weekdays,
        times,
        capacity,
      });
      el.closest(".pc-mask").remove();
      toast(`生成完成：新建 ${res.created} 个时段，跳过 ${res.skipped} 个已存在`);
      state.startDate = el.querySelector("#gFrom").value;
      document.getElementById("fDate").value = state.startDate;
      state.days = res.days;
      document.getElementById("fDays").value = String(res.days);
      await loadGrid();
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
}

function openSuspend() {
  const { el } = pcModal({
    title: "批量停诊",
    sub: "停诊后该时段不再对会员开放；如有预约需要一并取消",
    body: `
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="pc-field"><label>开始日期</label><input class="pc-input" type="date" id="sFrom" value="${today()}" /></div>
        <div class="pc-field"><label>结束日期</label><input class="pc-input" type="date" id="sTo" value="${today()}" /></div>
      </div>
      <div class="pc-field"><label>停诊原因 <span style="color:#d92d20">*</span></label>
        <textarea class="pc-input" id="sReason" rows="2" maxlength="100" placeholder="如：医生外出学习"></textarea>
      </div>
      <div class="pc-tip pc-tip--warn">${icon("alert")}<span>若范围内已有预约，系统会提示待处理数量；勾选下方选项将同时取消这些预约。</span></div>
      <label class="pc-switch-field" style="margin-top:10px">
        <input type="checkbox" id="sForce" />
        <span style="font-size:12.5px;color:var(--text-3)">同时取消范围内的预约（患者端显示停诊原因）</span>
      </label>
      <div class="pc-form__err" id="sErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--danger btn--sm" data-act="ok">确认停诊</button>`,
    width: 480,
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act !== "ok") return;
    const err = el.querySelector("#sErr");
    err.textContent = "";
    try {
      const res = await API.batchSuspendSchedules({
        doctorId: state.doctorId,
        from: el.querySelector("#sFrom").value,
        to: el.querySelector("#sTo").value,
        reason: el.querySelector("#sReason").value.trim(),
        force: el.querySelector("#sForce").checked,
      });
      el.closest(".pc-mask").remove();
      toast(`已停诊 ${res.suspended} 个时段${res.cancelled ? `，取消 ${res.cancelled} 条预约` : ""}`);
      await Promise.all([loadGrid(), loadLeaves()]);
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
}

async function loadLeaves() {
  try {
    state.leaves = await API.listLeaveRequests({});
    renderLeaves();
  } catch (e) {
    document.getElementById("leaveBox").innerHTML = `<div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div>`;
  }
}

function renderLeaves() {
  const rows = state.leaves;
  const box = document.getElementById("leaveBox");
  if (!rows.length) {
    box.innerHTML = `<div class="pc-empty" style="padding:40px"><div class="pc-empty__title">暂无停诊申请</div><div class="pc-empty__desc">医生可在工作台提交停诊申请</div></div>`;
    return;
  }
  box.innerHTML = `
    <div class="pc-table-wrap">
      <table class="pc-table">
        <thead><tr>
          <th>医生</th><th>停诊日期</th><th>时段</th><th>原因</th><th>提交时间</th><th>状态</th><th class="ops">操作</th>
        </tr></thead>
        <tbody>
          ${rows
            .map(
              (r) => `<tr>
                <td><span class="strong">${escapeHTML(r.doctorName)}</span><span class="t-sub">${escapeHTML(r.deptName)}</span></td>
                <td class="num">${r.date}</td>
                <td>${escapeHTML(r.slotText)}</td>
                <td>${escapeHTML(r.reason)}</td>
                <td class="num" style="font-size:12px">${dt(r.createdAt)}</td>
                <td>${leaveTag(r.status)}</td>
                <td class="ops"><div class="ops__inner">${leaveActions(r)}</div></td>
              </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>`;
}

function leaveTag(s) {
  if (s === "PENDING") return `<span class="tag tag--pending">待审批</span>`;
  if (s === "APPROVED") return `<span class="tag tag--done">已通过</span>`;
  return `<span class="tag tag--cancel">已驳回</span>`;
}

function leaveActions(r) {
  if (r.status !== "PENDING") return `<span style="color:var(--text-4);font-size:12px">已处理</span>`;
  return `<button class="pc-link" data-approve="${r.id}">通过</button>
          <button class="pc-link pc-link--danger" data-reject="${r.id}">驳回</button>`;
}

async function onLeaveClick(e) {
  const approve = e.target.closest("[data-approve]");
  const reject = e.target.closest("[data-reject]");
  if (!approve && !reject) return;
  const id = Number((approve || reject).dataset[approve ? "approve" : "reject"]);
  const row = state.leaves.find((r) => r.id === id);
  const isApprove = !!approve;
  const ok = await pcConfirm({
    title: isApprove ? "通过停诊申请？" : "驳回停诊申请？",
    desc: isApprove
      ? `将停诊 ${row.date} 的 ${row.slotText}，并自动取消该时段的预约。`
      : `驳回后医生需另行安排，原因可在下一步填写。`,
    okText: isApprove ? "通过并停诊" : "驳回",
    danger: !isApprove,
  });
  if (!ok) return;
  try {
    const res = await API.reviewLeaveRequest(id, { approve: isApprove, remark: "" });
    toast(isApprove ? `已通过，取消 ${res.cancelled} 条预约` : "已驳回");
    await Promise.all([loadGrid(), loadLeaves()]);
  } catch (err) {
    toast(err.message, "err");
  }
}