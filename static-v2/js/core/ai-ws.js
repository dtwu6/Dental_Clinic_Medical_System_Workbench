/* ===========================================================
   ai-ws.js — 浏览器 ↔ 本服务 /ws/ai ↔ OpenClaw Gateway
   浏览器只带自己的登录 JWT；Gateway token 由后端持有。
   =========================================================== */
import { API_BASE } from "./env.js";
import { getToken } from "./auth.js";

function wsUrl() {
  const base = API_BASE || "";
  if (/^https?:\/\//i.test(base)) {
    return base.replace(/^http/i, "ws").replace(/\/api\/?$/, "") + "/ws/ai";
  }
  const proto = location.protocol === "https:" ? "wss" : "ws";
  return `${proto}://${location.host}/ws/ai`;
}

export function createAiSocket({ onMessage, onOpen, onClose, onError } = {}) {
  const token = getToken();
  if (!token) {
    onError?.(new Error("未登录"));
    return null;
  }
  const url = `${wsUrl()}?token=${encodeURIComponent(token)}`;
  let ws;
  try {
    ws = new WebSocket(url);
  } catch (e) {
    onError?.(e);
    return null;
  }
  let closedByUser = false;

  ws.onopen = () => onOpen?.();
  ws.onmessage = (ev) => {
    let data = ev.data;
    try {
      data = JSON.parse(ev.data);
    } catch {
      /* 纯文本也允许 */
    }
    onMessage?.(data);
  };
  ws.onclose = () => {
    if (!closedByUser) onClose?.();
  };
  ws.onerror = () => onError?.(new Error("WebSocket 连接失败"));

  return {
    send(obj) {
      if (ws.readyState === WebSocket.OPEN) {
        ws.send(typeof obj === "string" ? obj : JSON.stringify(obj));
        return true;
      }
      return false;
    },
    close() {
      closedByUser = true;
      try {
        ws.close();
      } catch {
        /* 忽略 */
      }
    },
    get ready() {
      return ws.readyState === WebSocket.OPEN;
    },
  };
}

/** 业务封装：chat.send / chat.history / chat.message.get（OpenClaw req/res 信封） */
export function createChatClient(socket, { onReady, onEvent } = {}) {
  let seq = 0;
  let ready = false;
  const pending = new Map();

  function call(method, params) {
    return new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      /* OpenClaw 协议：{"type":"req","id","method","params"} */
      const ok = socket.send({ type: "req", id: String(id), method, params });
      if (!ok) {
        pending.delete(id);
        reject(new Error("连接尚未就绪"));
      }
    });
  }

  return {
    onPayload(payload) {
      if (!payload) return;
      if (payload.type === "proxy-error") {
        for (const [, p] of pending) p.reject(new Error(payload.message || "网关错误"));
        pending.clear();
        return;
      }
      if (payload.type === "proxy-ready") {
        ready = true;
        onReady?.(payload);
        return;
      }
      if (payload.type === "event") {
        onEvent?.(payload.event, payload.payload);
        return;
      }
      if (payload.type !== "res") return;
      const id = Number(payload.id);
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (payload.ok === false) p.reject(new Error(payload.error?.message || "智能体返回错误"));
      else p.resolve(payload.payload);
    },
    isReady: () => ready,
    history: (sessionKey, limit = 10) => call("chat.history", { sessionKey, limit }),
    send: (sessionKey, text, idempotencyKey) =>
      call("chat.send", { sessionKey, message: text, idempotencyKey }),
    getMessage: (sessionKey, messageId) =>
      call("chat.message.get", { sessionKey, messageId }),
  };
}


/** 从 chat.history 结果里提取最后一条助手回复文本（兼容多种字段形态） */
export function lastAssistantText(historyResult) {
  const list = historyResult?.messages || historyResult?.items || [];
  for (let i = list.length - 1; i >= 0; i--) {
    const m = list[i] || {};
    const role = m.role || m.author || m.type;
    if (role !== "assistant" && role !== "agent") continue;
    const c = m.content ?? m.text ?? m.message;
    if (typeof c === "string" && c.trim()) return c.trim();
    if (Array.isArray(c)) {
      const text = c
        .map((part) => (typeof part === "string" ? part : part?.text || part?.content || ""))
        .join("")
        .trim();
      if (text) return text;
    }
    if (c && typeof c === "object" && typeof c.text === "string") return c.text.trim();
  }
  return "";
}
