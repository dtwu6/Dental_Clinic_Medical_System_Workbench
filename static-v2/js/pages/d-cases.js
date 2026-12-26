import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import {
  initPcShell,
  pcTable,
  pcPager,
  pcConfirm,
  statusTag,
  icon,
  escapeHTML,
  toast,
  debounce,
} from "../core/pc.js";

const MODE = document.body.dataset.mode === "history" ? "history" : "draft";
const STATUS = MODE === "history" ? "ARCHIVED" : "DRAFT";
const user = await boot({ role: "DOCTOR" });
const state = { keyword: "", page: 1, size: 10, rows: [] };

if (user) {
  await initPcShell({
    role: "DOCTOR",
    active: MODE === "history" ? "cases-history" : "cases",
    user,
  });
  renderShell();
  load();
}

function renderShell() {
  const isHistory = MODE === "history";
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>${isHistory ? "历史病例" : "在诊病例"}</h1>
        <p>${isHistory ? "已归档的电子病例，可查看与打印" : "尚未归档的草稿，完成填写后归档即对患者可见"}</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="${isHistory ? "/doctor/cases.html" : "/doctor/cases/history.html"}">
          ${isHistory ? "去在诊病例" : "看历史病例"}
        </a>
        <a class="btn btn--primary btn--sm" href="/doctor/case-edit.html">${icon("plus")} 新增病例</a>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field">
        <label>关键字</label>
        <input class="pc-input pc-input--wide" id="fKw" placeholder="患者姓名 / 诊断 / 病例号" />
      </div>
      <div class="pc-filters__actions">
        <button class="btn btn--primary btn--sm" id="searchBtn">${icon("search")} 搜索</button>
        <button class="btn btn--ghost btn--sm" id="resetBtn">重置</button>
      </div>
    </div>

    <div class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${isHistory ? "已归档病例" : "草稿箱"}</div>
        <span class="t-xs" style="color:var(--text-4)" id="countHint"></span>
      </div>
      <div id="tableBox"></div>
      <div id="pagerBox"></div>
    </div>`;

  const doSearch = () => {
    state.keyword = document.getElementById("fKw").value.trim();
    state.page = 1;
    load();
  };
  document.getElementById("searchBtn").addEventListener("click", doSearch);
  document.getElementById("fKw").addEventListener("keydown", (e) => e.key === "Enter" && doSearch());
  document.getElementById("fKw").addEventListener("input", debounce(doSearch, 400));
  document.getElementById("resetBtn").addEventListener("click", () => {
    document.getElementById("fKw").value = "";
    state.keyword = "";
    state.page = 1;
    load();
  });
  document.getElementById("tableBox").addEventListener("click", onAction);
}

async function load() {
  const box = document.getElementById("tableBox");
  try {
    const data = await API.listDoctorCases({ status: STATUS, keyword: state.keyword, page: state.page, size: state.size });
    state.rows = data.list;
    document.getElementById("countHint").textContent = `在诊 ${data.counts.DRAFT} · 已归档 ${data.counts.ARCHIVED}`;

    box.innerHTML = pcTable({
      columns: [
        { label: "病例号", render: (r) => `<span class="num" style="color:var(--text-4)">${r.caseNo}</span>` },
        {
          label: "患者",
          render: (r) =>
            `<span class="strong">${escapeHTML(r.patientName)}</span>
             <span style="color:var(--text-4);font-size:12px;margin-left:6px">${r.patientGender === 1 ? "男" : r.patientGender === 2 ? "女" : ""} ${ageText(r.patientBirthday)}</span>`,
        },
        { label: "诊断", render: (r) => `<span class="strong">${escapeHTML(r.diagnosis || "—")}</span>` },
        { label: "主诉", render: (r) => `<span style="color:var(--text-3)">${escapeHTML((r.chiefComplaint || "").slice(0, 18))}${(r.chiefComplaint || "").length > 18 ? "…" : ""}</span>` },
        { label: "就诊日期", render: (r) => `<span class="num">${r.visitDate}</span>` },
        { label: "复诊时间", render: (r) => (r.nextVisit ? `<span class="num">${r.nextVisit.slice(5, 16)}</span>` : "—") },
        { label: "状态", render: (r) => statusTag(r.status) },
        {
          label: "操作",
          cls: "ops",
          render: (r) =>
            `<div class="ops__inner">
              <a class="pc-link" href="/doctor/case.html?id=${r.id}">查看</a>
              ${
                r.status === "DRAFT"
                  ? `<a class="pc-link" href="/doctor/case-edit.html?id=${r.id}">编辑</a>
                     <button class="pc-link" data-act="archive" data-id="${r.id}">归档</button>
                     <button class="pc-link pc-link--danger" data-act="delete" data-id="${r.id}">删除</button>`
                  : `<a class="pc-link" href="/doctor/case-edit.html?copy=${r.id}">续写</a>`
              }
            </div>`,
        },
      ],
      rows: data.list,
      empty: {
        title: MODE === "history" ? "还没有历史病例" : "没有待归档的病例",
        desc: MODE === "history" ? "完成一次接诊并归档后，病例会出现在这里" : "接诊后在工作台或预约管理里新建病例",
      },
    });

    const pagerBox = document.getElementById("pagerBox");
    pagerBox.innerHTML = "";
    if (data.total > state.size) {
      pagerBox.appendChild(
        pcPager({
          page: state.page,
          size: state.size,
          total: data.total,
          onChange: (p) => {
            state.page = p;
            load();
          },
        })
      );
    }
  } catch (e) {
    box.innerHTML = `<div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div>`;
  }
}

async function onAction(e) {
  const btn = e.target.closest("[data-act]");
  if (!btn) return;
  const id = Number(btn.dataset.id);
  if (btn.dataset.act === "archive") {
    const ok = await pcConfirm({
      title: "归档该病例？",
      desc: "归档后病例不可再编辑，患者端立即可见；如关联预约，会同步置为已完成。",
      okText: "确认归档",
    });
    if (!ok) return;
    btn.disabled = true;
    try {
      await API.archiveDoctorCase(id);
      toast("病例已归档");
      load();
    } catch (err) {
      btn.disabled = false;
      toast(err.message, "err");
    }
    return;
  }
  if (btn.dataset.act === "delete") {
    const ok = await pcConfirm({
      title: "删除草稿？",
      desc: "仅草稿可删除，删除后不可恢复。",
      okText: "删除",
      danger: true,
    });
    if (!ok) return;
    btn.disabled = true;
    try {
      await API.deleteDoctorCase(id);
      toast("草稿已删除");
      load();
    } catch (err) {
      btn.disabled = false;
      toast(err.message, "err");
    }
  }
}

function ageText(birthday) {
  if (!birthday) return "";
  const b = new Date(`${birthday}T00:00:00`);
  const n = new Date();
  let a = n.getFullYear() - b.getFullYear();
  if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
  return a >= 0 ? `${a} 岁` : "";
}
