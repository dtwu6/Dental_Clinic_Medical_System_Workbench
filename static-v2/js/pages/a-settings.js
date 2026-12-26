import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initPcShell, icon, escapeHTML, toast, pcConfirm } from "../core/pc.js";
import { friendlyError } from "../core/format.js";
import { USE_REMOTE, API_BASE } from "../core/env.js";
import { health, stats } from "../core/remote.js";

const user = await boot({ role: "ADMIN" });
let info = null;

if (user) {
  await initPcShell({ role: "ADMIN", module: "settings", active: "settings", user });
  load();
}

async function load() {
  try {
    info = await API.getClinicInfo();
    render();
  } catch (e) {
    document.getElementById("content").innerHTML = `<div class="pc-card"><div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div></div>`;
  }
}

function render() {
  const updated = info.updatedAt ? info.updatedAt.replace("T", " ").slice(0, 16) : "—";
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>诊所设置</h1>
        <p>配置诊所地址、联系电话、营业时间与 CBCT 阅片平台地址；保存后立即生效</p>
      </div>
      <div class="pc-page-head__actions">
        <button class="btn btn--ghost btn--sm" id="pullMemoryBtn">${icon("download")} 从 AI 同步记忆</button>
        <button class="btn btn--ghost btn--sm" id="pushMemoryBtn">${icon("upload")} 推送知识库到 AI</button>
        <button class="btn btn--primary btn--sm" id="saveBtn">${icon("check")} 保存设置</button>
      </div>
    </div>

    <div class="pc-tip" style="margin-bottom:16px">
      ${icon("info")}
      <span>地址与电话会同步到会员端「预约详情」「关于我们」，并用于地图导航与一键拨号；CBCT 地址用于医护端侧栏「CBCT 阅片」跳转。</span>
    </div>

    <div class="pc-grid-2" style="grid-template-columns:1.25fr 1fr">
      <section class="pc-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("info")} 基本信息</div>
          <span class="t-xs" style="color:var(--text-4)">最后更新 ${updated}</span>
        </div>
        <div class="pc-card__body">
          <div class="pc-form">
            <div class="pc-field pc-field--full" style="grid-column:1/-1">
              <label>诊所名称</label>
              <input class="pc-input" value="${escapeHTML(info.name)}" disabled />
            </div>
            <div class="pc-field pc-field--full" style="grid-column:1/-1">
              <label>诊所地址 <span style="color:#d92d20">*</span></label>
              <input class="pc-input" id="fAddress" maxlength="100" value="${escapeHTML(info.address)}" placeholder="如：天津市河西区陵水道云山里" />
              <div class="pc-form__hint">会员端点击地址时，会用该地址唤起百度 / 高德 / 苹果地图</div>
            </div>
            <div class="pc-field">
              <label>联系电话 <span style="color:#d92d20">*</span></label>
              <input class="pc-input" id="fPhone" maxlength="20" value="${escapeHTML(info.phone)}" placeholder="如：0571-8888 6666" />
            </div>
            <div class="pc-field">
              <label>营业时间</label>
              <input class="pc-input" id="fHours" maxlength="40" value="${escapeHTML(info.hours)}" placeholder="如：周一至周日 09:00–18:00" />
            </div>
            <div class="pc-field pc-field--full" style="grid-column:1/-1">
              <label>CBCT 阅片平台地址（外部链接）</label>
              <input class="pc-input" id="fCbct" maxlength="200" value="${escapeHTML(info.cbctUrl || "")}" placeholder="https://cbct.example.com:4173" />
              <div class="pc-form__hint">医护端侧栏「CBCT 阅片」的跳转地址，须以 http:// 或 https:// 开头；留空使用默认地址；保存后医护端刷新页面即生效。仅跳转，不传患者数据。</div>
            </div>
          </div>
          <div class="pc-form__err" id="formErr" style="margin-top:12px"></div>
        </div>
      </section>

      <section class="pc-card" id="dsCard">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("shield")} 数据源</div>
          <span class="t-xs" style="color:var(--text-4)" id="dsState">检测中…</span>
        </div>
        <div class="pc-card__body" id="dsBody">
          <div class="pc-empty" style="padding:24px"><div class="pc-empty__title">正在检测 MySQL…</div></div>
        </div>
      </section>

      <section class="pc-card" id="srcCard">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("compass")} 患者来源渠道</div>
          <button class="btn btn--ghost btn--sm" id="btnSourceCfg">${icon("settings")} 来源设置</button>
        </div>
        <div class="pc-card__body" id="srcBody">
          <div class="pc-empty" style="padding:20px"><div class="pc-empty__title">加载中…</div></div>
        </div>
      </section>

      <section class="pc-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("phone")} 会员端预览</div>
        </div>
        <div class="pc-card__body" style="padding:0">
          <div class="cell" style="cursor:default">
            <span class="cell__ico">${icon("pin")}</span>
            <span class="cell__label">${escapeHTML(info.address)}</span>
            <span class="cell__value">导航 ›</span>
          </div>
          <div class="cell" style="cursor:default">
            <span class="cell__ico cell__ico--blue">${icon("phone")}</span>
            <span class="cell__label">${escapeHTML(info.phone)}</span>
            <span class="cell__value">拨打 ›</span>
          </div>
          <div class="cell" style="cursor:default">
            <span class="cell__ico cell__ico--slate">${icon("clock")}</span>
            <span class="cell__label">${escapeHTML(info.hours)}</span>
          </div>
        </div>
      </section>
    </div>`;

  document.getElementById("saveBtn").addEventListener("click", save);
  loadDataSource();
  loadSourceSummary();
  document.getElementById("btnSourceCfg").addEventListener("click", openSourceConfig);
  document.getElementById("pushMemoryBtn").addEventListener("click", pushMemory);
  document.getElementById("pullMemoryBtn").addEventListener("click", pullMemory);
}

/* ---------------- 患者来源渠道 ---------------- */
async function loadSourceSummary() {
  const box = document.getElementById("srcBody");
  if (!box) return;
  try {
    const src = await API.getSources();
    const names = src.names || [];
    box.innerHTML = names.length
      ? `<div class="src-summary__tags" style="display:flex;flex-wrap:wrap;gap:8px">
           ${names.map((n) => `<span class="tag tag--plain">${escapeHTML(n)}</span>`).join("")}
         </div>
         <div class="pc-form__hint" style="margin-top:10px">会员预约时从这些渠道中选择一项</div>`
      : `<div class="pc-empty" style="padding:20px"><div class="pc-empty__title">还没有渠道</div><div class="pc-empty__desc">点右上角「来源设置」添加</div></div>`;
  } catch (e) {
    box.innerHTML = `<div class="pc-empty" style="padding:20px"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div>`;
  }
}

async function openSourceConfig() {
  let src;
  try {
    src = await API.getSources();
  } catch (e) {
    return toast(e.message, "err");
  }
  const mask = document.createElement("div");
  mask.className = "pc-mask";
  mask.innerHTML = `
    <div class="pc-modal src-modal" role="dialog" aria-modal="true" style="max-width:520px">
      <div class="pc-modal__head">
        <div>
          <div class="pc-modal__title">患者来源设置</div>
          <div class="pc-modal__sub">维护患者来源渠道，会员预约时从这里选择</div>
        </div>
        <button class="pc-modal__close" data-act="close" aria-label="关闭">${icon("x")}</button>
      </div>
      <div class="pc-modal__body">
        <div class="src-list" id="srcList"></div>
        <div class="src-add">
          <input class="pc-input" id="srcNewName" maxlength="16" placeholder="新增来源，如：抖音短视频" />
          <button class="btn btn--primary btn--sm" id="srcAddBtn">+ 添加</button>
        </div>
        <div class="pc-form__err" id="srcErr" style="margin-top:10px"></div>
      </div>
      <div class="pc-modal__foot">
        <button class="btn btn--ghost btn--sm" data-act="close">关闭</button>
      </div>
    </div>`;
  document.body.appendChild(mask);
  requestAnimationFrame(() => mask.classList.add("is-open"));

  const err = mask.querySelector("#srcErr");
  const listBox = mask.querySelector("#srcList");
  const input = mask.querySelector("#srcNewName");

  const draw = (data) => {
    const items = data.items || [];
    listBox.innerHTML = items.length
      ? items
          .map(
            (it) => `<div class="src-item">
              <span class="src-item__name">${escapeHTML(it.name)}</span>
              <button class="pc-link pc-link--danger" data-del="${it.id}" data-name="${escapeHTML(it.name)}">删除</button>
            </div>`
          )
          .join("")
      : `<div class="src-item src-item--empty">还没有来源渠道，请在下方添加</div>`;
  };
  draw(src);

  const reload = async () => {
    const data = await API.getSources();
    draw(data);
    loadSourceSummary();
  };

  const add = async () => {
    err.textContent = "";
    const name = input.value.trim();
    if (!name) return (err.textContent = "请输入来源名称");
    try {
      await API.addSource({ level: 1, name });
      input.value = "";
      toast(`已新增「${name}」`);
      await reload();
    } catch (e) {
      err.textContent = e.message;
    }
  };

  mask.querySelector("#srcAddBtn").addEventListener("click", add);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  });

  listBox.addEventListener("click", async (e) => {
    const btn = e.target.closest("[data-del]");
    if (!btn) return;
    const name = btn.dataset.name;
    const ok = await pcConfirm({
      title: `删除「${name}」？`,
      desc: "删除后会员预约时不再显示该渠道，已提交的预约记录不受影响。",
      okText: "删除",
      danger: true,
    });
    if (!ok) return;
    try {
      await API.deleteSource(Number(btn.dataset.del));
      toast("已删除");
      await reload();
    } catch (e2) {
      err.textContent = e2.message;
    }
  });

  mask.addEventListener("click", (e) => {
    if (e.target === mask || e.target.closest("[data-act='close']")) {
      mask.classList.remove("is-open");
      setTimeout(() => mask.remove(), 180);
    }
  });
}

/* ---------------- 保存基本信息 ---------------- */
async function save() {
  const btn = document.getElementById("saveBtn");
  const address = document.getElementById("fAddress").value.trim();
  const phone = document.getElementById("fPhone").value.trim();
  const hours = document.getElementById("fHours").value.trim();
  const cbctUrl = document.getElementById("fCbct").value.trim();
  if (!address) return toast("请填写诊所地址", "err");
  if (!phone) return toast("请填写联系电话", "err");
  if (cbctUrl && !/^https?:\/\/\S+$/i.test(cbctUrl)) {
    return toast("CBCT 链接格式不正确，需以 http:// 或 https:// 开头", "err");
  }
  btn.disabled = true;
  try {
    await API.updateClinicProfile({ address, phone, hours, cbctUrl });
    info = await API.getClinicInfo();
    toast("已保存");
    render();
  } catch (e) {
    toast(e.message, "err");
    btn.disabled = false;
  }
}

/* ---------------- 数据源面板 ---------------- */
async function loadDataSource() {
  const box = document.getElementById("dsBody");
  const stateEl = document.getElementById("dsState");
  if (!box) return;
  if (!USE_REMOTE) {
    stateEl.textContent = "本地缓存";
    box.innerHTML = `<div class="pc-tip">${icon("info")}<span>当前为本地演示模式（localStorage），数据不落库。</span></div>`;
    return;
  }
  try {
    const [h, st] = await Promise.all([health(), stats()]);
    stateEl.innerHTML = `<span class="tag tag--done">已连接 MySQL</span>`;
    const rows = (st.tables || []).filter((t) => t.rows > 0);
    box.innerHTML = `
      <dl class="pc-kv">
        <dt>数据库</dt><dd>MySQL ${escapeHTML(h.mysql)} · <b>${escapeHTML(h.database)}</b></dd>
        <dt>地址</dt><dd class="num">${escapeHTML(h.host)}:${h.port}</dd>
        <dt>同步接口</dt><dd class="num">${escapeHTML(API_BASE)}</dd>
        <dt>写入方式</dt><dd>行级增量（`/api/rows`），失败回退整表</dd>
      </dl>
      <div class="ds-tables">
        ${rows.map((t) => `<span class="ds-table"><b>${t.rows}</b> ${escapeHTML(t.table)}</span>`).join("")}
      </div>
      <div class="pc-form__hint" style="margin-top:8px">共 ${st.tables.length} 张表，其中 ${rows.length} 张有数据</div>`;
  } catch (e) {
    stateEl.innerHTML = `<span class="tag tag--cancel">连接失败</span>`;
    box.innerHTML = `<div class="pc-tip pc-tip--warn">${icon("alert")}<span>${escapeHTML(e.message)}</span></div>`;
  }
}


/* ---------------- 同步 MEMORY.md 到 OpenClaw agent ---------------- */
async function pushMemory() {
  const btn = document.getElementById("pushMemoryBtn");
  const ok = await pcConfirm({
    title: "同步知识库到 AI？",
    desc: "将项目根目录的 MEMORY.md 写入 agent 工作区；若远端已含诊所知识则覆盖，否则追加。",
    okText: "同步",
  });
  if (!ok) return;
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = `${icon("refresh")} 同步中…`;
  try {
    const res = await API.pushAiMemory(false);
    if (res.ok) {
      toast(`已同步到 ${res.file}（${res.size} 字）`);
    } else {
      toast(res.message || "同步失败", "err");
    }
  } catch (e) {
    toast(friendlyError(e.message, "同步失败"), "err");
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}


/* ---------------- 从 agent 拉取 MEMORY.md 到应用侧知识库 ---------------- */
async function pullMemory() {
  const btn = document.getElementById("pullMemoryBtn");
  btn.disabled = true;
  const old = btn.innerHTML;
  btn.innerHTML = `${icon("refresh")} 同步中…`;
  try {
    const res = await API.pullAiMemory();
    if (res.ok) {
      toast(`已从 AI 同步 ${res.topics} 个主题（${res.chars} 字）`);
    } else {
      toast(res.message || "同步失败", "warn", 3600);
    }
  } catch (e) {
    toast(friendlyError(e.message, "同步失败"), "err", 3600);
  } finally {
    btn.disabled = false;
    btn.innerHTML = old;
  }
}
