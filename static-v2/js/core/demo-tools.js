/* 演示工具：数据量 / 导出 / 导入 / 重置 / 退出登录 */
import { KEYS, clearAll, exportAll, importAll, read, storageSize } from "./store.js";
import { resetSeed } from "./seed.js";
import { CLINIC } from "./config.js";
import { closeMask, confirmDialog, icon, sheet, toast } from "./ui.js";

function kb(bytes) {
  return `${(bytes / 1024).toFixed(1)} KB`;
}

export async function openDemoPanel() {
  const size = storageSize();
  const session = read(KEYS.SESSION, null);
  const roleName = { PATIENT: "会员", DOCTOR: "医护", ADMIN: "管理员" }[session?.role] || "未登录";

  const { el, close } = sheet({
    title: "演示工具",
    sub: `${CLINIC.name} · ${CLINIC.version}`,
    body: `
      <div class="card card--flat card--pad" style="margin-bottom:14px">
        <div class="row row--between t-sm">
          <span class="t-muted">本地存储占用</span>
          <span class="num t-strong">${kb(size)}</span>
        </div>
        <div class="row row--between t-sm mt-2">
          <span class="t-muted">当前角色</span>
          <span class="t-strong">${roleName}</span>
        </div>
        <div class="row row--between t-sm mt-2">
          <span class="t-muted">数据模式</span>
          <span class="tag tag--brand tag--plain">localStorage</span>
        </div>
      </div>
      <div class="demo-list">
        <button class="btn btn--ghost btn--block" data-act="export">${icon("download")} 导出数据备份</button>
        <button class="btn btn--ghost btn--block" data-act="import">${icon("upload")} 导入数据</button>
        <button class="btn btn--ghost btn--block" data-act="reset">${icon("refresh")} 重置为初始数据</button>
      </div>
      <label class="sr-only" for="importFile">导入 JSON</label>
      <input id="importFile" type="file" accept="application/json" class="hidden" />
      <p class="hint mt-3">演示数据仅保存在本机浏览器，清缓存会丢失，建议先导出备份。</p>
    `,
  });

  el.addEventListener("click", async (e) => {
    const act = e.target.closest("[data-act]")?.dataset.act;
    if (!act) return;

    if (act === "export") {
      const data = exportAll();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `dental-demo-${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(a.href);
      toast("已导出备份文件");
      return;
    }

    if (act === "import") {
      el.querySelector("#importFile").click();
      return;
    }

    if (act === "reset") {
      const ok = await confirmDialog({
        title: "重置演示数据？",
        desc: "将清空当前浏览器内的预约与资料修改，恢复为初始种子数据。此操作不可撤销。",
        okText: "确认重置",
        danger: true,
      });
      if (!ok) return;
      await resetSeed();
      closeMask();
      toast("已重置为初始数据");
      setTimeout(() => location.reload(), 600);
    }
  });

  el.querySelector("#importFile").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      importAll(JSON.parse(text));
      closeMask();
      toast("导入成功");
      setTimeout(() => location.reload(), 600);
    } catch (err) {
      toast("导入失败：文件格式不正确", "err");
    }
  });
}

/* 供页面在需要时主动清空数据后退出 */
export function wipeAll() {
  clearAll();
  location.replace("/login.html");
}
