import { hydrateIcons } from "../core/partials.js";

const params = new URLSearchParams(location.search);
const code = params.get("code") || "404";
const from = params.get("from") || "";

const MAP = {
  403: { title: "没有访问权限", desc: "当前账号无权访问该页面，或链接已失效。", icon: "lock" },
  404: { title: "页面不存在", desc: "链接可能已失效，或者内容已被移除。", icon: "search" },
  500: { title: "服务开小差了", desc: "请稍后重试，若持续出现请联系诊所前台。", icon: "alert" },
};

const info = MAP[code] || MAP[404];

document.getElementById("app").innerHTML = `
<div class="auth" style="align-items:center;justify-content:center">
  <div class="auth__card" style="text-align:center;max-width:360px">
    <div class="modal__icon" data-icon="${info.icon}" style="width:64px;height:64px;margin:0 auto 16px"></div>
    <div class="h1" style="font-size:20px">${info.title}</div>
    <p class="t-sm t-muted mt-2">${info.desc}</p>
    <p class="num t-faint mt-2" style="font-size:12px">错误码 ${code}${from ? ` · ${from}` : ""}</p>
    <div class="mt-5" style="display:flex;flex-direction:column;gap:10px">
      <a class="btn btn--primary btn--block" href="/m/home.html">返回首页</a>
      <a class="btn btn--ghost btn--block" href="/login.html">重新登录</a>
    </div>
  </div>
</div>`;

hydrateIcons(document);
