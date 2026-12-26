/* UI 小工具：Toast / 弹窗 / 抽屉 / 空态 / 状态标签 */
import { escapeHTML } from "./format.js";
import { icon } from "./icons.js";

export { icon };

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const STATUS = {
  PENDING: { label: "待确认", cls: "tag--pending" },
  CONFIRMED: { label: "已确认", cls: "tag--confirmed" },
  COMPLETED: { label: "已完成", cls: "tag--done" },
  CANCELLED: { label: "已取消", cls: "tag--cancel" },
  REJECTED: { label: "已拒绝", cls: "tag--reject" },
  EXPIRED: { label: "已过期", cls: "tag--expired" },
  DRAFT: { label: "在诊", cls: "tag--brand" },
  ARCHIVED: { label: "已归档", cls: "tag--slash" },
};

export function statusTag(status) {
  const s = STATUS[status] || { label: status, cls: "tag--slash" };
  return `<span class="tag ${s.cls}">${s.label}</span>`;
}

export function statusLabel(status) {
  return (STATUS[status] || {}).label || status;
}

/* ---------------- Toast ---------------- */
function toastRoot() {
  let el = document.querySelector(".toasts");
  if (!el) {
    el = document.createElement("div");
    el.className = "toasts";
    document.body.appendChild(el);
  }
  return el;
}

export function toast(message, type = "ok", duration = 2400) {
  const root = toastRoot();
  if (root.children.length >= 3) root.firstElementChild.remove();
  const el = document.createElement("div");
  el.className = `toast toast--${type}`;
  const ico = type === "ok" ? "check" : type === "warn" ? "alert" : "info";
  el.innerHTML = `${icon(ico)}<span>${escapeHTML(message)}</span>`;
  root.appendChild(el);
  setTimeout(() => {
    el.classList.add("is-leaving");
    setTimeout(() => el.remove(), 220);
  }, duration);
}

/* ---------------- 遮罩层 ---------------- */
let activeMask = null;

function openMask(kind) {
  closeMask();
  const mask = document.createElement("div");
  mask.className = `mask mask--${kind}`;
  mask.innerHTML = "";
  document.body.appendChild(mask);
  document.body.style.overflow = "hidden";
  requestAnimationFrame(() => mask.classList.add("is-open"));
  mask.addEventListener("click", (e) => {
    if (e.target === mask) closeMask();
  });
  activeMask = mask;
  return mask;
}

export function closeMask() {
  if (!activeMask) return;
  const mask = activeMask;
  activeMask = null;
  mask.classList.remove("is-open");
  document.body.style.overflow = "";
  setTimeout(() => mask.remove(), 240);
}

export function onEscape() {
  const handler = (e) => {
    if (e.key === "Escape") closeMask();
  };
  window.addEventListener("keydown", handler);
  return () => window.removeEventListener("keydown", handler);
}

/* ---------------- 底部抽屉 ---------------- */
export function sheet({ title = "", sub = "", body = "", footer = "", onMount } = {}) {
  const mask = openMask("bottom");
  mask.innerHTML = `
    <div class="sheet" role="dialog" aria-modal="true">
      <div class="sheet__handle"></div>
      ${title ? `<div class="sheet__title">${escapeHTML(title)}</div>` : ""}
      ${sub ? `<div class="sheet__sub">${escapeHTML(sub)}</div>` : ""}
      <div class="sheet__body">${body}</div>
      ${footer ? `<div class="sheet__footer">${footer}</div>` : ""}
    </div>`;
  if (onMount) onMount(mask.querySelector(".sheet"), mask);
  return { mask, el: mask.querySelector(".sheet"), close: closeMask };
}

/* ---------------- 确认弹窗 ---------------- */
export function confirmDialog({
  title = "确认操作",
  desc = "",
  okText = "确认",
  cancelText = "取消",
  danger = false,
  iconName = danger ? "alert" : "info",
} = {}) {
  return new Promise((resolve) => {
    const mask = openMask("center");
    mask.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal__icon ${danger ? "modal__icon--danger" : ""}">${icon(iconName)}</div>
        <div class="modal__title">${escapeHTML(title)}</div>
        ${desc ? `<div class="modal__desc">${desc}</div>` : ""}
        <div class="modal__actions">
          <button class="btn btn--ghost" data-act="cancel">${escapeHTML(cancelText)}</button>
          <button class="btn ${danger ? "btn--danger" : "btn--primary"}" data-act="ok">${escapeHTML(okText)}</button>
        </div>
      </div>`;
    mask.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      closeMask();
      resolve(act === "ok");
    });
  });
}

/** 成功提示弹窗（带单号等） */
export function successDialog({ title, desc, okText = "知道了", actionText, onAction }) {
  return new Promise((resolve) => {
    const mask = openMask("center");
    mask.innerHTML = `
      <div class="modal" role="dialog" aria-modal="true">
        <div class="modal__icon">${icon("check")}</div>
        <div class="modal__title">${escapeHTML(title)}</div>
        <div class="modal__desc">${desc || ""}</div>
        <div class="modal__actions">
          ${actionText ? `<button class="btn btn--ghost" data-act="action">${escapeHTML(actionText)}</button>` : ""}
          <button class="btn btn--primary" data-act="ok">${escapeHTML(okText)}</button>
        </div>
      </div>`;
    mask.addEventListener("click", (e) => {
      const act = e.target.closest("[data-act]")?.dataset.act;
      if (!act) return;
      closeMask();
      if (act === "action" && onAction) onAction();
      resolve(act);
    });
  });
}

/* ---------------- 空态 / 骨架屏 ---------------- */
export function emptyState({ title = "暂无数据", desc = "", action = "", art = "tooth" } = {}) {
  return `
    <div class="empty">
      <div class="empty__art">${artSVG(art)}</div>
      <div class="empty__title">${escapeHTML(title)}</div>
      ${desc ? `<div class="empty__desc">${escapeHTML(desc)}</div>` : ""}
      ${action ? `<div class="empty__actions">${action}</div>` : ""}
    </div>`;
}

function artSVG(kind) {
  if (kind === "calendar") {
    return `<svg viewBox="0 0 160 130" fill="none" aria-hidden="true">
      <rect x="22" y="26" width="116" height="92" rx="14" fill="#E9FBF7"/>
      <rect x="22" y="26" width="116" height="26" rx="13" fill="#C9F5EC"/>
      <circle cx="46" cy="39" r="4" fill="#00BFA6"/><circle cx="70" cy="39" r="4" fill="#9DEDDF"/>
      <rect x="40" y="66" width="26" height="18" rx="5" fill="#fff"/>
      <rect x="76" y="66" width="26" height="18" rx="5" fill="#fff"/>
      <rect x="40" y="92" width="26" height="14" rx="5" fill="#fff"/>
      <circle cx="122" cy="96" r="19" fill="#00BFA6" opacity=".12"/>
      <path d="m114 96 6 6 11-12" stroke="#00BFA6" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }
  if (kind === "file") {
    return `<svg viewBox="0 0 160 130" fill="none" aria-hidden="true">
      <rect x="34" y="18" width="88" height="100" rx="12" fill="#E9FBF7"/>
      <rect x="46" y="34" width="40" height="6" rx="3" fill="#9DEDDF"/>
      <rect x="46" y="50" width="62" height="5" rx="2.5" fill="#C9F5EC"/>
      <rect x="46" y="62" width="62" height="5" rx="2.5" fill="#C9F5EC"/>
      <rect x="46" y="74" width="44" height="5" rx="2.5" fill="#C9F5EC"/>
      <circle cx="120" cy="92" r="20" fill="#fff" stroke="#00BFA6" stroke-width="2" opacity=".7"/>
      <path d="m113 92 5 5 9-10" stroke="#00BFA6" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`;
  }
  return `<svg viewBox="0 0 160 130" fill="none" aria-hidden="true">
    <circle cx="80" cy="62" r="42" fill="#E9FBF7"/>
    <path d="M80 40c-6-6-18-7.5-22-1.5-4 6-2 14 0 22 2 8 1.5 17 6 17 3 0 3-8 5.5-11 2-2.5 6-2.5 8 0 2.5 3 2.5 11 5.5 11 4.5 0 4-9 6-17 2-8 4-16 0-22-4-6-16-4.5-22 1.5Z" fill="#fff" stroke="#5FE0CD" stroke-width="2.4" stroke-linejoin="round"/>
    <circle cx="126" cy="34" r="7" fill="#C9F5EC"/>
    <circle cx="34" cy="96" r="5" fill="#9DEDDF"/>
  </svg>`;
}

export function skeletonList(n = 3) {
  return Array.from({ length: n })
    .map(
      () => `
    <div class="card card--pad" style="margin-bottom:12px">
      <div class="row gap-3">
        <div class="sk" style="width:44px;height:44px;border-radius:15px"></div>
        <div class="grow col gap-2">
          <div class="sk" style="height:12px;width:46%"></div>
          <div class="sk" style="height:10px;width:72%"></div>
        </div>
      </div>
      <div class="sk" style="height:10px;width:100%;margin-top:14px"></div>
      <div class="sk" style="height:10px;width:64%;margin-top:8px"></div>
    </div>`
    )
    .join("");
}

/* ---------------- 按钮 loading ---------------- */
export function busy(btn, on = true) {
  if (!btn) return;
  btn.classList.toggle("is-loading", on);
  btn.disabled = on;
}

export function debounce(fn, wait = 220) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), wait);
  };
}

export function scrollTop() {
  window.scrollTo({ top: 0, behavior: "smooth" });
}
