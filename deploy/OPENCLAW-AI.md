# AI 助手对接 OpenClaw 智能体

会员端右下角悬浮机器人「余小弦」当前使用**本地规则回答**（可离线演示）。配置以下环境变量后，
后端会自动切换到 OpenClaw 智能体，前端**无需任何改动**。

## 1. 切换成 OpenClaw

```bash
export AI_MODE=openclaw
export OPENCLAW_BASE_URL=https://your-openclaw-host
export OPENCLAW_AGENT_ID=agt_xxxxxx
export OPENCLAW_API_KEY=sk_xxxxxx
# 可选
export OPENCLAW_PATH='/v1/agents/{agentId}/chat'   # 支持 {agentId} 占位
export OPENCLAW_TIMEOUT_MS=20000
export AI_NAME=余小弦
export AI_AVATAR=/assets/ai-robot.webp

cd dental-server && ./restart.sh
```

## 2. 后端调用契约

**请求**（`POST {BASE_URL}{PATH}`，`Authorization: Bearer {API_KEY}`）

```json
{
  "agentId": "agt_xxxxxx",
  "sessionId": "s_c36a4817a9f341409c02",
  "input": { "type": "text", "text": "洗牙多少钱" },
  "attachments": [],
  "history": [
    { "role": "user", "content": "你们地址在哪" },
    { "role": "assistant", "content": "诊所地址：..." }
  ],
  "context": { "patientId": 1, "channel": "member-h5", "locale": "zh-CN" },
  "stream": false
}
```

**响应**（兼容以下任一结构，按顺序识别）

| 字段 | 说明 |
| --- | --- |
| `reply` | 最简形式，直接给答案文本 |
| `output.text` | 智能体标准输出 |
| `data.reply` | 包一层 data |
| `choices[0].message.content` | OpenAI 风格 |

可选 `suggestions: ["...", "..."]` 用于渲染底部快捷追问。

## 3. 多模态（后续开放）

`features` 已预留 `image / video / audio / stream` 开关；开放时：

1. 前端在输入区加附件按钮，把文件上传后得到 URL；
2. `POST /api/member/ai/chat` 增加 `attachments: [{type:"image", url:"..."}]`；
3. 后端把 `attachments` 原样透传给智能体，`input.type` 改为对应类型；
4. 如需流式，`stream=true` + SSE，前端已有消息渲染骨架，改成增量 append 即可。

## 4. 数据存储

| 表 | 内容 |
| --- | --- |
| `ai_session` | 会话（session_key / patient_id / payload 内含 messages 数组） |

会话按患者隔离：`GET /api/member/ai/history?sessionId=` 只返回本人会话。

## 5. 降级策略

- 未配置 `OPENCLAW_*` → 自动使用本地规则回答；
- 智能体超时或报错 → 后端记录 WARN 日志，**回退本地回答**并在开头注明，前端不会白屏；
- 前端请求失败 → 气泡内提示「暂时没连上服务」，可继续重试。

## 6. 自测

```bash
TOKEN=$(curl -s -X POST http://127.0.0.1:8080/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"username":"13800000001","password":"Patient@123"}' | \
  python3 -c 'import sys,json;print(json.load(sys.stdin)["data"]["token"])')

curl -s http://127.0.0.1:8080/api/member/ai/config -H "Authorization: Bearer $TOKEN"
curl -s -X POST http://127.0.0.1:8080/api/member/ai/chat \
  -H "Content-Type: application/json" -H "Authorization: Bearer $TOKEN" \
  -d '{"message":"你们诊所地址在哪？"}'
```

---

# 医护端：AI 智能整理病历

> **V2.43/2.44 起**，病历 AI 主方案改为 OpenAI 兼容 Chat Completions（项目根目录 `.env.ai`，`AI_CASE_MODE=openai`），支持 AI 辅助诊断与归档 PDF 导出；下面的 OpenClaw 配置仅作兼容保留。新配置与接口见根目录 `README.md`、`dental-server/README.md` 与 PRD 16.32。

除了会员问答，医生端「新增病例」还有一个**病历整理智能体**，可复用同一个 OpenClaw 服务，也可单独指定 agent。

## 1. 配置

```bash
export AI_MODE=openclaw                  # 或单独设 AI_CASE_MODE=openclaw
export OPENCLAW_CASE_AGENT_ID=agt_case   # 病历专用 agent，留空复用通用 agent
export OPENCLAW_CASE_PATH='/v1/agents/{agentId}/case-optimize'
export OPENCLAW_CASE_SYNC_PATH='/v1/agents/{agentId}/knowledge'
```

## 2. 整理请求（`case-optimize`）

```json
{
  "agentId": "agt_case",
  "task": "case-optimize",
  "doctorId": 1,
  "patient": { "id": 1, "name": "王小明", "age": 33, "allergy": "青霉素过敏" },
  "visitDate": "2026-12-01",
  "fields": {
    "chiefComplaint": "右下后牙冷热刺激痛3天 夜间加重",
    "pastHistory": "高血压5年 规律服药",
    "diagnosis": "36牙慢性牙髓炎",
    "clinicalDiagnosis": "36牙合面深龋 探及穿髓点 冷测激发痛++",
    "treatmentPlan": "局麻下36牙根管治疗;术后1周评估;全瓷冠修复",
    "advice": ""
  },
  "templates": ["初诊病历", "复诊记录", "术后随访"],
  "returnAnalysis": true,
  "locale": "zh-CN"
}
```

**期望响应**

```json
{
  "fields": {
    "chiefComplaint": "……",
    "pastHistory": "……",
    "clinicalDiagnosis": "……",
    "treatmentPlan": "1. ……\n2. ……",
    "advice": "……"
  },
  "analysis": {
    "completeness": 90,
    "template": "初诊病历",
    "impression": ["主诊断倾向：……", "需与……鉴别"],
    "risks": ["……"],
    "suggestions": ["……"],
    "checks": [{ "name": "主诉症状", "ok": true, "weight": 20 }]
  }
}
```

> 缺字段时后端会自动补默认值；`analysis` 缺失时前端只展示字段对比。

## 3. 知识沉淀（`knowledge`）

**自动触发**：病例归档（`status=ARCHIVED`）后由后端调用，医生无需操作。

```json
{
  "caseId": 13,
  "doctorId": 1,
  "patientAge": 33,
  "allergy": "青霉素过敏",
  "chiefComplaint": "……",
  "pastHistory": "……",
  "diagnosis": "……",
  "clinicalDiagnosis": "……",
  "treatmentPlan": "……",
  "advice": "……",
  "visitDate": "2026-12-01",
  "source": "clinic-case",
  "at": "2026-12-01T22:20:00+08:00"
}
```

未配置智能体时走 `queue` 模式：只在 `op_log` 记一条 `module=病例AI / action=SYNC_KNOWLEDGE`，
后续可基于该日志批量重放，不会丢数据。

## 4. 降级

- 整理超时/报错 → 返回本地模板结果，前端顶部显示黄色提示「智能体暂不可用」；
- 沉淀失败 → 不阻断归档，日志标记「推送失败待重试」。

## 5. 后续可扩展

| 方向 | 做法 |
| --- | --- |
| 批量重放沉淀 | 定时任务扫描 `op_log` 中「推送失败待重试」的记录重新推送 |
| 知识库检索 | 新增 `POST /api/doctor/ai/case-suggest`，用历史病例做相似诊断推荐 |
| 病历质控 | 用 `analysis.checks` 做归档前必填校验的进阶版本 |
| 多模板选择 | 前端已有 `templates` 列表，可让医生手动指定模板 |
