/* API 适配层：页面只认这里的 API，切换后端只需换实现 */
import { MockAdapter } from "./mock-adapter.js";

export const API_MODE = window.__API_MODE__ || "mock";

class BizError extends Error {
  constructor(code, msg) {
    super(msg);
    this.code = code;
  }
}

function wrap(fn) {
  return async (...args) => {
    let res;
    try {
      res = await fn(...args);
    } catch (e) {
      throw new BizError(e.code || 50000, e.message || "操作失败，请稍后重试");
    }
    if (!res || typeof res.code !== "number") throw new BizError(50000, "响应格式异常");
    if (res.code !== 0) throw new BizError(res.code, res.msg || "操作失败");
    return res.data;
  };
}

const raw = API_MODE === "http" ? null : MockAdapter;

if (!raw) {
  throw new Error("HttpAdapter 尚未接入，请将 window.__API_MODE__ 设为 mock");
}

export const API = Object.fromEntries(
  Object.entries(raw).map(([name, fn]) => [name, wrap(fn)])
);
