/* ===========================================================
   filestore.js — 文件二进制存储抽象（V2.47）
   - OSS 模式：向后端申请预签名 URL → 浏览器 XHR PUT 直传阿里云 OSS；
     读取/下载使用后端签发的短时效签名 URL。AK/SK 只在服务端。
   - 本地模式（降级）：浏览器 IndexedDB（OSS 未配置时）。
   页面只依赖本文件导出的同名方法，存储实现切换对页面透明。
   =========================================================== */
import { NS } from "./config.js";

const DB_NAME = `${NS}files`;
const DB_VERSION = 1;
const STORE = "blobs";

let dbPromise = null;

/* ---------------- IndexedDB（本地降级 / 历史数据） ---------------- */

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("当前浏览器不支持 IndexedDB"));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("本地文件库打开失败"));
  });
  return dbPromise;
}

function tx(mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const t = db.transaction(STORE, mode);
        const store = t.objectStore(STORE);
        let result;
        try {
          result = fn(store);
        } catch (e) {
          reject(e);
          return;
        }
        t.oncomplete = () => resolve(result && result.__req ? result.__req.result : result);
        t.onerror = () => reject(t.error);
        t.onabort = () => reject(t.error || new Error("写入被中断"));
      })
  );
}

async function localPut(key, blob) {
  await tx("readwrite", (store) => store.put(blob, key));
  return key;
}

async function localGet(key) {
  return tx("readonly", (store) => {
    const req = store.get(key);
    return { __req: req };
  });
}

async function localRemove(key) {
  await tx("readwrite", (store) => store.delete(key));
  return true;
}

/* ---------------- API（经 api 层同源请求，自动带 JWT） ---------------- */

async function apiRequest(path, { method = "GET", body } = {}) {
  const { API_BASE } = await import("./env.js");
  const { authHeaders } = await import("./auth.js");
  let url = `${API_BASE}${path}`;
  const opts = { method, headers: authHeaders({ "Content-Type": "application/json" }) };
  if (body !== undefined) opts.body = JSON.stringify(body);
  const res = await fetch(url, opts);
  const payload = await res.json().catch(() => null);
  if (!payload || typeof payload.code !== "number") throw new Error("存储服务响应异常");
  if (payload.code !== 0) throw new Error(payload.msg || "存储服务请求失败");
  return payload.data;
}

/* ---------------- OSS ---------------- */

/** 申请预签名上传地址；OSS 未配置时返回 { storage: "local" } */
export async function getUploadPolicy({ patientId, kind, name, size, mime }) {
  return apiRequest("/api/doctor/media/upload-url", {
    method: "POST",
    body: { patientId, kind, name, size, mime },
  });
}

/** 取文件的签名访问地址；本地模式返回空串 */
export async function getAccessUrl(mediaId) {
  const data = await apiRequest(`/api/doctor/media/${mediaId}/url`);
  return data?.url || "";
}

/** 用预签名 URL 直传（XHR 以获取进度；签名时的 Content-Type 必须原样携带） */
export function putToOss(uploadUrl, signedHeaders, blob, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("PUT", uploadUrl, true);
    const headers = signedHeaders || {};
    Object.entries(headers).forEach(([k, v]) => xhr.setRequestHeader(k, v));
    if (!Object.keys(headers).some((k) => k.toLowerCase() === "content-type") && blob.type) {
      xhr.setRequestHeader("Content-Type", blob.type);
    }
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) resolve(true);
      else reject(new Error(`上传失败（HTTP ${xhr.status}）${xhr.responseText ? "：" + xhr.responseText.slice(0, 120) : ""}`));
    };
    xhr.onerror = () => reject(new Error("上传失败：网络异常或跨域被拦截"));
    xhr.ontimeout = () => reject(new Error("上传超时，请重试"));
    xhr.timeout = 10 * 60 * 1000;
    xhr.send(blob);
  });
}

/* ---------------- 对外统一接口 ---------------- */

/**
 * 保存文件。
 * @param {string} key 前端生成的本地 key（仅本地模式使用；OSS 模式忽略）
 * @param {Blob} blob
 * @param {{ patientId:number, kind:string, name:string, onProgress?:Function }} meta
 * @returns {Promise<{fileKey:string, storage:"oss"|"local"}>}
 */
export async function putFile(key, blob, meta = {}) {
  let policy = { storage: "local" };
  try {
    policy = await getUploadPolicy({
      patientId: meta.patientId,
      kind: meta.kind,
      name: meta.name || key,
      size: blob.size,
      mime: blob.type || "application/octet-stream",
    });
  } catch (e) {
    /* 后端不可达或未配置 OSS：回退本地 */
    console.warn("[filestore] 预签名申请失败，回退本地存储：", e.message);
  }
  if (policy?.storage === "oss" && policy.uploadUrl) {
    await putToOss(policy.uploadUrl, policy.signedHeaders, blob, meta.onProgress);
    return { fileKey: policy.objectKey, storage: "oss" };
  }
  await localPut(key, blob);
  return { fileKey: key, storage: "local" };
}

/** 读取文件为 Blob（OSS 模式经签名 URL 拉取；本地模式读 IndexedDB） */
export async function getFile(key, mediaId) {
  if (mediaId) {
    try {
      const url = await getAccessUrl(mediaId);
      if (url) {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`读取失败（HTTP ${res.status}）`);
        return await res.blob();
      }
    } catch (e) {
      console.warn("[filestore] 签名读取失败，尝试本地：", e.message);
    }
  }
  return localGet(key);
}

export async function removeFile(key, mediaId) {
  /* OSS 对象由后端 DELETE 接口联动删除；前端只需清理本地副本 */
  return localRemove(key);
}

/** 生成对象 URL（调用方负责 revoke） */
export async function objectUrl(key, mediaId) {
  const blob = await getFile(key, mediaId);
  return blob ? URL.createObjectURL(blob) : "";
}

/** 下载到本地（OSS 模式直接打开签名 URL；失败回退 Blob 下载） */
export async function downloadFile(key, filename, mediaId) {
  let fallback = true;
  if (mediaId) {
    try {
      const url = await getAccessUrl(mediaId);
      if (url) {
        const a = document.createElement("a");
        a.href = url;
        a.download = filename || "download";
        a.target = "_blank";
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
        fallback = false;
      }
    } catch (e) {
      console.warn("[filestore] 签名下载失败，回退 Blob 下载：", e.message);
    }
  }
  if (!fallback) return;
  const blob = await localGet(key);
  if (!blob) throw new Error("文件不存在或已被清理");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename || "download";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

/** 估算占用（字节）——仅本地存储部分 */
export async function usage() {
  if (!navigator.storage?.estimate) return null;
  try {
    const est = await navigator.storage.estimate();
    return { usage: est.usage || 0, quota: est.quota || 0 };
  } catch {
    return null;
  }
}

/** 当前是否为 OSS 存储模式（由列表接口的 storage 字段判断） */
export function isOssStorage(storage) {
  return storage === "oss";
}

export async function clearFiles() {
  await tx("readwrite", (store) => store.clear());
  return true;
}
