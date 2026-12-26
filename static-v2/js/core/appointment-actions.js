/* 预约取消流程（列表页与详情页共用） */
import { API } from "../api/index.js";
import { sheet, toast } from "./ui.js";

const REASONS = ["时间冲突", "临时有事", "身体不适", "改约其他医生", "其他"];

export function canCancel(a) {
  if (!["PENDING", "CONFIRMED"].includes(a.status)) return false;
  const start = new Date(`${a.date}T${a.start}:00`).getTime();
  return start - Date.now() > 2 * 60 * 60 * 1000;
}

export function cancelHint(a) {
  const start = new Date(`${a.date}T${a.start}:00`).getTime();
  const hours = (start - Date.now()) / 3600000;
  if (hours <= 0) return "就诊时间已过，无法取消";
  if (hours <= 2) return "距就诊不足 2 小时，请致电诊所 0571-8888 6666";
  return "";
}

export function openCancelSheet(appt, onDone) {
  let picked = "";
  const { el, close } = sheet({
    title: "取消预约",
    sub: `${appt.date} ${appt.start} · ${appt.doctorName}`,
    body: `
      <div class="chip-group" id="reasonChips">
        ${REASONS.map((r) => `<button class="chip" type="button" data-r="${r}">${r}</button>`).join("")}
      </div>
      <textarea class="textarea mt-3" id="reasonText" maxlength="100" placeholder="补充说明（选填，会同步给医生）"></textarea>
      <p class="hint mt-2">取消后号源将释放，可重新预约其他时间。</p>`,
    footer: `
      <button class="btn btn--ghost" type="button" data-close>再想想</button>
      <button class="btn btn--danger" type="button" data-ok>确认取消</button>`,
  });

  el.addEventListener("click", async (e) => {
    const chip = e.target.closest("[data-r]");
    if (chip) {
      picked = chip.dataset.r;
      el.querySelectorAll("[data-r]").forEach((c) => c.classList.toggle("is-active", c === chip));
      return;
    }
    if (e.target.closest("[data-close]")) return close();
    const okBtn = e.target.closest("[data-ok]");
    if (!okBtn) return;

    okBtn.classList.add("is-loading");
    okBtn.disabled = true;
    try {
      const extra = el.querySelector("#reasonText")?.value.trim() || "";
      const reason = [picked, extra].filter(Boolean).join(" · ") || "用户取消";
      await API.cancelAppointment(appt.id, reason);
      close();
      toast("已取消预约，号源已释放");
      onDone?.();
    } catch (err) {
      okBtn.classList.remove("is-loading");
      okBtn.disabled = false;
      toast(err.message || "取消失败", "err", 3200);
    }
  });
}
