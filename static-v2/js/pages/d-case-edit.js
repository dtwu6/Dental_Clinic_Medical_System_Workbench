import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initPcShell, icon, escapeHTML, toast } from "../core/pc.js";

const user = await boot({ role: "DOCTOR" });
const params = new URLSearchParams(location.search);
const caseId = params.get("id");
const appointmentId = params.get("appointmentId");
const presetPatientId = params.get("patientId");
const copyId = params.get("copy");

const TEMPLATES = ["初诊病历", "复诊记录", "术后随访"];
const state = {
  patients: [],
  caseData: null,
  saving: false,
  template: "初诊病历",
  aiUsed: false,
  aiModel: "",
  aiTemplate: "",
  aiResult: null,
  aiLoading: false,
};

if (user) {
  await initPcShell({ role: "DOCTOR", active: caseId || copyId ? "cases" : "case-edit", user });
  bootForm();
}

async function bootForm() {
  try {
    state.patients = await API.listPatientOptions();
    if (caseId || copyId) {
      const c = await API.getDoctorCase(caseId || copyId);
      state.caseData = copyId ? { ...c, id: null, status: "DRAFT" } : c;
    }
    if (!copyId && state.caseData?.status === "ARCHIVED") {
      location.replace(`/doctor/case.html?id=${state.caseData.id}`);
      return;
    }
    state.template = state.caseData?.template || state.caseData?.aiTemplate || "初诊病历";
    state.aiUsed = Boolean(state.caseData?.aiUsed);
    state.aiModel = state.caseData?.aiModel || "";
    state.aiTemplate = state.caseData?.aiTemplate || "";
    render();
  } catch (e) {
    document.getElementById("content").innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div></div>`;
  }
}

function render() {
  const c = state.caseData || {};
  const selectedPatient = c.patientId || Number(presetPatientId) || state.patients[0]?.id || "";
  const content = document.getElementById("content");
  const patient = patientOption(selectedPatient);
  const allergyValue = c.allergyHistory || patient.allergy || "";
  const title = c.id ? "编辑病例" : "新增病例";

  content.innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>${title}</h1>
        <p>${appointmentId ? `来自预约 #${appointmentId} · ` : ""}AI 生成结果与辅助诊断建议需医生核对后采用；确认无误再归档，归档后可导出 PDF</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/doctor/cases.html">返回</a>
        <button class="btn btn--ghost btn--sm" id="saveDraft">暂存草稿</button>
        <button class="btn btn--primary btn--sm" id="archiveBtn">保存并归档</button>
      </div>
    </div>

    <div class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("user")} 患者与就诊信息</div>
        <span class="tag tag--brand">${c.status === "ARCHIVED" ? "已归档" : "在诊"}</span>
      </div>
      <div class="pc-card__body">
        <div id="casePatientBar"></div>
        <div class="case-template-row">
          <span class="case-template-label">病历模板</span>
          <div class="chip-group" id="templateChips">
            ${TEMPLATES.map((t) => `<button type="button" class="chip ${t === state.template ? "is-active" : ""}" data-template="${t}">${t}</button>`).join("")}
          </div>
          <span class="pc-form__hint">切换模板不会覆盖已填内容</span>
        </div>
        <div class="pc-form" style="margin-top:16px">
          <div class="pc-field">
            <label>患者 <span style="color:#d92d20">*</span></label>
            <select class="pc-select" id="fPatient" ${c.id ? "disabled" : ""}>
              ${state.patients
                .map(
                  (p) =>
                    `<option value="${p.id}" ${Number(selectedPatient) === p.id ? "selected" : ""}>${escapeHTML(p.name)} · ${escapeHTML(String(p.phone || "").slice(-4))}</option>`
                )
                .join("")}
            </select>
          </div>
          <div class="pc-field">
            <label>就诊日期</label>
            <input class="pc-input" type="date" id="fDate" value="${c.visitDate || today()}" />
          </div>
          <div class="pc-field">
            <label>复诊时间</label>
            <input class="pc-input" type="datetime-local" id="fNext" value="${c.nextVisit ? c.nextVisit.replace(" ", "T") : ""}" />
            <div class="pc-form__hint">填写后同步到患者端复诊提醒</div>
          </div>
          <div class="pc-field">
            <label>关联预约</label>
            <input class="pc-input" value="${appointmentId ? `预约 #${appointmentId}` : c.appointmentId ? `预约 #${c.appointmentId}` : "无（现场就诊）"}" disabled />
          </div>
        </div>
      </div>
    </div>

    <div class="pc-card case-quick-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("sparkle")} AI 快速生成
          <span class="tag tag--outline" style="margin-left:2px">仅用于 AI，不写入病历</span>
        </div>
        <button class="btn btn--primary btn--sm" id="aiQuickBtn" type="button">${icon("sparkle")} AI 生成病历</button>
      </div>
      <div class="pc-card__body">
        <textarea class="pc-input" id="fKeyPoints" rows="2" placeholder="例如：36 冷热痛 3 天、夜间加重，深龋穿髓，拟根管治疗"></textarea>
        <div class="pc-form__hint" style="margin-top:8px">填写关键描述后点右上角「AI 生成病历」，或按 ⌘/Ctrl + Enter；AI 会生成/润色病历并给出辅助诊断建议，结果需医生核对后才会写入。</div>
      </div>
    </div>

    <div class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("file")} 病历内容</div>
        <span class="pc-form__hint">带 * 为归档必填</span>
      </div>
      <div class="pc-card__body">
        <div class="pc-form">
          <div class="pc-field pc-field--full pc-form__section">主诉与病史</div>
          <div class="pc-field pc-field--full">
            <label>主诉 <span style="color:#d92d20">*</span></label>
            <textarea class="pc-input" id="fChief" rows="2" maxlength="300" placeholder="例如：右下后牙冷热刺激痛 3 天，夜间加重">${escapeHTML(c.chiefComplaint || "")}</textarea>
          </div>
          <div class="pc-field">
            <label>既往史</label>
            <textarea class="pc-input" id="fPast" rows="2" maxlength="500" placeholder="例如：高血压 5 年，规律服药">${escapeHTML(c.pastHistory || "")}</textarea>
          </div>
          <div class="pc-field">
            <label>过敏史</label>
            <textarea class="pc-input" id="fAllergy" rows="2" maxlength="500" placeholder="例如：青霉素过敏；或填「否认药物过敏」">${escapeHTML(allergyValue)}</textarea>
            <div class="pc-form__hint" id="allergyHint"></div>
          </div>
          <div class="pc-field pc-field--full">
            <label>口腔检查</label>
            <textarea class="pc-input" id="fOral" rows="2" maxlength="800" placeholder="牙位：36 牙合面深龋…；牙周：…；黏膜：…；咬合：…">${escapeHTML(c.oralExam || "")}</textarea>
          </div>
          <div class="pc-field pc-field--full">
            <label>影像学检查</label>
            <textarea class="pc-input" id="fImaging" rows="2" maxlength="500" placeholder="X 光 / CBCT 所见，如：36 根尖周低密度影…">${escapeHTML(c.imagingExam || "")}</textarea>
          </div>

          <div class="pc-field pc-field--full pc-form__section">诊断</div>
          <div class="pc-field">
            <label>诊断 <span style="color:#d92d20">*</span></label>
            <input class="pc-input" id="fDiag" maxlength="100" placeholder="例如：36 牙慢性牙髓炎" value="${escapeHTML(c.diagnosis || "")}" />
            <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:8px" id="diagChips">
              ${["龋齿", "牙髓炎", "根尖周炎", "牙周炎", "牙列不齐", "牙缺失", "智齿冠周炎"].map((d) => `<button class="chip chip--dept" type="button" data-diag="${d}">${d}</button>`).join("")}
            </div>
            <div class="pc-form__hint">AI 辅助诊断候选在下方结果卡中，需逐个点击「采用为诊断」后才会写入。</div>
          </div>
          <div class="pc-field">
            <label>临床诊断</label>
            <textarea class="pc-input" id="fClinical" rows="2" maxlength="500" placeholder="例如：36 牙合面深龋，探及穿髓点，冷测激发痛（++）">${escapeHTML(c.clinicalDiagnosis || "")}</textarea>
          </div>

          <div class="pc-field pc-field--full pc-form__section">治疗与医嘱</div>
          <div class="pc-field pc-field--full">
            <label>治疗计划 <span style="color:#d92d20">*</span></label>
            <textarea class="pc-input" id="fPlan" rows="3" maxlength="800" placeholder="1. 局麻下 36 牙根管治疗；2. 术后 1 周评估，行全瓷冠修复">${escapeHTML(c.treatmentPlan || "")}</textarea>
          </div>
          <div class="pc-field pc-field--full">
            <label>处置记录</label>
            <textarea class="pc-input" id="fTreatment" rows="2" maxlength="800" placeholder="记录本次实际处置，如：36 开髓、拔髓、根管预备…">${escapeHTML(c.treatmentRecord || "")}</textarea>
          </div>
          <div class="pc-field pc-field--full">
            <label>医嘱</label>
            <textarea class="pc-input" id="fAdvice" rows="2" maxlength="500" placeholder="避免患侧咀嚼硬物；如出现肿胀、发热请及时复诊">${escapeHTML(c.advice || "")}</textarea>
          </div>
        </div>
      </div>
    </div>

    <div id="aiCasePanel"></div>`;

  document.querySelectorAll('input[type="date"], input[type="datetime-local"]').forEach((el) => {
    el.addEventListener("focus", () => {
      el.scrollIntoView({ block: "center" });
    });
  });

  document.getElementById("fPatient").addEventListener("change", () => fillPatientHint(true));
  document.getElementById("fAllergy").addEventListener("input", updatePatientBar);
  fillPatientHint(false);

  document.getElementById("templateChips").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-template]");
    if (!btn) return;
    state.template = btn.dataset.template;
    document.querySelectorAll("#templateChips .chip").forEach((x) => x.classList.toggle("is-active", x === btn));
  });

  document.getElementById("diagChips").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-diag]");
    if (!btn) return;
    const input = document.getElementById("fDiag");
    const val = input.value.trim();
    input.value = val ? `${val} / ${btn.dataset.diag}` : btn.dataset.diag;
    input.focus();
  });

  document.getElementById("aiQuickBtn").addEventListener("click", runCaseAi);
  document.getElementById("fKeyPoints").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      runCaseAi(e);
    }
  });
  document.getElementById("saveDraft").addEventListener("click", () => save("DRAFT"));
  document.getElementById("archiveBtn").addEventListener("click", () => save("ARCHIVED"));
}

function patientOption(pid) {
  return state.patients.find((p) => Number(p.id) === Number(pid)) || {};
}

function selectedPatient() {
  const el = document.getElementById("fPatient");
  return el ? patientOption(el.value) : {};
}

function fillPatientHint(overwriteAllergy = false) {
  const p = selectedPatient();
  const input = document.getElementById("fAllergy");
  if (overwriteAllergy && input) {
    input.value = p.allergy || "";
  }
  const hint = document.getElementById("allergyHint");
  if (hint) {
    hint.textContent = `${p.allergy ? `患者档案过敏史：${p.allergy}` : "患者档案未登记过敏史"}；此处修改仅写入本次病历，不回写档案`;
    hint.style.color = p.allergy ? "#b45309" : "";
  }
  updatePatientBar();
}

function updatePatientBar() {
  const el = document.getElementById("casePatientBar");
  if (!el) return;
  const p = selectedPatient();
  const c = state.caseData || {};
  const name = p.name || c.patientName || "";
  const gender = p.gender ?? c.patientGender ?? 0;
  const birthday = p.birthday || c.patientBirthday || "";
  const phone = p.phone || c.patientPhone || "";
  const allergyInput = document.getElementById("fAllergy");
  const allergy = (allergyInput ? allergyInput.value : c.allergyHistory || p.allergy || "").trim();
  const visitCount = c.visitCount ? `第 ${c.visitCount} 次就诊` : "本次就诊";
  const initial = (name || "?").slice(0, 1);
  el.innerHTML = `
    <div class="case-patient-bar">
      <div class="case-patient-bar__avatar">${escapeHTML(initial)}</div>
      <div style="min-width:0">
        <div class="case-patient-bar__name">${escapeHTML(name || "未选择患者")}
          <span class="tag tag--slash">${escapeHTML(genderText(gender))}${birthday ? ` · ${escapeHTML(ageText(birthday))}` : ""}</span>
        </div>
        <div class="case-patient-bar__meta">${phone ? `手机尾号 ${escapeHTML(String(phone).slice(-4))} · ` : ""}${escapeHTML(visitCount)}${allergy ? ` · <span class="case-patient-bar__warn">过敏史：${escapeHTML(allergy)} ⚠</span>` : " · 过敏史未登记"}</div>
      </div>
    </div>`;
}

function genderText(g) {
  return g === 1 ? "男" : g === 2 ? "女" : "性别未登记";
}

function ageText(birthday) {
  if (!birthday) return "年龄未登记";
  const b = new Date(`${birthday}T00:00:00`);
  if (Number.isNaN(b.getTime())) return "年龄未登记";
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return `${a} 岁`;
}

async function save(status) {
  if (state.saving) return;
  const payload = {
    id: state.caseData?.id || null,
    patientId: Number(document.getElementById("fPatient").value),
    appointmentId: appointmentId || state.caseData?.appointmentId || null,
    visitDate: document.getElementById("fDate").value,
    chiefComplaint: document.getElementById("fChief").value.trim(),
    pastHistory: document.getElementById("fPast").value.trim(),
    allergyHistory: document.getElementById("fAllergy").value.trim(),
    oralExam: document.getElementById("fOral").value.trim(),
    imagingExam: document.getElementById("fImaging").value.trim(),
    diagnosis: document.getElementById("fDiag").value.trim(),
    clinicalDiagnosis: document.getElementById("fClinical").value.trim(),
    treatmentPlan: document.getElementById("fPlan").value.trim(),
    treatmentRecord: document.getElementById("fTreatment").value.trim(),
    advice: document.getElementById("fAdvice").value.trim(),
    nextVisit: document.getElementById("fNext").value ? document.getElementById("fNext").value.replace("T", " ") : "",
    template: state.template,
    aiUsed: state.aiUsed,
    aiModel: state.aiModel,
    aiTemplate: state.aiTemplate,
    status,
  };
  if (!payload.patientId) return toast("请选择患者", "warn");
  if (status === "ARCHIVED") {
    if (!payload.chiefComplaint) return toast("请填写主诉", "warn");
    if (!payload.diagnosis) return toast("请填写诊断", "warn");
    if (!payload.treatmentPlan) return toast("请填写治疗计划", "warn");
  }
  state.saving = true;
  const btns = [document.getElementById("saveDraft"), document.getElementById("archiveBtn")];
  btns.forEach((b) => (b.disabled = true));
  try {
    const saved = await API.saveDoctorCase(payload);
    toast(status === "ARCHIVED" ? "病例已归档，可前往详情页导出 PDF" : "草稿已保存");
    if (status === "ARCHIVED") {
      setTimeout(() => location.assign(`/doctor/case.html?id=${saved.id}`), 500);
    } else {
      setTimeout(() => location.assign(`/doctor/case-edit.html?id=${saved.id}`), 400);
    }
  } catch (e) {
    toast(e.message || "保存失败", "err", 3200);
    state.saving = false;
    btns.forEach((b) => (b.disabled = false));
  }
}

function today() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/* ---------------- AI 生成病历 + 辅助诊断 ---------------- */
const AI_FIELD_LABELS = {
  chiefComplaint: "主诉",
  pastHistory: "既往史",
  allergyHistory: "过敏史",
  oralExam: "口腔检查",
  imagingExam: "影像学检查",
  clinicalDiagnosis: "临床诊断",
  treatmentPlan: "治疗计划",
  treatmentRecord: "处置记录",
  advice: "医嘱",
};
const AI_FIELD_INPUTS = {
  chiefComplaint: "fChief",
  pastHistory: "fPast",
  allergyHistory: "fAllergy",
  oralExam: "fOral",
  imagingExam: "fImaging",
  clinicalDiagnosis: "fClinical",
  treatmentPlan: "fPlan",
  treatmentRecord: "fTreatment",
  advice: "fAdvice",
};

function readCaseFields() {
  const pick = (id) => document.getElementById(id)?.value.trim() || "";
  return {
    chiefComplaint: pick("fChief"),
    pastHistory: pick("fPast"),
    allergyHistory: pick("fAllergy"),
    oralExam: pick("fOral"),
    imagingExam: pick("fImaging"),
    diagnosis: pick("fDiag"),
    clinicalDiagnosis: pick("fClinical"),
    treatmentPlan: pick("fPlan"),
    treatmentRecord: pick("fTreatment"),
    advice: pick("fAdvice"),
  };
}

const AI_TRIGGER_IDS = ["aiQuickBtn"];

async function runCaseAi(evt) {
  if (state.aiLoading) return;
  const panel = document.getElementById("aiCasePanel");
  const triggers = AI_TRIGGER_IDS.map((id) => document.getElementById(id)).filter(Boolean);
  const clicked =
    evt && evt.currentTarget && triggers.includes(evt.currentTarget) ? evt.currentTarget : triggers[0];
  if (!clicked) return;

  const fields = readCaseFields();
  const keyPoints = document.getElementById("fKeyPoints")?.value.trim() || "";
  const patientId = Number(document.getElementById("fPatient").value);
  if (!patientId) return toast("请先选择患者", "warn");
  if (!fields.chiefComplaint && !fields.diagnosis && !fields.treatmentPlan && !keyPoints) {
    return toast("请先填写主诉、诊断、治疗计划或快速描述", "warn");
  }

  state.aiLoading = true;
  const old = clicked.innerHTML;
  triggers.forEach((b) => (b.disabled = true));
  clicked.innerHTML = `${icon("refresh")} 生成中…`;
  panel.innerHTML = `<div class="pc-card"><div class="pc-card__body">
    <div class="ai-case-loading"><span></span><span></span><span></span>
      <p>正在生成规范病历与辅助诊断建议…</p></div></div></div>`;
  panel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  try {
    const res = await API.caseOptimize({
      patientId,
      visitDate: document.getElementById("fDate").value,
      template: state.template,
      keyPoints,
      caseId: state.caseData?.id || null,
      fields,
    });
    state.aiResult = res;
    renderAiResult(res, res.original || fields);
    toast(res.degraded ? "AI 服务暂不可用，已使用本地模板" : "生成完成，请核对后采用", res.degraded ? "warn" : "ok");
  } catch (e) {
    panel.innerHTML = "";
    toast(e.message || "生成失败", "err", 3200);
  } finally {
    state.aiLoading = false;
    triggers.forEach((b) => (b.disabled = false));
    clicked.innerHTML = old;
  }
}

function renderAiResult(res, origin) {
  const panel = document.getElementById("aiCasePanel");
  const f = res.fields || {};
  const a = res.analysis || {};
  const score = toNum(a.completeness);
  const engineLabel = res.degraded
    ? "本地模板（降级）"
    : res.engine === "openai"
      ? "AI 模型"
      : res.engine === "openclaw"
        ? "OpenClaw"
        : "本地模板";
  const changed = Object.keys(AI_FIELD_LABELS).filter(
    (k) => String(f[k] || "").trim() && String(f[k] || "").trim() !== String(origin[k] || "").trim()
  );
  const candidates = asArray(a.diagnosisCandidates);
  const missing = asArray(a.missing);
  const risks = asArray(a.risks);
  const suggestions = asArray(a.suggestions);

  panel.innerHTML = `
    <div class="pc-card ai-case-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("sparkle")} AI 生成结果
          <span class="tag tag--brand" style="margin-left:8px" title="${escapeHTML(res.model || "")}">${escapeHTML(engineLabel)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
          <span class="ai-case-score">完整性 <b>${score}</b> / 100</span>
          <button class="btn btn--ghost btn--sm" id="aiDiscard">忽略</button>
          ${changed.length ? `<button class="btn btn--primary btn--sm" id="aiApplyAll">全部采用（${changed.length} 项）</button>` : ""}
        </div>
      </div>
      <div class="pc-card__body">
        ${res.degraded ? `<div class="pc-tip pc-tip--warn" style="margin-bottom:12px">${icon("alert")}<span>AI 服务暂不可用，以下为本地模板结果${res.degradeReason ? `：${escapeHTML(res.degradeReason)}` : ""}</span></div>` : ""}

        <div class="ai-dx">
          <div class="ai-dx__head">
            <div class="ai-dx__title">${icon("stethoscope")} AI 辅助诊断建议</div>
            <span class="tag tag--outline">仅供辅助 · 需医生确认</span>
          </div>
          ${
            candidates.length
              ? `<div class="ai-dx__list">${candidates
                  .map(
                    (d, i) => `<div class="ai-dx__item">
                      <div class="ai-dx__main">
                        <div class="ai-dx__name">${escapeHTML(d.name || "")}</div>
                        <div class="ai-dx__reason">${escapeHTML(d.rationale || "")}</div>
                        <div class="ai-dx__meta">置信度：${escapeHTML(d.confidence || "未标注")}${d.source === "local-rule" ? " · 本地规则" : d.source === "doctor" ? " · 医生已填" : " · AI"}</div>
                      </div>
                      <button class="pc-link" data-dx="${i}">采用为诊断</button>
                    </div>`
                  )
                  .join("")}</div>`
              : `<p class="t-xs" style="color:var(--text-4);margin:10px 0 0">暂无辅助诊断建议（信息不足或模型未返回）</p>`
          }
          <div class="ai-dx__hint">不会自动写入诊断；点击「采用为诊断」后才写入诊断字段，医生仍可修改。</div>
        </div>

        <div class="ai-case-grid" style="margin-top:14px">
          ${Object.entries(AI_FIELD_LABELS)
            .map(([k, label]) => {
              const before = String(origin[k] || "").trim();
              const after = String(f[k] || "").trim();
              if (!after) return "";
              const isChanged = after !== before;
              const badge = isChanged ? (before ? "已润色" : "AI 补全") : "无变化";
              return `<div class="ai-case-row ${isChanged ? "is-changed" : ""}">
                <div class="ai-case-row__head">
                  <span class="ai-case-row__label">${label}
                    <span class="tag tag--outline" style="margin-left:6px">${badge}</span>
                  </span>
                  ${isChanged ? `<button class="pc-link" data-apply="${k}">采用</button>` : `<span class="t-xs" style="color:var(--text-4)">无变化</span>`}
                </div>
                ${isChanged && before ? `<div class="ai-case-row__before">${escapeHTML(before)}</div>` : ""}
                <div class="ai-case-row__after">${escapeHTML(after)}</div>
              </div>`;
            })
            .join("")}
        </div>

        <div class="ai-case-analysis">
          <div class="ai-case-analysis__col">
            <div class="ai-case-analysis__title">${icon("file")} 缺项提醒</div>
            ${missing.length ? `<ul>${missing.map((x) => `<li>${escapeHTML(x)}</li>`).join("")}</ul>` : `<p class="t-xs" style="color:var(--text-4)">关键要素较完整</p>`}
          </div>
          <div class="ai-case-analysis__col">
            <div class="ai-case-analysis__title">${icon("alert")} 风险提示</div>
            ${risks.length ? `<ul>${risks.map((x) => `<li>${escapeHTML(x)}</li>`).join("")}</ul>` : `<p class="t-xs" style="color:var(--text-4)">暂未识别到明显风险</p>`}
          </div>
          <div class="ai-case-analysis__col">
            <div class="ai-case-analysis__title">${icon("info")} 完善建议</div>
            ${suggestions.length ? `<ul>${suggestions.map((x) => `<li>${escapeHTML(x)}</li>`).join("")}</ul>` : `<p class="t-xs" style="color:var(--text-4)">暂无更多建议</p>`}
          </div>
        </div>
        <div class="pc-form__hint" style="margin-top:12px">
          AI 生成内容与辅助诊断候选仅供参考，需医生核对后采用；未采用的诊断不会写入病历，也不会进入 PDF。
        </div>
      </div>
    </div>`;

  panel.querySelector("#aiDiscard")?.addEventListener("click", () => {
    panel.innerHTML = "";
    state.aiResult = null;
  });

  panel.querySelector("#aiApplyAll")?.addEventListener("click", () => {
    changed.forEach((k) => applyFieldValue(k, f[k]));
    panel.querySelectorAll("[data-apply]").forEach((b) => {
      b.textContent = "已采用";
      b.classList.add("is-done");
    });
    markAiUsed(res);
    const btn = panel.querySelector("#aiApplyAll");
    if (btn) {
      btn.textContent = "已全部采用";
      btn.disabled = true;
    }
    toast(`已全部采用（${changed.length} 项），请核对后保存`);
  });

  panel.querySelectorAll("[data-apply]").forEach((b) => {
    b.addEventListener("click", () => {
      const k = b.dataset.apply;
      applyFieldValue(k, f[k]);
      b.textContent = "已采用";
      b.classList.add("is-done");
      markAiUsed(res);
      toast(`已采用「${AI_FIELD_LABELS[k]}」`);
    });
  });

  panel.querySelectorAll("[data-dx]").forEach((b) => {
    b.addEventListener("click", () => {
      const d = candidates[Number(b.dataset.dx)];
      if (!d || !d.name) return;
      const diag = document.getElementById("fDiag");
      diag.value = d.name;
      diag.focus();
      b.textContent = "已采用";
      b.classList.add("is-done");
      markAiUsed(res);
      toast("已写入诊断，请结合临床核对");
    });
  });
}

function applyFieldValue(key, value) {
  const el = document.getElementById(AI_FIELD_INPUTS[key]);
  if (el) el.value = value == null ? "" : String(value);
}

function markAiUsed(res) {
  state.aiUsed = true;
  state.aiModel = res.model || state.aiModel;
  const a = res.analysis || {};
  state.aiTemplate = a.template || state.aiTemplate;
}

function asArray(v) {
  if (Array.isArray(v)) return v;
  if (v == null || v === "") return [];
  return [v];
}

function toNum(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
