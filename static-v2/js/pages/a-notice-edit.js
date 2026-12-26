import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initPcShell, icon, escapeHTML, toast } from "../core/pc.js";

const user = await boot({ role: "ADMIN" });
const params = new URLSearchParams(location.search);
const id = params.get("id");
const state = { notice: null, saving: false };

if (user) {
  let err = "";
  if (id) {
    try {
      state.notice = await API.getAdminNotice(id);
    } catch (e) {
      err = e.message;
    }
  }
  await initPcShell({ role: "ADMIN", module: "notices", active: "notices", user });
  if (err) {
    document.getElementById("content").innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">无法编辑该公告</div><div class="pc-empty__desc">${escapeHTML(err)}</div><a class="btn btn--soft btn--sm" href="/admin/notices.html" style="margin-top:12px">返回列表</a></div></div>`;
  } else {
    render();
  }
}

function render() {
  const n = state.notice;
  const isEdit = !!n;
  const targets = n?.targetList || ["ALL"];
  const content = document.getElementById("content");
  content.innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>${isEdit ? "编辑公告" : "新建公告"}</h1>
        <p>保存为草稿后需「发布」才对目标端可见；摘要留空会自动截取正文前 120 字</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/admin/notices.html">返回列表</a>
        <button class="btn btn--ghost btn--sm" id="previewBtn">${icon("eye")} 预览</button>
        <button class="btn btn--primary btn--sm" id="saveBtn">${isEdit ? "保存修改" : "保存草稿"}</button>
      </div>
    </div>

    ${isEdit ? `<div class="pc-tip" style="margin-bottom:16px">${icon("info")}<span>当前状态：${statusText(n.status)}${n.publishAt ? ` · 发布于 ${escapeHTML(n.publishAt)}` : ""}${n.views ? ` · ${n.views} 次阅读` : ""}</span></div>` : ""}

    <section class="pc-card">
      <div class="pc-card__head"><div class="pc-card__title">${icon("bell")} 公告内容</div></div>
      <div class="pc-card__body">
        <div class="pc-form">
          <div class="pc-field pc-field--full" style="grid-column:1/-1">
            <label>标题 <span style="color:#d92d20">*</span></label>
            <input class="pc-input" id="fTitle" maxlength="60" value="${escapeHTML(n?.title || "")}" placeholder="不超过 60 字" />
            <div class="pc-form__hint"><span id="titleCount">0</span>/60</div>
          </div>
          <div class="pc-field pc-field--full" style="grid-column:1/-1">
            <label>摘要</label>
            <input class="pc-input" id="fSummary" maxlength="120" value="${escapeHTML(n?.summary || "")}" placeholder="留空自动截取正文前 120 字" />
          </div>
          <div class="pc-field pc-field--full" style="grid-column:1/-1">
            <label>目标角色 <span style="color:#d92d20">*</span></label>
            <div class="pc-chip-group" id="fTargets">
              <button type="button" class="pc-chip ${targets.includes("ALL") ? "is-active" : ""}" data-t="ALL">全部</button>
              <button type="button" class="pc-chip ${targets.includes("PATIENT") ? "is-active" : ""}" data-t="PATIENT">会员端</button>
              <button type="button" class="pc-chip ${targets.includes("DOCTOR") ? "is-active" : ""}" data-t="DOCTOR">医护端</button>
            </div>
            <div class="pc-form__hint">选择「全部」时对三端可见；多选时任一匹配即可见</div>
          </div>
          <div class="pc-field pc-field--full" style="grid-column:1/-1">
            <label>正文 <span style="color:#d92d20">*</span></label>
            <div class="rt-toolbar" id="rtToolbar">
              <button type="button" data-cmd="bold" title="加粗"><b>B</b></button>
              <button type="button" data-cmd="italic" title="斜体"><i>I</i></button>
              <button type="button" data-cmd="insertUnorderedList" title="无序列表">• 列表</button>
              <button type="button" data-cmd="insertOrderedList" title="有序列表">1. 列表</button>
              <button type="button" data-cmd="createLink" title="插入链接">🔗 链接</button>
              <button type="button" data-cmd="formatBlock" data-arg="h3" title="小标题">H</button>
              <button type="button" data-cmd="removeFormat" title="清除格式">清除格式</button>
            </div>
            <div class="rt-editor" id="fContent" contenteditable="true" data-placeholder="支持加粗、列表、链接；粘贴纯文本更干净">${n?.content || ""}</div>
            <div class="pc-form__hint">正文会按白名单过滤后展示，禁止脚本与内联事件</div>
          </div>
        </div>
        <div class="pc-form__err" id="formErr" style="margin-top:12px"></div>
      </div>
    </section>`;

  const title = document.getElementById("fTitle");
  const counter = document.getElementById("titleCount");
  const sync = () => (counter.textContent = String(title.value.length));
  title.addEventListener("input", sync);
  sync();

  document.getElementById("fTargets").addEventListener("click", (e) => {
    const b = e.target.closest("[data-t]");
    if (!b) return;
    const isAll = b.dataset.t === "ALL";
    if (isAll) {
      document.querySelectorAll("#fTargets .pc-chip").forEach((x) => x.classList.toggle("is-active", x === b));
      return;
    }
    const all = document.querySelector('#fTargets [data-t="ALL"]');
    all.classList.remove("is-active");
    b.classList.toggle("is-active");
    if (!document.querySelectorAll("#fTargets .pc-chip.is-active").length) all.classList.add("is-active");
  });

  document.getElementById("rtToolbar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cmd]");
    if (!b) return;
    const cmd = b.dataset.cmd;
    const editor = document.getElementById("fContent");
    editor.focus();
    if (cmd === "createLink") {
      const url = window.prompt("输入链接地址（https:// 开头）", "https://");
      if (!url) return;
      document.execCommand("createLink", false, url);
      return;
    }
    if (cmd === "formatBlock") {
      document.execCommand("formatBlock", false, b.dataset.arg || "p");
      return;
    }
    document.execCommand(cmd, false, null);
  });

  document.getElementById("saveBtn").addEventListener("click", () => save(false));
  document.getElementById("previewBtn").addEventListener("click", previewDraft);
}

function statusText(s) {
  return { PUBLISHED: "已发布", DRAFT: "草稿", OFFLINE: "已下架" }[s] || s;
}

function collect() {
  const targets = [...document.querySelectorAll("#fTargets .pc-chip.is-active")].map((b) => b.dataset.t);
  return {
    id: state.notice?.id,
    title: document.getElementById("fTitle").value.trim(),
    summary: document.getElementById("fSummary").value.trim(),
    content: document.getElementById("fContent").innerHTML.trim(),
    targets: targets.length ? targets : ["ALL"],
  };
}

async function save() {
  if (state.saving) return;
  const err = document.getElementById("formErr");
  err.textContent = "";
  const payload = collect();
  if (payload.title.length < 2) return (err.textContent = "请输入标题（2–60 字）");
  if (payload.content.replace(/<[^>]+>/g, "").trim().length < 5) {
    return (err.textContent = "正文至少 5 个字符");
  }
  const btn = document.getElementById("saveBtn");
  state.saving = true;
  btn.disabled = true;
  btn.textContent = "保存中…";
  try {
    const saved = await API.saveAdminNotice(payload);
    toast(state.notice ? "已保存" : "草稿已创建");
    setTimeout(() => location.assign(`/admin/notice-edit.html?id=${saved.id}`), 500);
  } catch (e) {
    state.saving = false;
    btn.disabled = false;
    btn.textContent = state.notice ? "保存修改" : "保存草稿";
    err.textContent = e.message;
  }
}

function previewDraft() {
  const payload = collect();
  if (!payload.title) return toast("请先填写标题", "warn");
  const mask = document.createElement("div");
  mask.className = "pc-mask";
  mask.innerHTML = `
    <div class="pc-modal" style="max-width:420px;background:transparent;box-shadow:none">
      <div class="notice-preview">
        <div class="notice-preview__head">
          <span class="notice-preview__back">${icon("chevronLeft")}</span>
          <span>公告详情</span>
        </div>
        <div class="notice-preview__body">
          <div class="notice-preview__title">${escapeHTML(payload.title)}</div>
          <div class="notice-preview__meta">${new Date().toISOString().slice(0, 10)} · 0 次阅读</div>
          <div class="notice-preview__content">${payload.content}</div>
        </div>
      </div>
      <div style="text-align:center;margin-top:12px"><button class="btn btn--ghost btn--sm" data-close>关闭预览</button></div>
    </div>`;
  document.body.appendChild(mask);
  requestAnimationFrame(() => mask.classList.add("is-open"));
  const close = () => {
    mask.classList.remove("is-open");
    setTimeout(() => mask.remove(), 180);
  };
  mask.addEventListener("click", (e) => {
    if (e.target === mask || e.target.closest("[data-close]")) close();
  });
}