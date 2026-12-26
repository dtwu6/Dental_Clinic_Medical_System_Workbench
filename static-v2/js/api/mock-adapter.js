/* ===========================================================
   mock-adapter.js — 本地数据实现（与后端契约同形）
   每个方法返回 Promise<{code,msg,data}>
   =========================================================== */
import { POLICY, CLINIC, CBCT_URL } from "../core/config.js";
import { KEYS, broadcast, read, transaction, write } from "../core/store.js";
import { currentUser } from "../core/guard.js";
import { addDays, dateTime, sha256, toDateStr } from "../core/format.js";
import { USE_REMOTE } from "../core/env.js";
import { request as httpRequest, download as httpDownload } from "./http.js";
import { login as apiLogin, logout as apiLogout, register as apiRegister, switchRole as apiSwitchRole, setToken } from "../core/auth.js";

const ok = (data = null) => ({ code: 0, msg: "ok", data });
const fail = (code, msg) => ({ code, msg, data: null });

const clone = (v) => (v == null ? v : JSON.parse(JSON.stringify(v)));

function requirePatient() {
  const user = currentUser();
  if (!user) throw Object.assign(new Error("登录已过期，请重新登录"), { code: 40101 });
  if (user.role !== "PATIENT" || !user.patient) {
    throw Object.assign(new Error("仅会员可使用该功能"), { code: 40301 });
  }
  return user;
}

function doctorView(doctor, usersById, deptsById) {
  if (!doctor) return null;
  const user = usersById.get(doctor.userId);
  const dept = deptsById.get(doctor.deptId);
  return {
    ...clone(doctor),
    name: user?.realName || "",
    phone: user?.phone || "",
    deptName: dept?.name || "",
    deptCode: dept?.code || "",
  };
}

function slotStart(s) {
  return dateTime(s.date, s.start);
}
function slotEnd(s) {
  return dateTime(s.date, s.end);
}

function slotState(s) {
  if (s.suspended) return "off";
  if (slotStart(s).getTime() <= Date.now()) return "past";
  if (s.booked >= s.capacity) return "full";
  const remain = s.capacity - s.booked;
  return remain === 1 && s.capacity > 1 ? "few" : "avail";
}

const ACTIVE_STATUS = ["PENDING", "CONFIRMED"];

/** 超时未处理的预约占位，转为已过期并释放号源 */
function sweep(data) {
  const now = Date.now();
  let changed = false;
  data.appointments.forEach((a) => {
    if (!ACTIVE_STATUS.includes(a.status)) return;
    const s = data.schedules.find((x) => x.id === a.scheduleId);
    if (!s) return;
    if (now > slotEnd(s).getTime() + 30 * 60000) {
      a.status = "EXPIRED";
      s.booked = Math.max(0, s.booked - 1);
      changed = true;
    }
  });
  return changed;
}

function loadData() {
  const data = {
    users: read(KEYS.USERS, []),
    patients: read(KEYS.PATIENTS, []),
    doctors: read(KEYS.DOCTORS, []),
    depts: read(KEYS.DEPARTMENTS, []),
    schedules: read(KEYS.SCHEDULES, []),
    appointments: read(KEYS.APPOINTMENTS, []),
    cases: read(KEYS.CASES, []),
    notices: read(KEYS.NOTICES, []),
  };
  if (sweep(data)) {
    transaction(() => {
      write(KEYS.APPOINTMENTS, data.appointments);
      write(KEYS.SCHEDULES, data.schedules);
    });
  }
  return data;
}

function sortedAppointments(list) {
  const time = (a) => dateTime(a.date, a.slot.slice(0, 5)).getTime();
  return [...list].sort((a, b) => {
    const ap = a.status === "PENDING" ? 1 : 0;
    const bp = b.status === "PENDING" ? 1 : 0;
    if (ap !== bp) return bp - ap;
    return time(b) - time(a);
  });
}

function apptView(a, data, doctorsById, deptsById) {
  const d = doctorsById.get(a.doctorId);
  return {
    ...clone(a),
    doctorName: d?.name || "",
    doctorTitle: d?.title || "",
    deptName: d?.deptName || "",
    start: a.slot.slice(0, 5),
    end: a.slot.slice(6),
  };
}

function buildMaps(data) {
  const usersById = new Map(data.users.map((u) => [u.id, u]));
  const deptsById = new Map(data.depts.map((d) => [d.id, d]));
  const doctorsById = new Map(
    data.doctors.map((d) => [d.id, doctorView(d, usersById, deptsById)])
  );
  return { usersById, deptsById, doctorsById };
}

/* ---------------- AI 助手 ---------------- */
async function getAiConfig() {
  if (USE_REMOTE) return httpRequest("/api/member/ai/config");
  return ok({
    name: "余小弦",
    avatar: "/assets/ai-robot.webp",
    mode: "mock",
    welcome: "你好，我是余小弦，可以问我诊所地址、营业时间、预约流程与价格。",
    suggestions: ["你们诊所地址在哪？", "怎么预约医生？"],
    features: { text: true, image: false, video: false, audio: false, stream: false },
    disclaimer: "AI 回答仅供参考，具体诊疗请以医生面诊为准。",
  });
}

async function aiChat({ sessionId = "", message = "" } = {}) {
  if (USE_REMOTE) return httpRequest("/api/member/ai/chat", { method: "POST", body: { sessionId, message } });
  return ok({
    sessionId: sessionId || "local",
    reply: "本地演示模式：AI 助手需要连接后端服务才能回答。",
    suggestions: [],
  });
}

async function pullAiMemory() {
  if (USE_REMOTE) return httpRequest("/api/admin/ai/memory/pull", { method: "POST", body: {} });
  return ok({ ok: false, message: "本地模式不支持" });
}

async function aiMemoryStatus() {
  if (USE_REMOTE) return httpRequest("/api/admin/ai/memory/status");
  return ok({ ok: false, message: "本地模式", topics: 0 });
}

async function pushAiMemory(replace = false) {
  if (USE_REMOTE) return httpRequest(`/api/admin/ai/memory/push?replace=${replace ? "true" : "false"}`, { method: "POST", body: {} });
  return ok({ ok: false, message: "本地模式不支持" });
}

async function aiGuard(message = "") {
  if (USE_REMOTE) return httpRequest("/api/member/ai/guard", { method: "POST", body: { message } });
  return ok({ allow: true });
}

async function aiSanitize(reply = "") {
  if (USE_REMOTE) return httpRequest("/api/member/ai/sanitize", { method: "POST", body: { reply } });
  return ok({ sanitized: false, reply });
}

async function aiKbAnswer(message = "") {
  if (USE_REMOTE) return httpRequest("/api/member/ai/kb", { method: "POST", body: { message } });
  return ok({ reply: "本地演示模式：知识库需要后端服务。", matched: "", engine: "kb" });
}

/* ---------------- AI 对话历史（MySQL，保留 24h） ---------------- */
async function getAiMessages(sessionKey = "") {
  if (USE_REMOTE) {
    return httpRequest(`/api/member/ai/messages?sessionKey=${encodeURIComponent(sessionKey)}`);
  }
  return ok({ sessionKey, messages: [], keepHours: 24 });
}

async function saveAiMessage({ role, content, sessionKey = "" }) {
  if (USE_REMOTE) {
    return httpRequest("/api/member/ai/messages", { method: "POST", body: { role, content, sessionKey } });
  }
  return ok({});
}

/* ---------------- 病历 AI ---------------- */
async function getCaseAiConfig() {
  if (USE_REMOTE) return httpRequest("/api/doctor/ai/case/config");
  return ok({ enabled: true, mode: "mock", templates: ["初诊病历", "复诊记录", "术后随访"] });
}

async function caseOptimize(payload = {}) {
  if (USE_REMOTE) return httpRequest("/api/doctor/ai/case-optimize", { method: "POST", body: payload });
  return fail(50000, "本地模式不支持 AI 整理");
}

async function caseSyncKnowledge(caseId) {
  if (USE_REMOTE) return httpRequest("/api/doctor/ai/case-sync", { method: "POST", body: { caseId } });
  return ok({ synced: false, mode: "local" });
}

/* ---------------- 患者来源渠道 ---------------- */
const DEFAULT_SOURCES = ["网络咨询", "朋友介绍", "家住附近", "诊所网站", "线上平台", "路过", "地图", "其他"];

async function getSources() {
  if (USE_REMOTE) return httpRequest("/api/sources");
  const data = { level1: DEFAULT_SOURCES.slice(), level2: DEFAULT_SOURCES.slice(), level3: DEFAULT_SOURCES.slice() };
  data.all = [...new Set([...data.level1, ...data.level2, ...data.level3])];
  return ok(data);
}

async function addSource({ level = 1, name = "" } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/sources", { method: "POST", body: { level, name } });
  return ok({ level, name });
}

async function deleteSource(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/sources/${id}`, { method: "DELETE" });
  return ok(true);
}

/* ---------------- 认证 ---------------- */
async function login({ username, password } = {}) {
  /* M4-A：MySQL 模式下由 Spring Boot 校验并签发 JWT */
  if (USE_REMOTE) {
    try {
      const res = await apiLogin(String(username || "").trim(), String(password || ""));
      const u = res.user;
      return ok({ user: { id: u.id, username: u.username, role: u.role, realName: u.realName }, token: res.token });
    } catch (e) {
      return fail(e.code || 40102, e.message || "登录失败");
    }
  }
  const data = loadData();
  const input = String(username || "").trim();
  const user = data.users.find((u) => u.username === input);
  if (!user) {
    const byName = data.users.find((u) => u.realName === input);
    if (byName) {
      if (byName.role === "ADMIN") return fail(40102, "管理员请使用登录名登录（不是姓名），如 admin / admin2");
      if (byName.role === "DOCTOR") return fail(40102, "医护请使用工号/登录名登录（不是姓名），如 doctor1");
      return fail(40102, "会员请使用注册手机号登录（不是姓名）");
    }
    return fail(40102, "用户名或密码错误");
  }
  if (user.status !== 1) return fail(40106, "账号已停用，请联系诊所前台");

  if (user.lockUntil && Date.now() < user.lockUntil) {
    const mins = Math.ceil((user.lockUntil - Date.now()) / 60000);
    return fail(40103, `密码错误次数过多，请 ${mins} 分钟后重试`);
  }

  const hash = await sha256(String(password || ""));
  if (hash !== user.password) {
    const demoDefaults = {
      admin: "Admin@123",
      admin2: "Admin@123",
      doctor1: "Doctor@123",
      "13800000001": "Patient@123",
    };
    if (demoDefaults[user.username] === String(password || "")) {
      return fail(40102, "演示账号密码已被修改，请点击登录页「恢复默认密码」");
    }
    transaction(() => {
      const fresh = read(KEYS.USERS, []);
      const target = fresh.find((u) => u.id === user.id);
      target.failCount = (target.failCount || 0) + 1;
      if (target.failCount >= 5) {
        target.lockUntil = Date.now() + 15 * 60000;
        target.failCount = 0;
      }
      write(KEYS.USERS, fresh);
    });
    const left = Math.max(0, 5 - ((user.failCount || 0) + 1));
    return fail(40102, left > 0 ? `用户名或密码错误，还可尝试 ${left} 次` : "密码错误次数过多，已锁定 15 分钟");
  }

  transaction(() => {
    const fresh = read(KEYS.USERS, []);
    const target = fresh.find((u) => u.id === user.id);
    target.failCount = 0;
    target.lockUntil = null;
    target.lastLoginAt = new Date().toISOString();
    write(KEYS.USERS, fresh);
  });

  return ok({
    user: { id: user.id, username: user.username, role: user.role, realName: user.realName },
    token: `demo.${user.id}.${Date.now()}`,
  });
}

async function logout() {
  if (USE_REMOTE) apiLogout();
  return ok(true);
}

async function register({ phone, name, password } = {}) {
  /* M4-A：MySQL 模式下写入数据库并签发 token */
  if (USE_REMOTE) {
    try {
      const res = await apiRegister(String(phone || ""), String(name || ""), String(password || ""));
      const u = res.user;
      return ok({ user: { id: u.id, username: u.username, role: u.role, realName: u.realName }, token: res.token });
    } catch (e) {
      return fail(e.code || 40001, e.message || "注册失败");
    }
  }
  const p = String(phone || "").trim();
  const nm = String(name || "").trim();
  const pw = String(password || "");
  if (!/^1\d{10}$/.test(p)) return fail(40001, "请输入 11 位手机号");
  if (nm.length < 2 || nm.length > 16) return fail(40001, "姓名需为 2–16 个字符");
  if (pw.length < 8 || pw.length > 20 || !/[A-Za-z]/.test(pw) || !/\d/.test(pw)) {
    return fail(40001, "密码需 8–20 位，且同时包含字母与数字");
  }
  const data = loadData();
  if (data.users.some((u) => u.username === p || u.phone === p)) {
    return fail(40906, "该手机号已注册，请直接登录");
  }
  const hash = await sha256(pw);
  let created = null;
  transaction(() => {
    const users = read(KEYS.USERS, []);
    const patients = read(KEYS.PATIENTS, []);
    created = {
      id: Math.max(0, ...users.map((u) => u.id)) + 1,
      username: p,
      password: hash,
      role: "PATIENT",
      realName: nm,
      phone: p,
      status: 1,
      createdAt: new Date().toISOString(),
    };
    users.push(created);
    write(KEYS.USERS, users);
    patients.push({
      id: Math.max(0, ...patients.map((x) => x.id)) + 1,
      userId: created.id,
      gender: 0,
      birthday: "",
      allergy: "",
      history: "",
      createdAt: new Date().toISOString(),
    });
    write(KEYS.PATIENTS, patients);
  });
  broadcast({ registered: created.id });
  return ok({
    user: { id: created.id, username: created.username, role: "PATIENT", realName: created.realName },
    token: `demo.${created.id}.${Date.now()}`,
  });
}

async function getSchedule(id) {
  const data = loadData();
  const s = data.schedules.find((x) => x.id === Number(id));
  if (!s) return fail(40401, "号源不存在");
  const { doctorsById } = buildMaps(data);
  const d = doctorsById.get(s.doctorId);
  return ok({
    ...clone(s),
    state: slotState(s),
    remain: Math.max(0, s.capacity - s.booked),
    doctor: d
      ? { id: d.id, name: d.name, title: d.title, deptName: d.deptName, specialty: d.specialty }
      : null,
  });
}

/* ---------------- 医生 / 号源 ---------------- */
async function listDoctors({ keyword = "", deptId = 0 } = {}) {
  const data = loadData();
  const { usersById, deptsById, doctorsById } = buildMaps(data);
  const kw = String(keyword).trim().toLowerCase();
  const today = toDateStr();

  const list = [...doctorsById.values()]
    .filter((d) => d.status === 1)
    .filter((d) => (deptId ? d.deptId === Number(deptId) : true))
    .filter((d) => {
      if (!kw) return true;
      return (
        d.name.includes(kw) ||
        d.deptName.includes(kw) ||
        d.specialty.join(" ").toLowerCase().includes(kw)
      );
    })
    .map((d) => {
      const slots = data.schedules.filter(
        (s) => s.doctorId === d.id && s.date >= today && slotState(s) === "avail"
      );
      return { ...d, available: slots.length };
    })
    .sort((a, b) => b.available - a.available || a.sort - b.sort);

  return ok({ list, depts: data.depts });
}

async function getDoctor(id) {
  const data = loadData();
  const { usersById, deptsById, doctorsById } = buildMaps(data);
  const doctor = doctorsById.get(Number(id));
  if (!doctor || doctor.status !== 1) return fail(40401, "医生不存在或已停诊");
  return ok(doctor);
}

async function getSlots(doctorId, days = 7) {
  if (USE_REMOTE) return httpRequest("/api/member/slots", { query: { doctorId, days } });
  const data = loadData();
  const today = toDateStr();
  const dates = Array.from({ length: days }, (_, i) => addDays(today, i));
  const result = dates.map((date) => {
    const slots = data.schedules
      .filter((s) => s.doctorId === Number(doctorId) && s.date === date)
      .sort((a, b) => a.start.localeCompare(b.start))
      .map((s) => ({
        id: s.id,
        start: s.start,
        end: s.end,
        slot: s.slot,
        state: slotState(s),
        remain: Math.max(0, s.capacity - s.booked),
      }));
    return {
      date,
      available: slots.filter((s) => s.state === "avail" || s.state === "few").length,
      slots,
    };
  });
  return ok({ days: result });
}

/* ---------------- 预约 ---------------- */
async function createAppointment({ scheduleId, purpose = "检查", complaint = "" } = {}) {
  if (USE_REMOTE) return httpRequest("/api/member/appointments", { method: "POST", body: { scheduleId, purpose, complaint } });
  const user = requirePatient();
  const data = loadData();
  const schedule = data.schedules.find((s) => s.id === Number(scheduleId));
  if (!schedule) return fail(40401, "号源不存在");
  if (schedule.suspended) return fail(40905, "该时段已停诊，请选择其他时间");
  if (slotStart(schedule).getTime() <= Date.now()) return fail(40905, "该时段已过期，请重新选择");
  if (schedule.booked >= schedule.capacity) return fail(40901, "该时段号源已约满");

  const occupied = data.appointments.some(
    (a) =>
      a.patientId === user.patient.id &&
      a.scheduleId === schedule.id &&
      ACTIVE_STATUS.includes(a.status)
  );
  if (occupied) return fail(40902, "你已预约该时段，请勿重复提交");

  const sameDoctorDay = data.appointments.some(
    (a) =>
      a.patientId === user.patient.id &&
      a.doctorId === schedule.doctorId &&
      a.date === schedule.date &&
      ACTIVE_STATUS.includes(a.status)
  );
  if (sameDoctorDay) return fail(40902, "当天你已预约该医生，请选择其他日期");

  const date = schedule.date;
  const seq = data.appointments.length + 1;
  const no = `AP${date.replace(/-/g, "").slice(2)}${String(seq).padStart(4, "0")}`;

  let created = null;
  transaction(() => {
    const freshSchedules = read(KEYS.SCHEDULES, []);
    const target = freshSchedules.find((s) => s.id === schedule.id);
    if (target.booked >= target.capacity) throw Object.assign(new Error("该时段号源已约满"), { code: 40901 });
    target.booked += 1;
    write(KEYS.SCHEDULES, freshSchedules);

    const freshAppts = read(KEYS.APPOINTMENTS, []);
    created = {
      id: freshAppts.length + 1,
      no,
      patientId: user.patient.id,
      doctorId: schedule.doctorId,
      scheduleId: schedule.id,
      date,
      slot: schedule.slot,
      purpose,
      complaint: String(complaint || "").slice(0, 200),
      status: "PENDING",
      source: "ONLINE",
      cancelReason: "",
      cancelledBy: "",
      createdAt: new Date().toISOString(),
    };
    freshAppts.push(created);
    write(KEYS.APPOINTMENTS, freshAppts);
  });
  broadcast({ appointmentCreated: created.id });

  const { doctorsById } = buildMaps(data);
  return ok(apptView(created, data, doctorsById));
}

async function listAppointments({ status = "", page = 1, size = POLICY.pageSize } = {}) {
  if (USE_REMOTE) return httpRequest("/api/member/appointments", { query: { status, page, size } });
  const user = requirePatient();
  const data = loadData();
  const { doctorsById } = buildMaps(data);
  let list = data.appointments.filter((a) => a.patientId === user.patient.id);
  if (status && status !== "ALL") {
    if (status === "CANCELLED") {
      list = list.filter((a) => a.status === "CANCELLED" || a.status === "REJECTED");
    } else {
      list = list.filter((a) => a.status === status);
    }
  }
  const sorted = sortedAppointments(list).map((a) => apptView(a, data, doctorsById));
  const total = sorted.length;
  const start = (Number(page) - 1) * Number(size);
  return ok({
    list: clone(sorted.slice(start, start + Number(size))),
    total,
    page: Number(page),
    size: Number(size),
    hasMore: start + Number(size) < total,
    counts: countByStatus(data.appointments.filter((a) => a.patientId === user.patient.id)),
  });
}

function countByStatus(list) {
  const c = { ALL: list.length, PENDING: 0, CONFIRMED: 0, COMPLETED: 0, CANCELLED: 0, EXPIRED: 0 };
  list.forEach((a) => {
    if (a.status === "REJECTED") c.CANCELLED += 1;
    else if (c[a.status] !== undefined) c[a.status] += 1;
  });
  return c;
}

async function getAppointment(id) {
  if (USE_REMOTE) return httpRequest(`/api/member/appointments/${id}`);
  const user = requirePatient();
  const data = loadData();
  const { doctorsById } = buildMaps(data);
  const a = data.appointments.find((x) => x.id === Number(id));
  if (!a) return fail(40401, "预约不存在");
  if (a.patientId !== user.patient.id) return fail(40301, "无权查看该预约");
  return ok(apptView(a, data, doctorsById));
}

async function cancelAppointment(id, reason = "") {
  if (USE_REMOTE) return httpRequest(`/api/member/appointments/${id}/cancel`, { method: "POST", body: { reason } });
  const user = requirePatient();
  const data = loadData();
  const a = data.appointments.find((x) => x.id === Number(id));
  if (!a) return fail(40401, "预约不存在");
  if (a.patientId !== user.patient.id) return fail(40301, "无权操作该预约");
  if (!ACTIVE_STATUS.includes(a.status)) return fail(40903, "当前状态不可取消");

  const schedule = data.schedules.find((s) => s.id === a.scheduleId);
  const start = schedule ? slotStart(schedule).getTime() : 0;
  const minutes = (start - Date.now()) / 60000;
  if (minutes <= POLICY.cancelMinutes) {
    return fail(
      40910,
      `距就诊不足 ${POLICY.cancelMinutes / 60} 小时，无法自助取消，请致电 ${"0571-8888 6666"}`
    );
  }

  transaction(() => {
    const fresh = read(KEYS.APPOINTMENTS, []);
    const target = fresh.find((x) => x.id === a.id);
    target.status = "CANCELLED";
    target.cancelledBy = "PATIENT";
    target.cancelReason = String(reason || "用户取消").slice(0, 100);
    target.cancelledAt = new Date().toISOString();
    write(KEYS.APPOINTMENTS, fresh);

    const freshSchedules = read(KEYS.SCHEDULES, []);
    const s = freshSchedules.find((x) => x.id === target.scheduleId);
    if (s) {
      s.booked = Math.max(0, s.booked - 1);
      write(KEYS.SCHEDULES, freshSchedules);
    }
  });
  broadcast({ appointmentCancelled: a.id });
  return ok({ id: a.id, status: "CANCELLED" });
}

/* ---------------- 病例 ---------------- */
function caseView(c, data, doctorsById) {
  const d = doctorsById.get(c.doctorId);
  return {
    ...clone(c),
    doctorName: d?.name || "",
    doctorTitle: d?.title || "",
    deptName: d?.deptName || "",
  };
}

async function listCases({ year = "", page = 1, size = POLICY.pageSize } = {}) {
  if (USE_REMOTE) return httpRequest("/api/member/cases", { query: { year, page, size } });
  const user = requirePatient();
  const data = loadData();
  const { doctorsById } = buildMaps(data);
  let list = data.cases.filter((c) => c.patientId === user.patient.id && c.status === "ARCHIVED");
  if (year) list = list.filter((c) => c.visitDate.startsWith(String(year)));
  list.sort((a, b) => b.visitDate.localeCompare(a.visitDate));
  const total = list.length;
  const start = (Number(page) - 1) * Number(size);
  return ok({
    list: list.slice(start, start + Number(size)).map((c) => caseView(c, data, doctorsById)),
    total,
    hasMore: start + Number(size) < total,
    years: [...new Set(data.cases.filter((c) => c.patientId === user.patient.id).map((c) => c.visitDate.slice(0, 4)))].sort((a, b) => b.localeCompare(a)),
  });
}

async function getCase(id) {
  if (USE_REMOTE) return httpRequest(`/api/member/cases/${id}`);
  const user = requirePatient();
  const data = loadData();
  const { doctorsById } = buildMaps(data);
  const c = data.cases.find((x) => x.id === Number(id));
  if (!c) return fail(40401, "病例不存在");
  if (c.patientId !== user.patient.id) return fail(40301, "无权查看该病例");
  if (c.status !== "ARCHIVED") return fail(40401, "病例尚未归档");
  return ok(caseView(c, data, doctorsById));
}

/* ---------------- 公告 ---------------- */
function noticeVisible(n) {
  if (n.status !== "PUBLISHED") return false;
  const targets = String(n.target || "ALL").split(",");
  return targets.includes("ALL") || targets.includes("PATIENT");
}

async function listNotices({ page = 1, size = POLICY.pageSize } = {}) {
  if (USE_REMOTE) return httpRequest("/api/notices", { query: { page, size } });
  const data = loadData();
  const list = data.notices
    .filter(noticeVisible)
    .sort((a, b) => {
      if (a.top !== b.top) return b.top - a.top;
      return String(b.publishAt).localeCompare(String(a.publishAt));
    });
  const total = list.length;
  const start = (Number(page) - 1) * Number(size);
  return ok({
    list: clone(list.slice(start, start + Number(size))),
    total,
    hasMore: start + Number(size) < total,
  });
}

async function getNotice(id) {
  if (USE_REMOTE) return httpRequest(`/api/notices/${id}`);
  const data = loadData();
  const n = data.notices.find((x) => x.id === Number(id));
  if (!n || !noticeVisible(n)) return fail(40401, "公告不存在或已下架");
  transaction(() => {
    const fresh = read(KEYS.NOTICES, []);
    const target = fresh.find((x) => x.id === n.id);
    if (target) {
      target.views = (target.views || 0) + 1;
      write(KEYS.NOTICES, fresh);
    }
  });
  return ok(clone(n));
}

/* ---------------- 个人资料 ---------------- */
async function getProfile() {
  const user = requirePatient();
  const data = loadData();
  const p = data.patients.find((x) => x.id === user.patient.id);
  return ok({
    id: p.id,
    name: user.realName,
    phone: user.phone,
    gender: p.gender,
    birthday: p.birthday,
    allergy: p.allergy,
    history: p.history,
  });
}

async function updateProfile(patch = {}) {
  const user = requirePatient();
  const name = String(patch.name || "").trim();
  if (name.length < 2 || name.length > 16) return fail(40001, "姓名需为 2–16 个字符");
  const phone = String(patch.phone || "").trim();
  if (!/^1\d{10}$/.test(phone)) return fail(40001, "请输入 11 位手机号");
  if (patch.birthday && patch.birthday > toDateStr()) return fail(40001, "生日不能晚于今天");

  const data = loadData();
  const dup = data.users.find((u) => u.phone === phone && u.id !== user.id);
  if (dup) return fail(40906, "该手机号已被其他账户使用");

  transaction(() => {
    const users = read(KEYS.USERS, []);
    const u = users.find((x) => x.id === user.id);
    u.realName = name;
    u.phone = phone;
    if (u.username === user.phone) u.username = phone;
    write(KEYS.USERS, users);

    const patients = read(KEYS.PATIENTS, []);
    const p = patients.find((x) => x.id === user.patient.id);
    p.gender = Number(patch.gender ?? p.gender);
    p.birthday = patch.birthday || p.birthday;
    p.allergy = String(patch.allergy || "").slice(0, 200);
    p.history = String(patch.history || "").slice(0, 500);
    write(KEYS.PATIENTS, patients);
  });
  broadcast({ profileUpdated: true });
  return ok(true);
}

async function changePassword({ oldPassword, newPassword } = {}) {
  const user = currentUser();
  if (!user) return fail(40101, "登录已过期，请重新登录");
  const hash = await sha256(String(oldPassword || ""));
  if (hash !== user.password) return fail(40104, "原密码不正确");
  const np = String(newPassword || "");
  if (np.length < 8 || np.length > 20 || !/[A-Za-z]/.test(np) || !/\d/.test(np)) {
    return fail(40001, "新密码需 8–20 位，且同时包含字母与数字");
  }
  if (np === oldPassword) return fail(40001, "新密码不能与原密码相同");
  const newHash = await sha256(np);
  transaction(() => {
    const users = read(KEYS.USERS, []);
    const u = users.find((x) => x.id === user.id);
    u.password = newHash;
    u.passwordUpdatedAt = new Date().toISOString();
    write(KEYS.USERS, users);
  });
  return ok({ relogin: true });
}

/* ---------------- 首页聚合 ---------------- */
async function getHome() {
  const user = requirePatient();
  const data = loadData();
  const { doctorsById } = buildMaps(data);
  const today = toDateStr();

  const mine = data.appointments.filter((a) => a.patientId === user.patient.id);
  const upcoming = sortedAppointments(mine.filter((a) => ACTIVE_STATUS.includes(a.status)))[0];

  const notices = data.notices
    .filter(noticeVisible)
    .sort((a, b) => (a.top !== b.top ? b.top - a.top : String(b.publishAt).localeCompare(String(a.publishAt))))
    .slice(0, 3);

  const doctors = [...doctorsById.values()]
    .filter((d) => d.status === 1)
    .map((d) => ({
      ...d,
      available: data.schedules.filter(
        (s) => s.doctorId === d.id && s.date >= today && slotState(s) === "avail"
      ).length,
    }))
    .sort((a, b) => b.available - a.available || a.sort - b.sort)
    .slice(0, 4);

  const nextCase = data.cases
    .filter((c) => c.patientId === user.patient.id && c.status === "ARCHIVED" && c.nextVisit)
    .map((c) => ({ ...caseView(c, data, doctorsById), nextDate: c.nextVisit.slice(0, 10) }))
    .filter((c) => c.nextDate >= today)
    .sort((a, b) => a.nextVisit.localeCompare(b.nextVisit))[0];

  return ok({
    upcoming: upcoming ? apptView(upcoming, data, doctorsById) : null,
    reminder: nextCase || null,
    notices: clone(notices),
    doctors: clone(doctors),
    counts: countByStatus(mine),
    profile: { name: user.realName, phone: user.phone },
  });
}

async function getMeStats() {
  const user = requirePatient();
  const data = loadData();
  const mine = data.appointments.filter((a) => a.patientId === user.patient.id);
  const cases = data.cases.filter(
    (c) => c.patientId === user.patient.id && c.status === "ARCHIVED"
  );
  return ok({
    appointments: mine.length,
    visits: cases.length,
    records: cases.length,
    nextVisit: cases
      .filter((c) => c.nextVisit && c.nextVisit.slice(0, 10) >= toDateStr())
      .sort((a, b) => a.nextVisit.localeCompare(b.nextVisit))[0]?.nextVisit || "",
  });
}


/* ===========================================================
   医护端 / 管理员端 / 跨端身份切换（M2）
   =========================================================== */

function requireDoctor() {
  const user = currentUser();
  if (!user) throw Object.assign(new Error("登录已过期，请重新登录"), { code: 40101 });
  if (user.role !== "DOCTOR" || !user.doctor) {
    throw Object.assign(new Error("仅医护可使用该功能"), { code: 40301 });
  }
  return user;
}

function requireAdmin() {
  const user = currentUser();
  if (!user) throw Object.assign(new Error("登录已过期，请重新登录"), { code: 40101 });
  if (user.role !== "ADMIN") {
    throw Object.assign(new Error("仅管理员可使用该功能"), { code: 40301 });
  }
  return user;
}

function pushLog({ user, module, action, target = "", detail = "" }) {
  const logs = read(KEYS.OP_LOGS, []);
  logs.push({
    id: logs.length + 1,
    userId: user?.id || null,
    username: user?.username || "system",
    role: user?.role || "",
    module,
    action,
    target,
    detail,
    ip: "127.0.0.1",
    createdAt: new Date().toISOString(),
  });
  if (logs.length > 800) logs.splice(0, logs.length - 800);
  write(KEYS.OP_LOGS, logs);
}

function patientBrief(pid, data, usersById) {
  const p = data.patients.find((x) => x.id === pid);
  const u = p ? usersById.get(p.userId) : null;
  return {
    id: pid,
    name: u?.realName || "",
    phone: u?.phone || "",
    gender: p?.gender ?? 0,
    birthday: p?.birthday || "",
    allergy: p?.allergy || "",
    history: p?.history || "",
  };
}

function apptRow(a, data, usersById, doctorsById) {
  const p = patientBrief(a.patientId, data, usersById);
  const d = doctorsById.get(a.doctorId);
  return {
    ...clone(a),
    patientName: p.name,
    patientPhone: p.phone,
    patientGender: p.gender,
    patientBirthday: p.birthday,
    patientAllergy: p.allergy,
    doctorName: d?.name || "",
    doctorTitle: d?.title || "",
    deptName: d?.deptName || "",
    start: a.slot.slice(0, 5),
    end: a.slot.slice(6),
  };
}

function caseRow(c, data, usersById, doctorsById) {
  const p = patientBrief(c.patientId, data, usersById);
  const d = doctorsById.get(c.doctorId);
  return {
    ...clone(c),
    patientName: p.name,
    patientPhone: p.phone,
    patientGender: p.gender,
    patientBirthday: p.birthday,
    patientAllergy: p.allergy,
    patientHistory: p.history,
    doctorName: d?.name || "",
    doctorTitle: d?.title || "",
    deptName: d?.deptName || "",
  };
}

function paginate(list, page, size) {
  const total = list.length;
  const start = (Number(page) - 1) * Number(size);
  return {
    total,
    list: list.slice(start, start + Number(size)),
    hasMore: start + Number(size) < total,
  };
}

/* ---------------- 医护端 · 工作台 ---------------- */
async function getDoctorWorkbench() {
  const user = requireDoctor();
  const data = loadData();
  const { usersById, doctorsById } = buildMaps(data);
  const today = toDateStr();
  const doctorId = user.doctor.id;
  const mine = data.appointments.filter((a) => a.doctorId === doctorId);
  const tomorrow = addDays(today, 1);
  const todayList = mine
    .filter(
      (a) =>
        (a.date === today || a.date === tomorrow) &&
        ["PENDING", "CONFIRMED"].includes(a.status)
    )
    .sort((a, b) => `${a.date} ${a.slot}`.localeCompare(`${b.date} ${b.slot}`));
  const pending = mine.filter((a) => a.status === "PENDING" && a.date >= today);
  const drafts = data.cases.filter((c) => c.doctorId === doctorId && c.status === "DRAFT");
  const weekEnd = addDays(today, 7);
  const followups = data.cases.filter(
    (c) =>
      c.doctorId === doctorId &&
      c.nextVisit &&
      c.nextVisit.slice(0, 10) >= today &&
      c.nextVisit.slice(0, 10) <= weekEnd
  );

  return ok({
    doctor: doctorsById.get(doctorId),
    stats: {
      today: mine.filter((a) => a.date === today && ["PENDING", "CONFIRMED"].includes(a.status)).length,
      tomorrow: mine.filter((a) => a.date === tomorrow && ["PENDING", "CONFIRMED"].includes(a.status)).length,
      pending: pending.length,
      drafts: drafts.length,
      followups: followups.length,
    },
    todayList: todayList.slice(0, 6).map((a) => apptRow(a, data, usersById, doctorsById)),
    pendingList: pending.slice(0, 5).map((a) => apptRow(a, data, usersById, doctorsById)),
    drafts: drafts.slice(0, 4).map((c) => caseRow(c, data, usersById, doctorsById)),
  });
}

/* ---------------- 医护端 · 预约管理 ---------------- */
async function listDoctorAppointments({ date = "", status = "", keyword = "", page = 1, size = 10 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/doctor/appointments", { query: { date, status, keyword, page, size } });
  const user = requireDoctor();
  const data = loadData();
  const { usersById, doctorsById } = buildMaps(data);
  const today = toDateStr();
  const kw = String(keyword).trim();

  let list = data.appointments.filter((a) => a.doctorId === user.doctor.id);
  if (date === "today") list = list.filter((a) => a.date === today);
  else if (date === "tomorrow") list = list.filter((a) => a.date === addDays(today, 1));
  else if (date === "week") list = list.filter((a) => a.date >= today && a.date <= addDays(today, 7));
  else if (date) list = list.filter((a) => a.date === date);
  if (status && status !== "ALL") {
    if (status === "CANCELLED") list = list.filter((a) => a.status === "CANCELLED" || a.status === "REJECTED");
    else list = list.filter((a) => a.status === status);
  }
  if (kw) {
    list = list.filter((a) => {
      const p = patientBrief(a.patientId, data, usersById);
      return p.name.includes(kw) || p.phone.includes(kw) || a.no.includes(kw);
    });
  }
  list.sort((a, b) => `${a.date} ${a.slot}`.localeCompare(`${b.date} ${b.slot}`));
  const rows = list.map((a) => apptRow(a, data, usersById, doctorsById));
  const paged = paginate(rows, page, size);
  const counts = {
    ALL: list.length,
    PENDING: list.filter((a) => a.status === "PENDING").length,
    CONFIRMED: list.filter((a) => a.status === "CONFIRMED").length,
  };
  return ok({ ...paged, counts, page: Number(page), size: Number(size) });
}

function transitionAppointment(id, action, reason = "") {
  if (USE_REMOTE) return httpRequest(`/api/doctor/appointments/${id}/${action}`, { method: "POST", body: { reason } });
  const user = requireDoctor();
  const data = loadData();
  const a = data.appointments.find((x) => x.id === Number(id) && x.doctorId === user.doctor.id);
  if (!a) return fail(40401, "预约不存在或不属于当前医生");
  const rules = {
    confirm: { from: ["PENDING"], to: "CONFIRMED" },
    reject: { from: ["PENDING"], to: "REJECTED" },
    complete: { from: ["CONFIRMED"], to: "COMPLETED" },
    cancel: { from: ["PENDING", "CONFIRMED"], to: "CANCELLED" },
  };
  const rule = rules[action];
  if (!rule) return fail(40001, "未知操作");
  if (!rule.from.includes(a.status)) return fail(40903, "当前状态不可执行该操作");
  if (action === "reject" && !String(reason).trim()) return fail(40001, "请填写拒绝原因");

  transaction(() => {
    const fresh = read(KEYS.APPOINTMENTS, []);
    const t = fresh.find((x) => x.id === a.id);
    t.status = rule.to;
    if (action === "reject" || action === "cancel") {
      t.cancelReason = String(reason || "医生操作").slice(0, 100);
      t.cancelledBy = "DOCTOR";
      t.cancelledAt = new Date().toISOString();
    }
    write(KEYS.APPOINTMENTS, fresh);
    if (action === "reject" || action === "cancel") {
      const ss = read(KEYS.SCHEDULES, []);
      const sc = ss.find((x) => x.id === t.scheduleId);
      if (sc) {
        sc.booked = Math.max(0, sc.booked - 1);
        write(KEYS.SCHEDULES, ss);
      }
    }
  });
  pushLog({
    user,
    module: "预约管理",
    action: action.toUpperCase(),
    target: `appointment#${a.id}`,
    detail: `${a.status} → ${rule.to}`,
  });
  broadcast({ appointment: a.id });
  return ok({ id: a.id, status: rule.to });
}

async function confirmAppointment(id) {
  return transitionAppointment(id, "confirm");
}
async function rejectAppointment(id, reason) {
  return transitionAppointment(id, "reject", reason);
}
async function completeAppointment(id) {
  return transitionAppointment(id, "complete");
}
async function cancelDoctorAppointment(id, reason) {
  return transitionAppointment(id, "cancel", reason);
}

async function checkinAppointment(id) {
  const user = requireDoctor();
  const data = loadData();
  const a = data.appointments.find((x) => x.id === Number(id) && x.doctorId === user.doctor.id);
  if (!a) return fail(40401, "预约不存在");
  if (a.status !== "CONFIRMED") return fail(40903, "仅已确认的预约可接诊");
  transaction(() => {
    const fresh = read(KEYS.APPOINTMENTS, []);
    const t = fresh.find((x) => x.id === a.id);
    t.checkedInAt = new Date().toISOString();
    write(KEYS.APPOINTMENTS, fresh);
  });
  pushLog({ user, module: "预约管理", action: "CHECK_IN", target: `appointment#${a.id}` });
  return ok({ id: a.id, checkedInAt: new Date().toISOString() });
}



/* ===========================================================
   影像与资料（医护端）— 元数据在 localStorage，二进制在 IndexedDB
   =========================================================== */
const MEDIA_KINDS = {
  PHOTO: "口腔照片",
  XRAY: "X 光片",
  DOC: "病历资料",
  VIDEO: "视频",
  OTHER: "其他",
};
const MEDIA_ACCEPT = {
  image: [".jpg", ".jpeg", ".png", ".webp", ".gif", ".bmp"],
  video: [".mp4", ".webm", ".mov", ".m4v"],
  doc: [".pdf", ".doc", ".docx"],
};

function mediaView(m, data, usersById, doctorsById, patientsById) {
  const p = patientsById.get(m.patientId);
  const u = p ? usersById.get(p.userId) : null;
  const d = doctorsById.get(m.doctorId);
  const phone = u?.phone || "";
  const phoneTail = phone.length() >= 4 ? phone.slice(-4) : phone;
  const patientLabel = u?.realName ? (phoneTail ? `${u.realName}-${phoneTail}` : u.realName) : "";
  return {
    ...clone(m),
    patientName: u?.realName || "",
    patientPhone: phone,
    patientPhoneTail: phoneTail,
    patientLabel,
    doctorName: d?.name || "",
    kindLabel: MEDIA_KINDS[m.kind] || "其他",
    sizeText: m.size > 1048576 ? `${(m.size / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(m.size / 1024))} KB`,
  };
}

async function listDoctorMedia({ patientId = 0, kind = "", keyword = "", page = 1, size = 12 } = {}) {
  if (USE_REMOTE) {
    return httpRequest("/api/doctor/media", { query: { patientId, kind, keyword, page, size } });
  }
  const user = requireDoctor();
  const data = loadData();
  const { usersById, doctorsById } = buildMaps(data);
  const patientsById = new Map(data.patients.map((p) => [p.id, p]));
  const kw = String(keyword).trim();
  let list = read(KEYS.MEDIA, []).filter((m) => m.doctorId === user.doctor.id);
  if (Number(patientId)) list = list.filter((m) => m.patientId === Number(patientId));
  if (kind) list = list.filter((m) => m.kind === kind);
  if (kw) {
    list = list.filter((m) => {
      const v = mediaView(m, data, usersById, doctorsById, patientsById);
      return m.name.includes(kw) || v.patientName.includes(kw) || String(m.note || "").includes(kw);
    });
  }
  list.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const rows = list.map((m) => mediaView(m, data, usersById, doctorsById, patientsById));
  const paged = paginate(rows, page, size);
  return ok({
    ...paged,
    counts: {
      total: list.length,
      photo: list.filter((m) => m.kind === "PHOTO").length,
      xray: list.filter((m) => m.kind === "XRAY").length,
      analyzed: list.filter((m) => m.reportId).length,
    },
  });
}

async function saveMediaMeta(payload = {}) {
  if (USE_REMOTE) {
    return httpRequest("/api/doctor/media", { method: "POST", body: payload });
  }
  const user = requireDoctor();
  const data = loadData();
  const patientId = Number(payload.patientId);
  const name = String(payload.name || "").trim();
  const mime = String(payload.mime || "");
  const size = Number(payload.size) || 0;
  const kind = MEDIA_KINDS[payload.kind] ? payload.kind : "OTHER";
  const fileKey = String(payload.fileKey || "");
  if (!data.patients.some((p) => p.id === patientId)) return fail(40401, "请选择患者");
  if (!name) return fail(40001, "文件名不能为空");
  if (!fileKey) return fail(40001, "文件未上传成功，请重试");
  if (size > 200 * 1024 * 1024) return fail(40001, "单个文件不能超过 200MB");
  const ext = name.slice(name.lastIndexOf(".")).toLowerCase();
  const allowed = [...MEDIA_ACCEPT.image, ...MEDIA_ACCEPT.video, ...MEDIA_ACCEPT.doc];
  if (!allowed.includes(ext)) return fail(40001, `不支持的文件类型：${ext || "未知"}`);

  let created = null;
  transaction(() => {
    const list = read(KEYS.MEDIA, []);
    created = {
      id: Math.max(0, ...list.map((m) => m.id)) + 1,
      patientId,
      doctorId: user.doctor.id,
      caseId: payload.caseId ? Number(payload.caseId) : null,
      name,
      ext,
      mime,
      size,
      kind,
      note: String(payload.note || "").slice(0, 100),
      fileKey,
      reportId: null,
      createdAt: new Date().toISOString(),
    };
    list.push(created);
    write(KEYS.MEDIA, list);
  });
  pushLog({ user, module: "影像资料", action: "UPLOAD_MEDIA", target: `media#${created.id}`, detail: name });
  broadcast({ media: created.id });
  return ok(clone(created));
}

async function deleteMedia(id) {
  if (USE_REMOTE) {
    return httpRequest(`/api/doctor/media/${id}`, { method: "DELETE" });
  }
  const user = requireDoctor();
  const data = loadData();
  const m = read(KEYS.MEDIA, []).find((x) => x.id === Number(id) && x.doctorId === user.doctor.id);
  if (!m) return fail(40401, "资料不存在或无权删除");
  transaction(() => {
    write(KEYS.MEDIA, read(KEYS.MEDIA, []).filter((x) => x.id !== m.id));
    if (m.reportId) write(KEYS.MEDIA_REPORTS, read(KEYS.MEDIA_REPORTS, []).filter((r) => r.id !== m.reportId));
  });
  pushLog({ user, module: "影像资料", action: "DELETE_MEDIA", target: `media#${m.id}`, detail: m.name });
  broadcast({ media: m.id });
  return ok({ id: m.id, fileKey: m.fileKey });
}

/** V2.47：申请 OSS 预签名上传 URL（后端未配置 OSS 时返回 storage=local） */
async function getMediaUploadUrl({ patientId, kind, name, size, mime } = {}) {
  if (!USE_REMOTE) return ok({ storage: "local" });
  return httpRequest("/api/doctor/media/upload-url", {
    method: "POST",
    body: { patientId, kind, name, size, mime },
  });
}

/** V2.47：获取短时效签名访问 URL（storage=local 时返回空 url） */
async function getMediaUrl(id) {
  if (!USE_REMOTE) return ok({ id: Number(id), storage: "local", url: "" });
  return httpRequest(`/api/doctor/media/${id}/url`);
}

async function getMediaReport(id) {
  if (USE_REMOTE) return httpRequest(`/api/doctor/media/${id}/report`);
  const user = requireDoctor();
  const data = loadData();
  const m = read(KEYS.MEDIA, []).find((x) => x.id === Number(id) && x.doctorId === user.doctor.id);
  if (!m) return fail(40401, "资料不存在");
  const report = m.reportId ? read(KEYS.MEDIA_REPORTS, []).find((r) => r.id === m.reportId) : null;
  return ok({ mediaId: m.id, report: report ? clone(report) : null });
}

/** 演示用规则分析：真实 AI 接入前，按文件类型与患者信息生成结构化报告 */
async function analyzeMedia(id) {
  if (USE_REMOTE) return httpRequest(`/api/doctor/media/${id}/analyze`, { method: "POST" });
  const user = requireDoctor();
  const data = loadData();
  const { usersById, doctorsById } = buildMaps(data);
  const patientsById = new Map(data.patients.map((p) => [p.id, p]));
  const m = read(KEYS.MEDIA, []).find((x) => x.id === Number(id) && x.doctorId === user.doctor.id);
  if (!m) return fail(40401, "资料不存在");
  if (!["PHOTO", "XRAY"].includes(m.kind)) {
    return fail(40001, "仅口腔照片与 X 光片支持 AI 影像分析");
  }
  const p = patientsById.get(m.patientId);
  const u = p ? usersById.get(p.userId) : null;
  const kind = m.kind;

  const findings = [];
  if (kind === "XRAY") {
    findings.push("影像清晰度良好，未见明显运动伪影");
    findings.push("牙槽骨高度在正常范围内，未见明显水平吸收");
    findings.push("双侧髁突形态对称，关节间隙未见明显异常");
    if (/磨牙|后牙|molar/i.test(m.note || "")) findings.push("后牙区可见轻度牙体缺损影像，建议结合口内检查确认");
  } else {
    findings.push("口内照片曝光正常，色彩还原良好");
    findings.push("牙龈边缘轻度充血，探诊出血风险需结合临床判断");
    findings.push("未见明显大面积牙石堆积，建议定期洁治");
  }

  const impression = kind === "XRAY"
    ? "影像未见明显急性病变；骨量与关节结构基本正常，建议结合临床表现及既往片对比。"
    : "口腔卫生状况一般，局部牙龈轻度炎症表现，建议加强口腔卫生宣教并 6 个月复查。";

  const suggestions = kind === "XRAY"
    ? ["结合叩诊、冷热测与牙周探诊综合判断", "如需精确评估骨量，可补充 CBCT", "建议 12 个月后复查全景片对比"]
    : ["建议全口洁治并记录牙周探诊深度", "加强刷牙方法指导（巴氏刷牙法）", "3–6 个月复查牙龈状况"];

  let created = null;
  transaction(() => {
    const reports = read(KEYS.MEDIA_REPORTS, []);
    created = {
      id: Math.max(0, ...reports.map((r) => r.id)) + 1,
      mediaId: m.id,
      patientId: m.patientId,
      kind,
      engine: "演示模型（规则）v0.1",
      findings,
      impression,
      suggestions,
      riskLevel: kind === "XRAY" ? "低" : "低-中",
      disclaimer: "本报告由演示模型生成，仅用于流程验证，不能作为临床诊断依据。",
      doctorName: user.realName,
      patientName: u?.realName || "",
      createdAt: new Date().toISOString(),
    };
    reports.push(created);
    write(KEYS.MEDIA_REPORTS, reports);
    const list = read(KEYS.MEDIA, []);
    const t = list.find((x) => x.id === m.id);
    t.reportId = created.id;
    write(KEYS.MEDIA, list);
  });
  pushLog({ user, module: "影像资料", action: "AI_ANALYZE", target: `media#${m.id}`, detail: created.engine });
  broadcast({ media: m.id });
  await new Promise((r) => setTimeout(r, 600));
  return ok(clone(created));
}

/* ---------------- 医护端 P1：批量确认 / 改期 ---------------- */
async function batchConfirmAppointments(ids = []) {
  if (USE_REMOTE) return httpRequest("/api/doctor/appointments/batch-confirm", { method: "POST", body: { ids } });
  const user = requireDoctor();
  const data = loadData();
  const list = (Array.isArray(ids) ? ids : []).map(Number);
  if (!list.length) return fail(40001, "请选择要确认的预约");
  const mine = data.appointments.filter((a) => a.doctorId === user.doctor.id && list.includes(a.id));
  const okList = mine.filter((a) => a.status === "PENDING");
  if (!okList.length) return fail(40903, "所选预约中没有待确认的记录");
  transaction(() => {
    const fresh = read(KEYS.APPOINTMENTS, []);
    fresh.forEach((a) => {
      if (okList.some((x) => x.id === a.id)) a.status = "CONFIRMED";
    });
    write(KEYS.APPOINTMENTS, fresh);
  });
  pushLog({
    user,
    module: "预约管理",
    action: "BATCH_CONFIRM",
    target: `${okList.length} 条`,
    detail: okList.map((a) => a.no).join(","),
  });
  broadcast({ appointment: okList.length });
  return ok({ confirmed: okList.length, skipped: mine.length - okList.length });
}

async function rescheduleAppointment(id, { scheduleId, reason = "" } = {}) {
  if (USE_REMOTE) return httpRequest(`/api/doctor/appointments/${id}/reschedule`, { method: "POST", body: { scheduleId, reason } });
  const user = requireDoctor();
  const data = loadData();
  const old = data.appointments.find((x) => x.id === Number(id) && x.doctorId === user.doctor.id);
  if (!old) return fail(40401, "预约不存在或不属于当前医生");
  if (!isBookable(old)) return fail(40903, "当前状态不可改期");
  const target = data.schedules.find((s) => s.id === Number(scheduleId));
  if (!target) return fail(40401, "目标号源不存在");
  if (target.doctorId !== user.doctor.id) return fail(40301, "只能改到本人的号源");
  if (target.suspended) return fail(40905, "目标时段已停诊");
  if (target.booked >= target.capacity) return fail(40904, "目标时段已约满");
  if (target.date < toDateStr()) return fail(40905, "不能改到过去的时段");

  let created = null;
  transaction(() => {
    const appts = read(KEYS.APPOINTMENTS, []);
    const schedules = read(KEYS.SCHEDULES, []);
    const t = appts.find((x) => x.id === old.id);
    t.status = "CANCELLED";
    t.cancelReason = `改期至 ${target.date} ${target.start}`;
    t.cancelledBy = "DOCTOR";
    t.cancelledAt = new Date().toISOString();
    t.rescheduledTo = null;

    const oldSchedule = schedules.find((s) => s.id === t.scheduleId);
    if (oldSchedule) oldSchedule.booked = Math.max(0, oldSchedule.booked - 1);
    const newSchedule = schedules.find((s) => s.id === target.id);
    newSchedule.booked = Math.min(newSchedule.capacity, newSchedule.booked + 1);

    const seq = appts.length + 1;
    created = {
      id: Math.max(0, ...appts.map((a) => a.id)) + 1,
      no: `AP${target.date.replace(/-/g, "")}${String(seq).padStart(4, "0")}`,
      patientId: t.patientId,
      doctorId: t.doctorId,
      scheduleId: target.id,
      date: target.date,
      slot: target.slot,
      purpose: t.purpose,
      complaint: t.complaint,
      status: "CONFIRMED",
      source: "WALK_IN",
      createdAt: new Date().toISOString(),
      rescheduledFrom: t.id,
      rescheduleReason: String(reason || "").slice(0, 100),
    };
    t.rescheduledTo = created.id;
    appts.push(created);
    write(KEYS.APPOINTMENTS, appts);
    write(KEYS.SCHEDULES, schedules);
  });
  pushLog({
    user,
    module: "预约管理",
    action: "RESCHEDULE",
    target: `appointment#${old.id}`,
    detail: `→ ${target.date} ${target.start}`,
  });
  broadcast({ appointment: created.id });
  return ok(created);
}


/* ---------------- 医生端：本人可约号源（改期用） ---------------- */
async function listMySlots({ days = 14 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/doctor/my-slots", { query: { days } });
  const user = requireDoctor();
  const data = loadData();
  const n = Math.min(30, Math.max(1, Number(days) || 14));
  const today = toDateStr();
  const end = addDays(today, n);
  return ok(
    data.schedules
      .filter(
        (s) =>
          s.doctorId === user.doctor.id &&
          s.date >= today &&
          s.date <= end &&
          !s.suspended &&
          s.booked < s.capacity
      )
      .sort((a, b) => `${a.date} ${a.start}`.localeCompare(`${b.date} ${b.start}`))
      .map((s) => ({
        id: s.id,
        date: s.date,
        start: s.start,
        end: s.end,
        slot: s.slot,
        capacity: s.capacity,
        booked: s.booked,
        remain: s.capacity - s.booked,
      }))
  );
}

/* ---------------- 医护端 · 病例管理 ---------------- */
async function listDoctorCases({ status = "", keyword = "", page = 1, size = 10 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/doctor/cases", { query: { status, keyword, page, size } });
  const user = requireDoctor();
  const data = loadData();
  const { usersById, doctorsById } = buildMaps(data);
  const kw = String(keyword).trim();
  let list = data.cases.filter((c) => c.doctorId === user.doctor.id);
  if (status) list = list.filter((c) => c.status === status);
  if (kw) {
    list = list.filter((c) => {
      const p = patientBrief(c.patientId, data, usersById);
      return p.name.includes(kw) || c.diagnosis.includes(kw) || c.caseNo.includes(kw);
    });
  }
  list.sort((a, b) => b.visitDate.localeCompare(a.visitDate));
  const rows = list.map((c) => caseRow(c, data, usersById, doctorsById));
  return ok({
    ...paginate(rows, page, size),
    counts: {
      DRAFT: data.cases.filter((c) => c.doctorId === user.doctor.id && c.status === "DRAFT").length,
      ARCHIVED: data.cases.filter((c) => c.doctorId === user.doctor.id && c.status === "ARCHIVED").length,
    },
  });
}

async function getDoctorCase(id) {
  if (USE_REMOTE) return httpRequest(`/api/doctor/cases/${id}`);
  const user = requireDoctor();
  const data = loadData();
  const { usersById, doctorsById } = buildMaps(data);
  const c = data.cases.find((x) => x.id === Number(id) && x.doctorId === user.doctor.id);
  if (!c) return fail(40401, "病例不存在或无权查看");
  const row = caseRow(c, data, usersById, doctorsById);
  const appt = c.appointmentId ? data.appointments.find((a) => a.id === c.appointmentId) : null;
  return ok({ ...row, appointment: appt ? clone(appt) : null });
}

async function saveDoctorCase(payload = {}) {
  if (USE_REMOTE) return httpRequest("/api/doctor/cases", { method: "POST", body: payload });
  const user = requireDoctor();
  const data = loadData();
  const doctorId = user.doctor.id;
  const id = payload.id ? Number(payload.id) : null;
  const patientId = Number(payload.patientId);
  if (!patientId) return fail(40001, "请选择患者");
  const status = payload.status === "ARCHIVED" ? "ARCHIVED" : "DRAFT";

  if (status === "ARCHIVED") {
    if (!String(payload.chiefComplaint || "").trim()) return fail(40001, "请填写主诉症状");
    if (!String(payload.diagnosis || "").trim()) return fail(40001, "请填写诊断");
    if (!String(payload.treatmentPlan || "").trim()) return fail(40001, "请填写治疗计划");
  }

  let saved = null;
  transaction(() => {
    const fresh = read(KEYS.CASES, []);
    if (id) {
      const t = fresh.find((x) => x.id === id && x.doctorId === doctorId);
      if (!t) throw Object.assign(new Error("病例不存在"), { code: 40401 });
      if (t.status === "ARCHIVED") throw Object.assign(new Error("已归档病例不可编辑"), { code: 40903 });
      Object.assign(t, {
        patientId,
        appointmentId: payload.appointmentId ? Number(payload.appointmentId) : t.appointmentId,
        visitDate: payload.visitDate || t.visitDate,
        chiefComplaint: payload.chiefComplaint || "",
        pastHistory: payload.pastHistory || "",
        allergyHistory: payload.allergyHistory || "",
        oralExam: payload.oralExam || "",
        imagingExam: payload.imagingExam || "",
        diagnosis: payload.diagnosis || "",
        clinicalDiagnosis: payload.clinicalDiagnosis || "",
        treatmentPlan: payload.treatmentPlan || "",
        treatmentRecord: payload.treatmentRecord || "",
        advice: payload.advice || "",
        nextVisit: payload.nextVisit || "",
        template: payload.template || t.template || "",
        aiUsed: Boolean(payload.aiUsed) || Boolean(t.aiUsed),
        aiModel: payload.aiModel || t.aiModel || "",
        aiTemplate: payload.aiTemplate || t.aiTemplate || "",
        status,
        updatedAt: new Date().toISOString(),
      });
      saved = t;
    } else {
      const seq = fresh.length + 1;
      const date = payload.visitDate || toDateStr();
      saved = {
        id: Math.max(0, ...fresh.map((c) => c.id)) + 1,
        caseNo: `MC${date.replace(/-/g, "").slice(2)}${String(seq).padStart(4, "0")}`,
        patientId,
        doctorId,
        appointmentId: payload.appointmentId ? Number(payload.appointmentId) : null,
        visitDate: date,
        chiefComplaint: payload.chiefComplaint || "",
        pastHistory: payload.pastHistory || "",
        allergyHistory: payload.allergyHistory || "",
        oralExam: payload.oralExam || "",
        imagingExam: payload.imagingExam || "",
        diagnosis: payload.diagnosis || "",
        clinicalDiagnosis: payload.clinicalDiagnosis || "",
        treatmentPlan: payload.treatmentPlan || "",
        treatmentRecord: payload.treatmentRecord || "",
        advice: payload.advice || "",
        nextVisit: payload.nextVisit || "",
        template: payload.template || "",
        aiUsed: Boolean(payload.aiUsed),
        aiModel: payload.aiModel || "",
        aiTemplate: payload.aiTemplate || "",
        visitCount: 1,
        status,
        createdAt: new Date().toISOString(),
      };
      fresh.push(saved);
    }
    if (status === "ARCHIVED") {
      saved.archivedAt = new Date().toISOString();
      if (saved.aiUsed) saved.aiReviewedAt = new Date().toISOString();
      saved.visitCount =
        fresh.filter(
          (c) =>
            c.patientId === patientId &&
            c.doctorId === doctorId &&
            c.status === "ARCHIVED" &&
            c.id !== saved.id
        ).length + 1;
      if (saved.appointmentId) {
        const appts = read(KEYS.APPOINTMENTS, []);
        const a = appts.find((x) => x.id === saved.appointmentId);
        if (a && a.status === "CONFIRMED") {
          a.status = "COMPLETED";
          write(KEYS.APPOINTMENTS, appts);
        }
      }
    }
    write(KEYS.CASES, fresh);
  });
  pushLog({
    user,
    module: "病例管理",
    action: id ? (status === "ARCHIVED" ? "ARCHIVE" : "UPDATE") : "CREATE",
    target: `case#${saved.id}`,
    detail: saved.diagnosis || "",
  });
  broadcast({ case: saved.id });
  return ok(clone(saved));
}

async function archiveDoctorCase(id) {
  if (USE_REMOTE) return httpRequest(`/api/doctor/cases/${id}/archive`, { method: "POST", body: {} });
  const user = requireDoctor();
  const data = loadData();
  const c = data.cases.find((x) => x.id === Number(id) && x.doctorId === user.doctor.id);
  if (!c) return fail(40401, "病例不存在");
  if (c.status === "ARCHIVED") return fail(40903, "病例已归档");
  if (!c.chiefComplaint || !c.diagnosis || !c.treatmentPlan) {
    return fail(40001, "主诉、诊断、治疗计划不能为空");
  }
  return saveDoctorCase({ ...clone(c), status: "ARCHIVED" });
}

async function deleteDoctorCase(id) {
  if (USE_REMOTE) return httpRequest(`/api/doctor/cases/${id}`, { method: "DELETE" });
  const user = requireDoctor();
  const data = loadData();
  const c = data.cases.find((x) => x.id === Number(id) && x.doctorId === user.doctor.id);
  if (!c) return fail(40401, "病例不存在");
  if (c.status !== "DRAFT") return fail(40903, "仅草稿可删除");
  transaction(() => {
    const fresh = read(KEYS.CASES, []).filter((x) => x.id !== c.id);
    write(KEYS.CASES, fresh);
  });
  pushLog({ user, module: "病例管理", action: "DELETE", target: `case#${c.id}` });
  return ok(true);
}

async function exportDoctorCasePdf(id) {
  if (USE_REMOTE) {
    await httpDownload(`/api/doctor/cases/${id}/pdf`, `病历_${id}.pdf`);
    return ok({ id: Number(id) });
  }
  return fail(50000, "本地演示模式不支持导出 PDF");
}

/* ---------------- 医护端 · 客户管理 ---------------- */
function buildCustomers(doctorId, data, usersById) {
  const today = toDateStr();
  const map = new Map();
  data.appointments
    .filter((a) => a.doctorId === doctorId)
    .forEach((a) => {
      const e =
        map.get(a.patientId) ||
        { patientId: a.patientId, visits: 0, lastVisit: "", nextVisit: "", total: 0 };
      e.total += 1;
      const at = `${a.date} ${a.slot.slice(0, 5)}`;
      if (a.status === "COMPLETED" && at > (e.lastAt || "")) {
        e.lastAt = at;
        e.lastVisit = a.date;
        e.visits += 1;
      }
      if (["PENDING", "CONFIRMED"].includes(a.status) && (!e.nextVisit || at < e.nextVisit)) {
        e.nextVisit = at;
      }
      map.set(a.patientId, e);
    });
  data.cases
    .filter((c) => c.doctorId === doctorId && c.nextVisit && c.nextVisit.slice(0, 10) >= today)
    .forEach((c) => {
      const e = map.get(c.patientId);
      if (e && (!e.nextVisit || c.nextVisit < e.nextVisit)) e.nextVisit = c.nextVisit;
    });
  return [...map.values()].map((e) => {
    const p = patientBrief(e.patientId, data, usersById);
    return { ...e, name: p.name, phone: p.phone, gender: p.gender, birthday: p.birthday, allergy: p.allergy };
  });
}

async function listDoctorCustomers({ keyword = "", page = 1, size = 10 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/doctor/customers", { query: { keyword, page, size } });
  const user = requireDoctor();
  const data = loadData();
  const { usersById } = buildMaps(data);
  const kw = String(keyword).trim();
  let list = buildCustomers(user.doctor.id, data, usersById);
  if (kw) list = list.filter((c) => c.name.includes(kw) || c.phone.includes(kw));
  list.sort((a, b) => String(b.lastVisit).localeCompare(String(a.lastVisit)));
  return ok(paginate(list, page, size));
}

async function getDoctorCustomer(id) {
  if (USE_REMOTE) return httpRequest(`/api/doctor/customers/${id}`);
  const user = requireDoctor();
  const data = loadData();
  const { usersById, doctorsById } = buildMaps(data);
  const pid = Number(id);
  const relation = data.appointments.some((a) => a.doctorId === user.doctor.id && a.patientId === pid);
  if (!relation) return fail(40301, "该客户不属于当前医生");
  const p = patientBrief(pid, data, usersById);
  const appts = data.appointments
    .filter((a) => a.doctorId === user.doctor.id && a.patientId === pid)
    .map((a) => apptRow(a, data, usersById, doctorsById));
  const cases = data.cases
    .filter((c) => c.doctorId === user.doctor.id && c.patientId === pid)
    .map((c) => caseRow(c, data, usersById, doctorsById));
  return ok({ patient: p, appointments: appts, cases });
}

async function listPatientOptions(keyword = "") {
  if (USE_REMOTE) return httpRequest("/api/doctor/patient-options", { query: { keyword } });
  const user = requireDoctor();
  const data = loadData();
  const { usersById } = buildMaps(data);
  const list = buildCustomers(user.doctor.id, data, usersById);
  const kw = String(keyword).trim();
  return ok(
    list
      .filter((c) => !kw || c.name.includes(kw) || c.phone.includes(kw))
      .map((c) => ({ id: c.patientId, name: c.name, phone: c.phone, allergy: c.allergy, gender: c.gender, birthday: c.birthday }))
  );
}

/* ---------------- 管理员端 · 医护管理 ---------------- */
async function listStaff({ keyword = "", deptId = 0, status = "", page = 1, size = 10 } = {}) {
  requireAdmin();
  const data = loadData();
  const { usersById, deptsById } = buildMaps(data);
  const kw = String(keyword).trim();
  let list = data.doctors.map((d) => {
    const u = usersById.get(d.userId);
    return {
      id: d.id,
      userId: d.userId,
      name: u?.realName || "",
      username: u?.username || "",
      phone: u?.phone || "",
      gender: d.gender ?? 1,
      birthday: d.birthday || "",
      deptId: d.deptId,
      deptName: deptsById.get(d.deptId)?.name || "",
      title: d.title,
      education: d.education,
      years: d.years,
      specialty: d.specialty,
      intro: d.intro,
      nation: d.nation || "",
      politics: d.politics || "",
      idCard: d.idCard || "",
      status: d.status,
    };
  });
  if (kw) list = list.filter((s) => s.name.includes(kw) || s.phone.includes(kw) || s.username.includes(kw));
  if (Number(deptId)) list = list.filter((s) => s.deptId === Number(deptId));
  if (status !== "") list = list.filter((s) => String(s.status) === String(status));
  list.sort((a, b) => a.id - b.id);
  return ok({
    ...paginate(list, page, size),
    depts: data.depts,
    counts: {
      total: data.doctors.length,
      active: data.doctors.filter((d) => d.status === 1).length,
      inactive: data.doctors.filter((d) => d.status !== 1).length,
    },
  });
}

async function getStaff(id) {
  requireAdmin();
  const data = loadData();
  const { usersById, deptsById } = buildMaps(data);
  const d = data.doctors.find((x) => x.id === Number(id));
  if (!d) return fail(40401, "医护不存在");
  const u = usersById.get(d.userId);
  return ok({
    ...clone(d),
    name: u?.realName || "",
    username: u?.username || "",
    phone: u?.phone || "",
    depts: data.depts,
    deptName: deptsById.get(d.deptId)?.name || "",
  });
}

async function createStaff(payload = {}) {
  const admin = requireAdmin();
  const username = String(payload.username || "").trim();
  const name = String(payload.name || "").trim();
  const phone = String(payload.phone || "").trim();
  const password = String(payload.password || "");
  if (!/^[A-Za-z0-9_]{4,20}$/.test(username)) return fail(40001, "登录名需 4–20 位字母、数字或下划线");
  if (name.length < 2 || name.length > 16) return fail(40001, "姓名需为 2–16 个字符");
  if (!/^1\d{10}$/.test(phone)) return fail(40001, "请输入 11 位手机号");
  if (password.length < 8 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return fail(40001, "初始密码需 8–20 位且包含字母与数字");
  }
  const data = loadData();
  if (data.users.some((u) => u.username === username)) return fail(40908, "登录名已存在");
  if (data.users.some((u) => u.phone === phone)) return fail(40906, "手机号已被使用");
  if (!data.depts.some((d) => d.id === Number(payload.deptId))) return fail(40001, "请选择科室");

  const hash = await sha256(password);
  let created = null;
  transaction(() => {
    const users = read(KEYS.USERS, []);
    const doctors = read(KEYS.DOCTORS, []);
    const uid = Math.max(0, ...users.map((u) => u.id)) + 1;
    users.push({
      id: uid,
      username,
      password: hash,
      role: "DOCTOR",
      realName: name,
      phone,
      status: 1,
      createdAt: new Date().toISOString(),
    });
    write(KEYS.USERS, users);
    created = {
      id: Math.max(0, ...doctors.map((d) => d.id)) + 1,
      userId: uid,
      deptId: Number(payload.deptId),
      title: payload.title || "医师",
      education: payload.education || "本科",
      years: Number(payload.years || 0),
      specialty: payload.specialty || [],
      intro: payload.intro || "",
      nation: payload.nation || "汉族",
      politics: payload.politics || "群众",
      idCard: payload.idCard || "",
      status: 1,
      sort: Math.max(0, ...doctors.map((d) => d.sort || 0)) + 1,
      createdAt: new Date().toISOString(),
    };
    doctors.push(created);
    write(KEYS.DOCTORS, doctors);
  });
  pushLog({
    user: admin,
    module: "医护管理",
    action: "CREATE",
    target: `doctor#${created.id}`,
    detail: `新增医护 ${name}`,
  });
  broadcast({ staff: created.id });
  return ok(clone(created));
}

async function updateStaff(id, payload = {}) {
  const admin = requireAdmin();
  const data = loadData();
  const d = data.doctors.find((x) => x.id === Number(id));
  if (!d) return fail(40401, "医护不存在");
  const phone = String(payload.phone || "").trim();
  if (!/^1\d{10}$/.test(phone)) return fail(40001, "请输入 11 位手机号");
  if (data.users.some((u) => u.phone === phone && u.id !== d.userId)) {
    return fail(40906, "手机号已被使用");
  }
  transaction(() => {
    const users = read(KEYS.USERS, []);
    const u = users.find((x) => x.id === d.userId);
    if (u) {
      u.realName = payload.name || u.realName;
      u.phone = phone;
      write(KEYS.USERS, users);
    }
    const doctors = read(KEYS.DOCTORS, []);
    const t = doctors.find((x) => x.id === d.id);
    Object.assign(t, {
      deptId: Number(payload.deptId || t.deptId),
      title: payload.title || t.title,
      education: payload.education || t.education,
      years: Number(payload.years ?? t.years),
      specialty: payload.specialty || t.specialty,
      intro: payload.intro ?? t.intro,
      nation: payload.nation ?? t.nation,
      politics: payload.politics ?? t.politics,
      idCard: payload.idCard ?? t.idCard,
    });
    write(KEYS.DOCTORS, doctors);
  });
  pushLog({ user: admin, module: "医护管理", action: "UPDATE", target: `doctor#${d.id}`, detail: payload.name || "" });
  broadcast({ staff: d.id });
  return ok(true);
}

async function setStaffStatus(id, status) {
  const admin = requireAdmin();
  const data = loadData();
  const d = data.doctors.find((x) => x.id === Number(id));
  if (!d) return fail(40401, "医护不存在");
  const next = Number(status) === 1 ? 1 : 0;
  transaction(() => {
    const doctors = read(KEYS.DOCTORS, []);
    const users = read(KEYS.USERS, []);
    const t = doctors.find((x) => x.id === d.id);
    t.status = next;
    write(KEYS.DOCTORS, doctors);
    const u = users.find((x) => x.id === d.userId);
    if (u) {
      u.status = next;
      write(KEYS.USERS, users);
    }
  });
  pushLog({
    user: admin,
    module: "医护管理",
    action: next ? "ENABLE" : "DISABLE",
    target: `doctor#${d.id}`,
    detail: next ? "恢复在岗" : "停用",
  });
  broadcast({ staff: d.id });
  return ok({ id: d.id, status: next });
}

async function resetStaffPassword(id) {
  const admin = requireAdmin();
  const data = loadData();
  const d = data.doctors.find((x) => x.id === Number(id));
  if (!d) return fail(40401, "医护不存在");
  const plain = "Doctor@123";
  const hash = await sha256(plain);
  transaction(() => {
    const users = read(KEYS.USERS, []);
    const u = users.find((x) => x.id === d.userId);
    if (u) {
      u.password = hash;
      u.failCount = 0;
      u.lockUntil = null;
      write(KEYS.USERS, users);
    }
  });
  pushLog({ user: admin, module: "医护管理", action: "RESET_PWD", target: `doctor#${d.id}` });
  return ok({ password: plain });
}

async function listDoctorOptions() {
  requireAdmin();
  const data = loadData();
  const { usersById, deptsById } = buildMaps(data);
  return ok(
    data.doctors
      .filter((d) => d.status === 1)
      .map((d) => {
        const u = usersById.get(d.userId);
        return {
          id: d.id,
          name: u?.realName || "",
          title: d.title,
          deptName: deptsById.get(d.deptId)?.name || "",
          specialty: d.specialty,
        };
      })
  );
}

/* ---------------- 跨端身份切换 ---------------- */
const switchHits = new Map();
function allowSwitch(user) {
  const now = Date.now();
  const arr = (switchHits.get(user.id) || []).filter((t) => now - t < 60000);
  if (arr.length >= 10) return false;
  arr.push(now);
  switchHits.set(user.id, arr);
  return true;
}

function targetHome(role) {
  if (role === "PATIENT") return "/m/home.html";
  if (role === "DOCTOR") return "/doctor/workbench.html";
  return "/admin/staff.html";
}

async function verifyAccount(username, password, expectedRole) {
  const users = read(KEYS.USERS, []);
  const user = users.find((u) => u.username === String(username || "").trim());
  if (!user) return fail(40102, "用户名或密码错误");
  if (user.status !== 1) return fail(40106, "账号已停用");
  if (user.lockUntil && Date.now() < user.lockUntil) {
    const mins = Math.ceil((user.lockUntil - Date.now()) / 60000);
    return fail(40103, `账号已锁定，请 ${mins} 分钟后重试`);
  }
  const hash = await sha256(String(password || ""));
  if (hash !== user.password) {
    transaction(() => {
      const fresh = read(KEYS.USERS, []);
      const t = fresh.find((u) => u.id === user.id);
      t.failCount = (t.failCount || 0) + 1;
      if (t.failCount >= 5) {
        t.lockUntil = Date.now() + 15 * 60000;
        t.failCount = 0;
      }
      write(KEYS.USERS, fresh);
    });
    return fail(40102, "用户名或密码错误");
  }
  if (expectedRole && user.role !== expectedRole) {
    const label = expectedRole === "ADMIN" ? "管理员端" : "会员端";
    return fail(40302, `该账号不属于${label}`);
  }
  transaction(() => {
    const fresh = read(KEYS.USERS, []);
    const t = fresh.find((u) => u.id === user.id);
    t.failCount = 0;
    t.lockUntil = null;
    t.lastLoginAt = new Date().toISOString();
    write(KEYS.USERS, fresh);
  });
  return ok({ user: { id: user.id, username: user.username, role: user.role, realName: user.realName } });
}

async function switchRole({ toRole, username, password, doctorId } = {}) {
  /* M4-B：MySQL 模式下由后端签发目标角色令牌，否则切完仍带旧角色会 403 */
  if (USE_REMOTE) {
    try {
      const res = await apiSwitchRole({ toRole, username, password, doctorId });
      setToken(res.token, res.refreshToken);
      return ok({ user: res.user, redirect: res.redirect });
    } catch (e) {
      return fail(e.code || 40302, e.message || "切换失败");
    }
  }
  const user = currentUser();
  if (!user) return fail(40101, "登录已过期，请重新登录");
  if (!["DOCTOR", "ADMIN"].includes(user.role)) return fail(40302, "当前端不支持身份切换");
  if (!["PATIENT", "DOCTOR", "ADMIN"].includes(toRole)) return fail(40001, "目标端不正确");
  if (toRole === user.role) return fail(40001, "目标端与当前端相同");
  if (!allowSwitch(user)) return fail(42901, "切换过于频繁，请稍后再试");

  const log = (okFlag, detail) =>
    pushLog({
      user,
      module: "身份切换",
      action: "SWITCH_ROLE",
      target: `${user.role}→${toRole}`,
      detail: `${okFlag ? "成功" : "失败"} · ${detail}`,
    });

  if (user.role === "DOCTOR") {
    if (toRole === "PATIENT") {
      const res = await verifyAccount(username, password, "PATIENT");
      if (res.code !== 0) {
        log(false, res.msg);
        return res;
      }
      log(true, "患者账号密码");
      return ok({ user: res.data.user, redirect: targetHome("PATIENT") });
    }
    if (toRole === "ADMIN") {
      const res = await verifyAccount(username, password, "ADMIN");
      if (res.code !== 0) {
        log(false, res.msg);
        return res;
      }
      log(true, "管理员账号密码");
      return ok({ user: res.data.user, redirect: targetHome("ADMIN") });
    }
    return fail(40302, "医护端不支持切换到该端");
  }

  // 管理员
  if (toRole === "DOCTOR") {
    const data = loadData();
    const d = data.doctors.find((x) => x.id === Number(doctorId) && x.status === 1);
    if (!d) return fail(40302, "所选医生不存在或已停用");
    const targetUser = data.users.find((u) => u.id === d.userId);
    if (!targetUser || targetUser.status !== 1) return fail(40106, "该医生账号已停用");
    log(true, `免密 · 医生#${d.id}`);
    return ok({
      user: { id: targetUser.id, username: targetUser.username, role: "DOCTOR", realName: targetUser.realName },
      redirect: targetHome("DOCTOR"),
    });
  }
  if (toRole === "PATIENT") {
    const res = await verifyAccount(username, password, "PATIENT");
    if (res.code !== 0) {
      log(false, res.msg);
      return res;
    }
    log(true, "患者账号密码");
    return ok({ user: res.data.user, redirect: targetHome("PATIENT") });
  }
  return fail(40302, "管理员端不支持切换到该端");
}






/* ===========================================================
   客户管理（A01 / A02）
   =========================================================== */
function customerStats(pid, data) {
  const appts = data.appointments.filter((a) => a.patientId === pid);
  const done = appts.filter((a) => a.status === "COMPLETED");
  const cases = data.cases.filter((c) => c.patientId === pid);
  const lastVisit = done.map((a) => a.date).sort().pop() || "";
  const next = appts
    .filter((a) => isBookable(a) && a.date >= toDateStr())
    .map((a) => `${a.date} ${a.slot.slice(0, 5)}`)
    .sort()[0] || "";
  const spend = cases.length ? cases.length * 0 : 0;
  return {
    visits: done.length,
    totalAppointments: appts.length,
    caseCount: cases.length,
    lastVisit,
    nextVisit: next,
    spend,
  };
}

function customerRow(p, usersById, data) {
  const u = usersById.get(p.userId);
  return {
    id: p.id,
    userId: p.userId,
    name: u?.realName || "",
    phone: u?.phone || "",
    status: u?.status ?? 1,
    gender: p.gender ?? 0,
    birthday: p.birthday || "",
    allergy: p.allergy || "",
    history: p.history || "",
    createdAt: u?.createdAt || p.createdAt || "",
    lastLoginAt: u?.lastLoginAt || "",
    lastLoginIp: u?.lastLoginIp || "127.0.0.1",
    ...customerStats(p.id, data),
  };
}

async function listCustomers({ keyword = "", status = "", page = 1, size = 10 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/customers", { query: { keyword, status, page, size } });
  requireAdmin();
  const data = loadData();
  const { usersById } = buildMaps(data);
  const kw = String(keyword).trim();
  let list = data.patients.map((p) => customerRow(p, usersById, data));
  if (kw) {
    list = list.filter((c) => {
      if (/^\d{1,6}$/.test(kw)) return String(c.id) === kw;
      if (/^\d{4,11}$/.test(kw)) return c.phone.endsWith(kw) || c.phone.includes(kw);
      return c.name.includes(kw);
    });
  }
  if (status !== "" && status !== undefined) list = list.filter((c) => String(c.status) === String(status));
  list.sort((a, b) => String(b.lastVisit || b.createdAt).localeCompare(String(a.lastVisit || a.createdAt)));
  const paged = paginate(list, page, size);
  return ok({
    ...paged,
    counts: {
      total: data.patients.length,
      active: data.patients.filter((p) => usersById.get(p.userId)?.status === 1).length,
      disabled: data.patients.filter((p) => usersById.get(p.userId)?.status !== 1).length,
    },
  });
}

async function getCustomer(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/customers/${id}`);
  requireAdmin();
  const data = loadData();
  const { usersById, doctorsById } = buildMaps(data);
  const p = data.patients.find((x) => x.id === Number(id));
  if (!p) return fail(40401, "客户不存在");
  const row = customerRow(p, usersById, data);
  const appts = data.appointments
    .filter((a) => a.patientId === p.id)
    .map((a) => apptRow(a, data, usersById, doctorsById))
    .sort((a, b) => `${b.date} ${b.slot}`.localeCompare(`${a.date} ${a.slot}`));
  const cases = data.cases
    .filter((c) => c.patientId === p.id)
    .map((c) => caseRow(c, data, usersById, doctorsById))
    .sort((a, b) => String(b.visitDate).localeCompare(String(a.visitDate)));
  return ok({ ...row, appointments: appts, cases });
}

async function createCustomer(payload = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/customers", { method: "POST", body: payload });
  const admin = requireAdmin();
  const name = String(payload.realName || "").trim();
  const phone = String(payload.phone || "").trim();
  const gender = Number(payload.gender) || 0;
  const birthday = String(payload.birthday || "");
  if (name.length < 2 || name.length > 16) return fail(40001, "姓名需为 2–16 个字符");
  if (!/^1\d{10}$/.test(phone)) return fail(40001, "请输入 11 位手机号");
  if (gender && ![1, 2].includes(gender)) return fail(40001, "性别不正确");
  if (birthday && birthday > toDateStr()) return fail(40001, "生日不能晚于今天");
  const users = read(KEYS.USERS, []);
  if (users.some((u) => u.phone === phone || u.username === phone)) return fail(40906, "手机号已被使用");
  const password = "Patient@123";
  const hash = await sha256(password);
  let pid = null;
  transaction(() => {
    const freshUsers = read(KEYS.USERS, []);
    const freshPatients = read(KEYS.PATIENTS, []);
    const uid = Math.max(0, ...freshUsers.map((u) => u.id)) + 1;
    freshUsers.push({
      id: uid,
      username: phone,
      password: hash,
      role: "PATIENT",
      realName: name,
      phone,
      status: 1,
      createdAt: new Date().toISOString(),
      createdBy: admin.id,
    });
    write(KEYS.USERS, freshUsers);
    pid = Math.max(0, ...freshPatients.map((p) => p.id)) + 1;
    freshPatients.push({
      id: pid,
      userId: uid,
      gender,
      birthday,
      allergy: String(payload.allergy || "").slice(0, 200),
      history: String(payload.history || "").slice(0, 500),
      createdAt: new Date().toISOString(),
    });
    write(KEYS.PATIENTS, freshPatients);
  });
  pushLog({ user: admin, module: "客户管理", action: "CREATE_CUSTOMER", target: `patient#${pid}`, detail: `${name} / ${phone}` });
  broadcast({ customers: pid });
  return ok({ id: pid, initialPassword: password });
}

async function updateCustomer(id, payload = {}) {
  if (USE_REMOTE) return httpRequest(`/api/admin/customers/${id}`, { method: "POST", body: payload });
  const admin = requireAdmin();
  const data = loadData();
  const p = data.patients.find((x) => x.id === Number(id));
  if (!p) return fail(40401, "客户不存在");
  const name = String(payload.realName || "").trim();
  const phone = String(payload.phone || "").trim();
  const gender = Number(payload.gender) || 0;
  const birthday = String(payload.birthday || "");
  if (name.length < 2 || name.length > 16) return fail(40001, "姓名需为 2–16 个字符");
  if (!/^1\d{10}$/.test(phone)) return fail(40001, "请输入 11 位手机号");
  if (birthday && birthday > toDateStr()) return fail(40001, "生日不能晚于今天");
  if (data.users.some((u) => u.id !== p.userId && (u.phone === phone || u.username === phone))) {
    return fail(40906, "手机号已被使用");
  }
  transaction(() => {
    const users = read(KEYS.USERS, []);
    const u = users.find((x) => x.id === p.userId);
    if (u) {
      u.realName = name;
      u.phone = phone;
      /* 会员用手机号登录，同步登录名 */
      if (u.username !== phone && /^1\d{10}$/.test(u.username)) u.username = phone;
      write(KEYS.USERS, users);
    }
    const patients = read(KEYS.PATIENTS, []);
    const t = patients.find((x) => x.id === p.id);
    Object.assign(t, {
      gender,
      birthday,
      allergy: String(payload.allergy || "").slice(0, 200),
      history: String(payload.history || "").slice(0, 500),
    });
    write(KEYS.PATIENTS, patients);
  });
  pushLog({ user: admin, module: "客户管理", action: "UPDATE_CUSTOMER", target: `patient#${p.id}`, detail: name });
  broadcast({ customers: p.id });
  return ok(true);
}

async function setCustomerStatus(id, status, reason = "") {
  if (USE_REMOTE) return httpRequest(`/api/admin/customers/${id}/status`, { method: "POST", body: { status, reason } });
  const admin = requireAdmin();
  const data = loadData();
  const p = data.patients.find((x) => x.id === Number(id));
  if (!p) return fail(40401, "客户不存在");
  const next = Number(status) === 1 ? 1 : 0;
  const r = String(reason || "").trim();
  if (!next && !r) return fail(40001, "禁用需填写原因");
  transaction(() => {
    const users = read(KEYS.USERS, []);
    const u = users.find((x) => x.id === p.userId);
    if (u) {
      u.status = next;
      if (!next) {
        u.failCount = 0;
        u.lockUntil = null;
        u.disabledReason = r.slice(0, 100);
        u.disabledAt = new Date().toISOString();
      }
      write(KEYS.USERS, users);
    }
  });
  pushLog({
    user: admin,
    module: "客户管理",
    action: next ? "ENABLE_CUSTOMER" : "DISABLE_CUSTOMER",
    target: `patient#${p.id}`,
    detail: next ? "启用" : r,
  });
  broadcast({ customers: p.id });
  return ok({ id: p.id, status: next });
}

async function resetCustomerPassword(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/customers/${id}/reset-password`, { method: "POST", body: {} });
  const admin = requireAdmin();
  const data = loadData();
  const p = data.patients.find((x) => x.id === Number(id));
  if (!p) return fail(40401, "客户不存在");
  const plain = `Dental@${Math.floor(1000 + Math.random() * 9000)}`;
  const hash = await sha256(plain);
  transaction(() => {
    const users = read(KEYS.USERS, []);
    const u = users.find((x) => x.id === p.userId);
    if (u) {
      u.password = hash;
      u.failCount = 0;
      u.lockUntil = null;
      write(KEYS.USERS, users);
    }
  });
  pushLog({ user: admin, module: "客户管理", action: "RESET_CUSTOMER_PWD", target: `patient#${p.id}`, detail: "一次性密码" });
  return ok({ password: plain });
}

async function listCustomerLogs(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/customers/${id}/logs`);
  requireAdmin();
  const logs = read(KEYS.OP_LOGS, []);
  const key = `patient#${Number(id)}`;
  const userLogs = read(KEYS.USERS, []).find((u) =>
    read(KEYS.PATIENTS, []).some((p) => p.id === Number(id) && p.userId === u.id)
  );
  const targetKey = `user#${userLogs?.id}`;
  return ok(
    logs
      .filter((l) => l.target === key || l.target === targetKey)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map((l) => clone(l))
  );
}

/* ===========================================================
   排班管理（A05）+ 停诊审批
   =========================================================== */
const SLOT_TIMES = [
  ["09:00", "09:30"],
  ["09:30", "10:00"],
  ["10:00", "10:30"],
  ["14:00", "14:30"],
  ["14:30", "15:00"],
  ["15:00", "15:30"],
];
const WEEKDAY_LABEL = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"];

function weekDayOf(date) {
  const d = new Date(`${date}T00:00:00`);
  return d.getDay();
}
function isBookable(s) {
  return ["PENDING", "CONFIRMED"].includes(s.status);
}

async function getScheduleGrid({ doctorId, startDate = "", days = 14 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/schedule/grid", { query: { doctorId, startDate, days } });
  requireAdmin();
  const data = loadData();
  const { doctorsById } = buildMaps(data);
  const did = Number(doctorId) || data.doctors.find((d) => d.status === 1)?.id;
  if (!did) return fail(40401, "没有可排班的医生");
  const doctor = doctorsById.get(did);
  if (!doctor) return fail(40401, "医生不存在");

  const from = startDate || toDateStr();
  const n = Math.min(31, Math.max(1, Number(days) || 14));
  const dates = [];
  for (let i = 0; i < n; i++) {
    const date = addDays(from, i);
    dates.push({
      date,
      weekday: weekDayOf(date),
      label: WEEKDAY_LABEL[weekDayOf(date)],
      short: date.slice(5),
      today: date === toDateStr(),
    });
  }
  const index = new Map();
  data.schedules
    .filter((s) => s.doctorId === did && dates.some((d) => d.date === s.date))
    .forEach((s) => index.set(`${s.date}|${s.start}`, s));

  const rows = SLOT_TIMES.map(([start, end]) => ({
    start,
    end,
    cells: dates.map((d) => {
      const s = index.get(`${d.date}|${start}`);
      if (!s) return { date: d.date, start, end, exists: false, state: "none", capacity: 0, booked: 0 };
      return {
        date: d.date,
        start,
        end,
        id: s.id,
        exists: true,
        capacity: s.capacity,
        booked: s.booked,
        suspended: !!s.suspended,
        state: s.suspended ? "off" : s.booked >= s.capacity ? "full" : "on",
      };
    }),
  }));

  const stats = {
    total: 0,
    on: 0,
    off: 0,
    booked: 0,
    capacity: 0,
  };
  data.schedules
    .filter((s) => s.doctorId === did && s.date >= from && s.date <= addDays(from, n - 1))
    .forEach((s) => {
      stats.total += 1;
      stats.capacity += s.capacity;
      stats.booked += s.booked;
      if (s.suspended) stats.off += 1;
      else stats.on += 1;
    });

  return ok({ doctor, from, days: n, dates, rows, stats });
}

async function generateSchedules({ doctorId, startDate = "", days = 14, weekdays = [1, 2, 3, 4, 5], times = [], capacity = 1 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/schedule/generate", { method: "POST", body: { doctorId, startDate, days, weekdays, times, capacity } });
  const admin = requireAdmin();
  const data = loadData();
  const did = Number(doctorId);
  const doctor = data.doctors.find((d) => d.id === did);
  if (!doctor) return fail(40401, "医生不存在");
  if (doctor.status !== 1) return fail(40903, "该医生已停用，无法排班");
  const from = startDate || toDateStr();
  const n = Math.min(31, Math.max(1, Number(days) || 14));
  const cap = Math.min(3, Math.max(1, Number(capacity) || 1));
  const wd = (Array.isArray(weekdays) ? weekdays : []).map(Number);
  if (!wd.length) return fail(40001, "请至少选择一个出诊日");
  const pickTimes = (Array.isArray(times) && times.length ? times : SLOT_TIMES.map(([a]) => a)).filter((t) =>
    SLOT_TIMES.some(([a]) => a === t)
  );
  if (!pickTimes.length) return fail(40001, "请至少选择一个时段");

  let created = 0;
  let skipped = 0;
  transaction(() => {
    const list = read(KEYS.SCHEDULES, []);
    const key = (date, start) => `${date}|${start}`;
    const existing = new Set(list.filter((s) => s.doctorId === did).map((s) => key(s.date, s.start)));
    let nextId = Math.max(0, ...list.map((s) => s.id)) + 1;
    for (let i = 0; i < n; i++) {
      const date = addDays(from, i);
      if (!wd.includes(weekDayOf(date))) continue;
      pickTimes.forEach((start) => {
        const k = key(date, start);
        if (existing.has(k)) {
          skipped += 1;
          return;
        }
        const end = SLOT_TIMES.find(([a]) => a === start)?.[1] || "10:00";
        list.push({
          id: nextId++,
          doctorId: did,
          date,
          start,
          end,
          slot: `${start}-${end}`,
          capacity: cap,
          booked: 0,
          suspended: false,
        });
        existing.add(k);
        created += 1;
      });
    }
    write(KEYS.SCHEDULES, list);
  });
  pushLog({
    user: admin,
    module: "排班管理",
    action: "GENERATE_SCHEDULE",
    target: `doctor#${did}`,
    detail: `${from} 起 ${n} 天，新建 ${created}、跳过 ${skipped}`,
  });
  broadcast({ schedules: did });
  return ok({ created, skipped, from, days: n, capacity: cap });
}

async function toggleScheduleCell({ doctorId, date, start, suspended } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/schedule/toggle", { method: "POST", body: { doctorId, date, start, suspended } });
  const admin = requireAdmin();
  const data = loadData();
  const did = Number(doctorId);
  const s = data.schedules.find((x) => x.doctorId === did && x.date === date && x.start === start);
  const next = !!suspended;
  if (!s) return fail(40401, "该时段尚未生成号源，请先生成");
  const active = data.appointments.filter(
    (a) => a.scheduleId === s.id && isBookable(a)
  );
  if (next && active.length) {
    return fail(40903, `该时段有 ${active.length} 条预约待处理，请先改期或取消`);
  }
  transaction(() => {
    const list = read(KEYS.SCHEDULES, []);
    const t = list.find((x) => x.id === s.id);
    t.suspended = next;
    write(KEYS.SCHEDULES, list);
  });
  pushLog({
    user: admin,
    module: "排班管理",
    action: next ? "SUSPEND_SLOT" : "OPEN_SLOT",
    target: `schedule#${s.id}`,
    detail: `${date} ${start}`,
  });
  broadcast({ schedules: did });
  return ok({ id: s.id, suspended: next });
}

async function updateScheduleCapacity({ doctorId, date, start, capacity } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/schedule/capacity", { method: "POST", body: { doctorId, date, start, capacity } });
  const admin = requireAdmin();
  const data = loadData();
  const cap = Number(capacity);
  if (!Number.isInteger(cap) || cap < 1 || cap > 3) return fail(40001, "单时段容量需为 1–3");
  const s = data.schedules.find((x) => x.doctorId === Number(doctorId) && x.date === date && x.start === start);
  if (!s) return fail(40401, "该时段尚未生成号源");
  if (cap < s.booked) return fail(40903, `已预约 ${s.booked} 人，容量不能小于已约人数`);
  transaction(() => {
    const list = read(KEYS.SCHEDULES, []);
    const t = list.find((x) => x.id === s.id);
    t.capacity = cap;
    write(KEYS.SCHEDULES, list);
  });
  pushLog({ user: admin, module: "排班管理", action: "SET_CAPACITY", target: `schedule#${s.id}`, detail: `${date} ${start} → ${cap}` });
  return ok({ id: s.id, capacity: cap });
}

async function batchSuspendSchedules({ doctorId, from, to, reason = "", force = false } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/schedule/batch-suspend", { method: "POST", body: { doctorId, from, to, reason, force } });
  const admin = requireAdmin();
  const data = loadData();
  const did = Number(doctorId);
  if (!data.doctors.some((d) => d.id === did)) return fail(40401, "医生不存在");
  const r = String(reason || "").trim();
  if (!r) return fail(40001, "请填写停诊原因");
  if (!from || !to || from > to) return fail(40001, "请选择正确的日期范围");
  const targets = data.schedules.filter(
    (s) => s.doctorId === did && s.date >= from && s.date <= to && !s.suspended
  );
  if (!targets.length) return fail(40903, "该日期范围内没有可停诊的号源");
  const ids = new Set(targets.map((s) => s.id));
  const affected = data.appointments.filter((a) => ids.has(a.scheduleId) && isBookable(a));
  if (affected.length && !force) {
    return fail(40903, `有 ${affected.length} 条预约待处理，请先改期或取消后再停诊`);
  }
  transaction(() => {
    const list = read(KEYS.SCHEDULES, []);
    list.forEach((s) => {
      if (ids.has(s.id)) s.suspended = true;
    });
    write(KEYS.SCHEDULES, list);
    if (affected.length) {
      const appts = read(KEYS.APPOINTMENTS, []);
      appts.forEach((a) => {
        if (ids.has(a.scheduleId) && isBookable(a)) {
          a.status = "CANCELLED";
          a.cancelReason = `医生停诊：${r}`;
          a.cancelledBy = "ADMIN";
          a.cancelledAt = new Date().toISOString();
        }
      });
      write(KEYS.APPOINTMENTS, appts);
    }
  });
  pushLog({
    user: admin,
    module: "排班管理",
    action: "BATCH_SUSPEND",
    target: `doctor#${did}`,
    detail: `${from}~${to}，停诊 ${targets.length} 个时段，取消 ${affected.length} 条预约`,
  });
  broadcast({ schedules: did });
  return ok({ suspended: targets.length, cancelled: affected.length });
}

async function listLeaveRequests({ status = "" } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/leave-requests", { query: { status } });
  requireAdmin();
  const data = loadData();
  const { usersById, doctorsById } = buildMaps(data);
  return ok(
    read(KEYS.LEAVE_REQUESTS, [])
      .filter((r) => !status || r.status === status)
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .map((r) => {
        const d = doctorsById.get(r.doctorId);
        return {
          ...clone(r),
          doctorName: d?.name || "",
          deptName: d?.deptName || "",
          slotText: (r.slots || []).join("、"),
        };
      })
  );
}

async function reviewLeaveRequest(id, { approve = false, remark = "" } = {}) {
  if (USE_REMOTE) return httpRequest(`/api/admin/leave-requests/${id}/review`, { method: "POST", body: { approve, remark } });
  const admin = requireAdmin();
  const data = loadData();
  const req = read(KEYS.LEAVE_REQUESTS, []).find((r) => r.id === Number(id));
  if (!req) return fail(40401, "申请不存在");
  if (req.status !== "PENDING") return fail(40903, "该申请已处理");
  let cancelled = 0;
  transaction(() => {
    const list = read(KEYS.LEAVE_REQUESTS, []);
    const t = list.find((r) => r.id === req.id);
    t.status = approve ? "APPROVED" : "REJECTED";
    t.reviewedBy = admin.id;
    t.reviewedAt = new Date().toISOString();
    t.remark = String(remark || "").slice(0, 100);
    write(KEYS.LEAVE_REQUESTS, list);
    if (approve) {
      const schedules = read(KEYS.SCHEDULES, []);
      const appointments = read(KEYS.APPOINTMENTS, []);
      schedules.forEach((s) => {
        if (s.doctorId === req.doctorId && s.date === req.date && (req.slots || []).includes(s.start)) {
          s.suspended = true;
          appointments.forEach((a) => {
            if (a.scheduleId === s.id && isBookable(a)) {
              a.status = "CANCELLED";
              a.cancelReason = "医生停诊（审批通过）";
              a.cancelledBy = "ADMIN";
              a.cancelledAt = new Date().toISOString();
              cancelled += 1;
            }
          });
        }
      });
      write(KEYS.SCHEDULES, schedules);
      write(KEYS.APPOINTMENTS, appointments);
    }
  });
  pushLog({
    user: admin,
    module: "排班管理",
    action: approve ? "APPROVE_LEAVE" : "REJECT_LEAVE",
    target: `leave#${req.id}`,
    detail: req.reason,
  });
  broadcast({ schedules: req.doctorId });
  return ok({ id: req.id, status: approve ? "APPROVED" : "REJECTED", cancelled });
}

async function submitLeaveRequest({ date, slots = [], reason } = {}) {
  if (USE_REMOTE) return httpRequest("/api/doctor/leave-requests", { method: "POST", body: { date, slots, reason } });
  const user = requireDoctor();
  const r = String(reason || "").trim();
  if (!date) return fail(40001, "请选择停诊日期");
  if (!slots.length) return fail(40001, "请选择停诊时段");
  if (!r) return fail(40001, "请填写停诊原因");
  if (date < toDateStr()) return fail(40001, "不能申请过去的日期");
  const list = read(KEYS.LEAVE_REQUESTS, []);
  if (list.some((x) => x.doctorId === user.doctor.id && x.date === date && x.status === "PENDING")) {
    return fail(40903, "该日期已有一条待审批申请");
  }
  let created = null;
  transaction(() => {
    const fresh = read(KEYS.LEAVE_REQUESTS, []);
    created = {
      id: Math.max(0, ...fresh.map((x) => x.id)) + 1,
      doctorId: user.doctor.id,
      date,
      slots,
      reason: r.slice(0, 100),
      status: "PENDING",
      createdAt: new Date().toISOString(),
      reviewedBy: null,
      reviewedAt: null,
      remark: "",
    };
    fresh.push(created);
    write(KEYS.LEAVE_REQUESTS, fresh);
  });
  pushLog({ user, module: "排班管理", action: "SUBMIT_LEAVE", target: `leave#${created.id}`, detail: `${date} ${slots.join("/")}` });
  return ok(created);
}

/* ===========================================================
   诊所设置（地址 / 电话）
   =========================================================== */
function defaultClinicProfile() {
  return {
    name: CLINIC.name,
    address: CLINIC.address,
    phone: CLINIC.phone,
    hours: "周一至周日 09:00–18:00",
    cbctUrl: CBCT_URL,
    updatedAt: "",
  };
}

async function getClinicInfo() {
  const p = read(KEYS.CLINIC_PROFILE, null) || defaultClinicProfile();
  return ok({ ...p, cbctUrl: p.cbctUrl || CBCT_URL });
}

async function updateClinicProfile(payload = {}) {
  const admin = requireAdmin();
  const address = String(payload.address || "").trim();
  const phone = String(payload.phone || "").trim();
  const hours = String(payload.hours || "").trim();
  const cbctUrl = String(payload.cbctUrl ?? "").trim() || CBCT_URL;
  if (address.length < 5 || address.length > 100) return fail(40001, "地址需为 5–100 个字符");
  if (!/^[0-9\-\s]{6,20}$/.test(phone)) return fail(40001, "请输入有效的联系电话");
  if (hours.length > 40) return fail(40001, "营业时间不能超过 40 个字符");
  if (cbctUrl.length > 200) return fail(40001, "CBCT 链接不能超过 200 个字符");
  let parsed;
  try {
    parsed = new URL(cbctUrl);
  } catch {
    return fail(40001, "CBCT 链接格式不正确，需以 http:// 或 https:// 开头");
  }
  if (!/^https?:$/.test(parsed.protocol) || !parsed.hostname) {
    return fail(40001, "CBCT 链接格式不正确，需以 http:// 或 https:// 开头");
  }
  const next = {
    ...defaultClinicProfile(),
    ...(read(KEYS.CLINIC_PROFILE, null) || {}),
    address,
    phone,
    hours,
    cbctUrl,
    updatedAt: new Date().toISOString(),
  };
  transaction(() => write(KEYS.CLINIC_PROFILE, next));
  pushLog({
    user: admin,
    module: "诊所设置",
    action: "UPDATE_CLINIC",
    target: "clinic#1",
    detail: `${address} / ${phone} / CBCT:${cbctUrl}`.slice(0, 240),
  });
  broadcast({ clinic: 1 });
  return ok(next);
}


/* ===========================================================
   公告管理（A11 / A12）
   =========================================================== */
function noticeAdminView(n) {
  const targets = String(n.target || "ALL").split(",");
  return { ...clone(n), targetList: targets };
}

async function listAdminNotices({ keyword = "", status = "", target = "", page = 1, size = 10 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/notices", { query: { keyword, status, target, page, size } });
  requireAdmin();
  const data = loadData();
  const kw = String(keyword).trim();
  let list = data.notices.slice();
  if (status) list = list.filter((n) => n.status === status);
  if (target) list = list.filter((n) => String(n.target || "ALL").split(",").includes(target));
  if (kw) list = list.filter((n) => n.title.includes(kw) || String(n.summary || "").includes(kw));
  list.sort((a, b) => {
    if (a.top !== b.top) return b.top - a.top;
    return String(b.publishAt || b.createdAt || "").localeCompare(String(a.publishAt || a.createdAt || ""));
  });
  const paged = paginate(list.map(noticeAdminView), page, size);
  return ok({
    ...paged,
    counts: {
      total: data.notices.length,
      published: data.notices.filter((n) => n.status === "PUBLISHED").length,
      draft: data.notices.filter((n) => n.status === "DRAFT").length,
      offline: data.notices.filter((n) => n.status === "OFFLINE").length,
    },
  });
}

async function getAdminNotice(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/notices/${id}`);
  requireAdmin();
  const n = read(KEYS.NOTICES, []).find((x) => x.id === Number(id));
  if (!n) return fail(40401, "公告不存在");
  return ok(noticeAdminView(n));
}

function autoSummary(content, summary) {
  const s = String(summary || "").trim();
  if (s) return s.slice(0, 120);
  const plain = String(content || "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim();
  return plain.slice(0, 120);
}

async function saveAdminNotice(payload = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/notices", { method: "POST", body: payload });
  const admin = requireAdmin();
  const id = payload.id ? Number(payload.id) : null;
  const title = String(payload.title || "").trim();
  const content = String(payload.content || "").trim();
  const targetArr = Array.isArray(payload.targets) && payload.targets.length ? payload.targets : ["ALL"];
  if (title.length < 2 || title.length > 60) return fail(40001, "标题需为 2–60 个字符");
  if (content.length < 5) return fail(40001, "正文至少 5 个字符");
  if (content.length > 20000) return fail(40001, "正文过长");
  const targets = [...new Set(targetArr.filter((t) => ["ALL", "PATIENT", "DOCTOR"].includes(t)))];
  const target = targets.includes("ALL") ? "ALL" : targets.join(",");
  const summary = autoSummary(content, payload.summary);
  if (summary.length > 120) return fail(40001, "摘要不能超过 120 个字符");

  let saved = null;
  transaction(() => {
    const list = read(KEYS.NOTICES, []);
    if (id) {
      const t = list.find((n) => n.id === id);
      if (!t) throw Object.assign(new Error("公告不存在"), { code: 40401 });
      Object.assign(t, { title, summary, content, target, updatedAt: new Date().toISOString() });
      saved = t;
    } else {
      saved = {
        id: Math.max(0, ...list.map((n) => n.id)) + 1,
        title,
        summary,
        content,
        target,
        status: "DRAFT",
        top: 0,
        publishAt: "",
        views: 0,
        createdAt: new Date().toISOString(),
      };
      list.push(saved);
    }
    write(KEYS.NOTICES, list);
  });
  pushLog({ user: admin, module: "公告管理", action: id ? "UPDATE_NOTICE" : "CREATE_NOTICE", target: `notice#${saved.id}`, detail: title });
  return ok(noticeAdminView(saved));
}

async function publishNotice(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/notices/${id}/publish`, { method: "POST", body: {} });
  const admin = requireAdmin();
  const data = loadData();
  const n = data.notices.find((x) => x.id === Number(id));
  if (!n) return fail(40401, "公告不存在");
  if (n.status === "PUBLISHED") return fail(40903, "公告已发布");
  const now = new Date();
  const publishAt = `${toDateStr()} ${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  transaction(() => {
    const list = read(KEYS.NOTICES, []);
    const t = list.find((x) => x.id === n.id);
    t.status = "PUBLISHED";
    t.publishAt = publishAt;
    write(KEYS.NOTICES, list);
  });
  pushLog({ user: admin, module: "公告管理", action: "PUBLISH_NOTICE", target: `notice#${n.id}`, detail: n.title });
  broadcast({ notices: n.id });
  return ok({ id: n.id, status: "PUBLISHED", publishAt });
}

async function offlineNotice(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/notices/${id}/offline`, { method: "POST", body: {} });
  const admin = requireAdmin();
  const data = loadData();
  const n = data.notices.find((x) => x.id === Number(id));
  if (!n) return fail(40401, "公告不存在");
  if (n.status !== "PUBLISHED") return fail(40903, "仅已发布公告可下架");
  transaction(() => {
    const list = read(KEYS.NOTICES, []);
    const t = list.find((x) => x.id === n.id);
    t.status = "OFFLINE";
    write(KEYS.NOTICES, list);
  });
  pushLog({ user: admin, module: "公告管理", action: "OFFLINE_NOTICE", target: `notice#${n.id}`, detail: n.title });
  broadcast({ notices: n.id });
  return ok({ id: n.id, status: "OFFLINE" });
}

async function deleteNotice(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/notices/${id}`, { method: "DELETE" });
  const admin = requireAdmin();
  const data = loadData();
  const n = data.notices.find((x) => x.id === Number(id));
  if (!n) return fail(40401, "公告不存在");
  if (n.status === "PUBLISHED") return fail(40903, "已发布公告需先下架才能删除");
  transaction(() => {
    write(KEYS.NOTICES, read(KEYS.NOTICES, []).filter((x) => x.id !== n.id));
  });
  pushLog({ user: admin, module: "公告管理", action: "DELETE_NOTICE", target: `notice#${n.id}`, detail: n.title });
  broadcast({ notices: n.id });
  return ok(true);
}

async function setNoticeTop(id, top) {
  if (USE_REMOTE) return httpRequest(`/api/admin/notices/${id}/top`, { method: "POST", body: { top } });
  const admin = requireAdmin();
  const data = loadData();
  const n = data.notices.find((x) => x.id === Number(id));
  if (!n) return fail(40401, "公告不存在");
  const next = Number(top) ? 1 : 0;
  transaction(() => {
    const list = read(KEYS.NOTICES, []);
    if (next) {
      /* 同一目标角色下最多 1 条置顶 */
      list.forEach((x) => {
        if (x.id !== n.id && x.target === n.target) x.top = 0;
      });
    }
    const t = list.find((x) => x.id === n.id);
    t.top = next;
    write(KEYS.NOTICES, list);
  });
  pushLog({ user: admin, module: "公告管理", action: next ? "TOP_NOTICE" : "UNTOP_NOTICE", target: `notice#${n.id}`, detail: n.title });
  broadcast({ notices: n.id });
  return ok({ id: n.id, top: next });
}

/* ===========================================================
   管理员管理（V2.5）
   =========================================================== */
function adminView(u, selfId) {
  return {
    id: u.id,
    username: u.username,
    realName: u.realName,
    phone: u.phone,
    status: u.status,
    isOwner: u.isOwner ? 1 : 0,
    isSelf: u.id === selfId,
    remark: u.remark || "",
    createdBy: u.createdBy || null,
    lastLoginAt: u.lastLoginAt || "",
    createdAt: u.createdAt || "",
  };
}
function adminRows() {
  return read(KEYS.USERS, []).filter((u) => u.role === "ADMIN");
}
function validateAdminPhone(phone) {
  return /^[0-9-]{6,20}$/.test(phone);
}

async function listAdmins({ keyword = "", status = "", page = 1, size = 10 } = {}) {
  const me = requireAdmin();
  const kw = String(keyword).trim();
  let list = adminRows();
  if (kw) list = list.filter((u) => u.username.includes(kw) || u.realName.includes(kw) || u.phone.includes(kw));
  if (status !== "" && status !== undefined) list = list.filter((u) => String(u.status) === String(status));
  list.sort((a, b) => (b.isOwner ? 1 : 0) - (a.isOwner ? 1 : 0) || a.id - b.id);
  const all = adminRows();
  return ok({
    ...paginate(list.map((u) => adminView(u, me.id)), page, size),
    counts: {
      total: all.length,
      active: all.filter((u) => u.status === 1).length,
      disabled: all.filter((u) => u.status !== 1).length,
    },
  });
}

async function getAdmin(id) {
  const me = requireAdmin();
  const u = adminRows().find((x) => x.id === Number(id));
  if (!u) return fail(40401, "管理员不存在");
  return ok(adminView(u, me.id));
}

async function createAdmin(payload = {}) {
  const me = requireAdmin();
  const username = String(payload.username || "").trim();
  const realName = String(payload.realName || "").trim();
  const phone = String(payload.phone || "").trim();
  const password = String(payload.password || "");
  const remark = String(payload.remark || "").trim();
  if (!/^[A-Za-z][A-Za-z0-9_]{3,19}$/.test(username)) {
    return fail(40001, "登录名需 4–20 位，以字母开头，可含数字与下划线");
  }
  if (realName.length < 2 || realName.length > 16) return fail(40001, "姓名需为 2–16 个字符");
  if (!validateAdminPhone(phone)) return fail(40001, "请输入有效的手机号/座机号");
  if (password.length < 8 || password.length > 20 || !/[A-Za-z]/.test(password) || !/\d/.test(password)) {
    return fail(40001, "初始密码需 8–20 位且包含字母与数字");
  }
  const users = read(KEYS.USERS, []);
  if (users.some((u) => u.username === username)) return fail(40908, "登录名已存在");
  if (users.some((u) => u.phone === phone)) return fail(40906, "手机号已被使用");

  const hash = await sha256(password);
  let created = null;
  transaction(() => {
    const fresh = read(KEYS.USERS, []);
    created = {
      id: Math.max(0, ...fresh.map((u) => u.id)) + 1,
      username,
      password: hash,
      role: "ADMIN",
      realName,
      phone,
      status: 1,
      isOwner: 0,
      remark: remark.slice(0, 50),
      createdBy: me.id,
      lastLoginAt: null,
      createdAt: new Date().toISOString(),
    };
    fresh.push(created);
    write(KEYS.USERS, fresh);
  });
  pushLog({ user: me, module: "管理员管理", action: "CREATE_ADMIN", target: `user#${created.id}`, detail: `${realName} / ${username}` });
  broadcast({ admins: created.id });
  return ok(adminView(created, me.id));
}

async function updateAdmin(id, payload = {}) {
  const me = requireAdmin();
  const target = adminRows().find((u) => u.id === Number(id));
  if (!target) return fail(40401, "管理员不存在");
  const realName = String(payload.realName || "").trim();
  const phone = String(payload.phone || "").trim();
  const remark = String(payload.remark || "").trim();
  if (realName.length < 2 || realName.length > 16) return fail(40001, "姓名需为 2–16 个字符");
  if (!validateAdminPhone(phone)) return fail(40001, "请输入有效的手机号/座机号");
  const users = read(KEYS.USERS, []);
  if (users.some((u) => u.phone === phone && u.id !== target.id)) return fail(40906, "手机号已被使用");
  transaction(() => {
    const fresh = read(KEYS.USERS, []);
    const t = fresh.find((u) => u.id === target.id);
    t.realName = realName;
    t.phone = phone;
    t.remark = remark.slice(0, 50);
    write(KEYS.USERS, fresh);
  });
  pushLog({ user: me, module: "管理员管理", action: "UPDATE_ADMIN", target: `user#${target.id}`, detail: realName });
  broadcast({ admins: target.id });
  return ok(adminView({ ...target, realName, phone, remark }, me.id));
}

async function setAdminStatus(id, status) {
  const me = requireAdmin();
  const target = adminRows().find((u) => u.id === Number(id));
  if (!target) return fail(40401, "管理员不存在");
  const next = Number(status) === 1 ? 1 : 0;
  if (next === 0) {
    if (target.id === me.id) return fail(40301, "不能停用当前登录的管理员账号");
    if (target.isOwner) return fail(40301, "超级管理员不可停用");
    const active = adminRows().filter((u) => u.status === 1 && u.id !== target.id);
    if (!active.length) return fail(40903, "至少需要保留一个启用的管理员");
  }
  transaction(() => {
    const fresh = read(KEYS.USERS, []);
    const t = fresh.find((u) => u.id === target.id);
    t.status = next;
    write(KEYS.USERS, fresh);
  });
  pushLog({
    user: me,
    module: "管理员管理",
    action: next ? "ENABLE_ADMIN" : "DISABLE_ADMIN",
    target: `user#${target.id}`,
    detail: target.realName,
  });
  broadcast({ admins: target.id });
  return ok({ id: target.id, status: next });
}

async function resetAdminPassword(id) {
  const me = requireAdmin();
  const target = adminRows().find((u) => u.id === Number(id));
  if (!target) return fail(40401, "管理员不存在");
  if (target.id === me.id) return fail(40301, "请在右上角「修改密码」重置自己的密码");
  const plain = `Admin@${Math.floor(1000 + Math.random() * 9000)}`;
  const hash = await sha256(plain);
  transaction(() => {
    const fresh = read(KEYS.USERS, []);
    const t = fresh.find((u) => u.id === target.id);
    t.password = hash;
    t.failCount = 0;
    t.lockUntil = null;
    write(KEYS.USERS, fresh);
  });
  pushLog({ user: me, module: "管理员管理", action: "RESET_ADMIN_PWD", target: `user#${target.id}`, detail: target.realName });
  return ok({ password: plain });
}

async function deleteAdmin(id) {
  const me = requireAdmin();
  const target = adminRows().find((u) => u.id === Number(id));
  if (!target) return fail(40401, "管理员不存在");
  if (target.id === me.id) return fail(40301, "不能删除当前登录的账号");
  if (target.isOwner) return fail(40301, "超级管理员不可删除");
  const active = adminRows().filter((u) => u.status === 1 && u.id !== target.id);
  if (!active.length) return fail(40903, "至少需要保留一个启用的管理员");
  transaction(() => {
    write(KEYS.USERS, read(KEYS.USERS, []).filter((u) => u.id !== target.id));
  });
  pushLog({ user: me, module: "管理员管理", action: "DELETE_ADMIN", target: `user#${target.id}`, detail: target.realName });
  broadcast({ admins: target.id });
  return ok(true);
}

/* ===========================================================
   经营账房 / 经营罗盘（V2.3）
   =========================================================== */
const PAYMENT_LABEL = {
  WECHAT: "微信",
  ALIPAY: "支付宝",
  CASH: "现金",
  CARD: "银行卡",
  TRANSFER: "对公转账",
};
const PAYMENT_KEYS = Object.keys(PAYMENT_LABEL);
function autoAllowDecimal(unit = "", category = "") {
  if (["颗", "个", "副", "只", "根", "张"].includes(unit)) return 0;
  if (unit === "套" && ["种植", "正畸"].includes(category)) return 0;
  return 1;
}

const CONSUMABLE_CAT_ORDER = ["一次性用品", "麻醉", "洁牙", "充填修复", "根管", "修复", "种植", "正畸", "儿童预防", "牙周", "美白", "消毒", "其他"];

function todayStr() {
  return toDateStr();
}
function monthOf(date) {
  return String(date || "").slice(0, 7);
}
function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}
function monthAdd(month, delta) {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
function monthRange(month) {
  const [y, m] = month.split("-").map(Number);
  const days = new Date(y, m, 0).getDate();
  return { start: `${month}-01`, end: `${month}-${String(days).padStart(2, "0")}`, days };
}
function loadFinance() {
  return {
    categories: read(KEYS.FINANCE_CATEGORIES, []),
    items: read(KEYS.FINANCE_ITEMS, []),
    bills: read(KEYS.FINANCE_BILLS, []),
    recurring: read(KEYS.FINANCE_RECURRING, []),
    consumables: read(KEYS.FINANCE_CONSUMABLES, []),
    boms: read(KEYS.FINANCE_BOMS, []),
    users: read(KEYS.USERS, []),
    patients: read(KEYS.PATIENTS, []),
    doctors: read(KEYS.DOCTORS, []),
    depts: read(KEYS.DEPARTMENTS, []),
    appointments: read(KEYS.APPOINTMENTS, []),
  };
}
function financeMaps(f) {
  return {
    catById: new Map(f.categories.map((c) => [c.id, c])),
    userById: new Map(f.users.map((u) => [u.id, u])),
    patientById: new Map(f.patients.map((x) => [x.id, x])),
    doctorById: new Map(f.doctors.map((d) => [d.id, d])),
  };
}
function billView(b, maps) {
  const cat = maps.catById.get(b.categoryId);
  const patient = b.patientId ? maps.patientById.get(b.patientId) : null;
  const patientUser = patient ? maps.userById.get(patient.userId) : null;
  const doctor = b.doctorId ? maps.doctorById.get(b.doctorId) : null;
  const doctorUser = doctor ? maps.userById.get(doctor.userId) : null;
  return {
    ...clone(b),
    categoryName: cat?.name || "未分类",
    categoryColor: cat?.color || "#9AA8B8",
    categoryFixed: cat?.isFixed || 0,
    patientName: patientUser?.realName || "",
    doctorName: doctorUser?.realName || "",
    paymentLabel: PAYMENT_LABEL[b.paymentMethod] || b.paymentMethod || "",
    itemName: b.itemName || "",
    consumableSummary: (b.consumableLines || [])
      .map((l) => `${l.name}×${l.qty}`)
      .join("、"),
  };
}
function sumBills(list) {
  let income = 0;
  let expense = 0;
  list.forEach((b) => {
    if (b.status !== "NORMAL") return;
    if (b.type === "INCOME") income += Number(b.amount);
    else expense += Number(b.amount);
  });
  return { income: round2(income), expense: round2(expense), net: round2(income - expense) };
}


async function listFinancePatients({ keyword = "" } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/patients", { query: { keyword } });
  requireAdmin();
  const f = loadFinance();
  const maps = financeMaps(f);
  const kw = String(keyword).trim();
  return ok(
    f.patients
      .map((x) => {
        const u = maps.userById.get(x.userId);
        return { id: x.id, name: u?.realName || "", phone: u?.phone || "" };
      })
      .filter((x) => !kw || x.name.includes(kw) || x.phone.includes(kw))
      .sort((a, b) => a.id - b.id)
  );
}

/* ---------------- 分类与项目 ---------------- */
async function listFinanceCategories({ type = "" } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/categories", { query: { type } });
  requireAdmin();
  const f = loadFinance();
  let list = f.categories.slice();
  if (type) list = list.filter((c) => c.type === type);
  list.sort(categoryOrder);
  return ok(clone(list));
}

function categoryOrder(a, b) {
  const ao = a.name.startsWith("其他") ? 1 : 0;
  const bo = b.name.startsWith("其他") ? 1 : 0;
  if (ao !== bo) return ao - bo;
  const d = a.name.length - b.name.length;
  if (d) return d;
  return (a.sort || 0) - (b.sort || 0) || a.id - b.id;
}

async function saveFinanceCategory(payload = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/categories", { method: "POST", body: payload });
  const admin = requireAdmin();
  const id = payload.id ? Number(payload.id) : null;
  const name = String(payload.name || "").trim();
  const type = payload.type === "EXPENSE" ? "EXPENSE" : "INCOME";
  if (name.length < 1 || name.length > 16) return fail(40001, "分类名需为 1–16 个字符");
  let saved = null;
  const f = loadFinance();
  if (f.categories.some((c) => c.type === type && c.name === name && c.id !== id)) {
    return fail(40901, "同名分类已存在");
  }
  transaction(() => {
    const list = read(KEYS.FINANCE_CATEGORIES, []);
    if (id) {
      const t = list.find((c) => c.id === id);
      if (!t) throw Object.assign(new Error("分类不存在"), { code: 40401 });
      t.name = name;
      t.color = payload.color || t.color;
      t.isFixed = type === "EXPENSE" ? (payload.isFixed ? 1 : 0) : 0;
      t.status = payload.status === 0 ? 0 : 1;
      saved = t;
    } else {
      saved = {
        id: Math.max(0, ...list.map((c) => c.id)) + 1,
        type,
        name,
        color: payload.color || "#9AA8B8",
        isFixed: type === "EXPENSE" && payload.isFixed ? 1 : 0,
        sort: Math.max(0, ...list.map((c) => c.sort || 0)) + 1,
        status: 1,
        builtin: 0,
      };
      list.push(saved);
    }
    write(KEYS.FINANCE_CATEGORIES, list);
  });
  pushLog({ user: admin, module: "经营账房", action: id ? "UPDATE_CATEGORY" : "CREATE_CATEGORY", target: `category#${saved.id}`, detail: name });
  return ok(clone(saved));
}

async function listFinanceItems({ keyword = "" } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/items", { query: { keyword } });
  requireAdmin();
  const f = loadFinance();
  const maps = financeMaps(f);
  const kw = String(keyword).trim();
  return ok(
    f.items
      .filter((i) => !kw || i.name.includes(kw))
      .sort((a, b) => a.categoryId - b.categoryId || a.id - b.id)
      .map((i) => ({ ...clone(i), categoryName: maps.catById.get(i.categoryId)?.name || "" }))
  );
}

async function saveFinanceItem(payload = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/items", { method: "POST", body: payload });
  const admin = requireAdmin();
  const id = payload.id ? Number(payload.id) : null;
  const name = String(payload.name || "").trim();
  const price = Number(payload.price);
  const f = loadFinance();
  if (name.length < 1 || name.length > 32) return fail(40001, "项目名需为 1–32 个字符");
  if (!Number.isFinite(price) || price < 0 || price > 1000000) return fail(40001, "参考价不合法");
  const cat = f.categories.find((c) => c.id === Number(payload.categoryId) && c.type === "INCOME");
  if (!cat) return fail(40001, "请选择收入分类");
  let saved = null;
  transaction(() => {
    const list = read(KEYS.FINANCE_ITEMS, []);
    if (id) {
      const t = list.find((i) => i.id === id);
      if (!t) throw Object.assign(new Error("项目不存在"), { code: 40401 });
      Object.assign(t, { name, price: round2(price), unit: payload.unit || "次", categoryId: cat.id, status: payload.status === 0 ? 0 : 1 });
      saved = t;
    } else {
      saved = {
        id: Math.max(0, ...list.map((i) => i.id)) + 1,
        name,
        categoryId: cat.id,
        price: round2(price),
        unit: payload.unit || "次",
        status: 1,
      };
      list.push(saved);
    }
    write(KEYS.FINANCE_ITEMS, list);
  });
  pushLog({ user: admin, module: "经营账房", action: id ? "UPDATE_ITEM" : "CREATE_ITEM", target: `item#${saved.id}`, detail: name });
  return ok(clone(saved));
}


/* ---------------- 分类与项目删除 ---------------- */
async function deleteFinanceCategory(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/finance/categories/${id}`, { method: "DELETE" });
  const admin = requireAdmin();
  const f = loadFinance();
  const cat = f.categories.find((c) => c.id === Number(id));
  if (!cat) return fail(40401, "分类不存在");
  const usedBills = f.bills.some((b) => b.categoryId === cat.id);
  const usedItems = f.items.some((i) => i.categoryId === cat.id);
  if (usedBills || usedItems) {
    transaction(() => {
      const list = read(KEYS.FINANCE_CATEGORIES, []);
      const t = list.find((c) => c.id === cat.id);
      t.status = 0;
      write(KEYS.FINANCE_CATEGORIES, list);
    });
    pushLog({ user: admin, module: "经营账房", action: "DISABLE_CATEGORY", target: `category#${cat.id}`, detail: cat.name });
    return ok({ id: cat.id, deactivated: true, message: "该分类已被流水或项目引用，已改为停用" });
  }
  transaction(() => {
    write(KEYS.FINANCE_CATEGORIES, read(KEYS.FINANCE_CATEGORIES, []).filter((c) => c.id !== cat.id));
  });
  pushLog({ user: admin, module: "经营账房", action: "DELETE_CATEGORY", target: `category#${cat.id}`, detail: cat.name });
  return ok({ id: cat.id, deleted: true });
}

async function deleteFinanceItem(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/finance/items/${id}`, { method: "DELETE" });
  const admin = requireAdmin();
  const f = loadFinance();
  const item = f.items.find((i) => i.id === Number(id));
  if (!item) return fail(40401, "项目不存在");
  transaction(() => {
    write(KEYS.FINANCE_ITEMS, read(KEYS.FINANCE_ITEMS, []).filter((i) => i.id !== item.id));
    write(KEYS.FINANCE_BOMS, read(KEYS.FINANCE_BOMS, []).filter((b) => b.itemId !== item.id));
  });
  pushLog({ user: admin, module: "经营账房", action: "DELETE_ITEM", target: `item#${item.id}`, detail: item.name });
  return ok(true);
}

/* ---------------- 口腔医用耗材库 ---------------- */

/* ---------------- 耗材分类字典（可自定义） ---------------- */
function consumableCatDict() {
  const dict = read(KEYS.FINANCE_CONSUMABLE_CATS, []);
  const used = new Set();
  read(KEYS.FINANCE_CONSUMABLES, []).forEach((c) =>
    (c.categories || [c.category]).forEach((x) => x && used.add(x))
  );
  return [...new Set([...dict, ...used])];
}

async function listConsumableCategories() {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/consumable-categories");
  requireAdmin();
  const consumables = read(KEYS.FINANCE_CONSUMABLES, []);
  const list = consumableCatDict().map((name) => ({
    name,
    count: consumables.filter((c) => (c.categories || [c.category]).includes(name)).length,
  }));
  list.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "zh"));
  return ok(list);
}

async function saveConsumableCategory(payload = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/consumable-categories", { method: "POST", body: payload });
  const admin = requireAdmin();
  const name = String(payload.name || "").trim();
  const oldName = String(payload.oldName || "").trim();
  if (name.length < 1 || name.length > 16) return fail(40001, "分类名需为 1–16 个字符");
  const dict = consumableCatDict();
  if (dict.some((x) => x === name && x !== oldName)) return fail(40901, "同名分类已存在");

  transaction(() => {
    const cats = read(KEYS.FINANCE_CONSUMABLE_CATS, []);
    if (oldName) {
      const idx = cats.indexOf(oldName);
      if (idx >= 0) cats[idx] = name;
      else if (!cats.includes(name)) cats.push(name);
      /* 同步更新耗材上的分类 */
      const cons = read(KEYS.FINANCE_CONSUMABLES, []);
      cons.forEach((c) => {
        const arr = (c.categories || [c.category]).map((x) => (x === oldName ? name : x));
        c.categories = [...new Set(arr)];
        c.category = c.categories.join("、");
      });
      write(KEYS.FINANCE_CONSUMABLES, cons);
    } else if (!cats.includes(name)) {
      cats.push(name);
    }
    write(KEYS.FINANCE_CONSUMABLE_CATS, cats);
  });
  pushLog({
    user: admin,
    module: "经营账房",
    action: oldName ? "RENAME_CONSUMABLE_CAT" : "CREATE_CONSUMABLE_CAT",
    target: `consumableCat#${name}`,
    detail: oldName ? `${oldName} → ${name}` : name,
  });
  return ok({ name, oldName });
}

async function deleteConsumableCategory(name) {
  if (USE_REMOTE) return httpRequest(`/api/admin/finance/consumable-categories/${encodeURIComponent(name)}`, { method: "DELETE" });
  const admin = requireAdmin();
  const target = String(name || "").trim();
  if (!target) return fail(40001, "分类名不能为空");
  const used = read(KEYS.FINANCE_CONSUMABLES, []).filter((c) => (c.categories || [c.category]).includes(target));
  if (used.length) return fail(40903, `该分类已被 ${used.length} 项耗材使用，请先调整这些耗材的分类`);
  transaction(() => {
    write(KEYS.FINANCE_CONSUMABLE_CATS, read(KEYS.FINANCE_CONSUMABLE_CATS, []).filter((x) => x !== target));
  });
  pushLog({ user: admin, module: "经营账房", action: "DELETE_CONSUMABLE_CAT", target: `consumableCat#${target}`, detail: target });
  return ok(true);
}

async function listFinanceConsumables({ keyword = "", category = "" } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/consumables", { query: { keyword, category } });
  requireAdmin();
  const f = loadFinance();
  const kw = String(keyword).trim();
  const used = new Set();
  f.boms.forEach((b) => b.lines.forEach((l) => used.add(l.consumableId)));
  const list = f.consumables
    .filter(
      (c) =>
        (!kw || c.name.includes(kw) || (c.spec || "").includes(kw)) &&
        (!category || (c.categories || [c.category]).includes(category))
    )
    .sort((a, b) => {
      /* 按分类字典顺序排序，自定义/改名后的分类保持原位 */
      const order = consumableCatDict();
      const fa = (a.categories || [a.category])[0];
      const fb = (b.categories || [b.category])[0];
      const ia = order.indexOf(fa);
      const ib = order.indexOf(fb);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.id - b.id;
    })
    .map((c) => ({
      ...clone(c),
      categories: c.categories || [c.category],
      usedBy: used.has(c.id),
      lowStock: c.stockQty <= 10,
    }));
  const cats = consumableCatDict();
  return ok({ list, categories: cats, total: f.consumables.length });
}

async function saveFinanceConsumable(payload = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/consumables", { method: "POST", body: payload });
  const admin = requireAdmin();
  const id = payload.id ? Number(payload.id) : null;
  const name = String(payload.name || "").trim();
  const spec = String(payload.spec || "").trim();
  const unit = String(payload.unit || "").trim();
  /* 分类支持多选：categories 数组优先，兼容旧的 category 字符串 */
  const catList = (Array.isArray(payload.categories) && payload.categories.length
    ? payload.categories
    : String(payload.category || "").split(/[、,，]/)
  )
    .map((x) => String(x || "").trim())
    .filter(Boolean)
    .slice(0, 5);
  if (!catList.length) return fail(40001, "请至少选择一个分类");
  if (catList.some((x) => x.length > 16)) return fail(40001, "分类名称不能超过 16 个字符");
  const categories = [...new Set(catList)];
  const category = categories.join("、");
  const unitPrice = Number(payload.unitPrice);
  const stockQty = Number(payload.stockQty);
  const allowDecimal =
    payload.allowDecimal === undefined
      ? id
        ? f.consumables.find((c) => c.id === id)?.allowDecimal ?? autoAllowDecimal(unit, category)
        : autoAllowDecimal(unit, category)
      : payload.allowDecimal
        ? 1
        : 0;
  if (name.length < 1 || name.length > 40) return fail(40001, "耗材名称需为 1–40 个字符");
  if (!unit) return fail(40001, "请填写单位");
  if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 1000000) return fail(40001, "单价不合法");
  if (!Number.isFinite(stockQty) || stockQty < 0 || stockQty > 1000000) return fail(40001, "库存数量不合法");
  let saved = null;
  const f = loadFinance();
  if (f.consumables.some((c) => c.name === name && c.id !== id)) return fail(40901, "同名耗材已存在");
  transaction(() => {
    const list = read(KEYS.FINANCE_CONSUMABLES, []);
    if (id) {
      const t = list.find((c) => c.id === id);
      if (!t) throw Object.assign(new Error("耗材不存在"), { code: 40401 });
      Object.assign(t, { name, spec, unit, category, categories, unitPrice: round2(unitPrice), stockQty: round2(stockQty), allowDecimal });
      saved = t;
    } else {
      saved = {
        id: Math.max(0, ...list.map((c) => c.id)) + 1,
        name,
        spec,
        unit,
        category,
        categories,
        unitPrice: round2(unitPrice),
        stockQty: round2(stockQty),
        allowDecimal,
        status: 1,
        createdAt: new Date().toISOString(),
      };
      list.push(saved);
    }
    write(KEYS.FINANCE_CONSUMABLES, list);
    /* 新分类自动并入字典，后续下拉可见 */
    const dict = read(KEYS.FINANCE_CONSUMABLE_CATS, []);
    let changed = false;
    categories.forEach((x) => {
      if (!dict.includes(x)) {
        dict.push(x);
        changed = true;
      }
    });
    if (changed) write(KEYS.FINANCE_CONSUMABLE_CATS, dict);
  });
  pushLog({ user: admin, module: "经营账房", action: id ? "UPDATE_CONSUMABLE" : "CREATE_CONSUMABLE", target: `consumable#${saved.id}`, detail: name });
  return ok(clone(saved));
}

async function deleteFinanceConsumable(id) {
  if (USE_REMOTE) return httpRequest(`/api/admin/finance/consumables/${id}`, { method: "DELETE" });
  const admin = requireAdmin();
  const f = loadFinance();
  const c = f.consumables.find((x) => x.id === Number(id));
  if (!c) return fail(40401, "耗材不存在");
  const usedBy = f.boms.filter((b) => b.lines.some((l) => l.consumableId === c.id));
  if (usedBy.length) {
    return fail(40903, `该耗材已被 ${usedBy.length} 个诊疗项目引用，请先在耗材清单中移除`);
  }
  transaction(() => {
    write(KEYS.FINANCE_CONSUMABLES, read(KEYS.FINANCE_CONSUMABLES, []).filter((x) => x.id !== c.id));
  });
  pushLog({ user: admin, module: "经营账房", action: "DELETE_CONSUMABLE", target: `consumable#${c.id}`, detail: c.name });
  return ok(true);
}

/* ---------------- 诊疗项目耗材清单 ---------------- */
async function listFinanceBoms() {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/boms");
  requireAdmin();
  const f = loadFinance();
  const catById = new Map(f.categories.map((c) => [c.id, c]));
  const consById = new Map(f.consumables.map((c) => [c.id, c]));
  const rows = f.items.map((item) => {
    const bom = f.boms.find((b) => b.itemId === item.id);
    const lines = (bom?.lines || []).map((l) => {
      const c = consById.get(l.consumableId);
      return {
        consumableId: l.consumableId,
        name: c?.name || "已删除耗材",
        spec: c?.spec || "",
        unit: c?.unit || "",
        unitPrice: c?.unitPrice || 0,
        stockQty: c?.stockQty || 0,
        allowDecimal: c?.allowDecimal ?? 1,
        qty: l.qty,
        cost: round2((c?.unitPrice || 0) * l.qty),
      };
    });
    const cost = round2(lines.reduce((n, l) => n + l.cost, 0));
    const profit = round2(item.price - cost);
    return {
      itemId: item.id,
      itemName: item.name,
      categoryId: item.categoryId,
      categoryName: catById.get(item.categoryId)?.name || "",
      price: item.price,
      cost,
      /* 仅扣除材料成本的口径；人工与房租待后续分摊 */
      profit,
      profitRate: item.price > 0 ? Math.round((profit / item.price) * 1000) / 10 : null,
      margin: item.price > 0 ? Math.round(((item.price - cost) / item.price) * 1000) / 10 : null,
      lines,
    };
  });
  return ok(rows);
}

async function saveFinanceBom({ itemId, lines = [] } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/boms", { method: "POST", body: { itemId, lines } });
  const admin = requireAdmin();
  const f = loadFinance();
  const item = f.items.find((i) => i.id === Number(itemId));
  if (!item) return fail(40401, "诊疗项目不存在");
  const seen = new Set();
  const clean = [];
  for (const line of lines) {
    const cid = Number(line.consumableId);
    const qty = Number(line.qty);
    if (!f.consumables.some((c) => c.id === cid)) return fail(40401, "耗材不存在");
    if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) return fail(40001, "耗材数量需大于 0");
    const cc = f.consumables.find((c) => c.id === cid);
    if (cc && qty > cc.stockQty) {
      return fail(40905, `「${cc.name}」用量 ${qty}${cc.unit} 超过库存 ${cc.stockQty}${cc.unit}`);
    }
    if (!cc.allowDecimal && Math.abs(qty - Math.round(qty)) > 1e-9) {
      return fail(40001, `「${cc.name}」按${cc.unit}整数领用`);
    }
    if (seen.has(cid)) return fail(40001, "同一耗材不能重复添加");
    seen.add(cid);
    clean.push({ consumableId: cid, qty });
  }
  transaction(() => {
    const list = read(KEYS.FINANCE_BOMS, []).filter((b) => b.itemId !== item.id);
    if (clean.length) {
      list.push({ id: Math.max(0, ...list.map((b) => b.id)) + 1, itemId: item.id, lines: clean });
    }
    write(KEYS.FINANCE_BOMS, list);
  });
  pushLog({ user: admin, module: "经营账房", action: "SAVE_BOM", target: `item#${item.id}`, detail: `${item.name} ${clean.length} 项耗材` });
  return ok({ itemId: item.id, count: clean.length });
}

/* ---------------- 流水 ---------------- */
async function listFinanceBills({ month = "", type = "", categoryId = 0, paymentMethod = "", keyword = "", page = 1, size = 10 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/bills", { query: { month, type, categoryId, paymentMethod, keyword, page, size } });
  requireAdmin();
  const f = loadFinance();
  const maps = financeMaps(f);
  const kw = String(keyword).trim();
  let list = f.bills.slice();
  if (month) list = list.filter((b) => b.occurredOn.startsWith(month));
  if (type) list = list.filter((b) => b.type === type);
  if (Number(categoryId)) list = list.filter((b) => b.categoryId === Number(categoryId));
  if (paymentMethod) list = list.filter((b) => b.paymentMethod === paymentMethod);
  if (kw) {
    list = list.filter((b) => {
      const v = billView(b, maps);
      return (
        v.description.includes(kw) ||
        v.counterparty.includes(kw) ||
        v.billNo.includes(kw) ||
        (v.patientName || "").includes(kw) ||
        (v.doctorName || "").includes(kw)
      );
    });
  }
  list.sort((a, b) => b.occurredOn.localeCompare(a.occurredOn) || b.id - a.id);
  const sums = sumBills(list);
  const total = list.length;
  const start = (Number(page) - 1) * Number(size);
  return ok({
    list: list.slice(start, start + Number(size)).map((b) => billView(b, maps)),
    total,
    page: Number(page),
    size: Number(size),
    hasMore: start + Number(size) < total,
    sum: sums,
  });
}

async function createFinanceBill(payload = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/bills", { method: "POST", body: payload });
  const admin = requireAdmin();
  let type = payload.type === "EXPENSE" ? "EXPENSE" : "INCOME";
  const date = String(payload.occurredOn || todayStr());
  const f = loadFinance();

  /* 按诊疗项目 + 耗材清单自动核算 */
  const bomLines = [];
  let bomItem = null;
  let bomTotal = 0;
  if (Array.isArray(payload.consumableLines) && payload.consumableLines.length) {
    type = "EXPENSE";
    bomItem = f.items.find((i) => i.id === Number(payload.itemId));
    if (!bomItem) return fail(40001, "请选择诊疗项目");
    const seen = new Set();
    for (const line of payload.consumableLines) {
      const cid = Number(line.consumableId);
      const qty = Number(line.qty);
      const c = f.consumables.find((x) => x.id === cid);
      if (!c) return fail(40401, "耗材不存在");
      if (seen.has(cid)) return fail(40001, "同一耗材不能重复添加");
      if (!Number.isFinite(qty) || qty <= 0 || qty > 1000) return fail(40001, "耗材数量不合法");
      if (!c.allowDecimal && Math.abs(qty - Math.round(qty)) > 1e-9) {
        return fail(40001, `「${c.name}」按${c.unit}整数领用`);
      }
      if (c.stockQty < qty) {
        return fail(40905, `「${c.name}」用量 ${qty}${c.unit} 超过库存 ${c.stockQty}${c.unit}`);
      }
      seen.add(cid);
      bomLines.push({
        consumableId: c.id,
        name: c.name,
        spec: c.spec,
        unit: c.unit,
        unitPrice: c.unitPrice,
        qty: round2(qty),
        cost: round2(c.unitPrice * qty),
      });
      bomTotal += c.unitPrice * qty;
    }
    bomTotal = round2(bomTotal);
  }

  const amount = bomLines.length ? bomTotal : Number(payload.amount);
  if (!Number.isFinite(amount) || amount <= 0) return fail(40001, "金额必须大于 0");
  if (amount > 1000000) return fail(40001, "单笔金额不能超过 1,000,000 元");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return fail(40001, "日期格式不正确");
  if (date > todayStr()) return fail(40001, "不能记录未来日期的账");
  if (date < addDays(todayStr(), -730)) return fail(40001, "只能记录近 24 个月的流水");
  const categoryId = Number(payload.categoryId) || (bomLines.length ? 15 : 0);
  const cat = f.categories.find((c) => c.id === categoryId && c.type === type);
  if (!cat) return fail(40001, "请选择有效的收支分类");
  if (payload.paymentMethod && !PAYMENT_KEYS.includes(payload.paymentMethod)) {
    return fail(40001, "支付方式不正确");
  }
  const paymentMethod = payload.paymentMethod || "WECHAT";
  if (type === "INCOME" && payload.patientId) {
    if (!f.patients.some((p) => p.id === Number(payload.patientId))) return fail(40401, "患者不存在");
  }
  if (type === "INCOME" && payload.doctorId) {
    if (!f.doctors.some((d) => d.id === Number(payload.doctorId))) return fail(40401, "医生不存在");
  }

  let created = null;
  transaction(() => {
    const bills = read(KEYS.FINANCE_BILLS, []);
    const dayKey = date.replace(/-/g, "");
    const sameDay = bills.filter((b) => b.occurredOn === date).length;
    let no = `FB${dayKey}${String(sameDay + 1).padStart(3, "0")}`;
    while (bills.some((b) => b.billNo === no)) {
      const n = Number(no.slice(-3)) + 1;
      no = `FB${dayKey}${String(n).padStart(3, "0")}`;
    }
    created = {
      id: Math.max(0, ...bills.map((b) => b.id)) + 1,
      billNo: no,
      type,
      categoryId: cat.id,
      itemId: bomItem?.id || null,
      itemName: bomItem?.name || "",
      consumableLines: bomLines,
      amount: round2(amount),
      occurredOn: date,
      paymentMethod,
      patientId: type === "INCOME" && payload.patientId ? Number(payload.patientId) : null,
      doctorId: type === "INCOME" && payload.doctorId ? Number(payload.doctorId) : null,
      description: String(
        payload.description || (bomItem ? `${bomItem.name} · 耗材成本` : "")
      ).slice(0, 60),
      counterparty: type === "EXPENSE" ? String(payload.counterparty || "").slice(0, 30) : "",
      invoiceNo: String(payload.invoiceNo || "").slice(0, 40),
      source: "MANUAL",
      status: "NORMAL",
      voidReason: "",
      createdBy: admin.id,
      createdAt: new Date().toISOString(),
    };
    bills.push(created);
    write(KEYS.FINANCE_BILLS, bills);
    if (bomLines.length) {
      const cons = read(KEYS.FINANCE_CONSUMABLES, []);
      bomLines.forEach((l) => {
        const t = cons.find((c) => c.id === l.consumableId);
        if (t) t.stockQty = Math.max(0, round2(t.stockQty - l.qty));
      });
      write(KEYS.FINANCE_CONSUMABLES, cons);
    }
  });
  pushLog({ user: admin, module: "经营账房", action: "CREATE_BILL", target: `bill#${created.id}`, detail: `${type} ¥${amount}` });
  broadcast({ finance: created.id });
  return ok(clone(created));
}

async function voidFinanceBill(id, reason = "") {
  if (USE_REMOTE) return httpRequest(`/api/admin/finance/bills/${id}/void`, { method: "POST", body: { reason } });
  const admin = requireAdmin();
  const r = String(reason || "").trim();
  if (!r) return fail(40001, "请填写作废原因");
  const f = loadFinance();
  const b = f.bills.find((x) => x.id === Number(id));
  if (!b) return fail(40401, "流水不存在");
  if (b.status !== "NORMAL") return fail(40903, "该流水已作废");
  if (monthLocked(monthOf(b.occurredOn))) return fail(40903, `${monthOf(b.occurredOn)} 已月结，无法作废`);
  transaction(() => {
    const bills = read(KEYS.FINANCE_BILLS, []);
    const t = bills.find((x) => x.id === b.id);
    t.status = "VOID";
    t.voidReason = r.slice(0, 100);
    t.voidedBy = admin.id;
    t.voidedAt = new Date().toISOString();
    write(KEYS.FINANCE_BILLS, bills);
    if (t.consumableLines?.length) {
      const cons = read(KEYS.FINANCE_CONSUMABLES, []);
      t.consumableLines.forEach((l) => {
        const c = cons.find((x) => x.id === l.consumableId);
        if (c) c.stockQty = round2(c.stockQty + l.qty);
      });
      write(KEYS.FINANCE_CONSUMABLES, cons);
    }
  });
  pushLog({ user: admin, module: "经营账房", action: "VOID_BILL", target: `bill#${b.id}`, detail: r });
  broadcast({ finance: b.id });
  return ok(true);
}


/* ---------------- 月结锁账（P1） ---------------- */
function monthLocked(month) {
  return read(KEYS.FINANCE_LOCKS, []).find((l) => l.month === month) || null;
}

async function listFinanceLocks() {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/locks");
  requireAdmin();
  return ok(read(KEYS.FINANCE_LOCKS, []).sort((a, b) => b.month.localeCompare(a.month)).map(clone));
}

async function lockFinanceMonth(month) {
  if (USE_REMOTE) return httpRequest(`/api/admin/finance/locks/${encodeURIComponent(month)}`, { method: "POST", body: {} });
  const admin = requireAdmin();
  const m = String(month || "").slice(0, 7);
  if (!/^\d{4}-\d{2}$/.test(m)) return fail(40001, "月份不正确");
  if (m > todayStr().slice(0, 7)) return fail(40001, "不能对未到来的月份月结");
  if (monthLocked(m)) return fail(40903, "该月份已月结");
  const f = loadFinance();
  const list = f.bills.filter((b) => b.occurredOn.startsWith(m));
  const sum = sumBills(list);
  let rec = null;
  transaction(() => {
    const locks = read(KEYS.FINANCE_LOCKS, []);
    rec = {
      month: m,
      lockedAt: new Date().toISOString(),
      lockedBy: admin.id,
      lockedByName: admin.realName,
      bills: list.length,
      income: sum.income,
      expense: sum.expense,
      net: sum.net,
    };
    locks.push(rec);
    write(KEYS.FINANCE_LOCKS, locks);
  });
  pushLog({ user: admin, module: "经营账房", action: "LOCK_MONTH", target: m, detail: `营收 ${sum.income} / 支出 ${sum.expense}` });
  return ok(rec);
}

async function unlockFinanceMonth(month, reason = "") {
  if (USE_REMOTE) return httpRequest(`/api/admin/finance/locks/${encodeURIComponent(month)}`, { method: "DELETE", body: { reason } });
  const admin = requireAdmin();
  const m = String(month || "").slice(0, 7);
  const r = String(reason || "").trim();
  if (!r) return fail(40001, "反结账需填写原因");
  if (!monthLocked(m)) return fail(40903, "该月份未月结");
  transaction(() => {
    const locks = read(KEYS.FINANCE_LOCKS, []).filter((l) => l.month !== m);
    write(KEYS.FINANCE_LOCKS, locks);
    const logs = read(KEYS.OP_LOGS, []);
    logs.push({
      id: logs.length + 1,
      userId: admin.id,
      username: admin.username,
      role: admin.role,
      module: "经营账房",
      action: "UNLOCK_MONTH",
      target: m,
      detail: r,
      ip: "127.0.0.1",
      createdAt: new Date().toISOString(),
    });
    write(KEYS.OP_LOGS, logs);
  });
  pushLog({ user: admin, module: "经营账房", action: "UNLOCK_MONTH", target: m, detail: r });
  return ok(true);
}

/* ---------------- 汇总 / 趋势 / 固定支出 ---------------- */
async function getFinanceSummary({ month = "" } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/summary", { query: { month } });
  requireAdmin();
  const m = month || todayStr().slice(0, 7);
  const f = loadFinance();
  const maps = financeMaps(f);
  const list = f.bills.filter((b) => b.occurredOn.startsWith(m));
  const sums = sumBills(list);
  const byCat = (type) => {
    const map = new Map();
    list
      .filter((b) => b.type === type && b.status === "NORMAL")
      .forEach((b) => {
        const cat = maps.catById.get(b.categoryId);
        const e = map.get(b.categoryId) || { id: b.categoryId, name: cat?.name || "未分类", color: cat?.color || "#9AA8B8", amount: 0, count: 0 };
        e.amount = round2(e.amount + Number(b.amount));
        e.count += 1;
        map.set(b.categoryId, e);
      });
    return [...map.values()].sort((a, b) => b.amount - a.amount);
  };
  const incomeByCat = byCat("INCOME");
  const expenseByCat = byCat("EXPENSE");
  return ok({
    month: m,
    income: sums.income,
    expense: sums.expense,
    net: sums.net,
    margin: sums.income > 0 ? Math.round((sums.net / sums.income) * 1000) / 10 : null,
    counts: {
      total: list.length,
      income: list.filter((b) => b.type === "INCOME").length,
      expense: list.filter((b) => b.type === "EXPENSE").length,
      void: list.filter((b) => b.status === "VOID").length,
    },
    incomeByCat,
    expenseByCat,
  });
}

async function getFinanceTrend({ months = 6 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/trend", { query: { months } });
  requireAdmin();
  const f = loadFinance();
  const n = Math.min(24, Math.max(1, Number(months) || 6));
  const cur = todayStr().slice(0, 7);
  const out = [];
  for (let i = n - 1; i >= 0; i--) {
    const m = monthAdd(cur, -i);
    const list = f.bills.filter((b) => b.occurredOn.startsWith(m));
    const s = sumBills(list);
    out.push({ month: m, label: `${Number(m.slice(5))}月`, ...s });
  }
  return ok(out);
}

async function generateRecurringExpenses({ month = "" } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/finance/recurring/generate", { method: "POST", body: { month } });
  const admin = requireAdmin();
  const m = month || todayStr().slice(0, 7);
  const today = todayStr();
  if (m > today.slice(0, 7)) return fail(40001, "不能为未来月份生成固定支出");
  const f = loadFinance();
  const templates = f.recurring.filter((r) => r.enabled);
  const created = [];
  transaction(() => {
    const bills = read(KEYS.FINANCE_BILLS, []);
    const recurring = read(KEYS.FINANCE_RECURRING, []);
    const { days } = monthRange(m);
    templates.forEach((tpl) => {
      const rt = recurring.find((r) => r.id === tpl.id);
      if (rt.lastGeneratedMonth === m) return;
      if (bills.some((b) => b.occurredOn.startsWith(m) && b.categoryId === tpl.categoryId && b.counterparty === tpl.counterparty && b.status === "NORMAL")) {
        rt.lastGeneratedMonth = m;
        return;
      }
      const day = Math.min(tpl.dayOfMonth, days, m === today.slice(0, 7) ? Number(today.slice(-2)) : days);
      const date = `${m}-${String(day).padStart(2, "0")}`;
      const dayKey = date.replace(/-/g, "");
      const sameDay = bills.filter((b) => b.occurredOn === date).length;
      let no = `FB${dayKey}${String(sameDay + 1).padStart(3, "0")}`;
      while (bills.some((b) => b.billNo === no)) no = `FB${dayKey}${String(Number(no.slice(-3)) + 1).padStart(3, "0")}`;
      const bill = {
        id: Math.max(0, ...bills.map((b) => b.id)) + 1,
        billNo: no,
        type: "EXPENSE",
        categoryId: tpl.categoryId,
        amount: tpl.amount,
        occurredOn: date,
        paymentMethod: "TRANSFER",
        patientId: null,
        doctorId: null,
        description: "固定支出",
        counterparty: tpl.counterparty,
        invoiceNo: "",
        source: "MANUAL",
        status: "NORMAL",
        voidReason: "",
        createdBy: admin.id,
        createdAt: new Date().toISOString(),
      };
      bills.push(bill);
      created.push(bill);
      rt.lastGeneratedMonth = m;
    });
    write(KEYS.FINANCE_BILLS, bills);
    write(KEYS.FINANCE_RECURRING, recurring);
  });
  if (created.length) {
    pushLog({ user: admin, module: "经营账房", action: "GENERATE_RECURRING", target: m, detail: `${created.length} 笔` });
  }
  return ok({ month: m, count: created.length, bills: created.map((b) => b.billNo) });
}

/* ---------------- 经营罗盘 ---------------- */
function rangeOf(range) {
  const today = todayStr();
  const cur = today.slice(0, 7);
  if (range === "this_month") return { start: `${cur}-01`, end: today, label: "本月" };
  if (range === "last_month") {
    const m = monthAdd(cur, -1);
    const r = monthRange(m);
    return { start: r.start, end: r.end, label: "上月" };
  }
  if (range === "3m") return { start: `${monthAdd(cur, -2)}-01`, end: today, label: "近 3 个月" };
  if (range === "12m") return { start: `${monthAdd(cur, -11)}-01`, end: today, label: "近 12 个月" };
  if (range === "year") return { start: `${cur.slice(0, 4)}-01-01`, end: today, label: "本年" };
  return { start: `${monthAdd(cur, -5)}-01`, end: today, label: "近 6 个月" };
}
function prevRangeOf(r) {
  const [ys, ms, ds] = r.start.split("-").map(Number);
  const [ye, me, de] = r.end.split("-").map(Number);
  const start = new Date(ys, ms - 1, ds);
  const end = new Date(ye, me - 1, de);
  const span = Math.round((end - start) / 86400000) + 1;
  const pEnd = new Date(start.getTime() - 86400000);
  const pStart = new Date(pEnd.getTime() - (span - 1) * 86400000);
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  return { start: fmt(pStart), end: fmt(pEnd), label: "上一周期" };
}
function inRange(date, r) {
  return date >= r.start && date <= r.end;
}
function periodStats(f, r, doctorId = 0, categoryId = 0) {
  const bills = f.bills.filter((b) => b.status === "NORMAL" && inRange(b.occurredOn, r));
  const scoped = bills.filter((b) => (!doctorId || b.doctorId === doctorId) && (!categoryId || b.categoryId === categoryId));
  const s = sumBills(scoped);
  const appts = f.appointments.filter(
    (a) => a.status === "COMPLETED" && inRange(a.date, r) && (!doctorId || a.doctorId === doctorId)
  );
  const visits = appts.length;
  const patientSet = new Set(appts.map((a) => a.patientId));
  const repurchaseSet = new Set();
  const counts = {};
  appts.forEach((a) => {
    counts[a.patientId] = (counts[a.patientId] || 0) + 1;
    if (counts[a.patientId] >= 2) repurchaseSet.add(a.patientId);
  });
  const margin = s.income > 0 ? (s.net / s.income) * 100 : null;
  const fixed = scoped.filter((b) => b.type === "EXPENSE" && (f.categories.find((c) => c.id === b.categoryId)?.isFixed || 0)).reduce((n, b) => n + Number(b.amount), 0);
  const variable = s.expense - fixed;
  const variableRate = s.income > 0 ? variable / s.income : 0;
  const breakEven = variableRate < 1 ? fixed / (1 - variableRate) : null;
  return {
    ...s,
    margin: margin === null ? null : Math.round(margin * 10) / 10,
    visits,
    patients: patientSet.size,
    repurchase: patientSet.size ? Math.round((repurchaseSet.size / patientSet.size) * 1000) / 10 : 0,
    fixedRatio: s.expense > 0 ? Math.round((fixed / s.expense) * 1000) / 10 : null,
    avgTicket: visits ? round2(s.income / visits) : null,
    fixed: round2(fixed),
    variable: round2(variable),
    breakEven: breakEven === null ? null : round2(breakEven),
    billCount: scoped.length,
  };
}

async function getAnalytics({ range = "6m", doctorId = 0, categoryId = 0 } = {}) {
  if (USE_REMOTE) return httpRequest("/api/admin/analytics", { query: { range, doctorId, categoryId } });
  requireAdmin();
  const f = loadFinance();
  const r = rangeOf(range);
  const prev = prevRangeOf(r);
  const cur = periodStats(f, r, Number(doctorId), Number(categoryId));
  const before = periodStats(f, prev, Number(doctorId), Number(categoryId));

  /* 趋势：近 12 个月 */
  const curMonth = todayStr().slice(0, 7);
  const trend = [];
  for (let i = 11; i >= 0; i--) {
    const m = monthAdd(curMonth, -i);
    const list = f.bills.filter(
      (b) => b.status === "NORMAL" && b.occurredOn.startsWith(m) && (!doctorId || b.doctorId === Number(doctorId)) && (!categoryId || b.categoryId === Number(categoryId))
    );
    const s = sumBills(list);
    trend.push({ month: m, label: `${Number(m.slice(5))}月`, ...s });
  }

  /* 构成 */
  const maps = financeMaps(f);
  const composition = (type) => {
    const map = new Map();
    f.bills
      .filter((b) => b.status === "NORMAL" && b.type === type && inRange(b.occurredOn, r) && (!doctorId || b.doctorId === Number(doctorId)) && (!categoryId || b.categoryId === Number(categoryId)))
      .forEach((b) => {
        const cat = maps.catById.get(b.categoryId);
        const e = map.get(b.categoryId) || { id: b.categoryId, name: cat?.name || "未分类", color: cat?.color || "#9AA8B8", amount: 0, count: 0 };
        e.amount = round2(e.amount + Number(b.amount));
        e.count += 1;
        map.set(b.categoryId, e);
      });
    return [...map.values()].sort((a, b) => b.amount - a.amount);
  };

  /* 医生排行 */
  const docMap = new Map();
  f.bills
    .filter((b) => b.status === "NORMAL" && b.type === "INCOME" && inRange(b.occurredOn, r) && b.doctorId && (!categoryId || b.categoryId === Number(categoryId)))
    .forEach((b) => {
      const e = docMap.get(b.doctorId) || { doctorId: b.doctorId, amount: 0, count: 0 };
      e.amount = round2(e.amount + Number(b.amount));
      e.count += 1;
      docMap.set(b.doctorId, e);
    });
  const apptByDoc = {};
  f.appointments
    .filter((a) => a.status === "COMPLETED" && inRange(a.date, r))
    .forEach((a) => (apptByDoc[a.doctorId] = (apptByDoc[a.doctorId] || 0) + 1));
  const doctorRanking = [...docMap.values()]
    .map((e) => {
      const d = maps.doctorById.get(e.doctorId);
      const u = d ? maps.userById.get(d.userId) : null;
      return { ...e, name: u?.realName || `医生${e.doctorId}`, visits: apptByDoc[e.doctorId] || 0 };
    })
    .sort((a, b) => b.amount - a.amount);

  /* 项目 Top */
  const items = composition("INCOME").slice(0, 10).map((x, i) => ({
    rank: i + 1,
    name: x.name,
    amount: x.amount,
    count: x.count,
    avg: x.count ? round2(x.amount / x.count) : 0,
    share: cur.income > 0 ? Math.round((x.amount / cur.income) * 1000) / 10 : 0,
  }));

  /* 近 30 天日营收 */
  const daily = [];
  for (let i = 29; i >= 0; i--) {
    const date = addDays(todayStr(), -i);
    const income = f.bills
      .filter((b) => b.status === "NORMAL" && b.type === "INCOME" && b.occurredOn === date && (!doctorId || b.doctorId === Number(doctorId)) && (!categoryId || b.categoryId === Number(categoryId)))
      .reduce((n, b) => n + Number(b.amount), 0);
    daily.push({ date, label: date.slice(5), income: round2(income) });
  }

  /* 洞察 */
  const insights = [];
  if (cur.margin !== null && before.margin !== null) {
    const d = round2(cur.margin - before.margin);
    if (d <= -5) insights.push({ level: "warn", title: "毛利率下滑", desc: `毛利率环比下降 ${Math.abs(d)} 个百分点（${before.margin}% → ${cur.margin}%），建议核对耗材与人工成本。`, action: `categoryId=15` });
  }
  const prevByCat = {};
  f.bills.filter((b) => b.status === "NORMAL" && b.type === "EXPENSE" && inRange(b.occurredOn, prev) && (!doctorId || b.doctorId === Number(doctorId))).forEach((b) => {
    prevByCat[b.categoryId] = (prevByCat[b.categoryId] || 0) + Number(b.amount);
  });
  composition("EXPENSE").forEach((c) => {
    const old = prevByCat[c.id] || 0;
    if (old >= 500 && c.amount >= 1000) {
      const g = Math.round(((c.amount - old) / old) * 1000) / 10;
      if (g >= 20) insights.push({ level: "warn", title: `${c.name}支出上涨`, desc: `${c.name}环比上涨 ${g}%，本月 ¥${Math.round(c.amount).toLocaleString()}，建议核对采购单价与用量。`, action: `categoryId=${c.id}` });
    }
  });
  if (items.length >= 3 && cur.income > 0) {
    const top3 = items.slice(0, 3).reduce((n, x) => n + x.amount, 0);
    const share = Math.round((top3 / cur.income) * 1000) / 10;
    if (share >= 60) insights.push({ level: "info", title: "收入集中度偏高", desc: `${items.slice(0, 3).map((x) => x.name).join("、")} 贡献 ${share}% 营收，建议拓展其他项目降低依赖。`, action: "" });
  }
  const recent = daily.slice(-14).map((d) => d.income);
  const avg = recent.reduce((a, b) => a + b, 0) / (recent.length || 1);
  const low = recent.filter((x) => x < avg * 0.5).length;
  if (avg > 0 && low >= 3) insights.push({ level: "info", title: "存在营收低谷", desc: `近 14 天有 ${low} 天营收不足均值一半，可结合排班与套餐活动做拉动。`, action: "" });
  if (cur.avgTicket && before.avgTicket && before.avgTicket > 0) {
    const d = ((cur.avgTicket - before.avgTicket) / before.avgTicket) * 100;
    if (d <= -10) insights.push({ level: "warn", title: "客单价下降", desc: `客单价环比下降 ${Math.abs(round2(d))}%（¥${before.avgTicket} → ¥${cur.avgTicket}），建议推组合套餐。`, action: "" });
  }
  const levelRank = { warn: 0, info: 1 };
  insights.sort((a, b) => levelRank[a.level] - levelRank[b.level]);

  return ok({
    range: { ...r, label: rangeOf(range).label, prevLabel: prev.label },
    kpi: {
      income: cur.income,
      expense: cur.expense,
      net: cur.net,
      margin: cur.margin,
      visits: cur.visits,
      avgTicket: cur.avgTicket,
      repurchase: cur.repurchase,
      fixedRatio: cur.fixedRatio,
      breakEven: cur.breakEven,
      fixed: cur.fixed,
      variable: cur.variable,
    },
    compare: { income: before.income, expense: before.expense, net: before.net, margin: before.margin, avgTicket: before.avgTicket, visits: before.visits },
    trend,
    composition: { income: composition("INCOME"), expense: composition("EXPENSE") },
    doctorRanking,
    items,
    daily,
    insights: insights.slice(0, 4),
    insightMeta: { source: "rule", engine: "规则引擎", model: "", generatedAt: "" },
  });
}

async function generateAnalyticsInsights({ range = "6m", doctorId = 0, categoryId = 0 } = {}) {
  if (USE_REMOTE) {
    return httpRequest("/api/admin/analytics/insights", {
      method: "POST",
      query: { range, doctorId, categoryId },
    });
  }
  const res = await getAnalytics({ range, doctorId, categoryId });
  const data = res?.data || {};
  return ok({
    insights: data.insights || [],
    summary: "",
    meta: data.insightMeta || { source: "rule", engine: "规则引擎", model: "", generatedAt: "" },
  });
}

export const MockAdapter = {
  login,
  register,
  logout,
  listDoctors,
  getDoctor,
  getSlots,
  getSchedule,
  createAppointment,
  listAppointments,
  getAppointment,
  cancelAppointment,
  listCases,
  getCase,
  listNotices,
  getNotice,
  getProfile,
  updateProfile,
  changePassword,
  getHome,
  getMeStats,
  getDoctorWorkbench,
  batchConfirmAppointments,
  rescheduleAppointment,
  listDoctorAppointments,
  confirmAppointment,
  rejectAppointment,
  completeAppointment,
  cancelDoctorAppointment,
  checkinAppointment,
  listDoctorCases,
  getDoctorCase,
  saveDoctorCase,
  archiveDoctorCase,
  deleteDoctorCase,
  exportDoctorCasePdf,
  listDoctorCustomers,
  getDoctorCustomer,
  listPatientOptions,
  listStaff,
  getStaff,
  createStaff,
  updateStaff,
  setStaffStatus,
  resetStaffPassword,
  listDoctorOptions,
  switchRole,
  getScheduleGrid,
  generateSchedules,
  toggleScheduleCell,
  updateScheduleCapacity,
  batchSuspendSchedules,
  listLeaveRequests,
  reviewLeaveRequest,
  submitLeaveRequest,
  getAiConfig,
  aiChat,
  getAiMessages,
  saveAiMessage,
  aiKbAnswer,
  aiGuard,
  pushAiMemory,
  pullAiMemory,
  aiMemoryStatus,
  aiSanitize,
  getCaseAiConfig,
  caseOptimize,
  caseSyncKnowledge,
  getSources,
  addSource,
  deleteSource,
  listAdminNotices,
  getAdminNotice,
  saveAdminNotice,
  publishNotice,
  offlineNotice,
  deleteNotice,
  setNoticeTop,
  listCustomers,
  getCustomer,
  createCustomer,
  updateCustomer,
  setCustomerStatus,
  resetCustomerPassword,
  listCustomerLogs,
  getClinicInfo,
  updateClinicProfile,
  getMediaUploadUrl,
  getMediaUrl,
  listAdmins,
  getAdmin,
  createAdmin,
  updateAdmin,
  setAdminStatus,
  resetAdminPassword,
  deleteAdmin,
  listFinancePatients,
  listFinanceCategories,
  saveFinanceCategory,
  deleteFinanceCategory,
  listFinanceItems,
  saveFinanceItem,
  deleteFinanceItem,
  listFinanceConsumables,
  listConsumableCategories,
  saveConsumableCategory,
  deleteConsumableCategory,
  saveFinanceConsumable,
  deleteFinanceConsumable,
  listFinanceBoms,
  saveFinanceBom,
  listFinanceBills,
  createFinanceBill,
  voidFinanceBill,
  getFinanceSummary,
  getFinanceTrend,
  generateRecurringExpenses,
  listMySlots,
  listDoctorMedia,
  saveMediaMeta,
  deleteMedia,
  analyzeMedia,
  getMediaReport,
  listFinanceLocks,
  lockFinanceMonth,
  unlockFinanceMonth,
  getAnalytics,
  generateAnalyticsInsights,
};
