import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import {
  initPcShell,
  pcTable,
  statusTag,
  maskPhone,
  ageOf,
  icon,
  escapeHTML,
  toast,
} from "../core/pc.js";

const user = await boot({ role: "DOCTOR" });

if (user) {
  await initPcShell({ role: "DOCTOR", active: "workbench", user });
  load();
}

async function load() {
  const content = document.getElementById("content");
  content.innerHTML = `<div class="pc-card"><div class="pc-empty" style="padding:80px">加载工作台…</div></div>`;
  try {
    const data = await API.getDoctorWorkbench();
    render(data);
  } catch (e) {
    content.innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div></div>`;
  }
}

function render(data) {
  const { doctor, stats, todayList, pendingList, drafts } = data;
  const greeting =
    new Date().getHours() < 12 ? "早上好" : new Date().getHours() < 18 ? "下午好" : "晚上好";
  const content = document.getElementById("content");

  content.innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>${greeting}，${escapeHTML(doctor.name)} 医生</h1>
        <p>${todayLabelText()} · ${escapeHTML(doctor.deptName)} · ${escapeHTML(doctor.title)}</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/doctor/appointments.html">预约管理</a>
        <a class="btn btn--primary btn--sm" href="/doctor/case-edit.html">${icon("plus")} 新增病例</a>
      </div>
    </div>

    <div class="pc-stats">
      <div class="pc-stat">
        <div class="pc-stat__label">${icon("calendar")} 今日预约</div>
        <div class="pc-stat__value">${stats.today}<small>位</small></div>
      </div>
      <div class="pc-stat ${stats.pending ? "pc-stat--warn" : ""}">
        <div class="pc-stat__label">${icon("bell")} 待确认</div>
        <div class="pc-stat__value">${stats.pending}<small>条</small></div>
      </div>
      <div class="pc-stat">
        <div class="pc-stat__label">${icon("file")} 待写病例</div>
        <div class="pc-stat__value">${stats.drafts}<small>份</small></div>
      </div>
      <div class="pc-stat">
        <div class="pc-stat__label">${icon("clock")} 本周复诊</div>
        <div class="pc-stat__value">${stats.followups}<small>位</small></div>
      </div>
    </div>

    <div class="pc-grid-2">
      <section class="pc-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("calendar")} 待接诊（今日 / 明日）</div>
          <a class="pc-link" href="/doctor/appointments.html">查看全部</a>
        </div>
        ${pcTable({
          columns: [
            { label: "时间", render: (r) => `<span class="strong num">${dayLabel(r.date)} ${r.start}</span>` },
            {
              label: "患者",
              render: (r) =>
                `<span class="strong">${escapeHTML(r.patientName)}</span>
                 <span style="color:var(--text-4);font-size:12px;margin-left:6px">${r.patientGender === 1 ? "男" : r.patientGender === 2 ? "女" : ""} ${ageOf(r.patientBirthday)}</span>`,
            },
            { label: "就诊目的", render: (r) => escapeHTML(r.purpose) },
            { label: "状态", render: (r) => statusTag(r.status) },
            {
              label: "操作",
              cls: "ops",
              render: (r) =>
                `<div class="ops__inner">${
                  r.status === "PENDING"
                    ? `<button class="pc-link" data-act="confirm" data-id="${r.id}">确认</button>`
                    : `<button class="pc-link" data-act="checkin" data-id="${r.id}">接诊</button>`
                }</div>`,
            },
          ],
          rows: todayList,
          empty: { title: "今明两天没有待接诊", desc: "可以在「预约管理」查看其他日期的预约" },
        })}
      </section>

      <div class="col" style="display:flex;flex-direction:column;gap:16px">
        <section class="pc-card">
          <div class="pc-card__head">
            <div class="pc-card__title">${icon("bell")} 待确认预约</div>
            <span class="tag tag--pending">${stats.pending}</span>
          </div>
          <div class="pc-card__body" style="padding:8px 12px">
            ${
              pendingList.length
                ? pendingList
                    .map(
                      (a) => `
              <div class="pc-switch__item" style="cursor:default">
                <span class="pc-switch__ico">${icon("calendar")}</span>
                <span style="flex:1">
                  <span class="pc-switch__name">${escapeHTML(a.patientName)} · ${escapeHTML(a.purpose)}</span>
                  <span class="pc-switch__desc" style="display:block">${a.date} ${a.start} · ${escapeHTML(a.doctorName)}</span>
                </span>
                <button class="pc-link" data-act="confirm" data-id="${a.id}">确认</button>
              </div>`
                    )
                    .join("")
                : `<div class="pc-empty" style="padding:28px"><div class="pc-empty__title">没有待确认预约</div></div>`
            }
          </div>
        </section>

        <section class="pc-card">
          <div class="pc-card__head">
            <div class="pc-card__title">${icon("file")} 待补病例</div>
            <a class="pc-link" href="/doctor/cases.html">去处理</a>
          </div>
          <div class="pc-card__body" style="padding:8px 12px">
            ${
              drafts.length
                ? drafts
                    .map(
                      (c) => `
              <a class="pc-switch__item" href="/doctor/case-edit.html?id=${c.id}">
                <span class="pc-switch__ico">${icon("file")}</span>
                <span style="flex:1">
                  <span class="pc-switch__name">${escapeHTML(c.patientName)} · ${escapeHTML(c.diagnosis || "未填写诊断")}</span>
                  <span class="pc-switch__desc" style="display:block">${c.visitDate} · 草稿</span>
                </span>
                ${icon("chevronRight", "chev")}
              </a>`
                    )
                    .join("")
                : `<div class="pc-empty" style="padding:28px"><div class="pc-empty__title">暂无待补病例</div></div>`
            }
          </div>
        </section>
      </div>
    </div>`;

  content.onclick = async (e) => {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const id = Number(btn.dataset.id);
    const act = btn.dataset.act;
    try {
      if (act === "confirm") {
        btn.disabled = true;
        await API.confirmAppointment(id);
        toast("已确认预约");
      } else if (act === "checkin") {
        btn.disabled = true;
        const appt = todayList.find((a) => a.id === id);
        await API.checkinAppointment(id);
        toast("已接诊，正在打开病历");
        setTimeout(
          () => location.assign(`/doctor/case-edit.html?appointmentId=${id}&patientId=${appt.patientId}`),
          400
        );
        return;
      }
      setTimeout(load, 400);
    } catch (err) {
      btn.disabled = false;
      toast(err.message || "操作失败", "err");
    }
  };
}

function dayLabel(date) {
  const d = new Date();
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  if (date === today) return "今天";
  const t = new Date(`${today}T00:00:00`);
  t.setDate(t.getDate() + 1);
  const tomorrow = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  return date === tomorrow ? "明天" : date.slice(5);
}

function todayLabelText() {
  const d = new Date();
  const w = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][d.getDay()];
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")} ${w}`;
}
