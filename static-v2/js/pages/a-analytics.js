import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import {
  initPcShell,
  pcTable,
  icon,
  escapeHTML,
  toast,
  dt,
} from "../core/pc.js";
import { USE_REMOTE } from "../core/env.js";
import {
  mountChart,
  trendOption,
  donutOption,
  hbarOption,
  dailyOption,
  money,
  pct,
  CHART_COLORS,
} from "../core/charts.js";
import {
  privacyButton,
  bindPrivacyButton,
  isHidden,
  currentUserId,
  onPrivacyChange,
} from "../core/privacy.js";

const user = await boot({ role: "ADMIN" });
const state = { range: "6m", doctorId: 0, categoryId: 0, categories: [], doctors: [], data: null, insightLoading: false, insightTried: "" };

if (user) {
  await initPcShell({ role: "ADMIN", module: "analytics", active: "analytics", user });
  renderShell();
  bindPrivacyButton(currentUserId(), icon, () => load());
  onPrivacyChange(() => load());
  bootData();
}

function renderShell() {
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>经营罗盘</h1>
        <p>基于经营账房的收支数据，实时回答「趋势、结构、差距、异常」</p>
      </div>
      <div class="pc-page-head__actions">
        ${privacyButton(icon, isHidden(currentUserId()))}
        <a class="btn btn--ghost btn--sm" href="/admin/finance.html">${icon("wallet")} 去记账</a>
        <button class="btn btn--ghost btn--sm" id="btnExport">${icon("download")} 导出</button>
      </div>
    </div>

    <div class="pc-filters">
      <div class="pc-field">
        <label>时间范围</label>
        <select class="pc-select" id="fRange">
          <option value="this_month">本月</option>
          <option value="last_month">上月</option>
          <option value="3m">近 3 个月</option>
          <option value="6m" selected>近 6 个月</option>
          <option value="12m">近 12 个月</option>
          <option value="year">本年</option>
        </select>
      </div>
      <div class="pc-field">
        <label>医生</label>
        <select class="pc-select" id="fDoctor"><option value="0">全部医生</option></select>
      </div>
      <div class="pc-field">
        <label>项目分类</label>
        <select class="pc-select" id="fCat"><option value="0">全部项目</option></select>
      </div>
      <div class="pc-filters__actions">
        <span class="t-xs" style="color:var(--text-4);margin-right:4px" id="rangeHint"></span>
      </div>
    </div>

    <div class="an-kpis" id="kpis"></div>

    <div class="chart-grid">
      <section class="pc-card chart-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("trend")} 收支趋势（近 12 个月）</div>
          <span class="t-xs" style="color:var(--text-4)">柱：营收 · 线：支出 / 净结余</span>
        </div>
        <div class="pc-card__body"><div class="chart-box" id="chartTrend"></div></div>
      </section>
      <section class="pc-card chart-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("pie")} 收入构成</div>
          <span class="t-xs" style="color:var(--text-4)">按诊疗项目</span>
        </div>
        <div class="pc-card__body"><div class="chart-box" id="chartIncome"></div></div>
      </section>
    </div>

    <div class="chart-grid chart-grid--3">
      <section class="pc-card chart-card">
        <div class="pc-card__head"><div class="pc-card__title">${icon("wallet")} 支出构成</div></div>
        <div class="pc-card__body"><div class="chart-box chart-box--sm" id="chartExpense"></div></div>
      </section>
      <section class="pc-card chart-card">
        <div class="pc-card__head"><div class="pc-card__title">${icon("stethoscope")} 医生业绩</div></div>
        <div class="pc-card__body"><div class="chart-box chart-box--sm" id="chartDoctor"></div></div>
      </section>
      <section class="pc-card chart-card">
        <div class="pc-card__head"><div class="pc-card__title">${icon("calendar")} 近 30 天日营收</div></div>
        <div class="pc-card__body"><div class="chart-box chart-box--sm" id="chartDaily"></div></div>
      </section>
    </div>

    <div class="chart-grid" style="grid-template-columns:1fr 1.2fr">
      <section class="pc-card chart-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("compass")} 获客渠道分布</div>
          <span class="t-xs" style="color:var(--text-4)">按患者来源聚合</span>
        </div>
        <div class="pc-card__body"><div class="chart-box" id="chartSource"></div></div>
      </section>
      <section class="pc-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("user")} 渠道明细</div>
          <span class="t-xs" style="color:var(--text-4)">患者数 / 营收 / 客单价</span>
        </div>
        <div id="sourceBox"></div>
      </section>
    </div>

    <div class="chart-grid" style="grid-template-columns:1.35fr 1fr">
      <section class="pc-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("chart")} 项目 Top 10</div>
          <span class="t-xs" style="color:var(--text-4)">按营收排序</span>
        </div>
        <div id="itemBox"></div>
      </section>
      <section class="pc-card">
        <div class="pc-card__head">
          <div class="pc-card__title">${icon("sparkle")} 经营洞察</div>
          <div style="display:flex;align-items:center;gap:8px">
            <span class="tag tag--brand" id="insightTag">规则生成</span>
            <button class="btn btn--soft btn--sm" id="btnInsight">${icon("sparkle")} AI 生成</button>
          </div>
        </div>
        <div class="pc-card__body">
          <div class="t-xs" id="insightMeta" style="color:var(--text-4);margin-bottom:8px"></div>
          <div class="insight-list" id="insightBox"></div>
        </div>
      </section>
    </div>`;

  document.getElementById("fRange").addEventListener("change", (e) => {
    state.range = e.target.value;
    load();
  });
  document.getElementById("fDoctor").addEventListener("change", (e) => {
    state.doctorId = Number(e.target.value);
    load();
  });
  document.getElementById("fCat").addEventListener("change", (e) => {
    state.categoryId = Number(e.target.value);
    load();
  });
  document.getElementById("btnExport").addEventListener("click", exportCsv);
  document.getElementById("btnInsight").addEventListener("click", () => generateInsights(false));
}

async function bootData() {
  try {
    const [cats, doctors] = await Promise.all([API.listFinanceCategories({ type: "INCOME" }), API.listDoctorOptions()]);
    state.categories = cats;
    state.doctors = doctors;
    document.getElementById("fCat").innerHTML =
      `<option value="0">全部项目</option>` +
      cats.map((c) => `<option value="${c.id}">${c.name}</option>`).join("");
    document.getElementById("fDoctor").innerHTML =
      `<option value="0">全部医生</option>` +
      doctors.map((d) => `<option value="${d.id}">${d.name} · ${d.deptName}</option>`).join("");
    await load();
  } catch (e) {
    toast(e.message, "err");
  }
}

async function load() {
  try {
    const data = await API.getAnalytics({ range: state.range, doctorId: state.doctorId, categoryId: state.categoryId });
    state.data = data;
    document.getElementById("rangeHint").textContent = `${data.range.start} ~ ${data.range.end}`;
    renderKpis(data);
    renderSources(data);
    renderCharts(data);
    renderItems(data);
    renderInsights(data);
    const key = insightKey();
    if (USE_REMOTE && data.insightMeta?.source !== "ai" && state.insightTried !== key && !state.insightLoading) {
      /* 当前筛选/周期还没有 AI 洞察时自动生成一次；失败后可手动重试 */
      generateInsights(true);
    }
  } catch (e) {
    toast(e.message, "err", 3200);
  }
}

function insightKey() {
  return `${state.range}|${state.doctorId}|${state.categoryId}`;
}

async function generateInsights(auto = false) {
  if (state.insightLoading) return;
  const key = insightKey();
  state.insightTried = key;
  state.insightLoading = true;
  if (state.data) renderInsights(state.data);
  try {
    const res = await API.generateAnalyticsInsights({
      range: state.range,
      doctorId: state.doctorId,
      categoryId: state.categoryId,
    });
    if (insightKey() === key && state.data) {
      state.data.insights = res.insights || [];
      state.data.insightMeta = res.meta || { source: "ai" };
      state.data.insightSummary = res.summary || "";
      if (!auto) {
        toast(res.meta?.source === "ai" ? "AI 经营洞察已生成并保存" : "当前为规则洞察（本地演示模式不调用 AI）");
      }
    }
  } catch (e) {
    if (!auto) toast(e.message, "err", 3200);
  } finally {
    state.insightLoading = false;
    if (state.data) renderInsights(state.data);
  }
  const currentKey = insightKey();
  if (!state.insightLoading && state.data && state.data.insightMeta?.source !== "ai" && state.insightTried !== currentKey) {
    generateInsights(true);
  }
}

function delta(cur, before, inverse = false) {
  if (before === null || before === undefined || before === 0 || cur === null || cur === undefined) return "";
  const d = ((cur - before) / Math.abs(before)) * 100;
  const good = inverse ? d <= 0 : d >= 0;
  return `<div class="pc-stat__delta ${d >= 0 ? "up" : "down"}" style="${good ? "" : "color:#d92d20"}">
    ${d >= 0 ? "▲" : "▼"} ${Math.abs(d).toFixed(1)}% <span style="color:var(--text-4)">环比</span></div>`;
}

function kpi(label, iconName, value, extra = "") {
  return `<div class="pc-stat">
    <div class="pc-stat__label">${icon(iconName)} ${label}</div>
    <div class="pc-stat__value">${value}</div>
    ${extra}
  </div>`;
}

function renderKpis(d) {
  const k = d.kpi;
  const c = d.compare;
  document.getElementById("kpis").innerHTML =
    kpi("营收", "wallet", money(k.income), delta(k.income, c.income)) +
    kpi("支出", "receipt", money(k.expense), delta(k.expense, c.expense, true)) +
    kpi("净结余", "trend", money(k.net), delta(k.net, c.net)) +
    kpi("毛利率", "chart", k.margin === null ? "—" : pct(k.margin), delta(k.margin, c.margin)) +
    kpi("就诊人次", "user", `${k.visits}<small>人次</small>`, delta(k.visits, c.visits)) +
    kpi("客单价", "receipt", k.avgTicket === null ? "—" : money(k.avgTicket), delta(k.avgTicket, c.avgTicket)) +
    kpi("固定成本占比", "shield", k.fixedRatio === null ? "—" : pct(k.fixedRatio), `<div class="pc-stat__delta">房租 + 人工 / 总支出</div>`) +
    kpi("盈亏平衡营收", "compass", k.breakEven === null ? "—" : money(k.breakEven), `<div class="pc-stat__delta">固定成本 ${money(k.fixed)}</div>`);
}

function renderCharts(d) {
  mountChart(document.getElementById("chartTrend"), trendOption(d.trend));

  const endMonth = d.range.end.slice(0, 7);
  const goFinance = (params) => {
    const q = new URLSearchParams({ month: endMonth, ...params });
    location.href = `/admin/finance.html?${q.toString()}`;
  };

  const incomeRows = d.composition.income;
  const incomeChart = setChart(
    "chartIncome",
    incomeRows.length ? donutOption(incomeRows, "本期营收", d.kpi.income) : null
  );
  if (incomeChart) {
    incomeChart.on("click", (p) => {
      const row = incomeRows.find((r) => r.name === p.name);
      if (row) goFinance({ categoryId: row.id, type: "INCOME" });
    });
  }

  const expenseRows = d.composition.expense;
  const expenseChart = setChart("chartExpense", expenseRows.length ? hbarOption(expenseRows, { color: CHART_COLORS[4] }) : null);
  if (expenseChart) {
    expenseChart.on("click", (p) => {
      const row = expenseRows.find((r) => r.name === p.name);
      if (row) goFinance({ categoryId: row.id, type: "EXPENSE" });
    });
  }

  const docRows = d.doctorRanking.slice(0, 6).map((x) => ({ name: x.name, amount: x.amount }));
  const docChart = setChart("chartDoctor", docRows.length ? hbarOption(docRows, { color: CHART_COLORS[1] }) : null);
  if (docChart) {
    docChart.on("click", (p) => goFinance({ keyword: p.name }));
  }

  setChart("chartDaily", dailyOption(d.daily));

  /* 获客渠道分布（按营收排序的横向柱状图） */
  const srcRows = (d.sources || []).slice(0, 8).map((x) => ({ name: x.name, amount: x.revenue }));
  const srcChart = setChart(
    "chartSource",
    srcRows.length && srcRows.some((x) => x.amount > 0)
      ? hbarOption(srcRows, { color: CHART_COLORS[2] })
      : null
  );
  if (srcChart) {
    srcChart.on("click", (p) => goFinance({ keyword: p.name }));
  }
}

function renderSources(d) {
  const box = document.getElementById("sourceBox");
  const rows = d.sources || [];
  if (!rows.length) {
    box.innerHTML = `<div class="pc-empty" style="padding:36px"><div class="pc-empty__title">暂无渠道数据</div><div class="pc-empty__desc">会员预约时选择「患者来源」后即可统计</div></div>`;
    return;
  }
  box.innerHTML = pcTable({
    columns: [
      { label: "渠道", render: (r) => `<span class="strong">${escapeHTML(r.name)}</span>` },
      { label: "患者数", render: (r) => `<span class="t-num">${r.patients}</span>` },
      { label: "营收", render: (r) => `<span class="t-num">${money(r.revenue)}</span>` },
      { label: "客单价", render: (r) => `<span class="t-num">${money(r.avg)}</span>` },
      { label: "占比", render: (r) => `<span class="t-num">${r.share}%</span>` },
    ],
    rows,
    empty: { title: "暂无渠道数据", desc: "会员预约时选择「患者来源」后即可统计" },
  });
}

function setChart(id, option) {
  const el = document.getElementById(id);
  if (!option) {
    el.innerHTML = `<div class="chart-empty">暂无数据</div>`;
    return null;
  }
  return mountChart(el, option);
}

function renderItems(d) {
  const box = document.getElementById("itemBox");
  box.innerHTML = pcTable({
    columns: [
      { label: "#", render: (r) => `<span class="t-num" style="color:var(--text-4)">${r.rank}</span>` },
      { label: "项目", render: (r) => `<span class="strong">${escapeHTML(r.name)}</span>` },
      { label: "营收", render: (r) => `<span class="t-num">${money(r.amount)}</span>` },
      { label: "笔数", render: (r) => `<span class="t-num">${r.count}</span>` },
      { label: "客单", render: (r) => `<span class="t-num">${money(r.avg)}</span>` },
      { label: "占比", render: (r) => `<span class="t-num">${r.share}%</span>` },
    ],
    rows: d.items,
    empty: { title: "暂无项目数据", desc: "先在经营账房记几笔收入" },
  });
}

function renderInsights(d) {
  const box = document.getElementById("insightBox");
  const tag = document.getElementById("insightTag");
  const metaEl = document.getElementById("insightMeta");
  const btn = document.getElementById("btnInsight");
  const meta = d.insightMeta || {};
  const isAi = meta.source === "ai";
  if (tag) tag.textContent = state.insightLoading ? "AI 分析中…" : (isAi ? "AI 生成" : "规则生成");
  if (metaEl) {
    if (state.insightLoading) {
      metaEl.textContent = "正在调用 DeepSeek 分析经营数据…";
    } else if (isAi) {
      metaEl.textContent = `${meta.engine || "AI"}${meta.generatedAt ? ` · ${dt(meta.generatedAt)}` : ""}`;
    } else if (!USE_REMOTE) {
      metaEl.textContent = "本地演示模式：仅显示规则洞察，不调用外部模型";
    } else {
      metaEl.textContent = "当前为规则生成；点击右上角「AI 生成」调用 DeepSeek，结果会写入数据库";
    }
  }
  if (btn) {
    btn.disabled = state.insightLoading || !USE_REMOTE;
    btn.innerHTML = `${icon("sparkle")} ${!USE_REMOTE ? "本地演示" : (isAi ? "重新生成" : "AI 生成")}`;
  }
  if (!d.insights.length) {
    const aiEmpty = isAi && !state.insightLoading;
    box.innerHTML = `<div class="insight">
      <span class="insight__ico">${icon("check")}</span>
      <div><div class="insight__title">${aiEmpty ? "AI 暂未发现明显异常" : "本月经营平稳"}</div>
      <div class="insight__desc">${aiEmpty ? "可点击「重新生成」再次分析，或结合真实业务判断。" : "没有触发异常规则。保持记账频率，趋势会更准确。"}</div></div>
    </div>`;
    return;
  }
  const disclaimer = isAi && meta.disclaimer
    ? `<div class="t-xs" style="color:var(--text-4);margin-top:10px;line-height:1.6">${escapeHTML(meta.disclaimer)}</div>`
    : "";
  box.innerHTML = d.insights
    .map(
      (x) => `<div class="insight ${x.level === "warn" ? "insight--warn" : ""}">
        <span class="insight__ico">${icon(x.level === "warn" ? "alert" : "info")}</span>
        <div>
          <div class="insight__title">${escapeHTML(x.title)}</div>
          <div class="insight__desc">${escapeHTML(x.desc)}</div>
          ${
            x.action
              ? `<button class="insight__link" data-drill="${escapeHTML(x.action)}">查看相关流水 ›</button>`
              : ""
          }
        </div>
      </div>`
    )
    .join("") + disclaimer;
  box.querySelectorAll("[data-drill]").forEach((b) => {
    b.addEventListener("click", () => {
      const q = new URLSearchParams(b.dataset.drill);
      const month = d.range.end.slice(0, 7);
      q.set("month", month);
      location.href = `/admin/finance.html?${q.toString()}`;
    });
  });
}

function exportCsv() {
  const d = state.data;
  if (!d) return;
  const lines = [
    ["指标", "数值"],
    ["时间范围", `${d.range.start} ~ ${d.range.end}`],
    ["营收", d.kpi.income],
    ["支出", d.kpi.expense],
    ["净结余", d.kpi.net],
    ["毛利率(%)", d.kpi.margin ?? ""],
    ["就诊人次", d.kpi.visits],
    ["客单价", d.kpi.avgTicket ?? ""],
    ["复诊率(%)", d.kpi.repurchase],
    ["盈亏平衡营收", d.kpi.breakEven ?? ""],
    [],
    ["项目", "营收", "笔数", "客单", "占比(%)"],
    ...d.items.map((x) => [x.name, x.amount, x.count, x.avg, x.share]),
  ];
  const csv = lines.map((r) => r.map((v) => `"${String(v ?? "").replace(/"/g, '""')}"`).join(",")).join("\n");
  const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `经营罗盘-${d.range.end}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast("已导出");
}
