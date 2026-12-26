/* ===========================================================
   pc.js — PC 后台框架（侧栏 / 顶栏 / 表格 / 分页 / 弹窗）
   =========================================================== */
import { CLINIC, CBCT_URL } from "./config.js";
import { KEYS, read } from "./store.js";
import { clearSession } from "./guard.js";
import { icon } from "./icons.js";
import { escapeHTML, todayLabel } from "./format.js";
import { toast } from "./ui.js";
import { mountSwitch } from "./switch-role.js";
import { toggleTheme, getTheme, applyTheme } from "./theme.js";

export { icon, escapeHTML, toast };

/** CBCT 外链地址：优先读管理员在「诊所设置」保存的 clinicProfile.cbctUrl，否则用默认值 */
function cbctHref() {
  try {
    const p = read(KEYS.CLINIC_PROFILE, null) || {};
    const url = String(p.cbctUrl || "").trim();
    if (/^https?:\/\/\S+$/i.test(url)) return url;
  } catch {
    /* 读取失败回退默认 */
  }
  return CBCT_URL;
}

export const DOCTOR_NAV = [
  {
    group: "工作台",
    items: [
      { key: "workbench", label: "工作台", icon: "home", href: "/doctor/workbench.html" },
      { key: "appointments", label: "预约管理", icon: "calendar", href: "/doctor/appointments.html" },
    ],
  },
  {
    group: "病例管理",
    items: [
      { key: "cases", label: "在诊病例", icon: "file", href: "/doctor/cases.html" },
      { key: "cases-history", label: "历史病例", icon: "clipboard", href: "/doctor/cases/history.html" },
      { key: "case-edit", label: "新增病例", icon: "plus", href: "/doctor/case-edit.html" },
    ],
  },
  {
    group: "资料",
    items: [
      { key: "media", label: "影像资料", icon: "image", href: "/doctor/media.html" },
      { key: "customers", label: "客户管理", icon: "user", href: "/doctor/customers.html" },
      { key: "notices", label: "诊所公告", icon: "bell", href: "/doctor/notices.html" },
      /* 外部平台：新窗口打开，仅跳转（V2.45） */
      { key: "cbct", label: "CBCT 阅片", icon: "external", href: CBCT_URL, external: true },
    ],
  },
];

export const ADMIN_MODULES = [
  { key: "customers", label: "客户管理", href: "/admin/customers.html" },
  { key: "staff", label: "医护管理", href: "/admin/staff.html" },
  { key: "drugs", label: "药品管理", href: "/admin/wip.html?m=drugs" },
  { key: "finance", label: "经营账房", href: "/admin/finance.html" },
  { key: "analytics", label: "经营罗盘", href: "/admin/analytics.html" },
  { key: "notices", label: "公告管理", href: "/admin/notices.html" },
  { key: "admins", label: "管理员管理", href: "/admin/admins.html" },
  { key: "settings", label: "诊所设置", href: "/admin/settings.html" },
];

const ADMIN_SIDE = {
  staff: [
    { key: "staff", label: "医护列表", icon: "user", href: "/admin/staff.html" },
    { key: "shifts", label: "排班管理", icon: "calendar", href: "/admin/shifts.html" },
  ],
  customers: [
    { key: "customers", label: "客户列表", icon: "user", href: "/admin/customers.html" },
  ],
  drugs: [{ key: "drugs", label: "药品列表", icon: "clipboard", href: "/admin/wip.html?m=drugs" }],
  finance: [
    { key: "finance", label: "收支流水", icon: "wallet", href: "/admin/finance.html" },
    { key: "finance-categories", label: "分类与项目", icon: "clipboard", href: "/admin/finance/categories.html" },
    { key: "finance-consumables", label: "耗材与项目", icon: "receipt", href: "/admin/finance/consumables.html" },
  ],
  analytics: [{ key: "analytics", label: "经营罗盘", icon: "compass", href: "/admin/analytics.html" }],
  admins: [
    { key: "admins", label: "管理员列表", icon: "shield", href: "/admin/admins.html" },
    { key: "admin-create", label: "新增管理员", icon: "plus", href: "/admin/admin-edit.html" },
  ],
  settings: [{ key: "settings", label: "基本信息", icon: "info", href: "/admin/settings.html" }],
  notices: [
    { key: "notices", label: "公告列表", icon: "bell", href: "/admin/notices.html" },
    { key: "notice-create", label: "新建公告", icon: "plus", href: "/admin/notice-edit.html" },
  ],
};

function sidebarHTML({ role, active }) {
  const isDoctor = role === "DOCTOR";
  const nav = isDoctor
    ? DOCTOR_NAV.map(
        (g) => `
      <div class="pc-nav__group">
        ${g.group && !["工作台"].includes(g.group) ? `<div class="pc-nav__label">${g.group}</div>` : ""}
        ${g.items
          .map((it) => {
            const isActive = it.key === active ? "is-active" : "";
            const extCls = it.external ? " pc-nav__item--external" : "";
            const extAttrs = it.external
              ? ` target="_blank" rel="noopener noreferrer" title="在新窗口打开「${it.label}」外部平台"`
              : "";
            const href = escapeHTML(it.key === "cbct" && it.external ? cbctHref() : it.href);
            return `
          <a class="pc-nav__item ${isActive}${extCls}" href="${href}"${extAttrs}>
            ${icon(it.icon)}<span>${it.label}</span>${it.external ? '<span class="pc-nav__ext" aria-hidden="true">↗</span>' : ""}
          </a>`;
          })
          .join("")}
      </div>`
      ).join("")
    : "";

  const adminNav = !isDoctor
    ? (() => {
        const mod = activeModuleKey(active);
        const items = ADMIN_SIDE[mod] || ADMIN_SIDE.staff;
        return `<div class="pc-nav__group">
          <div class="pc-nav__label">${ADMIN_MODULES.find((m) => m.key === mod)?.label || "后台"}</div>
          ${items
            .map(
              (it) => `<a class="pc-nav__item ${it.key === active ? "is-active" : ""}" href="${it.href}">
                ${icon(it.icon)}<span>${it.label}</span>
              </a>`
            )
            .join("")}
        </div>`;
      })()
    : "";

  return `
    <a class="pc-side__brand" href="${isDoctor ? "/doctor/workbench.html" : "/admin/staff.html"}">
      <span class="pc-side__logo">${icon("tooth")}</span>
      <span>
        <span class="pc-side__name">${CLINIC.systemName}</span>
        <span class="pc-side__sub">${isDoctor ? "COSINE CLINIC" : "COSINE ADMIN"}</span>
      </span>
    </a>
    <nav class="pc-nav">${isDoctor ? nav : adminNav}</nav>
    <div class="pc-side__foot">v${CLINIC.version.split(" · ")[0]}</div>`;
}

function activeModuleKey(active) {
  if (active === "staff" || active === "shifts") return "staff";
  if (["finance", "finance-categories", "finance-consumables"].includes(active)) return "finance";
  if (active === "admin-create") return "admins";
  if (active === "notice-create") return "notices";
  return active;
}

function topbarHTML({ role, active, module, user }) {
  const isDoctor = role === "DOCTOR";
  const modules = !isDoctor
    ? `<nav class="pc-modules">
        ${ADMIN_MODULES.map(
          (m) => `<a class="pc-module ${m.key === module ? "is-active" : ""}" href="${m.href}">${m.label}</a>`
        ).join("")}
      </nav>`
    : `<div class="pc-top__brand">${icon("stethoscope")}科室管理</div>
       <div class="pc-top__date">${todayLabel()}</div>`;

  return `
    ${modules}
    <div class="pc-top__right">
      ${!isDoctor ? `<label class="pc-search">${icon("search")}<input id="pcSearch" placeholder="搜索客户 / 医护 / 账单" /></label>` : ""}
      <button class="pc-ico-btn" id="pcBell" title="通知">${icon("bell")}<span class="dot-red"></span></button>
      <div id="pcSwitchSlot"></div>
      <div class="pc-user" id="pcUser">
        <button class="pc-user__btn" type="button">
          <span class="pc-user__avatar">${escapeHTML((user.realName || "?").slice(0, 1))}</span>
          <span class="pc-user__name">${escapeHTML(user.realName || "")}</span>
          ${icon("chevronDown", "chev")}
        </button>
        <div class="pc-user__menu">
          <button type="button" data-act="theme" data-theme-toggle>${icon("eye")}<span data-theme-label>深色模式</span></button>
          <button type="button" data-act="password">${icon("lock")}修改密码</button>
          <button type="button" data-act="logout">${icon("logout")}退出登录</button>
        </div>
      </div>
    </div>`;
}

function bindShell(role, userId = null) {
  const user = document.getElementById("pcUser");
  user?.querySelector(".pc-user__btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    user.classList.toggle("is-open");
  });
  document.addEventListener("click", () => user?.classList.remove("is-open"));
  user?.querySelector("[data-act='theme']")?.addEventListener("click", () => {
    toggleTheme(userId);
    user?.classList.remove("is-open");
  });
  user?.querySelector("[data-act='password']")?.addEventListener("click", openPasswordModal);
  user?.querySelector("[data-act='logout']")?.addEventListener("click", async () => {
    clearSession();
    location.replace(role === "ADMIN" ? "/admin/login.html" : "/doctor/login.html");
  });
  document.getElementById("pcBell")?.addEventListener("click", () => toast("暂无新消息", "ok"));
  document.getElementById("pcSearch")?.addEventListener("keydown", (e) => {
    if (e.key !== "Enter") return;
    const kw = e.target.value.trim();
    if (!kw) return;
    toast(`全局搜索「${kw}」将在 M3 上线`, "warn");
  });
}

export async function initPcShell({ role, active = "", module = "", user = null }) {
  const me = user || {};
  document.getElementById("pc-side").innerHTML = sidebarHTML({ role, active });
  document.getElementById("pc-top").innerHTML = topbarHTML({ role, active, module: module || activeModuleKey(active), user: me });
  bindShell(role, me.id ?? null);
  applyTheme(getTheme(me.id ?? null), null);
  mountSwitch({ role, user: me });
}


/* ---------------- 可滚动多选下拉 ---------------- */
/**
 * 浮层挂在 body 下并用 fixed 定位，避免被弹窗的 overflow / transform 裁剪。
 * @param {{options:string[], value:string[], allowCustom?:boolean, placeholder?:string, onChange?:(v:string[])=>void}} opts
 */
export function pcMultiSelect({ options = [], value = [], allowCustom = true, placeholder = "请选择", onChange } = {}) {
  const selected = new Set(value.filter(Boolean));

  const wrap = document.createElement("div");
  wrap.className = "ms";
  wrap.innerHTML = `
    <button type="button" class="ms__control">
      <span class="ms__text"></span>
      ${icon("chevronDown", "ms__chev")}
    </button>`;

  const panel = document.createElement("div");
  panel.className = "ms__panel";
  panel.innerHTML = `
    ${allowCustom ? `<div class="ms__search"><input class="pc-input" placeholder="搜索或输入新分类，回车添加" /></div>` : ""}
    <div class="ms__list"></div>
    <div class="ms__foot"><span class="ms__count"></span><button type="button" class="pc-link" data-ms-clear>清空</button></div>`;

  const control = wrap.querySelector(".ms__control");
  const text = wrap.querySelector(".ms__text");
  const list = panel.querySelector(".ms__list");
  const count = panel.querySelector(".ms__count");
  const search = panel.querySelector(".ms__search input");

  const allOptions = () => [...new Set([...options, ...selected])];

  const syncText = () => {
    const arr = [...selected];
    text.textContent = arr.length ? arr.join("、") : placeholder;
    control.classList.toggle("is-empty", !arr.length);
    count.textContent = arr.length ? `已选 ${arr.length} 项` : "未选择";
    if (onChange) onChange(arr);
  };

  const draw = (kw = "") => {
    const opts = allOptions().filter((o) => !kw || o.includes(kw));
    list.innerHTML = opts.length
      ? opts
          .map(
            (o) => `<button type="button" class="ms__opt ${selected.has(o) ? "is-on" : ""}" data-val="${escapeHTML(o)}">
              <span class="ms__box">${selected.has(o) ? "✓" : ""}</span>
              <span class="ms__label">${escapeHTML(o)}</span>
            </button>`
          )
          .join("")
      : `<div class="ms__empty">没有匹配项${allowCustom && kw ? `，回车添加「${escapeHTML(kw)}」` : ""}</div>`;
  };

  const place = () => {
    if (!panel.classList.contains("is-open")) return;
    const r = control.getBoundingClientRect();
    const h = Math.min(300, panel.offsetHeight || 280);
    const below = window.innerHeight - r.bottom - 12;
    const up = below < h && r.top > h + 12;
    panel.style.left = `${Math.max(8, Math.min(r.left, window.innerWidth - r.width - 8))}px`;
    panel.style.width = `${r.width}px`;
    panel.style.top = up ? `${Math.max(8, r.top - h - 6)}px` : `${r.bottom + 6}px`;
    panel.style.maxHeight = `${Math.min(300, up ? r.top - 14 : below)}px`;
  };

  const onDocClick = (e) => {
    if (wrap.contains(e.target) || panel.contains(e.target)) return;
    close();
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
  };

  function open() {
    if (!panel.isConnected) document.body.appendChild(panel);
    draw(search ? search.value.trim() : "");
    panel.style.position = "fixed";
    panel.style.zIndex = "1410";
    panel.classList.add("is-open");
    place();
    requestAnimationFrame(place);
    document.addEventListener("click", onDocClick, true);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", place, true);
    window.addEventListener("resize", place);
    setTimeout(() => search?.focus(), 20);
  }

  function close() {
    panel.classList.remove("is-open");
    document.removeEventListener("click", onDocClick, true);
    document.removeEventListener("keydown", onKey);
    window.removeEventListener("scroll", place, true);
    window.removeEventListener("resize", place);
  }

  control.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (panel.classList.contains("is-open")) close();
    else open();
  });

  list.addEventListener("click", (e) => {
    const b = e.target.closest("[data-val]");
    if (!b) return;
    const val = b.dataset.val;
    if (selected.has(val)) selected.delete(val);
    else selected.add(val);
    b.classList.toggle("is-on", selected.has(val));
    const box = b.querySelector(".ms__box");
    if (box) box.textContent = selected.has(val) ? "✓" : "";
    syncText();
  });

  panel.querySelector("[data-ms-clear]")?.addEventListener("click", () => {
    selected.clear();
    draw();
    syncText();
  });

  if (search) {
    search.addEventListener("input", () => draw(search.value.trim()));
    search.addEventListener("keydown", (e) => {
      if (e.key !== "Enter") return;
      e.preventDefault();
      const kw = search.value.trim();
      if (!kw || !allowCustom) return;
      selected.add(kw.slice(0, 16));
      search.value = "";
      draw();
      syncText();
    });
  }

  draw();
  syncText();
  return { el: wrap, getValue: () => [...selected] };
}

/* ---------------- 表格 ---------------- */
export function pcTable({ columns, rows, empty = null }) {
  if (!rows.length) {
    return `<div class="pc-empty">
      ${empty?.art || icon("file", "empty__ico")}
      <div class="pc-empty__title">${escapeHTML(empty?.title || "暂无数据")}</div>
      <div class="pc-empty__desc">${escapeHTML(empty?.desc || "")}</div>
    </div>`;
  }
  return `
    <div class="pc-table-wrap">
      <table class="pc-table">
        <thead><tr>
          ${columns.map((c) => `<th class="${c.cls || ""}" style="${c.width ? `width:${c.width}` : ""}">${c.label}</th>`).join("")}
        </tr></thead>
        <tbody>
          ${rows
            .map(
              (row) =>
                `<tr data-id="${row.id}">
                  ${columns
                    .map((c) => {
                      const val = c.render ? c.render(row) : escapeHTML(row[c.key] ?? "");
                      return `<td class="${c.cls || ""}" style="${c.align ? `text-align:${c.align}` : ""}">${val}</td>`;
                    })
                    .join("")}
                </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </div>`;
}

export function pcPager({ page, size, total, onChange }) {
  const pages = Math.max(1, Math.ceil(total / size));
  const btn = (p, label = p, active = false, disabled = false) =>
    `<button class="pc-page-btn ${active ? "is-active" : ""}" data-page="${p}" ${disabled ? "disabled" : ""}>${label}</button>`;
  const nums = [];
  const start = Math.max(1, Math.min(page - 1, pages - 2));
  for (let p = start; p <= Math.min(pages, start + 2); p++) nums.push(btn(p, p, p === page));
  const el = document.createElement("div");
  el.className = "pc-pager";
  el.innerHTML = `
    <span class="pc-pager__total">共 ${total} 条</span>
    ${btn(Math.max(1, page - 1), "‹", false, page === 1)}
    ${nums.join("")}
    ${btn(Math.min(pages, page + 1), "›", false, page === pages)}
    <span style="color:var(--text-4)">${size} 条/页</span>`;
  el.addEventListener("click", (e) => {
    const b = e.target.closest("[data-page]");
    if (!b || b.disabled) return;
    const p = Number(b.dataset.page);
    if (p !== page) onChange(p);
  });
  return el;
}

/* ---------------- 弹窗 ---------------- */
export function pcModal({ title, sub = "", body = "", footer = "", width = 520, onMount }) {
  const mask = document.createElement("div");
  mask.className = "pc-mask";
  mask.innerHTML = `
    <div class="pc-modal" style="max-width:${width}px" role="dialog" aria-modal="true">
      <div class="pc-modal__head">
        <div>
          <div class="pc-modal__title">${escapeHTML(title)}</div>
          ${sub ? `<div class="pc-modal__sub">${sub}</div>` : ""}
        </div>
        <button class="pc-modal__close" type="button" aria-label="关闭">${icon("x")}</button>
      </div>
      <div class="pc-modal__body">${body}</div>
      <div class="pc-modal__foot">${footer}</div>
    </div>`;
  document.body.appendChild(mask);
  requestAnimationFrame(() => mask.classList.add("is-open"));
  const close = () => {
    mask.classList.remove("is-open");
    setTimeout(() => mask.remove(), 200);
  };
  mask.querySelector(".pc-modal__close").addEventListener("click", close);
  mask.addEventListener("click", (e) => {
    if (e.target === mask) close();
  });
  const esc = (e) => {
    if (e.key === "Escape") {
      close();
      window.removeEventListener("keydown", esc);
    }
  };
  window.addEventListener("keydown", esc);
  if (onMount) onMount(mask.querySelector(".pc-modal"), close);
  return { el: mask.querySelector(".pc-modal"), mask, close };
}

export function pcConfirm({ title, desc = "", okText = "确定", danger = false }) {
  return new Promise((resolve) => {
    const { el, close } = pcModal({
      title,
      body: `<p style="font-size:13.5px;color:var(--text-3);line-height:1.7">${desc}</p>`,
      footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
               <button class="btn ${danger ? "btn--danger" : "btn--primary"} btn--sm" data-act="ok">${okText}</button>`,
      width: 420,
    });
    el.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      close();
      resolve(act === "ok");
    });
  });
}

/* ---------------- 修改密码 ---------------- */
function openPasswordModal() {
  const { el, close } = pcModal({
    title: "修改密码",
    sub: "修改成功后需要重新登录",
    body: `
      <div class="pc-field"><label>原密码</label><input class="pc-input" id="oldPwd" type="password" /></div>
      <div class="pc-field"><label>新密码（8–20 位，含字母与数字）</label><input class="pc-input" id="newPwd" type="password" /></div>
      <div class="pc-field"><label>确认新密码</label><input class="pc-input" id="newPwd2" type="password" /></div>
      <div class="pc-form__err" id="pwdErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--primary btn--sm" data-act="ok">确认修改</button>`,
    width: 440,
  });
  const err = el.querySelector("#pwdErr");
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return close();
    if (act !== "ok") return;
    const oldPassword = el.querySelector("#oldPwd").value;
    const newPassword = el.querySelector("#newPwd").value;
    const confirm = el.querySelector("#newPwd2").value;
    err.textContent = "";
    if (!oldPassword) return (err.textContent = "请输入原密码");
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      return (err.textContent = "新密码需 8–20 位，且包含字母与数字");
    }
    if (newPassword !== confirm) return (err.textContent = "两次输入不一致");
    const btn = el.querySelector("[data-act='ok']");
    btn.disabled = true;
    btn.textContent = "提交中…";
    try {
      const { API } = await import("../api/index.js");
      await API.changePassword({ oldPassword, newPassword });
      toast("密码已修改，请重新登录");
      clearSession();
      setTimeout(() => location.replace("/login.html"), 800);
    } catch (e2) {
      btn.disabled = false;
      btn.textContent = "确认修改";
      err.textContent = e2.message || "修改失败";
    }
  });
}

/* ---------------- 小工具 ---------------- */
export function ageOf(birthday) {
  if (!birthday) return "";
  const b = new Date(`${birthday}T00:00:00`);
  const n = new Date();
  let age = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) age--;
  return age >= 0 ? `${age}` : "";
}

export function maskPhone(p = "") {
  return p.length === 11 ? `${p.slice(0, 3)}****${p.slice(7)}` : p;
}

export function dt(iso = "") {
  if (!iso) return "—";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso).replace("T", " ").slice(0, 16);
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

export function debounce(fn, wait = 260) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

export function statusTag(status) {
  const map = {
    PENDING: ["tag--pending", "待确认"],
    CONFIRMED: ["tag--confirmed", "已确认"],
    COMPLETED: ["tag--done", "已完成"],
    CANCELLED: ["tag--cancel", "已取消"],
    REJECTED: ["tag--reject", "已拒绝"],
    EXPIRED: ["tag--expired", "已过期"],
    DRAFT: ["tag--brand", "在诊"],
    ARCHIVED: ["tag--slash", "已归档"],
  };
  const [cls, label] = map[status] || ["tag--slash", status];
  return `<span class="tag ${cls}">${label}</span>`;
}
