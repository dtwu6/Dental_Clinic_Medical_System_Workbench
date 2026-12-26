/* 修改密码弹窗（我的 / 个人资料共用） */
import { API } from "../api/index.js";
import { clearSession } from "./guard.js";
import { sheet, toast } from "./ui.js";

export function openChangePassword() {
  const { el, close } = sheet({
    title: "修改密码",
    sub: "修改成功后需要重新登录",
    body: `
      <div class="col gap-3">
        <div class="field">
          <label class="field__label" for="oldPwd">原密码</label>
          <input class="input" id="oldPwd" type="password" placeholder="请输入原密码" autocomplete="current-password" />
        </div>
        <div class="field">
          <label class="field__label" for="newPwd">新密码</label>
          <input class="input" id="newPwd" type="password" placeholder="8–20 位，含字母与数字" autocomplete="new-password" />
        </div>
        <div class="field">
          <label class="field__label" for="newPwd2">确认新密码</label>
          <input class="input" id="newPwd2" type="password" placeholder="再次输入新密码" autocomplete="new-password" />
        </div>
        <div class="err-text" id="pwdErr"></div>
      </div>`,
    footer: `
      <button class="btn btn--ghost" type="button" data-close>取消</button>
      <button class="btn btn--primary" type="button" data-ok>确认修改</button>`,
  });

  const err = el.querySelector("#pwdErr");
  el.addEventListener("click", async (e) => {
    if (e.target.closest("[data-close]")) return close();
    const okBtn = e.target.closest("[data-ok]");
    if (!okBtn) return;

    const oldPassword = el.querySelector("#oldPwd").value;
    const newPassword = el.querySelector("#newPwd").value;
    const confirm = el.querySelector("#newPwd2").value;
    err.textContent = "";

    if (!oldPassword) return (err.textContent = "请输入原密码");
    if (newPassword.length < 8 || !/[A-Za-z]/.test(newPassword) || !/\d/.test(newPassword)) {
      return (err.textContent = "新密码需 8–20 位，且同时包含字母与数字");
    }
    if (newPassword !== confirm) return (err.textContent = "两次输入的新密码不一致");

    okBtn.classList.add("is-loading");
    okBtn.disabled = true;
    try {
      await API.changePassword({ oldPassword, newPassword });
      close();
      toast("密码已修改，请重新登录");
      clearSession();
      setTimeout(() => location.replace("/login.html"), 900);
    } catch (err2) {
      okBtn.classList.remove("is-loading");
      okBtn.disabled = false;
      err.textContent = err2.message || "修改失败";
    }
  });
}
