import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initPcShell, pcConfirm, statusTag, icon, escapeHTML, toast } from "../core/pc.js";

const user = await boot({ role: "DOCTOR" });
const id = new URLSearchParams(location.search).get("id");
let data = null;

if (user) {
  await initPcShell({ role: "DOCTOR", active: "cases-history", user });
  if (!id) location.replace("/doctor/cases.html");
  else load();
}

async function load() {
  try {
    data = await API.getDoctorCase(id);
    render();
  } catch (e) {
    document.getElementById("content").innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">无法查看病例</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div><a class="btn btn--soft btn--sm" href="/doctor/cases.html" style="margin-top:12px">返回列表</a></div></div>`;
  }
}

function block(title, body) {
  if (!body) return "";
  return `<div class="pc-field pc-field--full" style="grid-column:1/-1;margin-bottom:14px">
    <label style="color:var(--text-4);font-size:12px">${title}</label>
    <div style="font-size:13.5px;line-height:1.8;color:var(--text-2);white-space:pre-wrap">${escapeHTML(body)}</div>
  </div>`;
}

function render() {
  const c = data;
  const content = document.getElementById("content");
  content.innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>${escapeHTML(c.diagnosis || "病例详情")}</h1>
        <p>${c.caseNo} · ${c.visitDate} · ${escapeHTML(c.doctorName)}</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/doctor/cases.html">返回</a>
        ${c.status === "DRAFT" ? `<a class="btn btn--ghost btn--sm" href="/doctor/case-edit.html?id=${c.id}">编辑</a>
          <button class="btn btn--primary btn--sm" id="archiveBtn">归档</button>` : ""}
        ${c.status === "ARCHIVED" ? `<button class="btn btn--primary btn--sm" id="pdfBtn">${icon("filePdf")} 导出 PDF</button>` : ""}
        <a class="btn btn--ghost btn--sm" href="/doctor/media.html?patientId=${c.patientId}">${icon("image")} 影像资料</a>
        <button class="btn btn--ghost btn--sm" id="printBtn">${icon("download")} 打印</button>
      </div>
    </div>

    <div class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("user")} 患者信息</div>
        ${statusTag(c.status)}
      </div>
      <div class="pc-card__body">
        <dl class="pc-kv">
          <dt>患者</dt><dd>${escapeHTML(c.patientName)} · ${c.patientGender === 1 ? "男" : c.patientGender === 2 ? "女" : "未知"} · ${ageText(c.patientBirthday)}</dd>
          <dt>过敏史</dt><dd>${escapeHTML(c.patientAllergy || "未登记")}</dd>
          <dt>既往史</dt><dd>${escapeHTML(c.patientHistory || "未登记")}</dd>
          <dt>就诊日期</dt><dd class="num">${c.visitDate}</dd>
          <dt>就诊次数</dt><dd>第 ${c.visitCount || 1} 次</dd>
          <dt>复诊时间</dt><dd class="num">${c.nextVisit || "—"}</dd>
          <dt>关联预约</dt><dd>${c.appointmentId ? `预约 #${c.appointmentId}` : "现场就诊"}</dd>
        </dl>
      </div>
    </div>

    <div class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("file")} 病例内容</div>
        ${c.aiUsed ? `<span class="tag tag--brand">AI 辅助生成${c.status === "ARCHIVED" ? " · 已审核" : " · 待审核"}</span>` : ""}
      </div>
      <div class="pc-card__body">
        ${c.aiUsed ? `<div class="pc-form__hint" style="margin-bottom:10px">${c.status === "ARCHIVED" ? `AI 辅助生成，审核时间：${escapeHTML(formatTime(c.aiReviewedAt))}` : "AI 辅助生成草稿，尚未审核归档；归档后才可导出 PDF"}</div>` : ""}
        ${block("诊断", c.diagnosis)}
        ${block("主诉症状", c.chiefComplaint)}
        ${block("既往史", c.pastHistory)}
        ${block("过敏史", c.allergyHistory)}
        ${block("口腔检查", c.oralExam)}
        ${block("影像学检查", c.imagingExam)}
        ${block("临床诊断", c.clinicalDiagnosis)}
        ${block("治疗计划", c.treatmentPlan)}
        ${block("处置记录", c.treatmentRecord)}
        ${block("医嘱", c.advice)}
        ${!c.chiefComplaint && !c.treatmentPlan ? `<div class="pc-empty" style="padding:32px"><div class="pc-empty__title">内容尚未填写</div></div>` : ""}
      </div>
    </div>`;

  document.getElementById("pdfBtn")?.addEventListener("click", async () => {
    const btn = document.getElementById("pdfBtn");
    const old = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `${icon("refresh")} 生成中…`;
    try {
      await API.exportDoctorCasePdf(c.id);
      toast("PDF 已开始下载");
    } catch (e) {
      toast(e.message || "导出失败", "err", 3200);
    } finally {
      btn.disabled = false;
      btn.innerHTML = old;
    }
  });
  document.getElementById("printBtn")?.addEventListener("click", () => window.print());
  document.getElementById("archiveBtn")?.addEventListener("click", async () => {
    const ok = await pcConfirm({
      title: "归档该病例？",
      desc: "归档后不可编辑，患者端立即可见；关联预约会同步置为已完成。",
      okText: "确认归档",
    });
    if (!ok) return;
    try {
      await API.archiveDoctorCase(c.id);
      toast("已归档");
      load();
    } catch (e) {
      toast(e.message, "err");
    }
  });
}

function ageText(birthday) {
  if (!birthday) return "";
  const b = new Date(`${birthday}T00:00:00`);
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return `${a} 岁`;
}

function formatTime(v) {
  if (!v) return "—";
  return String(v).replace("T", " ").slice(0, 16);
}
