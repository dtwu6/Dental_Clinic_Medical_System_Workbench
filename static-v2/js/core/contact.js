/* 诊所联系方式：地图导航与一键拨号 */
import { CLINIC } from "./config.js";
import { API } from "../api/index.js";
import { icon, sheet, toast } from "./ui.js";

const MAPS = {
  baidu: (addr) => `https://map.baidu.com/search/${encodeURIComponent(addr)}`,
  amap: (addr) =>
    `https://uri.amap.com/search?keyword=${encodeURIComponent(addr)}&src=cosine-dental&callnative=1`,
  apple: (addr) => `https://maps.apple.com/?q=${encodeURIComponent(addr)}`,
};

async function clinicInfo() {
  return API.getClinicInfo().catch(() => ({ address: CLINIC.address, phone: CLINIC.phone, hours: "周一至周日 09:00–18:00" }));
}

export async function openMapSheet() {
  const info = await clinicInfo();
  const { el, close } = sheet({
    title: "选择地图导航",
    sub: info.address,
    body: `
      <div class="card" style="box-shadow:none;border:1px solid var(--border);overflow:hidden">
        <button class="cell" type="button" data-map="baidu">
          <span class="cell__ico">${icon("pin")}</span>
          <span class="cell__label">百度地图</span>
          <span class="cell__value">打开 ›</span>
        </button>
        <button class="cell" type="button" data-map="amap">
          <span class="cell__ico cell__ico--blue">${icon("compass")}</span>
          <span class="cell__label">高德地图</span>
          <span class="cell__value">打开 ›</span>
        </button>
        <button class="cell" type="button" data-map="apple">
          <span class="cell__ico cell__ico--slate">${icon("compass")}</span>
          <span class="cell__label">苹果地图</span>
          <span class="cell__value">打开 ›</span>
        </button>
      </div>
      <p class="hint mt-3">将打开对应地图 App；未安装时打开网页版。</p>`,
    footer: `<button class="btn btn--ghost" type="button" data-close>取消</button>`,
  });

  el.addEventListener("click", (e) => {
    if (e.target.closest("[data-close]")) return close();
    const btn = e.target.closest("[data-map]");
    if (!btn) return;
    const url = MAPS[btn.dataset.map]?.(info.address);
    if (!url) return;
    close();
    window.open(url, "_blank", "noopener");
  });
}

export async function openPhoneSheet() {
  const info = await clinicInfo();
  const tel = info.phone.replace(/[^\d+]/g, "");
  const { el, close } = sheet({
    title: "联系诊所",
    sub: `营业时间 ${info.hours.replace(/^周一至周日\s*/, "")}`,
    body: `
      <a class="btn btn--primary btn--lg btn--block" href="tel:${tel}">${icon("phone")} 拨打 ${info.phone}</a>
      <button class="btn btn--ghost btn--block mt-3" type="button" id="copyPhone">复制号码</button>
      <p class="hint mt-3" style="text-align:center">点击拨打将调起手机拨号盘</p>`,
    footer: `<button class="btn btn--ghost" type="button" data-close>取消</button>`,
  });

  el.addEventListener("click", async (e) => {
    if (e.target.closest("[data-close]")) return close();
    if (e.target.closest("#copyPhone")) {
      try {
        await navigator.clipboard.writeText(info.phone);
        toast("号码已复制");
      } catch {
        toast("复制失败，请手动记录", "warn");
      }
    }
  });
}
