/* ===========================================================
   charts.js — ECharts 统一封装（配色/网格/Tooltip/空态）
   =========================================================== */
export const CHART_COLORS = ["#00BFA5", "#2196F3", "#22D3EE", "#12B76A", "#FF9800", "#7C5CFF", "#F4557A"];
const AXIS = "#EBF0F5";
const LABEL = "#9AA8B8";
const TEXT = "#6B7C8D";

let charts = [];
let bound = false;

function bindResize() {
  if (bound) return;
  bound = true;
  window.addEventListener("resize", () => charts.forEach((c) => c && c.resize()));
}

import { isHidden, currentUserId, masked } from "./privacy.js";

export function money(n) {
  if (isHidden(currentUserId())) return masked();
  const v = Number(n || 0);
  return "¥" + v.toLocaleString("zh-CN", { maximumFractionDigits: 0 });
}

export function money2(n) {
  if (isHidden(currentUserId())) return masked();
  const v = Number(n || 0);
  return "¥" + v.toLocaleString("zh-CN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function compact(n) {
  if (isHidden(currentUserId())) return "••";
  const v = Number(n || 0);
  if (Math.abs(v) >= 10000) return (v / 10000).toFixed(v % 10000 === 0 ? 0 : 1) + "万";
  return String(Math.round(v));
}

export function pct(n, digits = 1) {
  if (n === null || n === undefined || Number.isNaN(Number(n))) return "—";
  if (isHidden(currentUserId())) return "•••%";
  return `${Number(n).toFixed(digits)}%`;
}

export function mountChart(el, option) {
  if (!el) return null;
  if (!window.echarts) {
    el.innerHTML = `<div class="chart-empty">图表库未加载，请检查 vendor/echarts.min.js</div>`;
    return null;
  }
  bindResize();
  const chart = window.echarts.init(el);
  chart.setOption(option);
  charts.push(chart);
  return chart;
}

export function clearCharts() {
  charts.forEach((c) => c && c.dispose());
  charts = [];
}

const tooltip = {
  trigger: "axis",
  backgroundColor: "rgba(27,42,58,.92)",
  borderWidth: 0,
  padding: [8, 12],
  textStyle: { color: "#fff", fontSize: 12 },
  axisPointer: { type: "shadow", shadowStyle: { color: "rgba(0,191,165,.06)" } },
};

const grid = { left: 6, right: 14, top: 38, bottom: 6, containLabel: true };

function axisX(data) {
  return {
    type: "category",
    data,
    axisLine: { lineStyle: { color: AXIS } },
    axisTick: { show: false },
    axisLabel: { color: LABEL, fontSize: 11 },
  };
}

function axisY() {
  return {
    type: "value",
    splitLine: { lineStyle: { color: AXIS } },
    axisLabel: { color: LABEL, fontSize: 11, formatter: (v) => compact(v) },
  };
}

function legend(extra = {}) {
  return {
    top: 4,
    right: 0,
    itemWidth: 8,
    itemHeight: 8,
    icon: "circle",
    textStyle: { color: TEXT, fontSize: 11 },
    ...extra,
  };
}

export function trendOption(rows) {
  return {
    color: [CHART_COLORS[0], CHART_COLORS[4], CHART_COLORS[1]],
    grid,
    tooltip: {
      ...tooltip,
      formatter: (ps) => {
        const head = `<div style="font-size:11px;opacity:.7;margin-bottom:4px">${ps[0].axisValue}</div>`;
        return (
          head +
          ps
            .map(
              (p) =>
                `<div style="display:flex;justify-content:space-between;gap:18px"><span>${p.marker}${p.seriesName}</span><b>${money(p.value)}</b></div>`
            )
            .join("")
        );
      },
    },
    legend: legend(),
    xAxis: axisX(rows.map((r) => r.label)),
    yAxis: axisY(),
    series: [
      {
        name: "营收",
        type: "bar",
        data: rows.map((r) => r.income),
        barWidth: 14,
        itemStyle: { borderRadius: [4, 4, 0, 0] },
      },
      {
        name: "支出",
        type: "line",
        smooth: true,
        symbol: "circle",
        symbolSize: 5,
        data: rows.map((r) => r.expense),
        lineStyle: { width: 2 },
      },
      {
        name: "净结余",
        type: "line",
        smooth: true,
        symbol: "circle",
        symbolSize: 4,
        data: rows.map((r) => r.net),
        lineStyle: { width: 2, type: "dashed" },
      },
    ],
  };
}

export function donutOption(rows, centerLabel = "合计", total = null) {
  const sum = total === null ? rows.reduce((n, r) => n + Number(r.amount || 0), 0) : total;
  const data = rows.length
    ? rows.map((r) => ({ name: r.name, value: r.amount, itemStyle: { color: r.color || undefined } }))
    : [{ name: "暂无数据", value: 1, itemStyle: { color: "#EDF2F7" } }];
  return {
    color: CHART_COLORS,
    tooltip: {
      trigger: "item",
      backgroundColor: "rgba(27,42,58,.92)",
      borderWidth: 0,
      padding: [8, 12],
      textStyle: { color: "#fff", fontSize: 12 },
      formatter: (p) => `${p.name}<br/><b>${money(p.value)}</b>（${p.percent}%）`,
    },
    legend: {
      bottom: 0,
      left: "center",
      itemWidth: 8,
      itemHeight: 8,
      icon: "circle",
      textStyle: { color: TEXT, fontSize: 11 },
    },
    graphic: rows.length
      ? [
          {
            type: "text",
            left: "center",
            top: "36%",
            style: { text: centerLabel, fill: LABEL, fontSize: 11, textAlign: "center" },
          },
          {
            type: "text",
            left: "center",
            top: "43%",
            style: { text: money(sum), fill: "#1B2A3A", fontSize: 17, fontWeight: 600, textAlign: "center" },
          },
        ]
      : [],
    series: [
      {
        type: "pie",
        radius: ["58%", "76%"],
        center: ["50%", "44%"],
        avoidLabelOverlap: true,
        itemStyle: { borderColor: "#fff", borderWidth: 2 },
        label: { show: false },
        emphasis: { scale: true, scaleSize: 4 },
        data,
      },
    ],
  };
}

export function hbarOption(rows, { valueKey = "amount", nameKey = "name", color = CHART_COLORS[0], suffix = "" } = {}) {
  const sorted = [...rows].sort((a, b) => a[valueKey] - b[valueKey]);
  return {
    grid: { left: 6, right: 42, top: 8, bottom: 4, containLabel: true },
    tooltip: {
      ...tooltip,
      trigger: "item",
      formatter: (p) => `${p.name}<br/><b>${money(p.value)}${suffix}</b>`,
    },
    xAxis: { type: "value", show: false, max: (v) => Math.max(1, v.max * 1.18) },
    yAxis: {
      type: "category",
      data: sorted.map((r) => r[nameKey]),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: TEXT, fontSize: 11.5 },
    },
    series: [
      {
        type: "bar",
        data: sorted.map((r) => r[valueKey]),
        barWidth: 12,
        itemStyle: { color, borderRadius: [0, 6, 6, 0] },
        label: {
          show: true,
          position: "right",
          color: TEXT,
          fontSize: 11,
          formatter: (p) => compact(p.value),
        },
      },
    ],
  };
}

export function dailyOption(rows) {
  return {
    color: [CHART_COLORS[0]],
    grid: { left: 6, right: 10, top: 16, bottom: 4, containLabel: true },
    tooltip: {
      ...tooltip,
      formatter: (p) => `${p[0].axisValue}<br/><b>${money(p[0].value)}</b>`,
    },
    xAxis: {
      ...axisX(rows.map((r) => r.label)),
      axisLabel: { color: LABEL, fontSize: 10, interval: 4 },
    },
    yAxis: axisY(),
    series: [
      {
        type: "bar",
        data: rows.map((r) => r.income),
        barWidth: 8,
        itemStyle: { borderRadius: [3, 3, 0, 0], opacity: 0.9 },
      },
    ],
  };
}

export function expenseBarOption(rows) {
  return hbarOption(rows, { color: CHART_COLORS[4] });
}
