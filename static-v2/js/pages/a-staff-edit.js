import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initPcShell, icon, escapeHTML, toast } from "../core/pc.js";

const user = await boot({ role: "ADMIN" });
const id = new URLSearchParams(location.search).get("id");
const state = { depts: [], staff: null, saving: false };

if (user) {
  await initPcShell({ role: "ADMIN", module: "staff", active: "staff", user });
  initForm();
}

async function initForm() {
  try {
    if (id) {
      const staff = await API.getStaff(id);
      state.staff = staff;
      state.depts = staff.depts || [];
      render(staff);
    } else {
      const res = await API.listStaff({ page: 1, size: 1 });
      state.depts = res.depts || [];
      render(null);
    }
  } catch (e) {
    document.getElementById("content").innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div></div>`;
  }
}

function render(s) {
  const isEdit = !!s;
  const depts = state.depts;
  const content = document.getElementById("content");
  content.innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>${isEdit ? "编辑医护" : "新增医护"}</h1>
        <p>${isEdit ? "修改档案会同步到会员端医生介绍；登录名不可修改" : "创建账号后即可在「医护管理」中安排排班（M3）"}</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/admin/staff.html">返回列表</a>
        <button class="btn btn--primary btn--sm" id="saveBtn">${isEdit ? "保存修改" : "创建医护"}</button>
      </div>
    </div>

    <div class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("user")} 档案信息</div>
        ${isEdit ? `<span class="tag ${s.status === 1 ? "tag--done" : "tag--cancel"}">${s.status === 1 ? "在岗" : "已停用"}</span>` : ""}
      </div>
      <div class="pc-card__body">
        <div class="pc-form">
          <div class="pc-field">
            <label>登录名 ${isEdit ? "" : '<span style="color:#d92d20">*</span>'}</label>
            <input class="pc-input" id="fUsername" value="${escapeHTML(s?.username || "")}" ${isEdit ? "disabled" : ""} placeholder="4–20 位字母、数字或下划线" />
          </div>
          <div class="pc-field">
            <label>姓名 <span style="color:#d92d20">*</span></label>
            <input class="pc-input" id="fName" value="${escapeHTML(s?.name || "")}" maxlength="16" />
          </div>
          <div class="pc-field">
            <label>性别</label>
            <select class="pc-select" id="fGender">
              <option value="1" ${s?.gender !== 2 ? "selected" : ""}>男</option>
              <option value="2" ${s?.gender === 2 ? "selected" : ""}>女</option>
            </select>
          </div>
          <div class="pc-field">
            <label>出生日期</label>
            <input class="pc-input" type="date" id="fBirthday" value="${escapeHTML(s?.birthday || "")}" />
          </div>
          <div class="pc-field">
            <label>手机号 <span style="color:#d92d20">*</span></label>
            <input class="pc-input" id="fPhone" value="${escapeHTML(s?.phone || "")}" maxlength="11" />
          </div>
          <div class="pc-field">
            <label>证件号</label>
            <input class="pc-input" id="fIdCard" value="${escapeHTML(s?.idCard || "")}" maxlength="18" />
          </div>
          <div class="pc-field">
            <label>民族</label>
            <input class="pc-input" id="fNation" value="${escapeHTML(s?.nation || "汉族")}" maxlength="16" />
          </div>
          <div class="pc-field">
            <label>政治面貌</label>
            <select class="pc-select" id="fPolitics">
              ${["群众", "党员", "团员", "其他"].map((p) => `<option ${s?.politics === p ? "selected" : ""}>${p}</option>`).join("")}
            </select>
          </div>
          <div class="pc-field">
            <label>科室 <span style="color:#d92d20">*</span></label>
            <select class="pc-select" id="fDept">
              ${depts.map((d) => `<option value="${d.id}" ${s?.deptId === d.id ? "selected" : ""}>${d.name}</option>`).join("")}
            </select>
          </div>
          <div class="pc-field">
            <label>职称</label>
            <select class="pc-select" id="fTitle">
              ${["主任医师", "副主任医师", "主治医师", "医师", "助理医师"].map((t) => `<option ${s?.title === t ? "selected" : ""}>${t}</option>`).join("")}
            </select>
          </div>
          <div class="pc-field">
            <label>学历</label>
            <select class="pc-select" id="fEducation">
              ${["博士", "硕士", "本科", "大专"].map((e) => `<option ${s?.education === e ? "selected" : ""}>${e}</option>`).join("")}
            </select>
          </div>
          <div class="pc-field">
            <label>工作年限</label>
            <input class="pc-input" id="fYears" type="number" min="0" max="60" value="${s?.years ?? 0}" />
          </div>
          <div class="pc-field pc-field--full" style="grid-column:1/-1">
            <label>擅长领域（用逗号分隔，最多 5 个）</label>
            <input class="pc-input" id="fSpecialty" value="${escapeHTML((s?.specialty || []).join("，"))}" placeholder="例如：显微根管，根管再治疗，嵌体修复" />
          </div>
          <div class="pc-field pc-field--full" style="grid-column:1/-1">
            <label>个人简介</label>
            <textarea class="pc-input" id="fIntro" rows="3" maxlength="500" placeholder="会员端医生详情页展示">${escapeHTML(s?.intro || "")}</textarea>
          </div>
          ${
            isEdit
              ? `<div class="pc-field">
                  <label>账号状态</label>
                  <div class="pc-switch-field">
                    <button class="switch ${s.status === 1 ? "is-on" : ""}" id="fStatus" type="button" aria-label="切换状态"></button>
                    <span style="font-size:13px;color:var(--text-3)" id="statusText">${s.status === 1 ? "在岗（会员端可见）" : "已停用（会员端不展示）"}</span>
                  </div>
                </div>`
              : `<div class="pc-field">
                  <label>初始密码 <span style="color:#d92d20">*</span></label>
                  <input class="pc-input" id="fPassword" type="password" placeholder="8–20 位，含字母与数字" />
                </div>`
          }
        </div>
      </div>
    </div>`;

  if (isEdit) {
    const sw = document.getElementById("fStatus");
    sw.addEventListener("click", () => {
      const on = sw.classList.toggle("is-on");
      document.getElementById("statusText").textContent = on ? "在岗（会员端可见）" : "已停用（会员端不展示）";
    });
  }
  document.getElementById("saveBtn").addEventListener("click", save);
}

async function save() {
  if (state.saving) return;
  const s = state.staff;
  const payload = {
    username: document.getElementById("fUsername").value.trim(),
    name: document.getElementById("fName").value.trim(),
    gender: Number(document.getElementById("fGender").value),
    birthday: document.getElementById("fBirthday").value,
    phone: document.getElementById("fPhone").value.trim(),
    idCard: document.getElementById("fIdCard").value.trim(),
    nation: document.getElementById("fNation").value.trim(),
    politics: document.getElementById("fPolitics").value,
    deptId: Number(document.getElementById("fDept").value),
    title: document.getElementById("fTitle").value,
    education: document.getElementById("fEducation").value,
    years: Number(document.getElementById("fYears").value || 0),
    specialty: document
      .getElementById("fSpecialty")
      .value.split(/[，,]/)
      .map((x) => x.trim())
      .filter(Boolean)
      .slice(0, 5),
    intro: document.getElementById("fIntro").value.trim(),
  };
  if (!s) payload.password = document.getElementById("fPassword").value;
  if (!payload.name) return toast("请输入姓名", "warn");
  if (!/^1\d{10}$/.test(payload.phone)) return toast("请输入 11 位手机号", "warn");
  if (!s && !payload.username) return toast("请输入登录名", "warn");

  const btn = document.getElementById("saveBtn");
  state.saving = true;
  btn.disabled = true;
  btn.textContent = "保存中…";
  try {
    if (s) {
      await API.updateStaff(s.id, payload);
      const sw = document.getElementById("fStatus");
      const next = sw.classList.contains("is-on") ? 1 : 0;
      if (next !== s.status) await API.setStaffStatus(s.id, next);
      toast("已保存");
    } else {
      await API.createStaff(payload);
      toast("医护已创建");
    }
    setTimeout(() => location.assign("/admin/staff.html"), 600);
  } catch (e) {
    state.saving = false;
    btn.disabled = false;
    btn.textContent = s ? "保存修改" : "创建医护";
    toast(e.message || "保存失败", "err", 3200);
  }
}
