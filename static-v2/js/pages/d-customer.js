import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initPcShell, statusTag, maskPhone, ageOf, icon, escapeHTML, toast } from "../core/pc.js";

const user = await boot({ role: "DOCTOR" });
const id = new URLSearchParams(location.search).get("id");

if (user) {
  await initPcShell({ role: "DOCTOR", active: "customers", user });
  if (!id) location.replace("/doctor/customers.html");
  else load();
}

async function load() {
  try {
    const data = await API.getDoctorCustomer(id);
    render(data);
  } catch (e) {
    document.getElementById("content").innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">无法查看该客户</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div><a class="btn btn--soft btn--sm" href="/doctor/customers.html" style="margin-top:12px">返回列表</a></div></div>`;
  }
}

function render(data) {
  const { patient: p, appointments, cases } = data;
  const events = [
    ...appointments.map((a) => ({
      date: `${a.date} ${a.start}`,
      type: "预约",
      title: `${a.status === "COMPLETED" ? "就诊" : "预约"} · ${a.purpose}`,
      desc: `${a.start}-${a.end} · ${statusText(a.status)}${a.cancelReason ? ` · ${a.cancelReason}` : ""}`,
      done: a.status === "COMPLETED",
      href: `/doctor/appointments.html`,
    })),
    ...cases.map((c) => ({
      date: `${c.visitDate} 09:00`,
      type: "病例",
      title: c.diagnosis || "病例",
      desc: `${c.status === "ARCHIVED" ? "已归档" : "草稿"} · ${c.caseNo}`,
      done: c.status === "ARCHIVED",
      href: `/doctor/case.html?id=${c.id}`,
    })),
  ].sort((a, b) => b.date.localeCompare(a.date));

  const content = document.getElementById("content");
  content.innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>客户详情</h1>
        <p>${escapeHTML(p.name)} · 与本人共 ${appointments.length} 次预约、${cases.length} 份病例</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/doctor/customers.html">返回列表</a>
        <a class="btn btn--ghost btn--sm" href="/doctor/media.html?patientId=${p.id}">${icon("image")} 影像资料</a>
        <a class="btn btn--primary btn--sm" href="/doctor/case-edit.html?patientId=${p.id}">${icon("plus")} 新建病例</a>
      </div>
    </div>

    <div class="pc-detail-grid">
      <div>
        <section class="pc-card">
          <div class="pc-card__head"><div class="pc-card__title">${icon("user")} 基本档案</div></div>
          <div class="pc-profile">
            <div class="pc-profile__avatar">${escapeHTML(p.name.slice(-2))}</div>
            <div class="pc-profile__name">${escapeHTML(p.name)}</div>
            <div class="pc-profile__meta">${p.gender === 1 ? "男" : p.gender === 2 ? "女" : "未知"} · ${ageOf(p.birthday) || "—"} · ${maskPhone(p.phone)}</div>
          </div>
          <div class="pc-card__body" style="padding-top:0">
            <dl class="pc-kv">
              <dt>过敏史</dt><dd>${escapeHTML(p.allergy || "未登记")}</dd>
              <dt>既往史</dt><dd>${escapeHTML(p.history || "未登记")}</dd>
              <dt>生日</dt><dd class="num">${p.birthday || "—"}</dd>
            </dl>
          </div>
        </section>
      </div>

      <section class="pc-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("clock")} 就诊时间线</div>
          <span class="tag tag--brand">${events.length} 条</span>
        </div>
        <div class="pc-card__body">
          ${
            events.length
              ? `<div class="pc-timeline">
                  ${events
                    .map(
                      (e) => `
                    <div class="pc-tl-item ${e.done ? "pc-tl-item--done" : ""}">
                      <div class="pc-tl-item__time">${e.date} · ${e.type}</div>
                      <div class="pc-tl-item__title">${escapeHTML(e.title)}</div>
                      <div class="pc-tl-item__desc">${escapeHTML(e.desc)}</div>
                    </div>`
                    )
                    .join("")}
                </div>`
              : `<div class="pc-empty" style="padding:40px"><div class="pc-empty__title">暂无就诊记录</div></div>`
          }
        </div>
      </section>
    </div>`;
}

function statusText(s) {
  return { PENDING: "待确认", CONFIRMED: "已确认", COMPLETED: "已完成", CANCELLED: "已取消", REJECTED: "已拒绝", EXPIRED: "已过期" }[s] || s;
}
