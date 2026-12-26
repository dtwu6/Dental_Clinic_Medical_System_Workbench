import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initPcShell, pcConfirm, icon, escapeHTML, toast } from "../core/pc.js";

const user = await boot({ role: "ADMIN" });
const params = new URLSearchParams(location.search);
const id = params.get("id");
const state = { admin: null, saving: false };

if (user) {
  let loadError = "";
  if (id) {
    try {
      state.admin = await API.getAdmin(id);
    } catch (e) {
      loadError = e.message;
    }
  }
  await initPcShell({
    role: "ADMIN",
    module: "admins",
    active: id ? "admins" : "admin-create",
    user,
  });
  if (loadError) {
    document.getElementById("content").innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">无法编辑该管理员</div><div class="pc-empty__desc">${escapeHTML(loadError)}</div><a class="btn btn--soft btn--sm" href="/admin/admins.html" style="margin-top:12px">返回列表</a></div></div>`;
  } else {
    render();
  }
}

function render() {
  const a = state.admin;
  const isEdit = !!a;
  const locked = a && (a.isSelf || a.isOwner);
  const content = document.getElementById("content");
  content.innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>${isEdit ? "编辑管理员" : "新增管理员"}</h1>
        <p>${isEdit ? "登录名不可修改；权限与其他管理员完全一致" : "创建后可立即登录管理员端，权限与 admin 完全一致"}</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/admin/admins.html">返回列表</a>
        ${isEdit && !a.isSelf && !a.isOwner ? `<button class="btn btn--danger btn--sm" id="delBtn">删除</button>` : ""}
        <button class="btn btn--primary btn--sm" id="saveBtn">${isEdit ? "保存修改" : "创建管理员"}</button>
      </div>
    </div>

    <div class="pc-tip" style="margin-bottom:16px">
      ${icon("shield")}
      <span>${isEdit ? `正在编辑：${escapeHTML(a.realName)}（${escapeHTML(a.username)}）` : "所有管理员拥有完全相同的权限"}；超级管理员（admin）受保护，不可停用或删除。</span>
    </div>

    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("user")} 账号信息</div>
        ${isEdit ? `<span class="tag ${a.status === 1 ? "tag--done" : "tag--cancel"}">${a.status === 1 ? "启用" : "已停用"}</span>` : ""}
      </div>
      <div class="pc-card__body">
        <div class="pc-form">
          <div class="pc-field">
            <label>登录名 ${isEdit ? "" : '<span style="color:#d92d20">*</span>'}</label>
            <input class="pc-input" id="fUsername" maxlength="20" value="${escapeHTML(a?.username || "")}" ${isEdit ? "disabled" : ""} placeholder="4–20 位，字母开头" />
            ${isEdit ? `<div class="pc-form__hint">登录名创建后不可修改</div>` : ""}
          </div>
          <div class="pc-field">
            <label>姓名 <span style="color:#d92d20">*</span></label>
            <input class="pc-input" id="fName" maxlength="16" value="${escapeHTML(a?.realName || "")}" placeholder="2–16 个字符" />
          </div>
          <div class="pc-field">
            <label>手机号 / 座机 <span style="color:#d92d20">*</span></label>
            <input class="pc-input" id="fPhone" maxlength="20" value="${escapeHTML(a?.phone || "")}" placeholder="用于登录与联系" />
          </div>
          <div class="pc-field">
            <label>备注</label>
            <input class="pc-input" id="fRemark" maxlength="50" value="${escapeHTML(a?.remark || "")}" placeholder="如：运营负责人 / 前台主管" />
          </div>
          ${
            isEdit
              ? `<div class="pc-field">
                  <label>账号状态</label>
                  <div class="pc-switch-field">
                    <button class="switch ${a.status === 1 ? "is-on" : ""}" id="fStatus" type="button" ${locked ? "disabled" : ""}></button>
                    <span style="font-size:12.5px;color:var(--text-4)" id="statusHint">${
                      a.isSelf
                        ? "当前登录账号不可停用"
                        : a.isOwner
                          ? "超级管理员不可停用"
                          : a.status === 1
                            ? "启用（可登录）"
                            : "已停用（不可登录）"
                    }</span>
                  </div>
                </div>`
              : `<div class="pc-field">
                  <label>初始密码 <span style="color:#d92d20">*</span></label>
                  <input class="pc-input" id="fPassword" type="password" maxlength="20" placeholder="8–20 位，含字母与数字" />
                  <div class="pc-form__hint">创建后请提醒对方登录并修改密码</div>
                </div>`
          }
        </div>
        <div class="pc-form__err" id="formErr" style="margin-top:12px"></div>
      </div>
    </section>`;

  document.getElementById("saveBtn").addEventListener("click", save);
  document.getElementById("delBtn")?.addEventListener("click", remove);
  const sw = document.getElementById("fStatus");
  sw?.addEventListener("click", () => {
    if (sw.disabled) return;
    const on = sw.classList.toggle("is-on");
    document.getElementById("statusHint").textContent = on ? "启用（可登录）" : "已停用（不可登录）";
  });
}

async function save() {
  if (state.saving) return;
  const a = state.admin;
  const err = document.getElementById("formErr");
  err.textContent = "";
  const payload = {
    realName: document.getElementById("fName").value.trim(),
    phone: document.getElementById("fPhone").value.trim(),
    remark: document.getElementById("fRemark").value.trim(),
  };
  if (!a) {
    payload.username = document.getElementById("fUsername").value.trim();
    payload.password = document.getElementById("fPassword").value;
    if (!payload.username) return (err.textContent = "请输入登录名");
    if (!payload.password) return (err.textContent = "请输入初始密码");
  }
  if (!payload.realName) return (err.textContent = "请输入姓名");
  if (!payload.phone) return (err.textContent = "请输入手机号");

  const btn = document.getElementById("saveBtn");
  state.saving = true;
  btn.disabled = true;
  btn.textContent = "保存中…";
  try {
    if (a) {
      await API.updateAdmin(a.id, payload);
      const sw = document.getElementById("fStatus");
      if (sw && !sw.disabled) {
        const next = sw.classList.contains("is-on") ? 1 : 0;
        if (next !== a.status) await API.setAdminStatus(a.id, next);
      }
      toast("已保存");
    } else {
      await API.createAdmin(payload);
      toast("管理员已创建");
    }
    setTimeout(() => location.assign("/admin/admins.html"), 600);
  } catch (e) {
    state.saving = false;
    btn.disabled = false;
    btn.textContent = a ? "保存修改" : "创建管理员";
    err.textContent = e.message;
  }
}

async function remove() {
  const a = state.admin;
  const ok = await pcConfirm({
    title: `删除管理员「${escapeHTML(a.realName)}」？`,
    desc: "删除后该账号立即失效且不可恢复，历史操作日志会保留。",
    okText: "确认删除",
    danger: true,
  });
  if (!ok) return;
  try {
    await API.deleteAdmin(a.id);
    toast("管理员已删除");
    setTimeout(() => location.assign("/admin/admins.html"), 500);
  } catch (e) {
    toast(e.message, "err");
  }
}
