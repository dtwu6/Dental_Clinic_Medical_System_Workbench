import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import {
  initPcShell,
  pcTable,
  pcPager,
  pcModal,
  pcConfirm,
  icon,
  escapeHTML,
  toast,
  debounce,
  dt,
  pcMultiSelect,
} from "../core/pc.js";
import { mountChart, trendOption, donutOption, money, money2, compact } from "../core/charts.js";
import {
  privacyButton,
  bindPrivacyButton,
  isHidden,
  currentUserId,
  onPrivacyChange,
} from "../core/privacy.js";

const user = await boot({ role: "ADMIN" });
const params = new URLSearchParams(location.search);
const qMonth = params.get("month");
const PAGE = document.body.dataset.page || "bills";
const state = {
  month: /^\d{4}-\d{2}$/.test(qMonth || "") ? qMonth : new Date().toISOString().slice(0, 7),
  type: ["INCOME", "EXPENSE"].includes(params.get("type")) ? params.get("type") : "",
  categoryId: Number(params.get("categoryId")) || 0,
  payment: params.get("payment") || "",
  keyword: params.get("keyword") || "",
  page: 1,
  size: 10,
  categories: [],
  items: [],
  boms: [],
  consumables: [],
  consumableCats: [],
  patients: [],
  doctors: [],
  rows: [],
  locks: [],
  locked: null,
};
let charts = { trend: null, expense: null };

/* 兼容旧链接 ?tab= */
const legacy = params.get("tab");
if (legacy === "categories") {
  location.replace("/admin/finance/categories.html");
} else if (legacy === "consumables") {
  location.replace("/admin/finance/consumables.html");
} else if (user) {
  const active =
    PAGE === "categories" ? "finance-categories" : PAGE === "consumables" ? "finance-consumables" : "finance";
  await initPcShell({ role: "ADMIN", module: "finance", active, user });
  if (PAGE === "categories") {
    renderCategoriesShell();
    bindPrivacyButton(currentUserId(), icon, () => loadCategoriesTab());
    onPrivacyChange(() => loadCategoriesTab());
    await loadCategoriesTab();
  } else if (PAGE === "consumables") {
    renderConsumablesShell();
    bindPrivacyButton(currentUserId(), icon, () => loadConsumablesTab());
    onPrivacyChange(() => loadConsumablesTab());
    await loadConsumablesTab();
  } else {
    renderBillsShell();
    bindPrivacyButton(currentUserId(), icon, () => refreshAll());
    onPrivacyChange(() => refreshAll());
    await refreshAll();
  }
}

/* ---------------- 骨架 ---------------- */
function renderBillsShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>经营账房</h1>
        <p>收入按诊疗项目、支出按费用类别记账，按月汇总；数据实时进入经营罗盘</p>
      </div>
      <div class="pc-page-head__actions">
        ${privacyButton(icon, isHidden(currentUserId()))}
        <button class="btn btn--ghost btn--sm" id="btnLock"></button>
        <button class="btn btn--ghost btn--sm" id="btnFixed">${icon("refresh")} 生成固定支出</button>
        <button class="btn btn--ghost btn--sm" id="btnExport">${icon("download")} 导出</button>
        <button class="btn btn--ghost btn--sm" id="btnExpense">${icon("minus")} 记支出</button>
        <button class="btn btn--primary btn--sm" id="btnIncome">${icon("plus")} 记收入</button>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field" style="min-width:150px">
        <label>月份</label>
        <input class="pc-input" type="month" id="fMonth" value="${state.month}" />
      </div>
      <div class="pc-field">
        <label>类型</label>
        <select class="pc-select" id="fType">
          <option value="">全部</option>
          <option value="INCOME">收入</option>
          <option value="EXPENSE">支出</option>
        </select>
      </div>
      <div class="pc-field">
        <label>分类</label>
        <select class="pc-select" id="fCat"><option value="0">全部分类</option></select>
      </div>
      <div class="pc-field">
        <label>支付方式</label>
        <select class="pc-select" id="fPay">
          <option value="">全部</option>
          <option value="WECHAT">微信</option>
          <option value="ALIPAY">支付宝</option>
          <option value="CASH">现金</option>
          <option value="CARD">银行卡</option>
          <option value="TRANSFER">对公转账</option>
        </select>
      </div>
      <div class="pc-field">
        <label>关键字</label>
        <input class="pc-input pc-input--wide" id="fKw" placeholder="摘要 / 患者 / 单号" />
      </div>
      <div class="pc-filters__actions">
        <button class="btn btn--primary btn--sm" id="btnSearch">${icon("search")} 查询</button>
        <button class="btn btn--ghost btn--sm" id="btnReset">重置</button>
      </div>
    </div>

    <div id="lockBar"></div>
    <div class="pc-stats" id="kpis"></div>

    <div class="chart-grid">
      <section class="pc-card chart-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("trend")} 近 6 个月收支趋势</div>
          <span class="t-xs" style="color:var(--text-4)">营收 / 支出 / 净结余</span>
        </div>
        <div class="pc-card__body"><div class="chart-box" id="chartTrend"></div></div>
      </section>
      <section class="pc-card chart-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("pie")} 本月支出构成</div>
          <span class="t-xs" style="color:var(--text-4)" id="expenseHint"></span>
        </div>
        <div class="pc-card__body"><div class="chart-box" id="chartExpense"></div></div>
      </section>
    </div>

    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("receipt")} 收支流水</div>
        <span class="t-xs" style="color:var(--text-4)">作废后不参与统计，流水保留可追溯</span>
      </div>
      <div class="fin-sums" id="sums"></div>
      <div id="tableBox"></div>
      <div id="pagerBox"></div>
    </section>`;

  bindBillsEvents();
  syncLockUI();
}

function syncLockUI() {
  const bar = document.getElementById("lockBar");
  const btn = document.getElementById("btnLock");
  if (!bar || !btn) return;
  const m = state.month;
  if (state.locked) {
    const l = state.locked;
    bar.innerHTML = `<div class="pc-tip pc-tip--warn" style="margin-bottom:14px">${icon("lock")}
      <span><b>${m} 已月结</b> · ${dt(l.lockedAt)} 由 ${escapeHTML(l.lockedByName || "")} 结账，共 ${l.bills} 笔、营收 ¥${Number(l.income).toLocaleString()}、支出 ¥${Number(l.expense).toLocaleString()}。该月流水只读，需反结账才能修改。</span></div>`;
    btn.innerHTML = `${icon("refresh")} 反结账`;
    btn.disabled = false;
  } else {
    bar.innerHTML = "";
    btn.innerHTML = `${icon("lock")} 月结 ${m}`;
    btn.disabled = false;
  }
  const incomeBtn = document.getElementById("btnIncome");
  const expenseBtn = document.getElementById("btnExpense");
  const fixedBtn = document.getElementById("btnFixed");
  [incomeBtn, expenseBtn, fixedBtn].forEach((b) => {
    if (!b) return;
    b.disabled = !!state.locked;
    b.title = state.locked ? "该月已月结，请先反结账" : "";
  });
}

function renderCategoriesShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>分类与项目</h1>
        <p>维护收入价目与收支分类；分类按字数排序，「其他」置末，支持停用与删除</p>
      </div>
      <div class="pc-page-head__actions">
        ${privacyButton(icon, isHidden(currentUserId()))}
        <a class="btn btn--ghost btn--sm" href="/admin/finance.html">返回经营账房</a>
        <button class="btn btn--primary btn--sm" id="addItem">${icon("plus")} 新增项目</button>
      </div>
    </div>

    <div class="fin-cat-grid">
      <section class="pc-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("receipt")} 收入项目（价目）</div>
          <span class="t-xs" style="color:var(--text-4)">用于记账时下拉选择</span>
        </div>
        <div id="itemBox"></div>
      </section>
      <div style="display:flex;flex-direction:column;gap:16px">
        <section class="pc-card">
          <div class="pc-card__head">
            <div class="pc-card__title">${icon("wallet")} 支出分类</div>
            <button class="pc-link" data-addcat="EXPENSE">+ 新增</button>
          </div>
          <div class="fin-cat-list" id="expenseCats"></div>
        </section>
        <section class="pc-card">
          <div class="pc-card__head">
            <div class="pc-card__title">${icon("chart")} 收入分类</div>
            <button class="pc-link" data-addcat="INCOME">+ 新增</button>
          </div>
          <div class="fin-cat-list" id="incomeCats"></div>
        </section>
      </div>
    </div>`;

  bindCategoryEvents();
}

function renderConsumablesShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>耗材与项目</h1>
        <p>维护口腔医用耗材库与每个诊疗项目的耗材清单；用量精度按耗材设置，材料成本自动核算</p>
      </div>
      <div class="pc-page-head__actions">
        ${privacyButton(icon, isHidden(currentUserId()))}
        <a class="btn btn--ghost btn--sm" href="/admin/finance.html">返回经营账房</a>
        <button class="btn btn--primary btn--sm" id="addConsumable">${icon("plus")} 新增耗材</button>
      </div>
    </div>

    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("chart")} 诊疗项目耗材成本</div>
        <span class="t-xs" style="color:var(--text-4)">材料成本不含人工与房租，仅用于耗材核算参考</span>
      </div>
      <div id="bomItemBox"></div>
    </section>

    <section class="pc-card">
      <div class="pc-card__head">
        <div class="pc-card__title">${icon("wallet")} 口腔医用耗材库</div>
        <div style="display:flex;gap:8px;align-items:center">
          <input class="pc-input" id="consKw" placeholder="搜索耗材" style="height:32px;width:180px" />
          <button class="pc-link" id="manageCats">分类管理</button>
        </div>
      </div>
      <div id="consumableBox"></div>
    </section>`;

  bindConsumableEvents();
}

/* ---------------- 事件绑定 ---------------- */
function bindBillsEvents() {
  document.getElementById("fMonth").addEventListener("change", (e) => {
    state.month = e.target.value || state.month;
    state.page = 1;
    refreshAll();
  });
  document.getElementById("fType").addEventListener("change", (e) => {
    state.type = e.target.value;
    state.categoryId = 0;
    fillCategorySelect();
    state.page = 1;
    loadBills();
  });
  document.getElementById("fCat").addEventListener("change", (e) => {
    state.categoryId = Number(e.target.value);
    state.page = 1;
    loadBills();
  });
  document.getElementById("fPay").addEventListener("change", (e) => {
    state.payment = e.target.value;
    state.page = 1;
    loadBills();
  });
  const search = () => {
    state.keyword = document.getElementById("fKw").value.trim();
    state.page = 1;
    loadBills();
  };
  document.getElementById("btnSearch").addEventListener("click", search);
  document.getElementById("fKw").addEventListener("keydown", (e) => e.key === "Enter" && search());
  document.getElementById("fKw").addEventListener("input", debounce(search, 450));
  document.getElementById("btnReset").addEventListener("click", () => {
    state.type = "";
    state.categoryId = 0;
    state.payment = "";
    state.keyword = "";
    state.page = 1;
    document.getElementById("fType").value = "";
    document.getElementById("fPay").value = "";
    document.getElementById("fKw").value = "";
    fillCategorySelect();
    loadBills();
  });
  document.getElementById("btnIncome").addEventListener("click", () => openBillDrawer("INCOME"));
  document.getElementById("btnExpense").addEventListener("click", () => openBillDrawer("EXPENSE"));
  document.getElementById("btnExport").addEventListener("click", exportCsv);
  document.getElementById("btnFixed").addEventListener("click", generateFixed);
  document.getElementById("btnLock").addEventListener("click", onLockClick);
  document.getElementById("tableBox").addEventListener("click", onTableAction);
}

function bindCategoryEvents() {
  document.getElementById("addItem").addEventListener("click", () => openItemModal());
  document.querySelectorAll("[data-addcat]").forEach((btn) => {
    btn.addEventListener("click", () => openCategoryModal(null, btn.dataset.addcat));
  });
  document.getElementById("itemBox").addEventListener("click", onItemAction);
  document.querySelectorAll("#expenseCats, #incomeCats").forEach((box) => {
    box.addEventListener("click", (e) => {
      const del = e.target.closest("[data-del]");
      if (del) {
        e.stopPropagation();
        confirmDeleteCategory(Number(del.dataset.del));
        return;
      }
      const btn = e.target.closest("[data-cat]");
      if (btn) openCategoryModal(state.categories.find((c) => c.id === Number(btn.dataset.cat)));
    });
  });
}

function bindConsumableEvents() {
  document.getElementById("addConsumable").addEventListener("click", () => openConsumableModal());
  document.getElementById("manageCats").addEventListener("click", openCategoryManager);
  document.getElementById("consKw").addEventListener(
    "input",
    debounce((e) => loadConsumablesTab(e.target.value.trim()), 300)
  );
}

/* ---------------- 数据 ---------------- */
async function refreshAll() {
  try {
    const [cats, items, patients, doctors, boms, consRes] = await Promise.all([
      API.listFinanceCategories(),
      API.listFinanceItems(),
      API.listFinancePatients(),
      API.listDoctorOptions(),
      API.listFinanceBoms(),
      API.listFinanceConsumables(),
    ]);
    state.categories = cats;
    state.items = items;
    state.boms = boms;
    state.consumables = consRes.list;
    state.consumableCats = consRes.categories;
    state.patients = patients;
    state.doctors = doctors;
    document.getElementById("fType").value = state.type;
    document.getElementById("fPay").value = state.payment;
    document.getElementById("fKw").value = state.keyword;
    fillCategorySelect();
  } catch (e) {
    toast(e.message, "err");
  }
  await loadSummary();
  await loadBills();
}

async function loadSummary() {
  const [sum, prev, trend, locks] = await Promise.all([
    API.getFinanceSummary({ month: state.month }),
    API.getFinanceSummary({ month: prevMonth(state.month) }),
    API.getFinanceTrend({ months: 6 }),
    API.listFinanceLocks().catch(() => []),
  ]);
  state.locks = locks || [];
  state.locked = state.locks.find((l) => l.month === state.month) || null;
  renderKpis(sum, prev);
  renderCharts(sum, trend);
  syncLockUI();
}

function prevMonth(m) {
  const [y, mm] = m.split("-").map(Number);
  const d = new Date(y, mm - 2, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function delta(cur, before, inverse = false) {
  if (!before) return "";
  const d = ((cur - before) / Math.abs(before)) * 100;
  const up = d >= 0;
  const good = inverse ? !up : up;
  return `<div class="pc-stat__delta ${good ? "up" : "down"}">
    ${up ? "▲" : "▼"} ${Math.abs(d).toFixed(1)}% <span style="color:var(--text-4)">较上月</span></div>`;
}

function renderKpis(sum, prev) {
  document.getElementById("kpis").innerHTML = `
    <div class="pc-stat">
      <div class="pc-stat__label">${icon("wallet")} 本月营收</div>
      <div class="pc-stat__value">${money(sum.income)}</div>
      ${delta(sum.income, prev.income)}
    </div>
    <div class="pc-stat">
      <div class="pc-stat__label">${icon("receipt")} 本月支出</div>
      <div class="pc-stat__value">${money(sum.expense)}</div>
      ${delta(sum.expense, prev.expense, true)}
    </div>
    <div class="pc-stat ${sum.net < 0 ? "pc-stat--warn" : ""}">
      <div class="pc-stat__label">${icon("trend")} 净结余</div>
      <div class="pc-stat__value">${money(sum.net)}</div>
      ${delta(sum.net, prev.net)}
    </div>
    <div class="pc-stat">
      <div class="pc-stat__label">${icon("chart")} 毛利率</div>
      <div class="pc-stat__value">${sum.margin === null ? "—" : sum.margin + "%"}</div>
      ${delta(sum.margin || 0, prev.margin || 0)}
    </div>`;
  document.getElementById("expenseHint").textContent = `${sum.expenseByCat.length} 个分类`;
}

function renderCharts(sum, trend) {
  charts.trend = mountChart(document.getElementById("chartTrend"), trendOption(trend));
  charts.expense = mountChart(
    document.getElementById("chartExpense"),
    donutOption(sum.expenseByCat, "本月支出", sum.expense)
  );
}

/* ---------------- 流水 ---------------- */
function fillCategorySelect() {
  const sel = document.getElementById("fCat");
  if (!sel) return;
  const list = state.categories.filter((c) => !state.type || c.type === state.type);
  sel.innerHTML =
    `<option value="0">全部分类</option>` +
    list.map((c) => `<option value="${c.id}" ${state.categoryId === c.id ? "selected" : ""}>${c.name}</option>`).join("");
}

async function loadBills() {
  const box = document.getElementById("tableBox");
  try {
    const data = await API.listFinanceBills({
      month: state.month,
      type: state.type,
      categoryId: state.categoryId,
      paymentMethod: state.payment,
      keyword: state.keyword,
      page: state.page,
      size: state.size,
    });
    state.rows = data.list;
    document.getElementById("sums").innerHTML = `
      <span>筛选结果<b>${data.total}</b> 笔</span>
      <span>收入<b style="color:#0e9f6e">${money(data.sum.income)}</b></span>
      <span class="minus">支出<b>${money(data.sum.expense)}</b></span>
      <span>结余<b>${money(data.sum.net)}</b></span>`;

    box.innerHTML = pcTable({
      columns: [
        { label: "日期", render: (r) => `<span class="t-num">${r.occurredOn.slice(5)}</span>` },
        {
          label: "类型",
          render: (r) =>
            r.type === "INCOME"
              ? `<span class="tag tag--done">收入</span>`
              : `<span class="tag tag--slash">支出</span>`,
        },
        {
          label: "分类",
          render: (r) => `<span style="display:inline-flex;align-items:center;gap:7px">
            <i style="width:7px;height:7px;border-radius:50%;background:${r.categoryColor}"></i>${escapeHTML(r.categoryName)}</span>`,
        },
        {
          label: "摘要",
          render: (r) =>
            `<span class="strong">${escapeHTML(r.description || "—")}</span>
             ${r.patientName || r.doctorName ? `<span class="t-sub">${escapeHTML(r.patientName || "")}${r.doctorName ? ` · ${escapeHTML(r.doctorName)}` : ""}</span>` : ""}`,
        },
        { label: "金额", render: (r) => `<span class="t-num ${r.type === "INCOME" ? "money-plus" : "money-minus"}">${r.type === "INCOME" ? "+" : "-"}${money(r.amount)}</span>` },
        { label: "支付", render: (r) => escapeHTML(r.paymentLabel) },
        {
          label: "状态",
          render: (r) =>
            r.status === "NORMAL"
              ? `<span class="tag tag--done">正常</span>`
              : `<span class="tag tag--cancel" title="${escapeHTML(r.voidReason || "")}">已作废</span>`,
        },
        {
          label: "操作",
          cls: "ops",
          render: (r) =>
            r.status === "NORMAL"
              ? `<div class="ops__inner"><button class="pc-link pc-link--danger" data-void="${r.id}">作废</button></div>`
              : `<div class="ops__inner"><span style="color:var(--text-4);font-size:12px">—</span></div>`,
        },
      ],
      rows: data.list,
      empty: { title: "本月还没有记账", desc: "点右上角「记收入 / 记支出」开始记账" },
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
            loadBills();
          },
        })
      );
    }
  } catch (e) {
    box.innerHTML = `<div class="pc-empty"><div class="pc-empty__title">加载失败</div><div class="pc-empty__desc">${escapeHTML(e.message)}</div></div>`;
  }
}

async function onTableAction(e) {
  const btn = e.target.closest("[data-void]");
  if (!btn) return;
  const id = Number(btn.dataset.void);
  const ok = await pcConfirm({
    title: "作废这笔流水？",
    desc: "作废后不参与任何统计，但流水会保留可追溯，不能恢复。",
    okText: "去作废",
    danger: true,
  });
  if (!ok) return;
  openReasonModal(id);
}

function openReasonModal(id) {
  const { el } = pcModal({
    title: "填写作废原因",
    sub: "原因会写入流水与操作日志",
    body: `<div class="pc-field"><label>作废原因</label>
      <textarea class="pc-input" id="voidReason" rows="3" maxlength="100" placeholder="如：患者退费、重复记账"></textarea>
      <div class="pc-form__err" id="voidErr"></div></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--danger btn--sm" data-act="ok">确认作废</button>`,
    width: 420,
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    const reason = el.querySelector("#voidReason").value.trim();
    const err = el.querySelector("#voidErr");
    if (!reason) return (err.textContent = "请填写原因");
    const btn = el.querySelector("[data-act='ok']");
    btn.disabled = true;
    try {
      await API.voidFinanceBill(id, reason);
      el.closest(".pc-mask").remove();
      toast("已作废并重算统计");
      await loadSummary();
      loadBills();
    } catch (e2) {
      btn.disabled = false;
      err.textContent = e2.message;
    }
  });
}

/* ---------------- 记一笔 ---------------- */
async function openBillDrawer(initialType) {
  let type = initialType || "INCOME";
  let bomMode = false;
  let selectedItemId = 0;
  let bomRows = [];
  let categoryId = 0;
  const today = new Date();
  const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;

  const mask = document.createElement("div");
  mask.className = "pc-drawer-mask";
  const drawer = document.createElement("div");
  drawer.className = "pc-drawer";
  document.body.append(mask, drawer);

  const catsOf = (t) => state.categories.filter((c) => c.type === t && c.status !== 0);
  const activeCats = () => catsOf(type);

  const render = () => {
    const cats = activeCats();
    if (!cats.some((c) => c.id === categoryId)) {
      categoryId = type === "EXPENSE" ? cats.find((c) => c.id === 15)?.id || cats[0]?.id || 0 : cats[0]?.id || 0;
    }
    if (bomMode) categoryId = 15;
    const items = state.items.filter((i) => i.status !== 0);

    drawer.innerHTML = `
      <div class="pc-drawer__head">
        <div>
          <div class="pc-drawer__title">记一笔</div>
          <div class="pc-drawer__sub">${state.month} · 金额计入发生日期所在月份</div>
        </div>
        <button class="pc-modal__close" data-act="close">${icon("x")}</button>
      </div>
      <div class="pc-drawer__body">
        <div class="seg" style="width:100%;margin-bottom:16px">
          <button data-type="INCOME" class="${type === "INCOME" ? "is-active" : ""}" style="flex:1">收入</button>
          <button data-type="EXPENSE" class="${type === "EXPENSE" ? "is-active" : ""}" style="flex:1">支出</button>
        </div>

        <div class="pc-field" style="margin-bottom:14px">
          <label>金额 <span style="color:#d92d20">*</span>${bomMode ? ' <span style="color:var(--brand-700)">（自动核算）</span>' : ""}</label>
          <div class="fin-amount ${bomMode ? "is-readonly" : ""}" id="amountWrap">
            <span>¥</span>
            <input id="fAmount" inputmode="decimal" placeholder="0.00" ${bomMode ? "readonly" : ""} />
          </div>
        </div>

        <div class="pc-field" style="margin-bottom:14px">
          <label>分类 <span style="color:#d92d20">*</span></label>
          <select class="pc-select" id="fCatSel" style="width:100%" ${bomMode ? "disabled" : ""}>
            ${cats.map((c) => `<option value="${c.id}" ${categoryId === c.id ? "selected" : ""}>${escapeHTML(c.name)}</option>`).join("")}
          </select>
        </div>

        ${
          type === "EXPENSE"
            ? `<div class="fin-bom-toggle" id="bomToggle">
                 <div>
                   <div class="fin-bom-toggle__t">按诊疗项目核算</div>
                   <div class="fin-bom-toggle__s">选择项目与耗材，自动计算材料成本并扣减库存</div>
                 </div>
                 <button class="switch ${bomMode ? "is-on" : ""}" id="bomSwitch" type="button" aria-label="切换"></button>
               </div>
               <div id="bomBox" ${bomMode ? "" : "hidden"}>
                 <div class="pc-field" style="margin-bottom:10px">
                   <label>诊疗项目</label>
                   <select class="pc-select" id="fItemSel" style="width:100%">
                     <option value="0">请选择诊疗项目</option>
                     ${items.map((i) => `<option value="${i.id}" ${selectedItemId === i.id ? "selected" : ""}>${escapeHTML(i.name)}（¥${i.price}）</option>`).join("")}
                   </select>
                 </div>
                 <div class="fin-bom-lines" id="bomLines"></div>
                 <div class="fin-bom-total">材料成本合计 <b id="bomTotal">¥0.00</b></div>
               </div>`
            : ""
        }

        <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:14px 0">
          <div class="pc-field">
            <label>发生日期</label>
            <input class="pc-input" type="date" id="fDate" value="${todayStr}" max="${todayStr}" />
          </div>
          <div class="pc-field">
            <label>支付方式</label>
            <select class="pc-select" id="fPay2">
              <option value="WECHAT">微信</option>
              <option value="ALIPAY">支付宝</option>
              <option value="CASH">现金</option>
              <option value="CARD">银行卡</option>
              <option value="TRANSFER">对公转账</option>
            </select>
          </div>
        </div>

        ${
          type === "INCOME"
            ? `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px">
                 <div class="pc-field">
                   <label>关联患者（可选）</label>
                   <select class="pc-select" id="fPatient">
                     <option value="0">不关联</option>
                     ${state.patients.map((p) => `<option value="${p.id}">${escapeHTML(p.name)} · ${p.phone.slice(-4)}</option>`).join("")}
                   </select>
                 </div>
                 <div class="pc-field">
                   <label>业绩医生（可选）</label>
                   <select class="pc-select" id="fDoctor">
                     <option value="0">不关联</option>
                     ${state.doctors.map((d) => `<option value="${d.id}">${escapeHTML(d.name)} · ${escapeHTML(d.deptName)}</option>`).join("")}
                   </select>
                 </div>
               </div>`
            : `<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:14px">
                 <div class="pc-field">
                   <label>对方单位（可选）</label>
                   <input class="pc-input" id="fCounter" placeholder="如：房东、供应商" maxlength="30" />
                 </div>
                 <div class="pc-field">
                   <label>票据号（可选）</label>
                   <input class="pc-input" id="fInvoice" placeholder="发票/收据号" maxlength="40" />
                 </div>
               </div>`
        }

        <div class="pc-field">
          <label>摘要（可选）</label>
          <input class="pc-input" id="fDesc" placeholder="${type === "INCOME" ? "如：36 牙根管治疗" : "如：11 月房租"}" maxlength="60" />
        </div>
        <div class="pc-form__err" id="billErr" style="margin-top:10px"></div>
      </div>
      <div class="pc-drawer__foot">
        <button class="btn btn--ghost btn--sm" data-act="continue">保存并继续</button>
        <button class="btn btn--primary btn--sm" data-act="save">保存</button>
      </div>`;

    bind();
  };

  const bind = () => {
    drawer.querySelectorAll("[data-type]").forEach((b) => {
      b.addEventListener("click", () => {
        type = b.dataset.type;
        bomMode = false;
        selectedItemId = 0;
        bomRows = [];
        categoryId = 0;
        render();
      });
    });
    drawer.querySelector("#fCatSel").addEventListener("change", (e) => {
      categoryId = Number(e.target.value);
    });
    drawer.querySelector("#bomSwitch")?.addEventListener("click", () => {
      bomMode = !bomMode;
      render();
    });
    drawer.querySelector("#fItemSel")?.addEventListener("change", (e) => {
      selectedItemId = Number(e.target.value);
      const bom = state.boms.find((b) => b.itemId === selectedItemId);
      bomRows = (bom?.lines || []).map((l) => ({ ...l, checked: true, qty: l.qty }));
      renderBomRows();
      const desc = drawer.querySelector("#fDesc");
      if (desc && !desc.value.trim()) {
        const item = state.items.find((i) => i.id === selectedItemId);
        if (item) desc.value = `${item.name} · 耗材成本`;
      }
    });
    drawer.querySelector("#bomLines")?.addEventListener("input", (e) => {
      const qtyEl = e.target.closest("[data-qty]");
      if (qtyEl) {
        const id = Number(qtyEl.dataset.qty);
        const row = bomRows.find((r) => r.consumableId === id);
        if (row) {
          let v = Number(qtyEl.value);
          if (!Number.isFinite(v) || v <= 0) v = row.allowDecimal ? 0.01 : 1;
          if (!row.allowDecimal) v = Math.round(v);
          if (row.stockQty != null && v > row.stockQty) {
            v = row.allowDecimal ? Number(row.stockQty.toFixed(2)) : Math.floor(row.stockQty);
            toast(`「${row.name}」最多可用 ${row.stockQty}${row.unit || ""}，已自动调整`, "warn", 3000);
          }
          row.qty = Math.max(row.allowDecimal ? 0.01 : 1, v);
          if (String(row.qty) !== qtyEl.value) qtyEl.value = row.qty;
        }
        recalc();
      }
    });
    drawer.querySelector("#bomLines")?.addEventListener("change", (e) => {
      const box = e.target.closest("[data-check]");
      if (box) {
        const id = Number(box.dataset.check);
        const row = bomRows.find((r) => r.consumableId === id);
        if (row) row.checked = box.checked;
        recalc();
      }
    });
    renderBomRows();
    drawer.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => onAct(b.dataset.act)));
  };

  const renderBomRows = () => {
    const box = drawer.querySelector("#bomLines");
    if (!box) return;
    if (!selectedItemId) {
      box.innerHTML = `<div class="fin-bom-empty">先选择诊疗项目，系统会带出默认耗材清单</div>`;
      recalc();
      return;
    }
    if (!bomRows.length) {
      box.innerHTML = `<div class="fin-bom-empty">该项目还没有配置耗材清单，可到「耗材与项目」里配置</div>`;
      recalc();
      return;
    }
    box.innerHTML = bomRows
      .map(
        (r) => `<label class="fin-bom-row">
          <input type="checkbox" data-check="${r.consumableId}" ${r.checked ? "checked" : ""} />
          <span class="fin-bom-row__name">${escapeHTML(r.name)}${r.spec ? `<em>${escapeHTML(r.spec)}</em>` : ""}</span>
          <span class="fin-bom-row__price">¥${r.unitPrice}/${r.unit}</span>
          <input class="fin-bom-row__qty" type="number" min="${r.allowDecimal ? 0.01 : 1}" max="999" step="${r.allowDecimal ? 0.1 : 1}" data-qty="${r.consumableId}" value="${r.qty}" />
          <b class="fin-bom-row__sub">¥${(r.unitPrice * r.qty).toFixed(2)}</b>
        </label>`
      )
      .join("");
    recalc();
  };

  const bomTotal = () =>
    bomRows.filter((r) => r.checked).reduce((n, r) => n + r.unitPrice * r.qty, 0);

  const recalc = () => {
    if (!bomMode) return;
    const total = bomTotal();
    const totalEl = drawer.querySelector("#bomTotal");
    const amountEl = drawer.querySelector("#fAmount");
    if (totalEl) totalEl.textContent = `¥${total.toFixed(2)}`;
    if (amountEl) amountEl.value = total ? total.toFixed(2) : "";
  };

  const close = () => {
    drawer.classList.remove("is-open");
    mask.classList.remove("is-open");
    document.removeEventListener("keydown", onKey);
    setTimeout(() => {
      drawer.remove();
      mask.remove();
    }, 200);
  };
  const onKey = (e) => {
    if (e.key === "Escape") close();
  };

  async function onAct(act) {
    if (act === "close") return close();
    const err = drawer.querySelector("#billErr");
    const date = drawer.querySelector("#fDate").value;
    const paymentMethod = drawer.querySelector("#fPay2").value;
    const description = drawer.querySelector("#fDesc").value.trim();
    err.textContent = "";
    if (!date) return (err.textContent = "请选择日期");
    if (date > todayStr) return (err.textContent = "不能记录未来日期的账");

    const payload = { type, occurredOn: date, paymentMethod, description };
    if (bomMode) {
      if (!selectedItemId) return (err.textContent = "请选择诊疗项目");
      const lines = bomRows.filter((r) => r.checked).map((r) => ({ consumableId: r.consumableId, qty: Number(r.qty) || 1 }));
      if (!lines.length) return (err.textContent = "请至少勾选一项耗材");
      if (!bomTotal()) return (err.textContent = "材料成本不能为 0");
      payload.itemId = selectedItemId;
      payload.consumableLines = lines;
      payload.categoryId = 15;
    } else {
      if (!categoryId) return (err.textContent = "请选择分类");
      const amount = Number(drawer.querySelector("#fAmount").value);
      if (!amount || amount <= 0) {
        drawer.querySelector("#amountWrap").classList.add("is-error");
        return (err.textContent = "请输入大于 0 的金额");
      }
      payload.categoryId = categoryId;
      payload.amount = amount;
      if (type === "INCOME") {
        payload.patientId = Number(drawer.querySelector("#fPatient").value) || null;
        payload.doctorId = Number(drawer.querySelector("#fDoctor").value) || null;
      } else {
        payload.counterparty = drawer.querySelector("#fCounter").value.trim();
        payload.invoiceNo = drawer.querySelector("#fInvoice").value.trim();
      }
    }

    const btn = drawer.querySelector(`[data-act="${act}"]`);
    btn.disabled = true;
    try {
      await API.createFinanceBill(payload);
      toast(bomMode ? "已按耗材清单记账" : "已记账");
      const cons = await API.listFinanceConsumables();
      state.consumables = cons.list;
      await loadSummary();
      loadBills();
      if (act === "save") close();
      else {
        drawer.querySelector("#fAmount").value = bomMode ? drawer.querySelector("#fAmount").value : "";
        drawer.querySelector("#fDesc").value = "";
        if (!bomMode) drawer.querySelector("#fAmount").focus();
      }
    } catch (e) {
      err.textContent = e.message;
    } finally {
      btn.disabled = false;
    }
  }

  render();
  requestAnimationFrame(() => {
    mask.classList.add("is-open");
    drawer.classList.add("is-open");
  });
  mask.addEventListener("click", close);
  document.addEventListener("keydown", onKey);
}

/* ---------------- 分类与项目 ---------------- */
async function loadCategoriesTab() {
  state.categories = await API.listFinanceCategories();
  state.items = await API.listFinanceItems();
  renderItemTable();
  renderCategoryLists();
}

function renderItemTable() {
  const rows = state.items;
  document.getElementById("itemBox").innerHTML = pcTable({
    columns: [
      { label: "项目", render: (r) => `<span class="strong">${escapeHTML(r.name)}</span>` },
      { label: "分类", render: (r) => escapeHTML(r.categoryName) },
      { label: "参考价", render: (r) => `<span class="t-num">${money(r.price)}</span>` },
      { label: "单位", render: (r) => escapeHTML(r.unit) },
      {
        label: "操作",
        cls: "ops",
        render: (r) => `<div class="ops__inner"><button class="pc-link" data-item="${r.id}">编辑</button></div>`,
      },
    ],
    rows,
    empty: { title: "还没有项目", desc: "新增洗牙、根管治疗等价目，方便记账时参考" },
  });
}

function renderCategoryLists() {
  const pill = (c) => `
    <button class="fin-cat-pill ${c.status === 0 ? "is-off" : ""}" data-cat="${c.id}" style="cursor:pointer">
      <i class="fin-cat-dot" style="background:${c.color}"></i>${escapeHTML(c.name)}
      ${c.isFixed ? `<span class="tag tag--brand" style="transform:scale(.86)">固定</span>` : ""}
      ${c.status === 0 ? `<span class="tag tag--cancel" style="transform:scale(.86)">停用</span>` : ""}
      <span class="fin-cat-del" data-del="${c.id}" title="删除">×</span>
    </button>`;
  document.getElementById("expenseCats").innerHTML =
    state.categories.filter((c) => c.type === "EXPENSE").map(pill).join("") ||
    `<span style="color:var(--text-4);font-size:12.5px">暂无分类</span>`;
  document.getElementById("incomeCats").innerHTML =
    state.categories.filter((c) => c.type === "INCOME").map(pill).join("") ||
    `<span style="color:var(--text-4);font-size:12.5px">暂无分类</span>`;
}

function onItemAction(e) {
  const btn = e.target.closest("[data-item]");
  if (!btn) return;
  openItemModal(state.items.find((i) => i.id === Number(btn.dataset.item)));
}

function openItemModal(item = null) {
  const cats = state.categories.filter((c) => c.type === "INCOME" && c.status !== 0);
  const { el } = pcModal({
    title: item ? "编辑项目" : "新增项目",
    body: `
      <div class="pc-field"><label>项目名称</label><input class="pc-input" id="iName" maxlength="32" value="${escapeHTML(item?.name || "")}" placeholder="如：全瓷冠" /></div>
      <div class="pc-field"><label>收入分类</label><select class="pc-select" id="iCat">
        ${cats.map((c) => `<option value="${c.id}" ${item?.categoryId === c.id ? "selected" : ""}>${c.name}</option>`).join("")}
      </select></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="pc-field"><label>参考价</label><input class="pc-input" id="iPrice" type="number" min="0" value="${item?.price ?? 0}" /></div>
        <div class="pc-field"><label>单位</label><input class="pc-input" id="iUnit" maxlength="8" value="${escapeHTML(item?.unit || "次")}" /></div>
      </div>
      <div class="pc-form__err" id="itemErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             ${item ? `<button class="btn btn--danger btn--sm" data-act="del" style="flex:0 0 auto">删除</button>` : ""}
             <button class="btn btn--primary btn--sm" data-act="ok">保存</button>`,
    width: 460,
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act === "del") {
      el.closest(".pc-mask").remove();
      return confirmDeleteItem(item);
    }
    if (act !== "ok") return;
    const err = el.querySelector("#itemErr");
    const payload = {
      id: item?.id,
      name: el.querySelector("#iName").value.trim(),
      categoryId: Number(el.querySelector("#iCat").value),
      price: Number(el.querySelector("#iPrice").value),
      unit: el.querySelector("#iUnit").value.trim() || "次",
    };
    if (!payload.name) return (err.textContent = "请输入项目名称");
    try {
      await API.saveFinanceItem(payload);
      el.closest(".pc-mask").remove();
      toast("已保存");
      loadCategoriesTab();
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
}

function openCategoryModal(cat = null, type = "EXPENSE") {
  const t = cat?.type || type;
  const { el } = pcModal({
    title: cat ? "编辑分类" : `新增${t === "EXPENSE" ? "支出" : "收入"}分类`,
    body: `
      <div class="pc-field"><label>分类名称</label><input class="pc-input" id="cName" maxlength="16" value="${escapeHTML(cat?.name || "")}" placeholder="如：口腔医用耗材 / 根管治疗" /></div>
      ${t === "EXPENSE" ? `<div class="pc-field"><label>是否固定支出</label>
        <div class="pc-switch-field"><button class="switch ${cat?.isFixed ? "is-on" : ""}" id="cFixed" type="button"></button>
        <span style="font-size:12.5px;color:var(--text-4)">房租、水电、工资等每月固定项</span></div></div>` : ""}
      ${
        cat
          ? `<div class="pc-field"><label>启用状态</label>
             <div class="pc-switch-field"><button class="switch ${cat.status !== 0 ? "is-on" : ""}" id="cStatus" type="button"></button>
             <span style="font-size:12.5px;color:var(--text-4)">停用后不再出现在记账下拉框，历史流水保留</span></div></div>`
          : ""
      }
      <div class="pc-form__err" id="catErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             ${cat ? `<button class="btn btn--danger btn--sm" data-act="del" style="flex:0 0 auto">删除</button>` : ""}
             <button class="btn btn--primary btn--sm" data-act="ok">保存</button>`,
    width: 420,
    onMount: (modal) => {
      modal.querySelector("#cFixed")?.addEventListener("click", (e) => e.currentTarget.classList.toggle("is-on"));
      modal.querySelector("#cStatus")?.addEventListener("click", (e) => e.currentTarget.classList.toggle("is-on"));
    },
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act === "del") {
      el.closest(".pc-mask").remove();
      return confirmDeleteCategory(cat.id);
    }
    if (act !== "ok") return;
    const err = el.querySelector("#catErr");
    const payload = {
      id: cat?.id,
      type: t,
      name: el.querySelector("#cName").value.trim(),
      isFixed: el.querySelector("#cFixed")?.classList.contains("is-on") ? 1 : 0,
      status: el.querySelector("#cStatus") ? (el.querySelector("#cStatus").classList.contains("is-on") ? 1 : 0) : 1,
    };
    if (!payload.name) return (err.textContent = "请输入分类名称");
    try {
      await API.saveFinanceCategory(payload);
      el.closest(".pc-mask").remove();
      toast("已保存");
      state.categories = await API.listFinanceCategories();
      fillCategorySelect();
      loadCategoriesTab();
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
}

/* ---------------- 固定支出 / 导出 ---------------- */
async function generateFixed() {
  try {
    const res = await API.generateRecurringExpenses({ month: state.month });
    toast(res.count ? `已生成 ${res.count} 笔固定支出` : "本月固定支出已生成过");
    await loadSummary();
    loadBills();
  } catch (e) {
    toast(e.message, "err");
  }
}

async function exportCsv() {
  try {
    const data = await API.listFinanceBills({
      month: state.month,
      type: state.type,
      categoryId: state.categoryId,
      paymentMethod: state.payment,
      keyword: state.keyword,
      page: 1,
      size: 100000,
    });
    const head = ["日期", "单号", "类型", "分类", "摘要", "患者", "医生", "金额", "支付方式", "状态", "作废原因"];
    const lines = [head.join(",")];
    data.list.forEach((b) => {
      lines.push(
        [
          b.occurredOn,
          b.billNo,
          b.type === "INCOME" ? "收入" : "支出",
          b.categoryName,
          b.description,
          b.patientName,
          b.doctorName,
          b.amount,
          b.paymentLabel,
          b.status === "NORMAL" ? "正常" : "已作废",
          b.voidReason || "",
        ]
          .map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`)
          .join(",")
      );
    });
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `经营账房-${state.month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    toast(`已导出 ${data.total} 条`);
  } catch (e) {
    toast(e.message, "err");
  }
}

/* ---------------- 删除分类 / 项目 ---------------- */
async function confirmDeleteCategory(id) {
  const cat = state.categories.find((c) => c.id === id);
  if (!cat) return;
  const ok = await pcConfirm({
    title: `删除分类「${cat.name}」？`,
    desc: "若该分类已被流水或诊疗项目引用，会自动改为「停用」并保留历史数据；未被引用则直接删除。",
    okText: "确认删除",
    danger: true,
  });
  if (!ok) return;
  try {
    const res = await API.deleteFinanceCategory(id);
    toast(res.deactivated ? "已被引用，已改为停用" : "分类已删除");
    state.categories = await API.listFinanceCategories();
    fillCategorySelect();
    loadCategoriesTab();
  } catch (e) {
    toast(e.message, "err");
  }
}

async function confirmDeleteItem(item) {
  const ok = await pcConfirm({
    title: `删除项目「${item.name}」？`,
    desc: "项目对应的耗材清单会一并删除；历史流水保留快照，不受影响。",
    okText: "确认删除",
    danger: true,
  });
  if (!ok) return;
  try {
    await API.deleteFinanceItem(item.id);
    toast("项目已删除");
    state.items = await API.listFinanceItems();
    renderItemTable();
  } catch (e) {
    toast(e.message, "err");
  }
}

/* ---------------- 耗材与项目 ---------------- */
async function loadConsumablesTab(keyword = "") {
  try {
    const [boms, consRes] = await Promise.all([
      API.listFinanceBoms(),
      API.listFinanceConsumables({ keyword }),
    ]);
    state.boms = boms;
    state.consumables = consRes.list;
    state.consumableCats = consRes.categories;
    renderBomItems();
    renderConsumableTable();
  } catch (e) {
    toast(e.message, "err");
  }
}

function renderBomItems() {
  const box = document.getElementById("bomItemBox");
  box.innerHTML = pcTable({
    columns: [
      {
        label: "诊疗项目",
        render: (r) => `<span class="strong">${escapeHTML(r.itemName)}</span>
          <span class="t-sub">
            <button class="pc-link" data-bom="${r.itemId}" style="padding:0">配置耗材${r.lines.length ? `（${r.lines.length} 项）` : ""}</button>
            ${r.lines.length ? "" : `<span style="color:#b45309;margin-left:6px">未配置</span>`}
          </span>`,
      },
      { label: "项目分类", render: (r) => escapeHTML(r.categoryName) },
      {
        label: `项目定价<span class="th-help" title="该项目在记账/收费时的标准金额（不含材料成本）。来源：分类与项目里的「参考价」">?</span>`,
        render: (r) => `<span class="t-num">${money(r.price)}</span>`,
      },
      {
        label: `单次材料成本<span class="th-help" title="按耗材清单计算：Σ（耗材单价 × 单次用量）。当前仅含材料，不含人工、房租与设备折旧">?</span>`,
        render: (r) =>
          r.lines.length
            ? `<span class="t-num">${money2(r.cost)}</span><span class="t-sub">${r.lines.length} 项耗材</span>`
            : `<span class="tag tag--pending">未配置</span>`,
      },
      {
        label: `项目净利润<span class="th-help" title="项目定价 − 单次材料成本。当前口径只扣材料成本，尚未分摊人工、房租与设备折旧，不等同于会计净利润">?</span>`,
        render: (r) =>
          `<span class="t-num" style="font-weight:600;color:${r.profit >= 0 ? "var(--text-1)" : "#d92d20"}">${
            r.profit < 0 ? "-" : ""
          }${money(Math.abs(r.profit))}</span>`,
      },
      {
        label: `净利润率<span class="th-help" title="（项目定价 − 单次材料成本）÷ 项目定价 × 100%。仅扣材料成本；人工与房租分摊上线后会同步下调该值">?</span>`,
        render: (r) =>
          r.profitRate === null
            ? "—"
            : `<span class="t-num" style="color:${
                r.profitRate >= 40 ? "#0e9f6e" : r.profitRate >= 0 ? "var(--text-2)" : "#d92d20"
              }">${r.profitRate}%</span>`,
      },
    ],
    rows: state.boms,
    empty: { title: "还没有诊疗项目", desc: "先在「分类与项目」新增项目" },
  });
  box.querySelectorAll("[data-bom]").forEach((b) => {
    b.addEventListener("click", () => openBomModal(Number(b.dataset.bom)));
  });
}

function renderConsumableTable() {
  const box = document.getElementById("consumableBox");
  box.innerHTML = pcTable({
    columns: [
      {
        label: "耗材",
        render: (r) =>
          `<span class="strong">${escapeHTML(r.name)}</span>${r.spec ? `<span class="t-sub">${escapeHTML(r.spec)}</span>` : ""}`,
      },
      { label: "分类", render: (r) => escapeHTML((r.categories || [r.category]).join("、")) },
      {
        label: "单位",
        render: (r) => `${escapeHTML(r.unit)}<span class="t-sub">${r.allowDecimal ? "可小数" : "整数"}</span>`,
      },
      {
        label: `采购单价<span class="th-help" title="该耗材的进货单价，用于自动核算材料成本 = 单价 × 用量">?</span>`,
        render: (r) => `<span class="t-num">${money2(r.unitPrice)}</span>`,
      },
      {
        label: `当前库存<span class="th-help" title="当前可用数量；配置耗材清单时用量不能超过该库存">?</span>`,
        render: (r) =>
          `<span class="t-num" style="color:${r.stockQty <= 10 ? "#d92d20" : "var(--text-2)"}">${Number(r.stockQty.toFixed(2))}</span>${r.lowStock ? `<span class="tag tag--pending" style="transform:scale(.86);margin-left:4px">偏低</span>` : ""}`,
      },
      {
        label: "操作",
        cls: "ops",
        render: (r) => `<div class="ops__inner">
          <button class="pc-link" data-cons="${r.id}">编辑</button>
          <button class="pc-link pc-link--danger" data-delcons="${r.id}">删除</button>
        </div>`,
      },
    ],
    rows: state.consumables,
    empty: { title: "耗材库是空的", desc: "点右上角「新增耗材」添加第一项" },
  });
  box.querySelectorAll("[data-cons]").forEach((b) => {
    b.addEventListener("click", () => openConsumableModal(state.consumables.find((c) => c.id === Number(b.dataset.cons))));
  });
  box.querySelectorAll("[data-delcons]").forEach((b) => {
    b.addEventListener("click", () => confirmDeleteConsumable(Number(b.dataset.delcons)));
  });
}

function openConsumableModal(c = null) {
  const cats = state.consumableCats.length
    ? state.consumableCats
    : ["一次性用品", "麻醉", "洁牙", "充填修复", "根管", "修复", "种植", "正畸", "儿童预防", "牙周", "美白", "消毒"];
  const { el } = pcModal({
    title: c ? "编辑耗材" : "新增耗材",
    sub: "单价用于自动核算材料成本；数量为当前库存",
    body: `
      <div class="pc-field"><label>耗材名称</label><input class="pc-input" id="kName" maxlength="40" value="${escapeHTML(c?.name || "")}" placeholder="如：光固化复合树脂" /></div>
      <div class="pc-field"><label>规格</label><input class="pc-input" id="kSpec" maxlength="40" value="${escapeHTML(c?.spec || "")}" placeholder="如：A2/A3 4g" /></div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="pc-field"><label>分类（可多选）</label><div id="kCatBox"></div></div>
        <div class="pc-field"><label>单位</label><input class="pc-input" id="kUnit" maxlength="8" value="${escapeHTML(c?.unit || "")}" placeholder="支 / 盒 / 颗" /></div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px">
        <div class="pc-field"><label>单价（元）</label><input class="pc-input" id="kPrice" type="number" min="0" step="0.01" value="${c?.unitPrice ?? 0}" /></div>
        <div class="pc-field"><label>数量（库存）</label><input class="pc-input" id="kStock" type="number" min="0" step="1" value="${c?.stockQty ?? 0}" /></div>
      </div>
      <div class="pc-field"><label>用量精度</label>
        <div class="pc-switch-field">
          <button class="switch ${c && c.allowDecimal ? "is-on" : ""}" id="kDec" type="button"></button>
          <span style="font-size:12.5px;color:var(--text-4)" id="kDecHint">关闭：只能按整数领用（如 1 套、2 只）</span>
        </div>
      </div>
      <div class="pc-form__err" id="consErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             ${c ? `<button class="btn btn--danger btn--sm" data-act="del" style="flex:0 0 auto">删除</button>` : ""}
             <button class="btn btn--primary btn--sm" data-act="ok">保存</button>`,
    width: 480,
    onMount: (modal) => {
      const sw = modal.querySelector("#kDec");
      const hint = modal.querySelector("#kDecHint");
      const refreshHint = () => {
        hint.textContent = sw.classList.contains("is-on")
          ? "开启：可按小数领用（如 0.2 支、0.5 套）"
          : "关闭：只能按整数领用（如 1 套、2 只）";
      };
      sw.addEventListener("click", () => {
        sw.classList.toggle("is-on");
        refreshHint();
      });
      refreshHint();

      const ms = pcMultiSelect({
        options: cats,
        value: c ? c.categories || String(c.category || "").split("、") : [],
        allowCustom: true,
        placeholder: "点此选择分类，可多选",
      });
      modal.querySelector("#kCatBox").appendChild(ms.el);
      modal._catSelect = ms;
    },
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act === "del") {
      el.closest(".pc-mask").remove();
      return confirmDeleteConsumable(c.id);
    }
    if (act !== "ok") return;
    const err = el.querySelector("#consErr");
    const payload = {
      id: c?.id,
      name: el.querySelector("#kName").value.trim(),
      spec: el.querySelector("#kSpec").value.trim(),
      categories: el._catSelect.getValue(),
      unit: el.querySelector("#kUnit").value.trim(),
      unitPrice: Number(el.querySelector("#kPrice").value),
      stockQty: Number(el.querySelector("#kStock").value),
      allowDecimal: el.querySelector("#kDec").classList.contains("is-on") ? 1 : 0,
    };
    if (!payload.name) return (err.textContent = "请输入耗材名称");
    if (!payload.unit) return (err.textContent = "请输入单位");
    if (!payload.categories.length) return (err.textContent = "请至少选择一个分类");
    try {
      await API.saveFinanceConsumable(payload);
      el.closest(".pc-mask").remove();
      toast("耗材已保存");
      await loadConsumablesTab(document.getElementById("consKw")?.value.trim() || "");
    } catch (e2) {
      err.textContent = e2.message;
    }
  });
}

async function confirmDeleteConsumable(id) {
  const c = state.consumables.find((x) => x.id === id);
  if (!c) return;
  const ok = await pcConfirm({
    title: `删除耗材「${c.name}」？`,
    desc: "若已被诊疗项目的耗材清单引用，需要先在清单中移除。",
    okText: "确认删除",
    danger: true,
  });
  if (!ok) return;
  try {
    await API.deleteFinanceConsumable(id);
    toast("耗材已删除");
    await loadConsumablesTab();
  } catch (e) {
    toast(e.message, "err", 3200);
  }
}

async function openBomModal(itemId) {
  const bomRow = state.boms.find((b) => b.itemId === itemId);
  const item =
    state.items.find((i) => i.id === itemId) ||
    (bomRow ? { id: itemId, name: bomRow.itemName, price: bomRow.price } : null);
  if (!item) {
    toast("项目不存在，请刷新页面后重试", "err");
    return;
  }
  const all = (await API.listFinanceConsumables()).list;
  const bom = state.boms.find((b) => b.itemId === itemId);
  const selected = new Map((bom?.lines || []).map((l) => [l.consumableId, l.qty]));
  let keyword = "";

  const { el } = pcModal({
    title: `${item.name} · 耗材清单`,
    sub: "勾选每次治疗默认消耗的耗材，并设置数量；记账时会自动带出",
    body: `
      <div class="pc-field" style="margin-bottom:10px">
        <input class="pc-input" id="bomKw" placeholder="搜索耗材名称 / 规格" />
      </div>
      <div class="fin-bom-picker" id="bomPicker"></div>
      <div class="fin-bom-total" style="margin-top:10px">材料成本合计 <b id="bomModalTotal">¥0.00</b></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--primary btn--sm" data-act="ok">保存清单</button>`,
    width: 640,
  });

  const draw = () => {
    const list = all.filter((c) => !keyword || c.name.includes(keyword) || (c.spec || "").includes(keyword));
    list.sort((a, b) => (selected.has(b.id) ? 1 : 0) - (selected.has(a.id) ? 1 : 0));
    el.querySelector("#bomPicker").innerHTML =
      list
        .map(
          (c) => `<label class="fin-bom-pick">
            <input type="checkbox" data-pick="${c.id}" ${selected.has(c.id) ? "checked" : ""} />
            <span class="fin-bom-pick__name">${escapeHTML(c.name)}${c.spec ? `<em>${escapeHTML(c.spec)}</em>` : ""}</span>
            <span class="fin-bom-pick__price">¥${c.unitPrice}/${c.unit} · 库存 ${c.stockQty}</span>
            <input class="fin-bom-row__qty" type="number" min="${c.allowDecimal ? 0.01 : 1}" max="${c.stockQty}" step="${c.allowDecimal ? 0.1 : 1}" data-qty2="${c.id}" value="${selected.get(c.id) || 1}" ${selected.has(c.id) ? "" : "disabled"} />
          </label>`
        )
        .join("") || `<div class="fin-bom-empty">没有匹配的耗材</div>`;
    bind();
    updateTotal();
  };

  const bind = () => {
    el.querySelectorAll("[data-pick]").forEach((box) => {
      box.addEventListener("change", () => {
        const id = Number(box.dataset.pick);
        const c = all.find((x) => x.id === id);
        if (box.checked) {
          if (!c || c.stockQty <= 0) {
            box.checked = false;
            return toast(`「${c?.name || "该耗材"}」库存为 0，无法加入清单`, "warn", 3000);
          }
          selected.set(id, Math.min(c.allowDecimal ? 1 : 1, c.stockQty));
        } else selected.delete(id);
        draw();
      });
    });
    el.querySelectorAll("[data-qty2]").forEach((input) => {
      input.addEventListener("input", () => {
        const id = Number(input.dataset.qty2);
        const c = all.find((x) => x.id === id);
        let v = Number(input.value);
        if (!Number.isFinite(v) || v <= 0) v = c?.allowDecimal ? 0.01 : 1;
        if (c && !c.allowDecimal) v = Math.round(v);
        /* 不得超过当前库存：超出则提示并自动回填为最大可用库存 */
        if (c && v > c.stockQty) {
          v = c.allowDecimal ? Number(c.stockQty.toFixed(2)) : Math.floor(c.stockQty);
          if (v <= 0) v = 0;
          input.value = v;
          toast(`「${c.name}」最多可用 ${c.stockQty}${c.unit}，已自动调整`, "warn", 3000);
          input.classList.add("is-over");
          setTimeout(() => input.classList.remove("is-over"), 1200);
        } else {
          if (String(v) !== input.value) input.value = v;
        }
        selected.set(id, Math.max(c?.allowDecimal ? 0.01 : 1, v || (c?.allowDecimal ? 0.01 : 1)));
        updateTotal();
      });
    });
  };

  const updateTotal = () => {
    let total = 0;
    selected.forEach((qty, id) => {
      const c = all.find((x) => x.id === id);
      if (c) total += c.unitPrice * qty;
    });
    const t = el.querySelector("#bomModalTotal");
    if (t) t.textContent = `¥${total.toFixed(2)}`;
  };

  el.querySelector("#bomKw").addEventListener(
    "input",
    debounce((e) => {
      keyword = e.target.value.trim();
      draw();
    }, 200)
  );

  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act !== "ok") return;
    try {
      await API.saveFinanceBom({
        itemId,
        lines: [...selected.entries()].map(([consumableId, qty]) => ({ consumableId, qty })),
      });
      el.closest(".pc-mask").remove();
      toast("耗材清单已保存");
      await loadConsumablesTab();
    } catch (e2) {
      toast(e2.message, "err", 3200);
    }
  });

  draw();
}


/* ---------------- 月结锁账（P1） ---------------- */
async function onLockClick() {
  if (state.locked) return unlockMonth();
  return lockMonth();
}

async function lockMonth() {
  const m = state.month;
  const ok = await pcConfirm({
    title: `月结 ${m}？`,
    desc: "月结后该月流水只读，不能新增或作废；需要修改时可由管理员反结账并填写原因。",
    okText: "确认月结",
  });
  if (!ok) return;
  try {
    await API.lockFinanceMonth(m);
    toast(`${m} 已月结`);
    await loadSummary();
    loadBills();
  } catch (e) {
    toast(e.message, "err");
  }
}

async function unlockMonth() {
  const m = state.month;
  const { el } = pcModal({
    title: `反结账 ${m}`,
    sub: "需填写原因，操作会写入日志",
    body: `<div class="pc-field"><label>反结账原因 <span style="color:#d92d20">*</span></label>
      <textarea class="pc-input" id="ulReason" rows="2" maxlength="100" placeholder="如：补充漏记的耗材支出"></textarea>
      <div class="pc-form__err" id="ulErr"></div></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="cancel">取消</button>
             <button class="btn btn--danger btn--sm" data-act="ok">确认反结账</button>`,
    width: 420,
  });
  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (act === "cancel") return el.closest(".pc-mask").remove();
    if (act !== "ok") return;
    const reason = el.querySelector("#ulReason").value.trim();
    if (!reason) return (el.querySelector("#ulErr").textContent = "请填写原因");
    try {
      await API.unlockFinanceMonth(m, reason);
      el.closest(".pc-mask").remove();
      toast("已反结账，该月可编辑");
      await loadSummary();
      loadBills();
    } catch (err) {
      el.querySelector("#ulErr").textContent = err.message;
    }
  });
}


/* ---------------- 耗材分类管理 ---------------- */
async function openCategoryManager() {
  let rows = [];
  try {
    rows = await API.listConsumableCategories();
  } catch (e) {
    return toast(e.message, "err");
  }

  const { el } = pcModal({
    title: "耗材分类管理",
    sub: "分类可自定义新增、改名与删除；被耗材引用的分类需先调整耗材才能删除",
    body: `
      <div class="cat-manage">
        <div class="cat-manage__add">
          <input class="pc-input" id="newCatName" maxlength="16" placeholder="输入新分类名称，如「数字化种植」" />
          <button class="btn btn--primary btn--sm" id="addCatBtn">${icon("plus")} 新增</button>
        </div>
        <div class="cat-manage__list" id="catList"></div>
      </div>
      <div class="cat-manage__msg" id="catErr"></div>`,
    footer: `<button class="btn btn--ghost btn--sm" data-act="close">关闭</button>`,
    width: 520,
  });

  const draw = (list, highlight = "") => {
    el.querySelector("#catList").innerHTML = list.length
      ? list
          .map(
            (c) => `<div class="cat-manage__row ${c.name === highlight ? "is-new" : ""}" data-name="${escapeHTML(c.name)}">
              <span class="cat-manage__name">${escapeHTML(c.name)}</span>
              <span class="cat-manage__count">${c.count} 项耗材</span>
              <span class="cat-manage__ops">
                <button class="pc-link" data-rename="${escapeHTML(c.name)}">改名</button>
                <button class="pc-link pc-link--danger" data-delcat="${escapeHTML(c.name)}" ${c.count ? "disabled title=\"该分类已被耗材使用，需先调整耗材分类\"" : ""}>删除</button>
              </span>
            </div>`
          )
          .join("")
      : `<div class="pc-empty" style="padding:28px"><div class="pc-empty__title">还没有分类</div></div>`;
  };
  draw(rows);

  const err = el.querySelector("#catErr");
  const msg = (text, ok = false) => {
    err.textContent = text;
    err.classList.toggle("is-ok", ok);
  };
  const reload = async (highlight = "") => {
    rows = await API.listConsumableCategories();
    draw(rows, highlight);
    const cons = await API.listFinanceConsumables();
    state.consumables = cons.list;
    state.consumableCats = cons.categories;
    renderConsumableTable();
    if (highlight) {
      const row = el.querySelector(`.cat-manage__row[data-name="${CSS.escape(highlight)}"]`);
      row?.scrollIntoView({ block: "center", behavior: "smooth" });
      setTimeout(() => row?.classList.remove("is-new"), 2200);
    }
  };

  el.querySelector("#addCatBtn").addEventListener("click", async () => {
    msg("");
    const input = el.querySelector("#newCatName");
    const name = input.value.trim();
    if (!name) return msg("请输入分类名称");
    if (name.length > 16) return msg("分类名不能超过 16 个字符");
    const btn = el.querySelector("#addCatBtn");
    btn.disabled = true;
    try {
      await API.saveConsumableCategory({ name });
      input.value = "";
      msg(`已新增分类「${name}」，下方列表已高亮`, true);
      await reload(name);
    } catch (e) {
      msg(e.message);
    } finally {
      btn.disabled = false;
    }
  });
  el.querySelector("#newCatName").addEventListener("keydown", (e) => {
    if (e.key === "Enter") el.querySelector("#addCatBtn").click();
  });

  el.querySelector("#catList").addEventListener("click", async (e) => {
    const rename = e.target.closest("[data-rename]");
    const del = e.target.closest("[data-delcat]");
    msg("");
    if (rename) {
      const oldName = rename.dataset.rename;
      const input = prompt(`把「${oldName}」改名为：`, oldName);
      if (!input || !input.trim() || input.trim() === oldName) return;
      try {
        const next = input.trim();
        await API.saveConsumableCategory({ name: next, oldName });
        msg(`已改名为「${next}」，相关耗材已同步`, true);
        await reload(next);
      } catch (e2) {
        msg(e2.message);
      }
      return;
    }
    if (del) {
      const name = del.dataset.delcat;
      const ok = await pcConfirm({
        title: `删除分类「${name}」？`,
        desc: "仅未被任何耗材使用的分类可删除。",
        okText: "删除",
        danger: true,
      });
      if (!ok) return;
      try {
        await API.deleteConsumableCategory(name);
        msg(`已删除分类「${name}」`, true);
        await reload();
      } catch (e2) {
        msg(e2.message);
      }
    }
  });

  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-act='close']")) el.closest(".pc-mask").remove();
  });
}
