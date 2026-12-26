/* 公共片段注入 + 演示工具挂载 */
import { icon } from "./icons.js";
import { mountAiRobot } from "./ai-robot.js";

/** 把 [data-icon] 替换为对应 SVG */
export function hydrateIcons(root = document) {
  root.querySelectorAll("[data-icon]").forEach((el) => {
    if (!el.querySelector("svg")) el.innerHTML = icon(el.dataset.icon);
  });
}

async function loadIncludes() {
  const nodes = [...document.querySelectorAll("[data-include]")];
  await Promise.all(
    nodes.map(async (node) => {
      const url = node.dataset.include;
      try {
        const res = await fetch(url);
        const html = await res.text();
        const tmp = document.createElement("div");
        tmp.innerHTML = html.trim();
        const fragment = document.createDocumentFragment();
        [...tmp.childNodes].forEach((n) => fragment.appendChild(n));
        node.replaceWith(fragment);
      } catch (e) {
        console.error("[partials] 加载失败", url, e);
      }
    })
  );
}

export async function initShell({ active = "", demo = true } = {}) {
  hydrateIcons();
  const fromDOM = document.querySelector("[data-include][data-active]")?.dataset.active || "";
  await loadIncludes();
  const tab = active || fromDOM;
  if (tab) {
    document.querySelectorAll(".tabbar__item").forEach((el) => {
      el.classList.toggle("is-active", el.dataset.tab === tab);
    });
  }
  hydrateIcons();
  /* 会员端通用：右下角 AI 助手 */
  mountAiRobot();
}
