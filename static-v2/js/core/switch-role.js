/* ===========================================================
   switch-role.js — 跨端身份切换（PRD 5.9）
   医护端：→ 会员端 / 管理员端（均需账号密码）
   管理员端：→ 医护端（免密，选在职医生）/ 会员端（需患者凭据）
   =========================================================== */
import { API } from "../api/index.js";
import { homeOf, setSession } from "./guard.js";
import { icon } from "./icons.js";
import { escapeHTML } from "./format.js";
import { toast } from "./ui.js";

const OPTIONS = {
  DOCTOR: [
    {
      role: "PATIENT",
      label: "会员端",
      desc: "以患者视角体验，需患者账号密码",
      icon: "user",
      mode: "password",
    },
    {
      role: "ADMIN",
      label: "管理员端",
      desc: "需要管理员账号密码",
      icon: "shield",
      mode: "password",
      tone: "blue",
    },
  ],
  ADMIN: [
    {
      role: "DOCTOR",
      label: "医护端",
      desc: "免密，选择一位在职医生进入",
      icon: "stethoscope",
      mode: "doctor",
      tone: "blue",
    },
    {
      role: "PATIENT",
      label: "会员端",
      desc: "需要真实注册的患者账号密码",
      icon: "user",
      mode: "password",
    },
  ],
};

const ROLE_LABEL = { PATIENT: "会员", DOCTOR: "医护", ADMIN: "管理员" };

export function mountSwitch({ role, user }) {
  const slot = document.getElementById("pcSwitchSlot");
  if (!slot) return;
  const options = OPTIONS[role] || [];

  slot.innerHTML = `
    <div class="pc-switch" id="pcSwitch">
      <button class="pc-switch__btn" type="button">
        ${icon("refresh")}<span>切换身份</span>${icon("chevronDown", "chev")}
      </button>
      <div class="pc-switch__menu">
        <div class="pc-switch__title">切换后当前登录将失效</div>
        ${options
          .map(
            (o, i) => `
          <button class="pc-switch__item" type="button" data-idx="${i}">
            <span class="pc-switch__ico ${o.tone === "blue" ? "pc-switch__ico--blue" : ""}">${icon(o.icon)}</span>
            <span>
              <span class="pc-switch__name">${o.label}</span>
              <span class="pc-switch__desc" style="display:block">${o.desc}</span>
            </span>
          </button>`
          )
          .join("")}
      </div>
    </div>`;

  const wrap = slot.querySelector("#pcSwitch");
  wrap.querySelector(".pc-switch__btn").addEventListener("click", (e) => {
    e.stopPropagation();
    wrap.classList.toggle("is-open");
  });
  document.addEventListener("click", () => wrap.classList.remove("is-open"));
  wrap.querySelector(".pc-switch__menu").addEventListener("click", (e) => {
    const btn = e.target.closest("[data-idx]");
    if (!btn) return;
    wrap.classList.remove("is-open");
    openSwitchModal({ from: role, user, option: options[Number(btn.dataset.idx)] });
  });
}

function switchModalStyles() {
  return "";
}

function openSwitchModal({ from, user, option }) {
  const mask = document.createElement("div");
  mask.className = "pc-mask";
  mask.innerHTML = `
    <div class="pc-modal" style="max-width:460px" role="dialog" aria-modal="true">
      <div class="pc-modal__head">
        <div>
          <div class="pc-modal__title">${option.mode === "doctor" ? "以医生身份进入" : `切换到${option.label}`}</div>
          <div class="pc-modal__sub">
            当前：${escapeHTML(user.realName || "")}（${ROLE_LABEL[from]}）
            <span style="color:var(--brand-600);margin:0 6px">→</span>
            ${option.label}
          </div>
        </div>
        <button class="pc-modal__close" type="button" aria-label="关闭">${icon("x")}</button>
      </div>
      <div class="pc-modal__body">
        ${
          option.mode === "password"
            ? `
          <div class="pc-field">
            <label>${option.role === "PATIENT" ? "患者手机号" : "管理员账号"}</label>
            <input class="pc-input" id="swUser" placeholder="${option.role === "PATIENT" ? "请输入患者注册手机号" : "请输入管理员账号"}" autocomplete="off" />
          </div>
          <div class="pc-field">
            <label>密码</label>
            <input class="pc-input" id="swPwd" type="password" placeholder="请输入密码" autocomplete="off" />
          </div>
          <div class="pc-tip">${icon("info")}<span>${
            option.role === "PATIENT"
              ? "仅支持已注册且启用的患者账号；切换后将以该患者视角查看数据。"
              : "提权操作需要二次认证，账号密码与登录共用锁定策略。"
          }</span></div>`
            : `
          <div class="pc-field">
            <label>选择医生</label>
            <input class="pc-input" id="swKw" placeholder="搜索姓名 / 科室" autocomplete="off" />
          </div>
          <div class="pc-doc-list" id="swList"><div class="pc-empty" style="padding:24px">加载中…</div></div>
          <div class="pc-tip">${icon("info")}<span>免密进入，但需指定以哪位在职医生身份操作；病例与预约的写操作将归属该医生。</span></div>`
        }
        <div class="pc-form__err" id="swErr" style="margin-top:10px"></div>
      </div>
      <div class="pc-modal__foot">
        <button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
        <button class="btn btn--primary btn--sm" data-act="ok">${option.mode === "doctor" ? "确认切换" : "验证并切换"}</button>
      </div>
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

  const err = mask.querySelector("#swErr");
  const okBtn = mask.querySelector("[data-act='ok']");
  let selectedDoctor = null;
  let doctors = [];

  const bindList = () => {
    const list = mask.querySelector("#swList");
    if (!list) return;
    if (!doctors.length) {
      list.innerHTML = `<div class="pc-empty" style="padding:24px">没有匹配的在职医生</div>`;
      return;
    }
    list.innerHTML = doctors
      .map(
        (d) => `
        <div class="pc-doc-item ${selectedDoctor === d.id ? "is-active" : ""}" data-doc="${d.id}">
          <span class="avatar">${escapeHTML(d.name.slice(-2))}</span>
          <span>
            <span class="pc-doc-item__name">${escapeHTML(d.name)}</span>
            <span class="pc-doc-item__meta" style="display:block">${escapeHTML(d.title)} · ${escapeHTML(d.deptName)}</span>
          </span>
        </div>`
      )
      .join("");
    list.querySelectorAll("[data-doc]").forEach((el) => {
      el.addEventListener("click", () => {
        selectedDoctor = Number(el.dataset.doc);
        bindList();
      });
    });
  };

  const loadDoctors = async (kw = "") => {
    try {
      doctors = await API.listDoctorOptions();
      if (kw) doctors = doctors.filter((d) => d.name.includes(kw) || d.deptName.includes(kw));
      if (!selectedDoctor && doctors.length) selectedDoctor = doctors[0].id;
      bindList();
    } catch (e) {
      err.textContent = e.message;
    }
  };

  if (option.mode === "doctor") {
    loadDoctors();
    mask.querySelector("#swKw").addEventListener("input", (e) => {
      const kw = e.target.value.trim();
      API.listDoctorOptions().then((all) => {
        doctors = kw ? all.filter((d) => d.name.includes(kw) || d.deptName.includes(kw)) : all;
        bindList();
      });
    });
  } else {
    mask.querySelector("#swUser").focus();
  }

  mask.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "cancel") return close();
    if (act !== "ok") return;

    err.textContent = "";
    const payload = { toRole: option.role };
    if (option.mode === "password") {
      payload.username = mask.querySelector("#swUser").value.trim();
      payload.password = mask.querySelector("#swPwd").value;
      if (!payload.username) return (err.textContent = "请输入账号");
      if (!payload.password) return (err.textContent = "请输入密码");
    } else {
      if (!selectedDoctor) return (err.textContent = "请选择医生");
      payload.doctorId = selectedDoctor;
    }

    okBtn.disabled = true;
    okBtn.textContent = "切换中…";
    try {
      const res = await API.switchRole(payload);
      setSession(res.user);
      toast(`已切换为 ${res.user.realName}`);
      close();
      setTimeout(() => location.replace(res.redirect || homeOf(res.user.role)), 260);
    } catch (e2) {
      okBtn.disabled = false;
      okBtn.textContent = option.mode === "doctor" ? "确认切换" : "验证并切换";
      err.textContent = e2.message || "切换失败";
    }
  });

  const esc = (e) => {
    if (e.key === "Escape") {
      close();
      window.removeEventListener("keydown", esc);
    }
  };
  window.addEventListener("keydown", esc);
}
