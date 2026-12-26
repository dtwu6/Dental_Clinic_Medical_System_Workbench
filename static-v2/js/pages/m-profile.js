import { boot } from "../core/guard.js";
import { API } from "../api/index.js";
import { initShell } from "../core/partials.js";
import { $, busy, icon, toast } from "../core/ui.js";
import { escapeHTML, initials, maskPhone } from "../core/format.js";
import { openChangePassword } from "../core/account.js";

const user = await boot({ role: "PATIENT" });
let profile = null;

if (user) {
  await initShell({ active: "profile" });
  load();
}

async function load() {
  $("#app").innerHTML = `
    <div class="topbar">
      <a class="topbar__btn" href="/m/me.html" aria-label="返回">${icon("chevronLeft")}</a>
      <div class="topbar__title">个人资料</div>
    </div>`;
  try {
    profile = await API.getProfile();
    render();
  } catch (e) {
    toast(e.message || "加载失败", "err");
  }
}

function render() {
  const p = profile;
  $("#app").innerHTML = `
    <div class="topbar">
      <a class="topbar__btn" href="/m/me.html" aria-label="返回">${icon("chevronLeft")}</a>
      <div class="topbar__title">个人资料</div>
    </div>

    <div class="page page--cta" style="padding-top:2px">
      <div class="card card--pad" style="text-align:center">
        <div class="avatar avatar--xl avatar--round avatar--c5" style="margin:0 auto">${escapeHTML(initials(p.name))}</div>
        <div class="h3 mt-3">${escapeHTML(p.name)}</div>
        <div class="t-xs t-muted mt-1 num">${escapeHTML(maskPhone(p.phone))}</div>
        <div class="t-xs t-faint mt-2">患者编号 P${String(p.id).padStart(5, "0")}</div>
      </div>

      <div class="sec-head"><div class="sec-head__title">基本信息</div></div>
      <div class="card">
        <div class="form-card">
          <div class="form-row">
            <span class="form-row__label">姓名</span>
            <div class="form-row__ctrl"><input class="form-row__input" id="fName" value="${escapeHTML(p.name)}" maxlength="16" /></div>
          </div>
          <div class="form-row">
            <span class="form-row__label">性别</span>
            <div class="form-row__ctrl" style="max-width:120px">
              <select class="form-row__input" id="fGender" style="text-align-last:right">
                <option value="0" ${p.gender === 0 ? "selected" : ""}>未填写</option>
                <option value="1" ${p.gender === 1 ? "selected" : ""}>男</option>
                <option value="2" ${p.gender === 2 ? "selected" : ""}>女</option>
              </select>
            </div>
          </div>
          <div class="form-row">
            <span class="form-row__label">生日</span>
            <div class="form-row__ctrl"><input class="form-row__input" id="fBirthday" type="date" value="${escapeHTML(p.birthday || "")}" max="${new Date().toISOString().slice(0, 10)}" /></div>
          </div>
          <div class="form-row">
            <span class="form-row__label">手机号</span>
            <div class="form-row__ctrl"><input class="form-row__input" id="fPhone" value="${escapeHTML(p.phone)}" inputmode="numeric" maxlength="11" /></div>
          </div>
        </div>
      </div>

      <div class="sec-head"><div class="sec-head__title">健康档案</div><span class="t-xs t-faint">医生接诊时会参考</span></div>
      <div class="card card--pad">
        <label class="field__label" for="fAllergy">过敏史</label>
        <textarea class="textarea mt-2" id="fAllergy" maxlength="200" placeholder="如：青霉素过敏、磺胺类过敏；无则填「无」">${escapeHTML(p.allergy || "")}</textarea>
        <div class="divider"></div>
        <label class="field__label" for="fHistory">既往病史</label>
        <textarea class="textarea mt-2" id="fHistory" maxlength="500" placeholder="如：高血压 5 年，规律服药">${escapeHTML(p.history || "")}</textarea>
      </div>

      <div class="card mt-3">
        <button class="cell" id="pwdCell" type="button">
          <span class="cell__ico cell__ico--blue">${icon("lock")}</span>
          <span class="cell__label">修改登录密码</span>
          <span class="chevron">${icon("chevronRight")}</span>
        </button>
      </div>

      <p class="hint mt-4" style="text-align:center">手机号与姓名变更会同步到预约与病例信息</p>
    </div>

    <div class="sticky-cta">
      <button class="btn btn--primary btn--lg btn--block" id="saveBtn">保存修改</button>
    </div>`;

  $("#pwdCell").addEventListener("click", () => openChangePassword());
  $("#saveBtn").addEventListener("click", save);
}

async function save() {
  const btn = $("#saveBtn");
  const name = $("#fName").value.trim();
  const phone = $("#fPhone").value.trim();
  const gender = Number($("#fGender").value);
  const birthday = $("#fBirthday").value;
  const allergy = $("#fAllergy").value.trim();
  const history = $("#fHistory").value.trim();

  if (name.length < 2) return toast("姓名至少 2 个字", "warn");
  if (!/^1\d{10}$/.test(phone)) return toast("请输入 11 位手机号", "warn");
  if (birthday && birthday > new Date().toISOString().slice(0, 10)) return toast("生日不能晚于今天", "warn");

  busy(btn, true);
  try {
    await API.updateProfile({ name, phone, gender, birthday, allergy, history });
    toast("资料已保存");
    profile = { ...profile, name, phone, gender, birthday, allergy, history };
    setTimeout(() => location.replace("/m/me.html"), 600);
  } catch (e) {
    toast(e.message || "保存失败", "err", 3200);
  } finally {
    busy(btn, false);
  }
}
