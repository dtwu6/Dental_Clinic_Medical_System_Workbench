import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initPcShell, pcTable, pcPager, maskPhone, ageOf, icon, escapeHTML, debounce } from "../core/pc.js";

const user = await boot({ role: "DOCTOR" });
const state = { keyword: "", page: 1, size: 10 };

if (user) {
  await initPcShell({ role: "DOCTOR", active: "customers", user });
  renderShell();
  load();
}

function renderShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>客户管理</h1>
        <p>与本人有预约或就诊关系的患者，共用的健康档案与就诊时间线</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/doctor/appointments.html">预约管理</a>
        <a class="btn btn--primary btn--sm" href="/doctor/case-edit.html">${icon("plus")} 新建病例</a>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field">
        <label>关键字</label>
        <input class="pc-input pc-input--wide" id="fKw" placeholder="患者姓名 / 手机号" />
      </div>
      <div class="pc-filters__actions">
        <button class="btn btn--primary btn--sm" id="searchBtn">${icon("search")} 搜索</button>
        <button class="btn btn--ghost btn--sm" id="resetBtn">重置</button>
      </div>
    </div>

    <div class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">我的客户</div>
        <span class="t-xs" style="color:var(--text-4)" id="countHint"></span>
      </div>
      <div id="tableBox"></div>
      <div id="pagerBox"></div>
    </div>`;

  const search = () => {
    state.keyword = document.getElementById("fKw").value.trim();
    state.page = 1;
    load();
  };
  document.getElementById("searchBtn").addEventListener("click", search);
  document.getElementById("fKw").addEventListener("keydown", (e) => e.key === "Enter" && search());
  document.getElementById("fKw").addEventListener("input", debounce(search, 400));
  document.getElementById("resetBtn").addEventListener("click", () => {
    document.getElementById("fKw").value = "";
    state.keyword = "";
    state.page = 1;
    load();
  });
}

async function load() {
  const box = document.getElementById("tableBox");
  try {
    const data = await API.listDoctorCustomers({ keyword: state.keyword, page: state.page, size: state.size });
    document.getElementById("countHint").textContent = `共 ${data.total} 位`;
    box.innerHTML = pcTable({
      columns: [
        {
          label: "患者",
          render: (r) => `<span class="strong">${escapeHTML(r.name)}</span>`,
        },
        { label: "性别 / 年龄", render: (r) => `${r.gender === 1 ? "男" : r.gender === 2 ? "女" : "—"} · ${ageOf(r.birthday) || "—"}` },
        { label: "手机号", render: (r) => `<span class="num">${maskPhone(r.phone)}</span>` },
        { label: "最近就诊", render: (r) => (r.lastVisit ? `<span class="num">${r.lastVisit}</span>` : "—") },
        { label: "就诊次数", render: (r) => `<span class="num strong">${r.visits}</span>` },
        { label: "下次复诊", render: (r) => (r.nextVisit ? `<span class="num">${r.nextVisit.slice(5, 16)}</span>` : "—") },
        {
          label: "操作",
          cls: "ops",
          render: (r) =>
            `<div class="ops__inner">
              <a class="pc-link" href="/doctor/customer.html?id=${r.patientId}">客户详情</a>
              <a class="pc-link" href="/doctor/case-edit.html?patientId=${r.patientId}">新建病例</a>
            </div>`,
        },
      ],
      rows: data.list,
      empty: { title: "还没有客户", desc: "患者完成预约或就诊后会出现在这里" },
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
