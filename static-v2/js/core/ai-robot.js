/* ===========================================================
   ai-robot.js — 会员端悬浮 AI 助手
   右下角悬浮机器人 + 对话面板；文本问答，预留多模态。
   后端：GET /api/member/ai/config · POST /api/member/ai/chat
   =========================================================== */
import { API } from "../api/index.js";
import { icon } from "./icons.js";
import { escapeHTML } from "./format.js";
import { toast } from "./ui.js";
import { read as readStore, KEYS } from "./store.js";
import { createAiSocket, createChatClient, lastAssistantText } from "./ai-ws.js";

const STORE_KEY = "dc2.ai.session";
const KEY_STORE = "dc2.ai.sessionKey";
const state = {
  open: false,
  booted: false,
  config: null,
  sending: false,
  messages: [],
  sessionId: "",
  sessionKey: "",
  userId: null,
  mounted: false,
  transport: "rest",   // ws | rest
  socket: null,
  chat: null,
  wsReady: false,
  serverTransport: "rest",
  readyPromise: null,
  resolveReady: null,
  reconnectTimer: null,
  reconnectAttempt: 0,
};

function apiReady() {
  return typeof API?.getAiConfig === "function";
}

/** 在会员端页面挂载（幂等） */
export function mountAiRobot() {
  if (state.mounted) return;
  state.mounted = true;

  const fab = document.createElement("button");
  fab.className = "ai-fab";
  fab.type = "button";
  fab.setAttribute("aria-label", "打开 AI 助手");
  fab.innerHTML = `<img src="/assets/ai-robot.webp" alt="" /><span class="ai-fab__dot"></span>`;
  document.body.appendChild(fab);

  const panel = document.createElement("div");
  panel.className = "ai-panel";
  panel.innerHTML = `
    <div class="ai-panel__mask"></div>
    <section class="ai-sheet" role="dialog" aria-modal="true" aria-label="AI 助手">
      <header class="ai-head">
        <div class="ai-head__avatar"><img src="/assets/ai-robot.webp" alt="" /></div>
        <div class="ai-head__info">
          <div class="ai-head__name" id="aiName">余小弦</div>
          <div class="ai-head__status"><span class="ai-dot"></span>在线 · 秒回</div>
        </div>
        <button class="ai-head__close" type="button" aria-label="关闭">${icon("x")}</button>
      </header>
      <div class="ai-body" id="aiBody"></div>
      <div class="ai-suggest" id="aiSuggest"></div>
      <form class="ai-input" id="aiForm">
        <input id="aiInput" type="text" maxlength="500" placeholder="问问口腔问题，比如洗牙多少钱" autocomplete="off" />
        <button class="ai-send" type="submit" id="aiSend" aria-label="发送">${icon("send")}</button>
      </form>
      <div class="ai-foot">AI 回答仅供参考，具体诊疗请以医生面诊为准</div>
    </section>`;
  document.body.appendChild(panel);

  const sheet = panel.querySelector(".ai-sheet");
  const body = panel.querySelector("#aiBody");
  const input = panel.querySelector("#aiInput");
  const sendBtn = panel.querySelector("#aiSend");
  const suggestBox = panel.querySelector("#aiSuggest");
  const statusEl = panel.querySelector(".ai-head__status");

  function setStatus(text, tone = "") {
    if (!statusEl) return;
    statusEl.innerHTML = `<span class="ai-dot ${tone}"></span>${escapeHTML(text)}`;
  }
  state.setStatus = setStatus;
  state.renderSuggest = renderSuggest;

  const open = async () => {
    state.open = true;
    panel.classList.add("is-open");
    document.body.classList.add("ai-open");
    if (!state.booted) {
      await boot();
    }
    if (state.serverTransport === "ws") {
      ensureSocket();
      if (!state.wsReady) state.setStatus?.("连接中…", "is-off");
    } else {
      /* 知识库直答模式：不需要长连接 */
      state.setStatus?.("在线 · 秒回");
    }
    if (!state.messages.length) {
      const restored = await restoreHistory((role, content) => {
        if (role === "user") {
          bubble("user", escapeHTML(content));
        } else {
          bubble("assistant", formatText(content));
        }
      });
      if (!restored) greet();
    }
    setTimeout(() => input.focus({ preventScroll: true }), 260);
  };
  const close = () => {
    state.open = false;
    panel.classList.remove("is-open");
    document.body.classList.remove("ai-open");
  };

  fab.addEventListener("click", () => (state.open ? close() : open()));
  panel.querySelector(".ai-panel__mask").addEventListener("click", close);
  panel.querySelector(".ai-head__close").addEventListener("click", close);
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && state.open) close();
  });

  async function boot() {
    state.booted = true;
    try {
      state.config = await API.getAiConfig();
    } catch (e) {
      state.config = {
        name: "余小弦",
        welcome: "你好，我是余小弦，可以问我诊所地址、营业时间、预约流程与价格。",
        suggestions: ["你们诊所地址在哪？", "怎么预约医生？"],
      };
    }
    panel.querySelector("#aiName").textContent = state.config.name || "余小弦";
    state.serverTransport = state.config.transport || "rest";
    try {
      state.sessionId = sessionStorage.getItem(STORE_KEY) || "";
      state.sessionKey = sessionStorage.getItem(KEY_STORE) || "";
    } catch {
      /* 忽略 */
    }
    const sess = readStore(KEYS.SESSION, null);
    state.userId = sess?.userId ?? "guest";
  }

  function greet() {
    pushBot(state.config.welcome || "你好，有什么可以帮你？");
    renderSuggest(
      (state.config.suggestions || []).length ? state.config.suggestions.slice(0, 4) : fallbackSuggestions()
    );
  }

  function renderSuggest(list) {
    const items = (list || []).slice(0, 4);
    /* 只有 WS 模式才谈“离线”；知识库直答模式始终可用 */
    const offline = state.serverTransport === "ws" && !state.wsReady;
    suggestBox.innerHTML =
      (items.length ? `<div class="ai-suggest__label">你可能还想问</div>` : "") +
      (offline
        ? `<button type="button" class="ai-chip ai-chip--retry" data-retry="1">🔄 重新连接</button>`
        : "") +
      items
        .map((s) => `<button type="button" class="ai-chip" data-q="${escapeHTML(s)}">${escapeHTML(s)}</button>`)
        .join("");
    suggestBox.querySelectorAll("[data-q]").forEach((b) =>
      b.addEventListener("click", () => {
        input.value = b.dataset.q;
        submit();
      })
    );
    suggestBox.querySelector("[data-retry]")?.addEventListener("click", () => {
      state.socket = null;
      state.chat = null;
      state.wsReady = false;
      state.reconnectAttempt = 0;
      state.setStatus?.("连接中…", "is-off");
      ensureSocket();
      toast("正在重新连接…");
    });
    suggestBox.classList.toggle("is-empty", !items.length && !offline);
  }

  function timeLabel() {
    const d = new Date();
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
  }

  function bubble(role, html, { typing = false } = {}) {
    const wrap = document.createElement("div");
    wrap.className = `ai-msg ai-msg--${role}${typing ? " is-typing" : ""}`;
    wrap.innerHTML =
      role === "assistant"
        ? `<div class="ai-msg__avatar"><img src="/assets/ai-robot.webp" alt="" /></div>
           <div class="ai-msg__bubble">${html}<span class="ai-msg__time">${timeLabel()}</span></div>`
        : `<div class="ai-msg__bubble">${html}<span class="ai-msg__time">${timeLabel()}</span></div>`;
    body.appendChild(wrap);
    body.scrollTop = body.scrollHeight;
    return wrap;
  }

  function pushBot(text) {
    state.messages.push({ role: "assistant", content: text });
    bubble("assistant", formatText(text));
  }

  /** 气泡内推荐问题（非悬浮） */
  function inlineSuggestHTML(chips) {
    if (!chips || !chips.length) return "";
    return `<div class="ai-msg__suggest">
      <div class="ai-msg__suggest-title">你可能还想问</div>
      ${chips
        .map(
          (q) =>
            `<button type="button" class="ai-msg__suggest-item" data-inline-q="${escapeHTML(q)}">${escapeHTML(q)}</button>`
        )
        .join("")}
    </div>`;
  }

  function bindInlineSuggest(rootEl) {
    rootEl?.querySelectorAll?.("[data-inline-q]").forEach((b) => {
      b.addEventListener("click", () => {
        input.value = b.dataset.inlineQ;
        submit();
      });
    });
  }

  /** 轻量 Markdown：**粗体**、换行、有序/无序列表 */
  function formatText(text) {
    const safe = escapeHTML(String(text || ""));
    let html = safe
      .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
      .replace(/\n{2,}/g, "</p><p>")
      .replace(/\n/g, "<br>");
    return `<p>${html}</p>`;
  }

  async function submit() {
    const text = input.value.trim();
    if (!text || state.sending) return;
    if (!apiReady()) {
      toast("AI 助手暂不可用", "warn");
      return;
    }
    state.sending = true;
    sendBtn.disabled = true;
    input.value = "";
    renderSuggest([]);
    state.messages.push({ role: "user", content: text });
    bubble("user", escapeHTML(text));
    persist("user", text);

    const typing = bubble("assistant", `<span class="ai-typing"><i></i><i></i><i></i></span>`, { typing: true });
    try {
      const res = await ask(text);
      state.sessionId = res.sessionId || state.sessionId;
      try {
        sessionStorage.setItem(STORE_KEY, state.sessionId);
      } catch {
        /* 忽略 */
      }
      if (res.pending && res.latePromise) {
        /* 还在生成：先把气泡留着，后台继续监听，回复到了直接替换 */
        const textEl = typing.querySelector(".ai-msg__bubble");
        if (textEl) {
          textEl.innerHTML = `<p>${escapeHTML(res.reply)}</p><span class="ai-typing"><i></i><i></i><i></i></span>`;
        }
        state.messages.push({ role: "assistant", content: res.reply });
        res.latePromise
          .then(async (late) => {
            if (!late) return;
            late = await sanitizeReply(late);
            state.messages.push({ role: "assistant", content: late });
            const el = typing.querySelector(".ai-msg__bubble");
            if (el) {
              el.innerHTML = `${formatText(late)}<span class="ai-msg__time">${timeLabel()}</span>`;
            }
            renderSuggest(suggestionsFor(late).slice(0, 4));
            body.scrollTop = body.scrollHeight;
          })
          .catch(() => {});
        return;
      }
      typing.remove();
      pushBot(res.reply);
      persist("assistant", res.reply);
      const chips = (res.suggestions?.length ? res.suggestions : suggestionsFor(res.reply)).slice(0, 4);
      renderSuggest(chips);
    } catch (e) {
      typing.remove();
      bubble("assistant", `<p>抱歉，我暂时没连上服务：${escapeHTML(e.message || "请稍后再试")}</p>`);
    } finally {
      state.sending = false;
      sendBtn.disabled = false;
      input.focus({ preventScroll: true });
    }
  }

  panel.querySelector("#aiForm").addEventListener("submit", (e) => {
    e.preventDefault();
    submit();
  });
}




/* ---------------- 常问问题推荐 ---------------- */
const FAQ_POOL = [
  "你们诊所地址在哪？",
  "营业时间是几点到几点？",
  "怎么预约医生？",
  "洗牙大概多少钱？",
  "第一次来需要准备什么？",
  "周末有医生吗？",
  "种植牙大概多少钱？",
  "孩子几岁可以开始看牙？",
  "可以医保报销吗？",
  "拔牙后要注意什么？",
  "诊所怎么停车？",
  "复诊需要提前预约吗？",
];

/** 根据 AI 回复内容挑选相关追问，最多 4 条 */
function suggestionsFor(reply) {
  const text = String(reply || "");
  const rules = [
    { test: /地址|导航|位置|门店|停车/, picks: ["诊所怎么停车？", "营业时间是几点到几点？", "怎么预约医生？"] },
    { test: /营业|时间|几点|开门|休息|周末/, picks: ["周末有医生吗？", "怎么预约医生？", "你们诊所地址在哪？"] },
    { test: /预约|挂号|改期|取消/, picks: ["第一次来需要准备什么？", "复诊需要提前预约吗？", "你们诊所地址在哪？"] },
    { test: /洗牙|洁牙|抛光/, picks: ["洗牙大概多少钱？", "洗牙后要注意什么？", "怎么预约医生？"] },
    { test: /种植|种植牙/, picks: ["种植牙大概多少钱？", "种植牙需要多长时间？", "怎么预约医生？"] },
    { test: /价格|多少钱|费用|收费|贵/, picks: ["可以医保报销吗？", "洗牙大概多少钱？", "怎么预约医生？"] },
    { test: /孩子|儿童|小孩|几岁/, picks: ["孩子几岁可以开始看牙？", "窝沟封闭有必要做吗？", "怎么预约医生？"] },
    { test: /拔牙|拔智齿/, picks: ["拔牙后要注意什么？", "拔牙大概多少钱？", "怎么预约医生？"] },
    { test: /疼|痛|肿|出血|急诊/, picks: ["怎么预约医生？", "营业时间是几点到几点？", "你们诊所地址在哪？"] },
  ];
  const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
  const hit = rules.find((r) => r.test.test(text));
  const out = [];
  if (hit) {
    /* 相关追问取 2 条（打乱顺序） */
    const related = hit.picks.slice().sort(() => Math.random() - 0.5);
    out.push(...related.slice(0, 2));
  }
  /* 再从常问池随机补到 3–4 条 */
  const target = 3 + (Math.random() < 0.5 ? 0 : 1);
  const pool = FAQ_POOL.slice().sort(() => Math.random() - 0.5);
  for (const q of pool) {
    if (out.length >= target) break;
    if (!out.includes(q)) out.push(q);
  }
  return out;
}

/** 兜底：网关不可用时也给出可直接点的常见问题 */
function fallbackSuggestions() {
  return ["你们诊所地址在哪？", "营业时间是几点到几点？", "怎么预约医生？", "洗牙大概多少钱？"];
}

/* ---------------- WebSocket 传输（失败自动回落 REST） ---------------- */
function ensureSocket() {
  if (state.socket || state.transport === "rest-failed") return;
  const sock = createAiSocket({
    onOpen: () => {
      /* 连接成功不代表已鉴权：等后端回 proxy-ready */
      state.transport = "ws";
    },
    onMessage: (payload) => {
      /* proxy-ready 可能比 chat 客户端先到，先缓存再回放，避免丢包 */
      if (state.chat) state.chat.onPayload(payload);
      else (state.payloadQueue ||= []).push(payload);
    },
    onClose: () => {
      state.wsReady = false;
      state.socket = null;
      state.chat = null;
      state.setStatus?.("连接中断 · 正在重连", "is-off");
      if (state.open) scheduleReconnect();
    },
    onError: () => {
      state.wsReady = false;
      state.setStatus?.("暂时离线 · 正在重连", "is-off");
      if (state.open) scheduleReconnect();
    },
  });
  if (!sock) {
    state.transport = "rest";
    return;
  }
  state.socket = sock;
  /* 6 秒内没握手成功就提示离线，避免一直显示“连接中” */
  setTimeout(() => {
    if (!state.wsReady) state.setStatus?.("暂时离线 · 正在重连", "is-off");
  }, 6000);
  state.readyPromise = new Promise((resolve) => {
    state.resolveReady = resolve;
  });
  state.chat = createChatClient(sock, {
    onReady: () => {
      state.wsReady = true;
      resetReconnect();
      state.setStatus?.("在线 · 秒回");
      state.renderSuggest?.([]);
      state.resolveReady?.(true);
    },
    onEvent: (event, payload) => {
      window.dispatchEvent(new CustomEvent("dc:ai-chat-event", { detail: { event, payload } }));
    },
  });
  /* 回放建连期间收到的帧（尤其是 proxy-ready） */
  const queued = state.payloadQueue || [];
  state.payloadQueue = [];
  queued.forEach((p) => state.chat.onPayload(p));
}

/** 优先 WS，失败或超时回落 REST；返回 {reply, suggestions, sessionId} */
async function ask(text) {
  const idempotencyKey =
    (crypto?.randomUUID && crypto.randomUUID()) ||
    `k_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;

  /* 话题守卫：非诊所问题直接固定话术，不调用 agent */
  try {
    const g = await API.aiGuard(text);
    if (g && g.allow === false) {
      return { sessionId: state.sessionKey || "", reply: g.reply, suggestions: fallbackSuggestions(), engine: "guard" };
    }
  } catch {
    /* 守卫不可用则不阻断 */
  }

  /* 标准问题（地址/时间/价格/医生/预约…）直接命中知识库，秒回，不排队等 agent */
  try {
    const kb = await API.aiKbAnswer(text);
    if (kb && kb.matched) {
      return {
        sessionId: state.sessionKey || "",
        reply: kb.reply,
        suggestions: suggestionsFor(kb.reply),
        engine: "kb",
      };
    }
  } catch {
    /* 知识库不可用则继续问 agent */
  }

  /* 非标准问题走 agent（agent 依据 MEMORY.md 回答） */
  if (state.serverTransport === "ws") {
    if (!state.socket || !state.wsReady) {
      if (state.socket) {
        try {
          state.socket.close();
        } catch {
          /* 忽略 */
        }
        state.socket = null;
        state.chat = null;
        state.wsReady = false;
      }
      ensureSocket();
      if (state.readyPromise) {
        await Promise.race([state.readyPromise, new Promise((r) => setTimeout(() => r(false), 8000))]);
      }
    }
    if (!state.wsReady || !state.chat) {
      scheduleReconnect();
      /* agent 不可用时用知识库兜底（只答已知信息，不编造） */
      try {
        const kb = await API.aiKbAnswer(text);
        return {
          sessionId: state.sessionKey || "",
          reply: kb.reply,
          suggestions: fallbackSuggestions(),
          engine: "kb-fallback",
        };
      } catch {
        return {
          sessionId: state.sessionKey || "",
          reply: "抱歉，暂时连不上诊所的智能助手，请稍后再试或致电诊所前台。",
          suggestions: fallbackSuggestions(),
        };
      }
    }
    try {
      const sessionKey = state.sessionKey || defaultSessionKey();
      state.sessionKey = sessionKey;
      /* 记录发送前的最后一条 assistant，避免把上一轮旧回复当成本次答案 */
      const baseline = await fetchLastAssistant(sessionKey);
      const watcher = watchReply(sessionKey, baseline?.id || "", 600000, baseline?.text || "");
      await state.chat.send(sessionKey, text, idempotencyKey);
      const reply = await Promise.race([
        watcher,
        new Promise((r) => setTimeout(() => r(null), 30000)),
      ]);
      try {
        sessionStorage.setItem(KEY_STORE, sessionKey);
      } catch {
        /* 忽略 */
      }
      if (reply) {
        const friendly = humanizeGatewayReply(reply);
        const clean = await sanitizeReply(friendly.text);
        return { sessionId: sessionKey, reply: clean, suggestions: friendly.suggestions || [] };
      }
      /* agent 30 秒未回应：不再让患者干等，直接给兜底话术 */
      try {
        const kb = await API.aiKbAnswer(text);
        return {
          sessionId: sessionKey,
          reply: kb?.reply || "这个问题我这边没有准确信息，请致电 022-1234 5678 咨询前台。",
          suggestions: fallbackSuggestions(),
          engine: "kb-timeout",
        };
      } catch {
        return {
          sessionId: sessionKey,
          reply: "这个问题我这边没有准确信息，请致电 022-1234 5678 咨询前台。",
          suggestions: fallbackSuggestions(),
        };
      }
    } catch (e) {
      console.warn("[ai] WS 发送失败：", e.message);
      scheduleReconnect();
      return {
        sessionId: state.sessionKey || "",
        reply: "抱歉，智能助手刚才没有响应。请稍后再试，或直接拨打诊所电话咨询前台。",
        suggestions: fallbackSuggestions(),
      };
    }
  }

  /* 未配置 Gateway 时才使用后端 REST（本地规则 / OpenClaw HTTP） */
  return API.aiChat({ sessionId: state.sessionId, message: text, clientMsgId: idempotencyKey });
}

/** Gateway 会话 key：按患者隔离，形如 agent:main:web:<userId> */
function defaultSessionKey() {
  const uid = state.userId || "guest";
  return `agent:main:web:${uid}`;
}

/** 等待 chat 事件 final，再拉 chat.history 取最后一条助手回复 */
function watchReply(sessionKey, baselineId = "", maxMs = 600000, baselineText = "") {
  return new Promise((resolve) => {
    let done = false;
    const started = Date.now();
    let poll = null;
    let timer = null;

    const finish = (v) => {
      if (done) return;
      done = true;
      if (poll) clearInterval(poll);
      if (timer) clearTimeout(timer);
      window.removeEventListener("dc:ai-chat-event", onEvent);
      resolve(v || "");
    };

    const check = async () => {
      const r = await fetchHistory(sessionKey);
      if (r && r.text && (r.id !== baselineId || r.text !== baselineText)) {
        finish(r.text);
        return true;
      }
      return false;
    };

    const onEvent = (e) => {
      const { event, payload } = e.detail || {};
      if (event !== "chat" || !payload) return;
      if (payload.sessionKey && payload.sessionKey !== sessionKey) return;
      if (payload.state === "final") check();
    };

    window.addEventListener("dc:ai-chat-event", onEvent);

    /* 前 3 分钟每 3 秒查一次，之后每 10 秒查一次，最长 10 分钟 */
    poll = setInterval(() => {
      const elapsed = Date.now() - started;
      if (elapsed > maxMs) return finish("");
      if (elapsed < 180000 || elapsed % 10000 < 3000) check();
    }, 3000);

    timer = setTimeout(() => finish(""), maxMs);
    check();
  });
}

async function fetchHistory(sessionKey) {
  try {
    const res = await state.chat.history(sessionKey, 10);
    const list = res?.messages || res?.items || [];
    for (let i = list.length - 1; i >= 0; i--) {
      const m = list[i] || {};
      const role = m.role || m.author || m.type;
      if (role !== "assistant" && role !== "agent") continue;
      const text = lastAssistantText({ messages: [m] });
      if (!text) continue;
      const id = String(m.id || m.__openclaw?.id || m.timestamp || m.__openclaw?.seq || "");
      return { text, id };
    }
    return null;
  } catch {
    return null;
  }
}

async function fetchLastAssistant(sessionKey) {
  return fetchHistory(sessionKey);
}


/** 回复净化：跑题或泄露技术信息则替换为固定话术 */
async function sanitizeReply(text) {
  try {
    const r = await API.aiSanitize(text);
    return r?.reply || text;
  } catch {
    return text;
  }
}

/** 把网关/agent 的原始报错转成患者能看懂的话，并给出可继续的引导 */
function humanizeGatewayReply(text) {
  const raw = String(text || "");
  const lower = raw.toLowerCase();
  const looksError =
    lower.includes("agent run failed") ||
    lower.includes("before producing a reply") ||
    lower.includes("error") ||
    lower.includes("failed") ||
    raw.startsWith("The agent");
  if (!looksError) return { text: raw };

  return {
    text:
      "抱歉，智能助手刚刚没能完成思考（诊所 AI 服务异常），这不是你的操作问题。\n" +
      "你可以：\n· 稍后再问一次\n· 直接拨打诊所电话咨询前台\n\n" +
      "如果是紧急不适，建议尽快到院处理。",
    suggestions: ["你们诊所地址在哪？", "营业时间是几点到几点？", "怎么预约医生？"],
  };
}


/* ---------------- 断线自动重连 ---------------- */
function scheduleReconnect() {
  if (state.reconnectTimer) return;
  state.reconnectAttempt = (state.reconnectAttempt || 0) + 1;
  const delay = Math.min(5000 * state.reconnectAttempt, 60000);
  state.reconnectTimer = setTimeout(() => {
    state.reconnectTimer = null;
    if (!state.open) return;
    state.socket = null;
    state.chat = null;
    state.wsReady = false;
    ensureSocket();
  }, delay);
}

function resetReconnect() {
  state.reconnectAttempt = 0;
  if (state.reconnectTimer) {
    clearTimeout(state.reconnectTimer);
    state.reconnectTimer = null;
  }
}

/* ---------------- 历史记录（MySQL，保留最近 24h） ---------------- */
async function restoreHistory(render) {
  try {
    const res = await API.getAiMessages(state.sessionKey || "");
    const list = res?.messages || [];
    if (!list.length) return false;
    list.forEach((m) => {
      if (!m?.content) return;
      state.messages.push({ role: m.role, content: m.content });
      render?.(m.role, m.content);
    });
    return true;
  } catch (e) {
    console.warn("[ai] 历史读取失败：", e.message);
    return false;
  }
}

function persist(role, content) {
  if (!content) return;
  API.saveAiMessage({ role, content, sessionKey: state.sessionKey || "" }).catch((e) =>
    console.warn("[ai] 历史保存失败：", e.message)
  );
}
