import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import {
  initPcShell,
  pcModal,
  pcConfirm,
  icon,
  escapeHTML,
  toast,
  maskPhone,
  ageOf,
  dt,
  statusTag,
} from "../core/pc.js";

const user = await boot({ role: "ADMIN" });
const id = new URLSearchParams(location.search).get("id");
let data = null;

if (user) {
  if (!id) location.replace("/admin/customers.html");
  else {
    try {
      data = await API.getCustomer(id);
      await initPcShell({ role: "ADMIN", module: "customers", active: "customers", user });
      render();
    } catch (e) {
      await initPcShell({ role: "ADMIN", module: "customers", active: "customers", user });
      document.getElementById("content").innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">无法查看该客户</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div><a class="btn btn--soft btn--sm" href="/admin/customers.html" style="margin-top:12px">返回列表</a></div></div>`;
    }
  }
}

function render() {
  const c = data;
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>${escapeHTML(c.name)}</h1>
        <p>客户 ID ${String(c.id).padStart(6, "0")} · 注册于 ${(c.createdAt || "").slice(0, 10)} · 就诊 ${c.visits} 次</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/admin/customers.html">返回列表</a>
        <button class="btn btn--ghost btn--sm" id="logBtn">${icon("clipboard")} 操作记录</button>
        <button class="btn btn--ghost btn--sm" id="resetBtn">${icon("lock")} 重置密码</button>
        <button class="btn ${c.status === 1 ? "btn--danger" : "btn--primary"} btn--sm" id="statusBtn">
          ${c.status === 1 ? "禁用账户" : "启用账户"}
        </button>
        <button class="btn btn--primary btn--sm" id="saveBtn">保存资料</button>
      </div>
    </div>

    <div class="pc-detail-grid">
      <div>
        <section class="pc-card">
          <div class="pc-card__head"><div class="pc-card__title">${icon("user")} 基本档案</div>${c.status === 1 ? `<span class="tag tag--done">正常</span>` : `<span class="tag tag--cancel">已禁用</span>`}</div>
          <div class="pc-profile">
            <div class="pc-profile__avatar">${escapeHTML((c.name || "?").slice(0, 1))}</div>
            <div class="pc-profile__name">${escapeHTML(c.name)}</div>
            <div class="pc-profile__meta">${c.gender === 1 ? "男" : c.gender === 2 ? "女" : "未知"} · ${ageOf(c.birthday) || "—"} · ${maskPhone(c.phone)}</div>
          </div>
          <div class="pc-card__body" style="padding-top:0">
            <dl class="pc-kv">
              <dt>手机号</dt><dd class="num">${maskPhone(c.phone)}</dd>
              <dt>生日</dt><dd class="num">${c.birthday || "—"}</dd>
              <dt>过敏史</dt><dd>${escapeHTML(c.allergy || "未登记")}</dd>
              <dt>既往史</dt><dd>${escapeHTML(c.history || "未登记")}</dd>
              <dt>最近就诊</dt><dd class="num">${c.lastVisit || "—"}</dd>
              <dt>下次预约</dt><dd class="num">${c.nextVisit || "—"}</dd>
              <dt>最后登录</dt><dd class="num" style="font-size:12px">${c.lastLoginAt ? dt(c.lastLoginAt) : "从未登录"}<br><span style="color:var(--text-4)">${escapeHTML(c.lastLoginIp || "")}</span></dd>
            </dl>
          </div>
        </section>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px">
        <section class="pc-card">
          <div class="pc-card__head"><div class="pc-card__title">${icon("edit")} 资料编辑</div></div>
          <div class="pc-card__body">
            <div class="pc-form">
              <div class="pc-field"><label>姓名</label><input class="pc-input" id="eName" maxlength="16" value="${escapeHTML(c.name)}" /></div>
              <div class="pc-field"><label>手机号</label><input class="pc-input" id="ePhone" maxlength="11" value="${escapeHTML(c.phone)}" /></div>
              <div class="pc-field"><label>性别</label>
                <select class="pc-select" id="eGender">
                  <option value="0" ${!c.gender ? "selected" : ""}>未填写</option>
                  <option value="1" ${c.gender === 1 ? "selected" : ""}>男</option>
                  <option value="2" ${c.gender === 2 ? "selected" : ""}>女</option>
                </select>
              </div>
              <div class="pc-field"><label>出生日期</label><input class="pc-input" type="date" id="eBirthday" max="${new Date().toISOString().slice(0, 10)}" value="${escapeHTML(c.birthday || "")}" /></div>
              <div class="pc-field pc-field--full" style="grid-column:1/-1"><label>过敏史</label><input class="pc-input" id="eAllergy" maxlength="200" value="${escapeHTML(c.allergy || "")}" /></div>
              <div class="pc-field pc-field--full" style="grid-column:1/-1"><label>既往史</label><textarea class="pc-input" id="eHistory" rows="2" maxlength="500">${escapeHTML(c.history || "")}</textarea></div>
            </div>
            <div class="pc-form__err" id="formErr" style="margin-top:10px"></div>
          </div>
        </section>

        <section class="pc-card">
          <div class="pc-card__head">
            <div class="pc-card__title">${icon("clock")} 就诊时间线</div>
            <span class="t-xs" style="color:var(--text-4)">预约 ${c.appointments.length} 条 · 病例 ${c.cases.length} 份</span>
          </div>
          <div class="pc-card__body">
            ${timeline(c)}
          </div>
        </section>
      </div>
    </div>`;

  document.getElementById("saveBtn").addEventListener("click", save);
  document.getElementById("resetBtn").addEventListener("click", resetPwd);
  document.getElementById("statusBtn").addEventListener("click", toggleStatus);
  document.getElementById("logBtn").addEventListener("click", openLogs);
}

function timeline(c) {
  const events = [
    ...c.appointments.map((a) => ({
      date: `${a.date} ${a.start}`,
      title: `${a.status === "COMPLETED" ? "就诊" : "预约"} · ${a.purpose || "—"}`,
      desc: `${a.doctorName} · ${a.deptName} · ${apptStatus(a.status)}${a.cancelReason ? ` · ${a.cancelReason}` : ""}`,
      done: a.status === "COMPLETED",
    })),
    ...c.cases.map((x) => ({
      date: `${x.visitDate} 09:00`,
      title: x.diagnosis || "病例",
      desc: `${x.doctorName} · ${x.status === "ARCHIVED" ? "已归档" : "草稿"} · ${x.caseNo}`,
      done: x.status === "ARCHIVED",
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  if (!events.length) return `<div class="pc-empty" style="padding:40px"><div class="pc-empty__title">暂无就诊记录</div><div class="pc-empty__desc">该客户还没有预约或病例</div></div>`;
  return `<div class="pc-timeline">
    ${events
      .slice(0, 20)
      .map(
        (e) => `<div class="pc-tl-item ${e.done ? "pc-tl-item--done" : ""}">
          <div class="pc-tl-item__time">${e.date}</div>
          <div class="pc-tl-item__title">${escapeHTML(e.title)}</div>
          <div class="pc-tl-item__desc">${escapeHTML(e.desc)}</div>
        </div>`
      )
      .join("")}
  </div>`;
}

function apptStatus(s) {
  return { PENDING: "待确认", CONFIRMED: "已确认", COMPLETED: "已完成", CANCELLED: "已取消", REJECTED: "已拒绝", EXPIRED: "已过期" }[s] || s;
}

async function save() {
  const err = document.getElementById("formErr");
  err.textContent = "";
  const payload = {
    realName: document.getElementById("eName").value.trim(),
    phone: document.getElementById("ePhone").value.trim(),
    gender: Number(document.getElementById("eGender").value),
    birthday: document.getElementById("eBirthday").value,
    allergy: document.getElementById("eAllergy").value.trim(),
    history: document.getElementById("eHistory").value.trim(),
  };
  if (!payload.realName) return (err.textContent = "请输入姓名");
  if (!/^1\d{10}$/.test(payload.phone)) return (err.textContent = "请输入 11 位手机号");
  const btn = document.getElementById("saveBtn");
  btn.disabled = true;
  try {
    await API.updateCustomer(data.id, payload);
    toast("资料已保存");
    data = await API.getCustomer(data.id);
    render();
  } catch (e) {
    err.textContent = e.message;
    btn.disabled = false;
  }
}

async function resetPwd() {
  const ok = await pcConfirm({
    title: "重置该客户密码？",
    desc: "将生成一次性密码并清除锁定状态，管理员不保存明文。",
    okText: "重置",
  });
  if (!ok) return;
  try {
    const res = await API.resetCustomerPassword(data.id);
    pcModal({
      title: "密码已重置",
      sub: "一次性密码仅展示一次",
      body: `<div class="pc-tip">${icon("shield")}<span>新密码：<b class="t-num">${res.password}</b></span></div>`,
      footer: `<button class="btn btn--primary btn--sm" data-act="ok">我已记录</button>`,
      width: 400,
    }).el.addEventListener("click", (ev) => {
      if (ev.target.closest("[data-act='ok']")) document.querySelector(".pc-mask")?.remove();
    });
  } catch (e) {
    toast(e.message, "err");
  }
}

function toggleStatus() {
  if (data.status === 1) {
    const { el } = pcModal({
      title: `禁用「${escapeHTML(data.name)}」？`,
      sub: "禁用后无法登录会员端，已有预约与病例保留",
      body: `<div class="pc-field"><label>禁用原因 <span style="color:#d92d20">*</span></label>
        <textarea class="pc-input" id="r" rows="2" maxlength="100" placeholder="如：账户异常"></textarea>
        <div class="pc-form__err" id="e"></div></div>`,
      footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
               <button class="btn btn--danger btn--sm" data-act="ok">确认禁用</button>`,
      width: 420,
    });
    el.addEventListener("click", async (ev) => {
      const act = ev.target.closest("[data-act]")?.dataset.act;
      if (act === "cancel") return el.closest(".pc-mask").remove();
      if (act !== "ok") return;
      const reason = el.querySelector("#r").value.trim();
      if (!reason) return (el.querySelector("#e").textContent = "请填写原因");
      try {
        await API.setCustomerStatus(data.id, 0, reason);
        el.closest(".pc-mask").remove();
        data = await API.getCustomer(data.id);
        toast("已禁用");
        render();
      } catch (e) {
        el.querySelector("#e").textContent = e.message;
      }
    });
    return;
  }
  pcConfirm({ title: "启用该客户？", desc: "启用后手机号可正常登录。", okText: "启用" }).then(async (ok) => {
    if (!ok) return;
    try {
      await API.setCustomerStatus(data.id, 1, "");
      data = await API.getCustomer(data.id);
      toast("已启用");
      render();
    } catch (e) {
      toast(e.message, "err");
    }
  });
}

async function openLogs() {
  try {
    const logs = await API.listCustomerLogs(data.id);
    pcModal({
      title: "操作记录",
      sub: `${escapeHTML(data.name)} · 只读，按时间倒序`,
      body: logs.length
        ? `<div class="pc-table-wrap" style="margin:-4px 0">
            <table class="pc-table">
              <thead><tr><th>时间</th><th>模块</th><th>动作</th><th>说明</th></tr></thead>
              <tbody>
                ${logs
                  .map(
                    (l) => `<tr>
                      <td class="num" style="font-size:12px">${dt(l.createdAt)}</td>
                      <td>${escapeHTML(l.module)}</td>
                      <td><span class="tag tag--brand">${escapeHTML(l.action)}</span></td>
                      <td style="white-space:normal;font-size:12px">${escapeHTML(l.detail || "")}</td>
                    </tr>`
                  )
                  .join("")}
              </tbody>
            </table>
          </div>`
        : `<div class="pc-empty" style="padding:36px"><div class="pc-empty__title">暂无操作记录</div></div>`,
      footer: `<button class="btn btn--ghost btn--sm" data-act="ok">关闭</button>`,
      width: 640,
    }).el.addEventListener("click", (e) => {
      if (e.target.closest("[data-act='ok']")) document.querySelector(".pc-mask")?.remove();
    });
  } catch (e) {
    toast(e.message, "err");
  }
}