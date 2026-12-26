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
  debounce,
} from "../core/pc.js";
import { putFile, getFile, removeFile, downloadFile, usage, getAccessUrl } from "../core/filestore.js";
import { USE_REMOTE } from "../core/env.js";

const user = await boot({ role: "DOCTOR" });
const state = {
  patientId: 0,
  kind: "",
  keyword: "",
  page: 1,
  size: 12,
  patients: [],
  rows: [],
  counts: {},
  storage: "local",
  urls: new Map(),
};

if (user) {
  await initPcShell({ role: "DOCTOR", active: "media", user });
  await bootPage();
}

async function bootPage() {
  try {
    state.patients = await API.listPatientOptions();
    const preset = Number(new URLSearchParams(location.search).get("patientId")) || 0;
    if (preset && state.patients.some((p) => p.id === preset)) state.patientId = preset;
    renderShell();
    if (state.patientId) document.getElementById("fPatient").value = String(state.patientId);
    await load();
    renderUsage();
  } catch (e) {
    document.getElementById("content").innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div></div>`;
  }
}

function renderShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>影像资料</h1>
        <p>口腔照片、X 光片与病历资料归档；支持图片、视频、Word、PDF 在线预览与 AI 辅助分析</p>
      </div>
      <div class="pc-page-head__actions">
        <button class="btn btn--ghost btn--sm" id="btnDemo">${icon("sparkle")} 生成演示资料</button>
        <button class="btn btn--primary btn--sm" id="btnUpload">${icon("upload")} 上传资料</button>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field" style="min-width:200px">
        <label>患者</label>
        <select class="pc-select" id="fPatient">
          <option value="0">全部患者</option>
          ${state.patients.map((p) => `<option value="${p.id}">${escapeHTML(p.name)} · ${p.phone.slice(-4)}</option>`).join("")}
        </select>
      </div>
      <div class="pc-field">
        <label>类型</label>
        <select class="pc-select" id="fKind">
          <option value="">全部类型</option>
          <option value="PHOTO">口腔照片</option>
          <option value="XRAY">X 光片</option>
          <option value="DOC">病历资料</option>
          <option value="VIDEO">视频</option>
          <option value="OTHER">其他</option>
        </select>
      </div>
      <div class="pc-field">
        <label>关键字</label>
        <input class="pc-input pc-input--wide" id="fKw" placeholder="文件名 / 患者 / 备注" />
      </div>
      <div class="pc-filters__actions">
        <button class="btn btn--primary btn--sm" id="btnSearch">${icon("search")} 查询</button>
        <button class="btn btn--ghost btn--sm" id="btnReset">重置</button>
      </div>
    </div>

    <div class="pc-stats" id="stats"></div>

    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("image")} 资料库</div>
        <span class="t-xs" style="color:var(--text-4)" id="usageHint"></span>
      </div>
      <div id="gridBox"></div>
      <div id="pagerBox"></div>
    </section>`;

  document.getElementById("fPatient").addEventListener("change", () => {
    state.patientId = Number(document.getElementById("fPatient").value);
    state.page = 1;
    load();
  });
  document.getElementById("fKind").addEventListener("change", () => {
    state.kind = document.getElementById("fKind").value;
    state.page = 1;
    load();
  });
  const search = () => {
    state.keyword = document.getElementById("fKw").value.trim();
    state.page = 1;
    load();
  };
  document.getElementById("btnSearch").addEventListener("click", search);
  document.getElementById("fKw").addEventListener("keydown", (e) => e.key === "Enter" && search());
  document.getElementById("fKw").addEventListener("input", debounce(search, 420));
  document.getElementById("btnReset").addEventListener("click", () => {
    document.getElementById("fPatient").value = "0";
    document.getElementById("fKind").value = "";
    document.getElementById("fKw").value = "";
    Object.assign(state, { patientId: 0, kind: "", keyword: "", page: 1 });
    load();
  });
  document.getElementById("btnUpload").addEventListener("click", openUpload);
  document.getElementById("btnDemo").addEventListener("click", generateDemo);
  document.getElementById("gridBox").addEventListener("click", onCardAction);
}

function renderStats() {
  const el = document.getElementById("stats");
  const c = state.counts;
  el.innerHTML = `
    <div class="pc-stat">
      <div class="pc-stat__label">${icon("image")} 资料总数</div>
      <div class="pc-stat__value">${c.total || 0}<small>份</small></div>
      <div class="pc-stat__delta">口腔照片 ${c.photo || 0} · X 光片 ${c.xray || 0}</div>
    </div>
    <div class="pc-stat">
      <div class="pc-stat__label">${icon("sparkle")} 已完成 AI 分析</div>
      <div class="pc-stat__value">${c.analyzed || 0}<small>份</small></div>
      <div class="pc-stat__delta">仅照片与 X 光片支持分析</div>
    </div>
    <div class="pc-stat">
      <div class="pc-stat__label">${icon("user")} 覆盖患者</div>
      <div class="pc-stat__value">${new Set(state.rows.map((r) => r.patientId)).size}<small>位</small></div>
      <div class="pc-stat__delta">当前筛选结果内</div>
    </div>
    <div class="pc-stat">
      <div class="pc-stat__label">${icon("shield")} 存储位置</div>
      <div class="pc-stat__value" style="font-size:18px">${state.storage === "oss" ? "阿里云 OSS" : "本地 IndexedDB"}</div>
      <div class="pc-stat__delta">${state.storage === "oss" ? "私有 Bucket · 预签名直传" : "OSS 未配置；已回退浏览器本地存储"}</div>
    </div>`;
}

async function load() {
  try {
    const data = await API.listDoctorMedia({
      patientId: state.patientId,
      kind: state.kind,
      keyword: state.keyword,
      page: state.page,
      size: state.size,
    });
    state.rows = data.list;
    state.counts = data.counts;
    if (data.storage) state.storage = data.storage;
    renderStats();
    renderGrid(data);
  } catch (e) {
    document.getElementById("gridBox").innerHTML = `<div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div>`;
  }
}

function patientLabelOf(m) {
  if (m.patientLabel) return m.patientLabel;
  const name = m.patientName || "";
  const tail = m.patientPhoneTail || String(m.patientPhone || "").slice(-4);
  if (!name && !tail) return "未关联患者";
  return tail ? `${name}-${tail}` : name;
}

function kindIcon(kind) {
  if (kind === "PHOTO") return "image";
  if (kind === "XRAY") return "file";
  if (kind === "VIDEO") return "video";
  return "clipboard";
}

function renderGrid(data) {
  const box = document.getElementById("gridBox");
  if (!data.list.length) {
    box.innerHTML = `
      <div class="pc-empty" style="padding:64px 24px">
        <div class="pc-empty__title">还没有影像资料</div>
        <div class="pc-empty__desc">点右上角「上传资料」上传口腔照片 / X 光片 / PDF / Word，或先「生成演示资料」试用</div>
      </div>`;
    document.getElementById("pagerBox").innerHTML = "";
    return;
  }
  box.innerHTML = `
    <div class="media-grid">
      ${data.list
        .map(
          (m) => `<article class="media-card" data-id="${m.id}">
        <div class="media-card__thumb" data-preview="${m.id}">
          ${
            ["image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"].includes(m.mime)
              ? `<img alt="${escapeHTML(m.name)}" data-thumb="${m.id}" />`
              : `<div class="media-card__fallback">${icon(kindIcon(m.kind))}<span>${escapeHTML(m.ext.replace(".", "").toUpperCase())}</span></div>`
          }
          <span class="media-card__kind">${escapeHTML(m.kindLabel)}</span>
          ${m.reportId ? `<span class="media-card__badge">${icon("sparkle")} 已分析</span>` : ""}
        </div>
        <div class="media-card__body">
          <div class="media-card__name" title="${escapeHTML(m.name)}">${escapeHTML(m.name)}</div>
          <div class="media-card__patient">${icon("user")} ${escapeHTML(patientLabelOf(m))}</div>
          <div class="media-card__meta">
            <span>${escapeHTML(m.sizeText || "")}</span>
            <span>·</span>
            <span>${dt(m.createdAt).slice(0, 10)}</span>
          </div>
          ${m.note ? `<div class="media-card__note">${escapeHTML(m.note)}</div>` : ""}
          <div class="media-card__ops">
            <button class="pc-link" data-preview="${m.id}">预览</button>
            ${
              ["PHOTO", "XRAY"].includes(m.kind)
                ? `<button class="pc-link" data-analyze="${m.id}">${m.reportId ? "看报告" : "AI 分析"}</button>`
                : ""
            }
            <button class="pc-link" data-download="${m.id}">下载</button>
            <button class="pc-link pc-link--danger" data-del="${m.id}">删除</button>
          </div>
        </div>
      </article>`
        )
        .join("")}
    </div>`;

  loadThumbs(data.list);
  const pagerBox = document.getElementById("pagerBox");
  pagerBox.innerHTML = "";
  if (data.total > state.size) {
    const pages = Math.ceil(data.total / state.size);
    pagerBox.innerHTML = `<div class="pc-pager"><span class="pc-pager__total">共 ${data.total} 份</span>
      <button class="pc-page-btn" data-page="${Math.max(1, state.page - 1)}" ${state.page === 1 ? "disabled" : ""}>‹</button>
      <span style="color:var(--text-3)">第 ${state.page} / ${pages} 页</span>
      <button class="pc-page-btn" data-page="${Math.min(pages, state.page + 1)}" ${state.page === pages ? "disabled" : ""}>›</button></div>`;
    pagerBox.querySelectorAll("[data-page]").forEach((b) =>
      b.addEventListener("click", () => {
        if (b.disabled) return;
        state.page = Number(b.dataset.page);
        load();
      })
    );
  }
}

async function loadThumbs(rows) {
  for (const m of rows) {
    if (!["image/jpeg", "image/png", "image/webp", "image/gif", "image/bmp"].includes(m.mime)) continue;
    const img = document.querySelector(`[data-thumb="${m.id}"]`);
    if (!img) continue;
    try {
      const url = await objectUrlCached(m);
      if (url) img.src = url;
    } catch {
      img.replaceWith(Object.assign(document.createElement("div"), { className: "media-card__fallback", textContent: "无法读取" }));
    }
  }
}

/** OSS 模式返回签名 URL（按 id 缓存，过期由后端重新签发）；本地模式返回 blob: URL */
async function objectUrlCached(m) {
  const cacheKey = m.storage === "oss" ? `oss:${m.id}` : m.fileKey;
  if (state.urls.has(cacheKey)) return state.urls.get(cacheKey);
  let url = "";
  try {
    if (m.storage === "oss") {
      url = await getAccessUrl(m.id);
    } else {
      const blob = await getFile(m.fileKey);
      if (blob) url = URL.createObjectURL(blob);
    }
  } catch {
    url = "";
  }
  if (url) state.urls.set(cacheKey, url);
  return url;
}

async function renderUsage() {
  const u = await usage();
  const el = document.getElementById("usageHint");
  if (!el || !u) return;
  el.textContent = `本地已用 ${(u.usage / 1048576).toFixed(1)} MB / 可用 ${(u.quota / 1048576 / 1024).toFixed(1)} GB`;
}

/* ---------------- 上传 ---------------- */
function openUpload() {
  let picked = [];
  let kindTouched = false;
  const { el } = pcModal({
    title: "上传影像资料",
    sub: "支持图片、视频、Word、PDF；单个文件 ≤ 200MB",
    body: `
      <div class="pc-field">
        <label>患者 <span style="color:#d92d20">*</span></label>
        <select class="pc-select" id="uPatient" style="width:100%">
          <option value="0">请选择患者</option>
          ${state.patients.map((p) => `<option value="${p.id}">${escapeHTML(p.name)} · ${p.phone.slice(-4)}</option>`).join("")}
        </select>
      </div>
      <div class="pc-field">
        <label>资料类型</label>
        <div class="pc-chip-group" id="uKind">
          ${[["PHOTO", "口腔照片"], ["XRAY", "X 光片"], ["DOC", "病历资料"], ["VIDEO", "视频"], ["OTHER", "其他"]]
            .map(([k, l], i) => `<button type="button" class="pc-chip ${i === 0 ? "is-active" : ""}" data-kind="${k}">${l}</button>`)
            .join("")}
        </div>
      </div>
      <div class="pc-field">
        <label>选择文件 <span style="color:#d92d20">*</span></label>
        <label class="media-drop" id="dropZone">
          ${icon("upload")}
          <span class="media-drop__main">点击选择，或把文件拖到这里</span>
          <span class="media-drop__sub">图片 / 视频 / Word / PDF</span>
          <input type="file" id="fileInput" multiple accept=".jpg,.jpeg,.png,.webp,.gif,.bmp,.mp4,.webm,.mov,.m4v,.pdf,.doc,.docx" hidden />
        </label>
        <div class="media-filelist" id="fileList"></div>
      </div>
      <div class="pc-field">
        <label>备注</label>
        <input class="pc-input" id="uNote" maxlength="100" placeholder="如：右下后牙根尖片 / 初诊口内照" />
      </div>
      <div class="pc-form__err" id="uErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--primary btn--sm" data-act="ok">开始上传</button>`,
    width: 560,
  });

  const input = el.querySelector("#fileInput");
  const drop = el.querySelector("#dropZone");
  const list = el.querySelector("#fileList");

  const drawFiles = () => {
    list.innerHTML = picked.length
      ? picked
          .map(
            (f, i) => `<div class="media-filelist__row">
              <span class="media-filelist__type">${inferKind(f.name).label}</span>
              <span class="media-filelist__name">${escapeHTML(f.name)}</span>
              <span class="media-filelist__size">${f.size > 1048576 ? (f.size / 1048576).toFixed(1) + " MB" : Math.round(f.size / 1024) + " KB"}</span>
              <button type="button" class="pc-link pc-link--danger" data-rm="${i}">移除</button>
            </div>`
          )
          .join("")
      : "";
    list.querySelectorAll("[data-rm]").forEach((b) =>
      b.addEventListener("click", () => {
        picked.splice(Number(b.dataset.rm), 1);
        drawFiles();
      })
    );
  };

  const addFiles = (fl) => {
    const err = el.querySelector("#uErr");
    err.textContent = "";
    [...fl].forEach((f) => {
      if (f.size > 200 * 1024 * 1024) {
        err.textContent = `「${f.name}」超过 200MB，已跳过`;
        return;
      }
      if (picked.some((x) => x.name === f.name && x.size === f.size)) return;
      picked.push(f);
    });
    /* 用户没手动选过类型时，按首个文件自动推断 */
    if (!kindTouched && picked.length) {
      const guess = inferKind(picked[0].name).kind;
      el.querySelectorAll("#uKind .pc-chip").forEach((x) =>
        x.classList.toggle("is-active", x.dataset.kind === guess)
      );
    }
    drawFiles();
  };

  const inferKind = (name) => {
    const ext = (name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
    if ([".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"].includes(ext)) return { kind: "PHOTO", label: "图片" };
    if ([".mp4", ".webm", ".mov", ".m4v"].includes(ext)) return { kind: "VIDEO", label: "视频" };
    if ([".pdf", ".doc", ".docx"].includes(ext)) return { kind: "DOC", label: "文档" };
    return { kind: "OTHER", label: "其他" };
  };

  input.addEventListener("change", () => addFiles(input.files));
  ["dragenter", "dragover"].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.add("is-over");
    })
  );
  ["dragleave", "drop"].forEach((ev) =>
    drop.addEventListener(ev, (e) => {
      e.preventDefault();
      drop.classList.remove("is-over");
    })
  );
  drop.addEventListener("drop", (e) => addFiles(e.dataTransfer.files));
  el.querySelector("#uKind").addEventListener("click", (e) => {
    const b = e.target.closest("[data-kind]");
    if (!b) return;
    kindTouched = true;
    el.querySelectorAll("#uKind .pc-chip").forEach((x) => x.classList.toggle("is-active", x === b));
  });

  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return closeModal(el);
    if (act !== "ok") return;
    const err = el.querySelector("#uErr");
    err.textContent = "";
    const patientId = Number(el.querySelector("#uPatient").value);
    const kind = el.querySelector("#uKind .pc-chip.is-active")?.dataset.kind || "OTHER";
    const note = el.querySelector("#uNote").value.trim();
    if (!patientId) return (err.textContent = "请选择患者");
    if (!picked.length) return (err.textContent = "请选择至少一个文件");
    const btn = el.querySelector("[data-act='ok']");
    btn.disabled = true;
    let done = 0;
    for (const f of picked) {
      btn.textContent = `上传中 ${done + 1}/${picked.length}…`;
      try {
        const localKey = `m_${Date.now()}_${Math.random().toString(36).slice(2, 8)}${(f.name.match(/\.[^.]+$/) || [""])[0]}`;
        const stored = await putFile(localKey, f, {
          patientId,
          kind,
          name: f.name,
          onProgress: (pct) => (btn.textContent = `上传中 ${done + 1}/${picked.length} · ${pct}%`),
        });
        await API.saveMediaMeta({
          patientId,
          kind,
          name: f.name,
          mime: f.type || guessMime(f.name),
          size: f.size,
          fileKey: stored.fileKey,
          storage: stored.storage,
          note,
        });
        done += 1;
      } catch (e2) {
        err.textContent = `「${f.name}」上传失败：${e2.message}`;
      }
    }
    btn.disabled = false;
    btn.textContent = "开始上传";
    if (done) {
      closeModal(el);
      toast(`已上传 ${done} 个文件`);
      await load();
      renderUsage();
    }
  });
}

function guessMime(name) {
  const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
  const map = {
    ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp",
    ".gif": "image/gif", ".bmp": "image/bmp", ".mp4": "video/mp4", ".webm": "video/webm",
    ".mov": "video/quicktime", ".m4v": "video/x-m4v", ".pdf": "application/pdf",
    ".doc": "application/msword",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  };
  return map[ext] || "application/octet-stream";
}

function closeModal(el) {
  el.closest(".pc-mask")?.remove();
}

/* ---------------- 卡片操作 ---------------- */
async function onCardAction(e) {
  const preview = e.target.closest("[data-preview]");
  const analyze = e.target.closest("[data-analyze]");
  const download = e.target.closest("[data-download]");
  const del = e.target.closest("[data-del]");
  const id = Number((preview || analyze || download || del)?.dataset[preview ? "preview" : analyze ? "analyze" : download ? "download" : "del"]);
  if (!id) return;
  const row = state.rows.find((r) => r.id === id);

  if (preview) return openPreview(row);
  if (download) {
    try {
      await downloadFile(row.fileKey, row.name, row.id);
    } catch (err) {
      toast(err.message, "err");
    }
    return;
  }
  if (del) {
    const ok = await pcConfirm({
      title: "删除这份资料？",
      desc: `「${escapeHTML(row.name)}」将从资料库与本地存储中删除，不可恢复。`,
      okText: "删除",
      danger: true,
    });
    if (!ok) return;
    try {
      const res = await API.deleteMedia(id);
      await removeFile(res.fileKey, id).catch(() => {});
      /* 同时清理本地与 OSS 两种缓存键 */
      for (const k of [res.fileKey, `oss:${id}`]) {
        const url = state.urls.get(k);
        if (url) {
          URL.revokeObjectURL(url);
          state.urls.delete(k);
        }
      }
      toast("已删除");
      await load();
      renderUsage();
    } catch (err) {
      toast(err.message, "err");
    }
    return;
  }
  if (analyze) {
    if (row.reportId) return openReport(row);
    return runAnalyze(row);
  }
}

/* ---------------- 预览 ---------------- */
async function openPreview(m) {
  const blob = await getFile(m.fileKey, m.id).catch(() => null);
  if (!blob) return toast("文件不存在或已被清理，请重新上传", "err");
  const isImage = m.mime.startsWith("image/");
  const isVideo = m.mime.startsWith("video/");
  const isPdf = m.mime === "application/pdf" || m.ext === ".pdf";
  const isDocx = m.ext === ".docx";
  const url = URL.createObjectURL(blob);

  const mask = document.createElement("div");
  mask.className = "pc-mask media-viewer";
  mask.innerHTML = `
    <div class="media-viewer__panel">
      <div class="media-viewer__head">
        <div>
          <div class="media-viewer__title">${escapeHTML(m.name)}</div>
          <div class="media-viewer__sub">${escapeHTML(patientLabelOf(m))} · ${escapeHTML(m.kindLabel)} · ${escapeHTML(m.sizeText)} · ${dt(m.createdAt)}</div>
        </div>
        <div class="media-viewer__ops">
          ${["PHOTO", "XRAY"].includes(m.kind) ? `<button class="btn btn--soft btn--sm" data-ai>${icon("sparkle")} ${m.reportId ? "查看报告" : "AI 分析"}</button>` : ""}
          <button class="btn btn--ghost btn--sm" data-dl>${icon("download")} 下载</button>
          <button class="pc-modal__close" data-close aria-label="关闭">${icon("x")}</button>
        </div>
      </div>
      <div class="media-viewer__body" id="viewerBody"></div>
      <div class="media-viewer__foot" id="viewerFoot"></div>
    </div>`;
  document.body.appendChild(mask);
  requestAnimationFrame(() => mask.classList.add("is-open"));

  const body = mask.querySelector("#viewerBody");
  const foot = mask.querySelector("#viewerFoot");
  const close = () => {
    mask.classList.remove("is-open");
    URL.revokeObjectURL(url);
    setTimeout(() => mask.remove(), 180);
  };
  mask.addEventListener("click", (e) => {
    if (e.target === mask || e.target.closest("[data-close]")) close();
    if (e.target.closest("[data-dl]")) downloadFile(m.fileKey, m.name, m.id).catch((err) => toast(err.message, "err"));
    if (e.target.closest("[data-ai]")) {
      close();
      if (m.reportId) openReport(m);
      else runAnalyze(m);
    }
  });

  if (isImage) {
    body.innerHTML = `<div class="media-viewer__image"><img id="viewerImg" src="${url}" alt="${escapeHTML(m.name)}" /></div>`;
    foot.innerHTML = `<span class="t-xs" style="color:var(--text-4)">滚轮缩放 · 拖动平移</span>
      <span style="flex:1"></span>
      <button class="btn btn--ghost btn--sm" data-zoom="-1">缩小</button>
      <button class="btn btn--ghost btn--sm" data-zoom="1">放大</button>
      <button class="btn btn--ghost btn--sm" data-rotate>旋转</button>
      <button class="btn btn--ghost btn--sm" data-fit>适应窗口</button>`;
    bindImageTools(body.querySelector("#viewerImg"), foot);
  } else if (isVideo) {
    body.innerHTML = `<div class="media-viewer__video"><video src="${url}" controls playsinline></video></div>`;
    foot.innerHTML = `<span class="t-xs" style="color:var(--text-4)">支持播放 / 暂停 / 全屏</span>`;
  } else if (isPdf) {
    body.innerHTML = `<iframe class="media-viewer__frame" src="${url}" title="${escapeHTML(m.name)}"></iframe>`;
    foot.innerHTML = `<span class="t-xs" style="color:var(--text-4)">使用浏览器内置 PDF 阅读器；若无法显示请点下载</span>`;
  } else if (isDocx && window.mammoth) {
    body.innerHTML = `<div class="media-viewer__doc" id="docBox"><div class="pc-empty" style="padding:40px">正在解析 Word 文档…</div></div>`;
    foot.innerHTML = `<span class="t-xs" style="color:var(--text-4)">Word 预览为转换结果，复杂排版可能与原文件略有差异</span>`;
    try {
      const buf = await blob.arrayBuffer();
      const result = await window.mammoth.convertToHtml({ arrayBuffer: buf });
      document.getElementById("docBox").innerHTML = result.value || `<div class="pc-empty">文档内容为空</div>`;
    } catch (e) {
      document.getElementById("docBox").innerHTML = `<div class="pc-empty"><div class="pc-empty__title">Word 解析失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}，可下载后查看</div></div>`;
    }
  } else if (m.ext === ".doc") {
    body.innerHTML = `<div class="pc-empty" style="padding:60px"><div class="pc-empty__title">旧版 .doc 暂不支持在线预览</div><div class="pc-empty__desc">请下载后使用 Word 打开，或另存为 .docx 再上传</div></div>`;
    foot.innerHTML = `<button class="btn btn--primary btn--sm" data-dl2>下载文件</button>`;
    foot.querySelector("[data-dl2]").addEventListener("click", () => downloadFile(m.fileKey, m.name, m.id));
  } else {
    body.innerHTML = `<div class="pc-empty" style="padding:60px"><div class="pc-empty__title">该格式暂不支持在线预览</div><div class="pc-empty__desc">可以下载后查看</div></div>`;
    foot.innerHTML = `<button class="btn btn--primary btn--sm" data-dl2>下载文件</button>`;
    foot.querySelector("[data-dl2]").addEventListener("click", () => downloadFile(m.fileKey, m.name, m.id));
  }
}

function bindImageTools(img, foot) {
  let scale = 1;
  let rotate = 0;
  let x = 0;
  let y = 0;
  let dragging = false;
  let sx = 0;
  let sy = 0;
  const apply = () => {
    img.style.transform = `translate(${x}px, ${y}px) scale(${scale}) rotate(${rotate}deg)`;
  };
  foot.addEventListener("click", (e) => {
    const zoom = e.target.closest("[data-zoom]");
    if (zoom) {
      scale = Math.min(6, Math.max(0.2, scale + Number(zoom.dataset.zoom) * 0.2));
      apply();
    }
    if (e.target.closest("[data-rotate]")) {
      rotate = (rotate + 90) % 360;
      apply();
    }
    if (e.target.closest("[data-fit]")) {
      scale = 1;
      rotate = 0;
      x = 0;
      y = 0;
      apply();
    }
  });
  img.addEventListener("wheel", (e) => {
    e.preventDefault();
    scale = Math.min(6, Math.max(0.2, scale + (e.deltaY < 0 ? 0.12 : -0.12)));
    apply();
  });
  img.addEventListener("mousedown", (e) => {
    dragging = true;
    sx = e.clientX - x;
    sy = e.clientY - y;
    img.style.cursor = "grabbing";
  });
  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    x = e.clientX - sx;
    y = e.clientY - sy;
    apply();
  });
  window.addEventListener("mouseup", () => {
    dragging = false;
    img.style.cursor = "grab";
  });
  apply();
}

/* ---------------- AI 分析 ---------------- */
async function runAnalyze(m) {
  const mask = document.createElement("div");
  mask.className = "pc-mask";
  mask.innerHTML = `
    <div class="pc-modal" style="max-width:480px">
      <div class="pc-modal__head"><div class="pc-modal__title">AI 影像分析</div></div>
      <div class="pc-modal__body" style="text-align:center;padding:28px 22px">
        <div class="ai-loading"><span></span><span></span><span></span></div>
        <div style="margin-top:14px;font-size:13.5px;color:var(--text-2)">正在分析「${escapeHTML(m.name)}」…</div>
        <div class="t-xs" style="color:var(--text-4);margin-top:6px">${USE_REMOTE ? "正在调用 AI 模型分析，可能需要数十秒" : "演示模型：规则推理，约 1 秒返回"}</div>
      </div>
    </div>`;
  document.body.appendChild(mask);
  requestAnimationFrame(() => mask.classList.add("is-open"));
  try {
    const report = await API.analyzeMedia(m.id);
    mask.remove();
    m.reportId = report.id;
    toast("分析完成，已生成报告");
    await load();
    openReport({ ...m, reportId: report.id });
  } catch (e) {
    mask.remove();
    toast(e.message, "err", 3200);
  }
}

async function openReport(m) {
  let report = null;
  try {
    const res = await API.getMediaReport(m.id);
    report = res.report;
  } catch (e) {
    return toast(e.message, "err");
  }
  if (!report) {
    if (["PHOTO", "XRAY"].includes(m.kind)) {
      toast("报告不存在，正在重新分析…");
      return runAnalyze(m);
    }
    return toast("报告不存在，请重新分析", "err");
  }

  const { el } = pcModal({
    title: "AI 影像分析报告",
    sub: `${escapeHTML(report.patientName)} · ${escapeHTML(m.name)} · ${dt(report.createdAt)}`,
    body: `
      <div class="ai-report">
        <div class="ai-report__banner">${icon("sparkle")}<span>本报告由 <b>${escapeHTML(report.engine)}</b> 生成，${USE_REMOTE ? "仅供辅助参考" : "仅用于流程演示"}，不能作为临床诊断依据</span></div>
        <div class="ai-report__section">
          <div class="ai-report__label">影像所见</div>
          <ul>${(report.findings || []).map((f) => `<li>${escapeHTML(f)}</li>`).join("")}</ul>
        </div>
        <div class="ai-report__section">
          <div class="ai-report__label">初步印象</div>
          <p>${escapeHTML(report.impression)}</p>
        </div>
        <div class="ai-report__section">
          <div class="ai-report__label">建议</div>
          <ol>${(report.suggestions || []).map((f) => `<li>${escapeHTML(f)}</li>`).join("")}</ol>
        </div>
        ${Array.isArray(report.limitations) && report.limitations.length ? `<div class="ai-report__section">
          <div class="ai-report__label">分析局限</div>
          <ul>${report.limitations.map((f) => `<li>${escapeHTML(f)}</li>`).join("")}</ul>
        </div>` : ""}
        <div class="ai-report__meta">
          <span>风险等级：${escapeHTML(report.riskLevel || "未评估")}</span>
          <span>置信度：${escapeHTML(report.confidence || "未评估")}</span>
          <span>分析医生：${escapeHTML(report.doctorName)}</span>
        </div>
        <p class="ai-report__disclaimer">${escapeHTML(report.disclaimer)}</p>
      </div>`,
    footer: `${["PHOTO", "XRAY"].includes(m.kind) ? `<button class="btn btn--ghost btn--sm" data-act="reanalyze">重新分析</button>` : ""}
             <button class="btn btn--ghost btn--sm" data-act="print">打印</button>
             <button class="btn btn--primary btn--sm" data-act="ok">关闭</button>`,
    width: 560,
  });
  el.addEventListener("click", (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "print") {
      window.print();
      return;
    }
    if (act === "reanalyze") {
      el.closest(".pc-mask").remove();
      return runAnalyze(m);
    }
    if (act === "ok") el.closest(".pc-mask").remove();
  });
}

/* ---------------- 演示数据 ---------------- */
async function generateDemo() {
  if (!state.patients.length) return toast("请先在会员端注册患者", "warn");
  const btn = document.getElementById("btnDemo");
  btn.disabled = true;
  btn.textContent = "生成中…";
  try {
    const patient = state.patients[0];
    const samples = [
      { kind: "XRAY", name: "初诊全景片.png", label: "X 光片", color: "#0f172a", text: "PANORAMIC X-RAY" },
      { kind: "PHOTO", name: "口内右上颌照.png", label: "口腔照片", color: "#0e7490", text: "INTRAORAL PHOTO" },
      { kind: "PHOTO", name: "口内下颌照.png", label: "口腔照片", color: "#0f766e", text: "LOWER ARCH" },
    ];
    for (const s of samples) {
      const blob = await drawSampleImage(s.label, s.text, s.color);
      const localKey = `demo_${Date.now()}_${Math.random().toString(36).slice(2, 8)}.png`;
      const stored = await putFile(localKey, blob, { patientId: patient.id, kind: s.kind, name: s.name });
      await API.saveMediaMeta({
        patientId: patient.id,
        kind: s.kind,
        name: s.name,
        mime: "image/png",
        size: blob.size,
        fileKey: stored.fileKey,
        storage: stored.storage,
        note: s.kind === "XRAY" ? "初诊全景片，用于评估牙槽骨与关节" : "初诊口内照，记录牙龈与牙体情况",
      });
    }
    toast("已生成 3 份演示影像，可点击「AI 分析」体验");
    await load();
    renderUsage();
  } catch (e) {
    toast(e.message, "err");
  } finally {
    btn.disabled = false;
    btn.innerHTML = `${icon("sparkle")} 生成演示资料`;
  }
}

function drawSampleImage(label, text, color) {
  const canvas = document.createElement("canvas");
  canvas.width = 900;
  canvas.height = 620;
  const ctx = canvas.getContext("2d");
  const g = ctx.createLinearGradient(0, 0, 900, 620);
  g.addColorStop(0, color);
  g.addColorStop(1, "#111827");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 900, 620);

  ctx.strokeStyle = "rgba(255,255,255,.12)";
  ctx.lineWidth = 1;
  for (let x = 0; x <= 900; x += 45) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 620);
    ctx.stroke();
  }
  for (let y = 0; y <= 620; y += 45) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(900, y);
    ctx.stroke();
  }

  ctx.fillStyle = "rgba(255,255,255,.92)";
  ctx.font = "600 34px 'PingFang SC', sans-serif";
  ctx.fillText(label, 48, 96);
  ctx.font = "500 22px 'PingFang SC', sans-serif";
  ctx.fillStyle = "rgba(255,255,255,.6)";
  ctx.fillText(text, 48, 136);

  /* 简单的牙弓示意 */
  ctx.strokeStyle = "rgba(255,255,255,.55)";
  ctx.lineWidth = 6;
  ctx.beginPath();
  ctx.ellipse(450, 360, 290, 150, 0, 0, Math.PI * 2);
  ctx.stroke();
  for (let i = 0; i < 14; i++) {
    const a = (Math.PI * 2 * i) / 14;
    const cx = 450 + Math.cos(a) * 290;
    const cy = 360 + Math.sin(a) * 150;
    ctx.fillStyle = "rgba(255,255,255,.85)";
    ctx.beginPath();
    ctx.ellipse(cx, cy, 17, 22, a, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = "rgba(255,255,255,.35)";
  ctx.font = "400 16px 'PingFang SC', sans-serif";
  ctx.fillText("演示占位影像 · 仅用于功能验证", 48, 580);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/png"));
}