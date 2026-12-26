import { boot } from "../core/guard.js";
import { initPcShell, icon } from "../core/pc.js";

const user = await boot({ role: "ADMIN" });
const MODULES = {
  customers: { name: "客户管理", desc: "全量客户账户、就诊记录、启停用与重置密码" },
  drugs: { name: "药品管理", desc: "药品档案、入库出库、库存流水与预警" },
  notices: { name: "公告管理", desc: "公告撰写、发布、置顶与下架" },
  shifts: { name: "排班管理", desc: "按周模板批量生成号源、批量停诊与审批" },
};
const key = new URLSearchParams(location.search).get("m") || "customers";
const mod = MODULES[key] || MODULES.customers;

if (user) {
  await initPcShell({ role: "ADMIN", module: key, active: key, user });
  document.getElementById("content").innerHTML = `
    <div class="pc-page-head">
      <div>
        <h1>${mod.name}</h1>
        <p>${mod.desc}</p>
      </div>
      <div class="pc-page-head__actions">
        <a class="btn btn--ghost btn--sm" href="/admin/staff.html">去医护管理</a>
      </div>
    </div>

    <div class="pc-card">
      <div class="pc-empty" style="padding:72px 24px">
        ${icon("clipboard")}
        <div class="pc-empty__title" style="font-size:15px">该模块将在 M3 交付</div>
        <div class="pc-empty__desc" style="max-width:420px;margin:8px auto 0;line-height:1.7">
          M2 阶段先交付 PC 框架与「医护管理」，用于打通身份切换与医生上下架联动；
          客户、药品、公告、排班将在 M3 按 PRD 第 9 章补齐。
        </div>
        <div style="margin-top:18px;display:flex;gap:10px;justify-content:center">
          <a class="btn btn--primary btn--sm" href="/admin/staff.html">查看医护管理</a>
          <a class="btn btn--ghost btn--sm" href="/doctor/workbench.html">去医护端</a>
        </div>
      </div>
    </div>`;
}
