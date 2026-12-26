/* ===========================================================
   seed.js — 演示种子数据（首次打开自动注入）
   =========================================================== */
import { KEYS, SCHEMA_VERSION, broadcast, transaction, write, read } from "./store.js";
import { addDays, sha256, toDateStr } from "./format.js";
import { CLINIC, CBCT_URL } from "./config.js";

const DEPARTMENTS = [
  { id: 1, name: "牙体牙髓科", code: "ENDO", desc: "龋病、牙髓病、根尖周病" },
  { id: 2, name: "正畸科", code: "ORTHO", desc: "牙齿排列不齐、咬合异常" },
  { id: 3, name: "种植科", code: "IMPL", desc: "缺牙修复、即刻种植" },
  { id: 4, name: "修复科", code: "PROS", desc: "冠桥、贴面、活动义齿" },
  { id: 5, name: "儿牙科", code: "PEDO", desc: "儿童龋齿、窝沟封闭" },
  { id: 6, name: "口腔外科", code: "SURG", desc: "拔牙、颌面小手术" },
];

const DOCTORS = [
  {
    id: 1,
    username: "doctor1",
    gender: 1,
    birthday: "1984-03-12",
    name: "王建国",
    deptId: 1,
    title: "主任医师",
    education: "硕士",
    years: 12,
    specialty: ["显微根管", "根管再治疗", "嵌体修复"],
    intro:
      "从事牙体牙髓临床工作 12 年，擅长复杂根管再治疗与显微根管治疗，累计完成根管治疗 8000 余例。诊疗风格细致耐心，注重保存天然牙。",
    active: true,
  },
  {
    id: 2,
    username: "doctor2",
    gender: 2,
    birthday: "1988-07-05",
    name: "李婉",
    deptId: 2,
    title: "副主任医师",
    education: "硕士",
    years: 9,
    specialty: ["隐形矫正", "青少年正畸", "早期干预"],
    intro:
      "专注青少年与成人错颌畸形矫治，擅长隐适美隐形矫正方案设计，注重面型与咬合的协调改善。",
    active: true,
  },
  {
    id: 3,
    username: "doctor3",
    gender: 1,
    birthday: "1990-11-22",
    name: "陈默",
    deptId: 3,
    title: "主治医师",
    education: "本科",
    years: 7,
    specialty: ["即刻种植", "全口种植", "骨增量"],
    intro: "擅长单颗/多颗缺失牙的即刻种植与全口重建，熟悉数字化导板种植流程。",
    active: true,
  },
  {
    id: 4,
    username: "doctor4",
    gender: 2,
    birthday: "1992-04-18",
    name: "周慧",
    deptId: 4,
    title: "主治医师",
    education: "硕士",
    years: 6,
    specialty: ["全瓷冠", "美学贴面", "嵌体"],
    intro: "专注前牙美学修复与微创修复，擅长全瓷冠、超薄贴面的色彩与形态设计。",
    active: true,
  },
  {
    id: 5,
    username: "doctor5",
    gender: 1,
    birthday: "1996-09-30",
    name: "赵一鸣",
    deptId: 1,
    title: "医师",
    education: "本科",
    years: 3,
    specialty: ["龋齿充填", "洁牙", "儿童防龋"],
    intro: "擅长龋齿充填、超声波洁治与儿童防龋处理，沟通耐心，适合首次就诊患者。",
    active: true,
  },
  {
    id: 6,
    username: "doctor6",
    gender: 2,
    birthday: "1986-01-15",
    name: "孙霖",
    deptId: 5,
    title: "副主任医师",
    education: "硕士",
    years: 8,
    specialty: ["儿童龋齿", "窝沟封闭", "乳牙预成冠"],
    intro: "儿童口腔专科医师，擅长低龄儿童行为引导与舒适化治疗。",
    active: false,
  },
];

const PATIENTS = [
  { id: 1, name: "王小明", phone: "13800000001", gender: 1, birthday: "1993-04-18", allergy: "青霉素过敏", history: "高血压 5 年，规律服药", source1: "网络咨询" },
  { id: 2, name: "林小雨", phone: "13800000002", gender: 2, birthday: "1996-09-02", allergy: "无", history: "无特殊", source1: "朋友介绍" },
  { id: 3, name: "陈子豪", phone: "13800000003", gender: 1, birthday: "1988-12-11", allergy: "无", history: "2 型糖尿病，控制良好", source1: "诊所网站" },
  { id: 4, name: "张丽", phone: "13800000004", gender: 2, birthday: "1982-06-25", allergy: "磺胺类过敏", history: "无特殊", source1: "线上平台" },
  { id: 5, name: "刘洋", phone: "13800000005", gender: 1, birthday: "1999-03-07", allergy: "无", history: "无特殊", source1: "路过" },
  { id: 6, name: "黄蓉", phone: "13800000006", gender: 2, birthday: "1991-11-30", allergy: "无", history: "偏头痛", source1: "地图" },
  { id: 7, name: "吴磊", phone: "13800000007", gender: 1, birthday: "1985-08-14", allergy: "无", history: "无特殊", source1: "家住附近" },
  { id: 8, name: "郑爽", phone: "13800000008", gender: 2, birthday: "2001-01-22", allergy: "无", history: "无特殊", source1: "网络咨询" },
  { id: 9, name: "何静", phone: "13800000009", gender: 2, birthday: "1979-10-05", allergy: "无", history: "骨质疏松", source1: "朋友介绍" },
  { id: 10, name: "高远", phone: "13800000010", gender: 1, birthday: "1994-07-19", allergy: "无", history: "无特殊", source1: "线上平台" },
  { id: 11, name: "徐婷", phone: "13800000011", gender: 2, birthday: "1997-05-08", allergy: "花粉过敏", history: "无特殊", source1: "路过" },
  { id: 12, name: "马超", phone: "13800000012", gender: 1, birthday: "1990-02-27", allergy: "无", history: "无特殊", source1: "网络咨询" },
];

const SLOT_TIMES = [
  ["09:00", "09:30"],
  ["09:30", "10:00"],
  ["10:00", "10:30"],
  ["14:00", "14:30"],
  ["14:30", "15:00"],
  ["15:00", "15:30"],
];

const PURPOSES = ["检查", "洗牙", "补牙", "拔牙", "正畸咨询", "种植咨询", "复诊", "其他"];

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function apptNo(date, seq) {
  return `AP${date.replace(/-/g, "").slice(2)}${String(seq).padStart(4, "0")}`;
}

function caseNo(date, seq) {
  return `MC${date.replace(/-/g, "").slice(2)}${String(seq).padStart(4, "0")}`;
}

/** 生成全部演示数据 */

/* ---------------- 经营账房 ---------------- */
const FINANCE_CATEGORIES = [
  { id: 1, type: "INCOME", name: "洗牙", color: "#00BFA5", sort: 1, status: 1, builtin: 1 },
  { id: 2, type: "INCOME", name: "拔牙", color: "#2196F3", sort: 2, status: 1, builtin: 1 },
  { id: 3, type: "INCOME", name: "镶牙", color: "#22D3EE", sort: 3, status: 1, builtin: 1 },
  { id: 4, type: "INCOME", name: "全瓷牙", color: "#12B76A", sort: 4, status: 1, builtin: 1 },
  { id: 5, type: "INCOME", name: "根管治疗", color: "#FF9800", sort: 5, status: 1, builtin: 1 },
  { id: 6, type: "INCOME", name: "种植", color: "#7C5CFF", sort: 6, status: 1, builtin: 1 },
  { id: 7, type: "INCOME", name: "正畸", color: "#F4557A", sort: 7, status: 1, builtin: 1 },
  { id: 8, type: "INCOME", name: "检查", color: "#6B7C8D", sort: 8, status: 1, builtin: 1 },
  { id: 9, type: "INCOME", name: "其他收入", color: "#9AA8B8", sort: 9, status: 1, builtin: 1 },
  { id: 20, type: "INCOME", name: "补牙", color: "#14B8A6", sort: 10, status: 1, builtin: 1 },
  { id: 21, type: "INCOME", name: "牙周治疗", color: "#0EA5E9", sort: 11, status: 1, builtin: 1 },
  { id: 22, type: "INCOME", name: "美白", color: "#F472B6", sort: 12, status: 1, builtin: 1 },
  { id: 11, type: "EXPENSE", name: "房租", color: "#2196F3", isFixed: 1, sort: 1, status: 1, builtin: 1 },
  { id: 12, type: "EXPENSE", name: "水电", color: "#22D3EE", isFixed: 1, sort: 2, status: 1, builtin: 1 },
  { id: 13, type: "EXPENSE", name: "人工成本", color: "#00BFA5", isFixed: 1, sort: 3, status: 1, builtin: 1 },
  { id: 14, type: "EXPENSE", name: "医疗器械", color: "#7C5CFF", sort: 4, status: 1, builtin: 1 },
  { id: 15, type: "EXPENSE", name: "口腔医用耗材", color: "#FF9800", sort: 5, status: 1, builtin: 1 },
  { id: 16, type: "EXPENSE", name: "营销推广", color: "#F4557A", sort: 6, status: 1, builtin: 1 },
  { id: 17, type: "EXPENSE", name: "其他支出", color: "#9AA8B8", sort: 7, status: 1, builtin: 1 },
];

const FINANCE_ITEMS = [
  { id: 1, name: "超声波洁牙", categoryId: 1, price: 198, unit: "次" },
  { id: 2, name: "喷砂抛光", categoryId: 1, price: 120, unit: "次" },
  { id: 3, name: "普通拔牙", categoryId: 2, price: 300, unit: "颗" },
  { id: 4, name: "阻生齿拔除", categoryId: 2, price: 800, unit: "颗" },
  { id: 5, name: "烤瓷冠", categoryId: 3, price: 1200, unit: "颗" },
  { id: 6, name: "全瓷冠", categoryId: 4, price: 2800, unit: "颗" },
  { id: 7, name: "根管治疗（前牙）", categoryId: 5, price: 1200, unit: "次" },
  { id: 8, name: "根管治疗（磨牙）", categoryId: 5, price: 1800, unit: "次" },
  { id: 9, name: "种植牙", categoryId: 6, price: 9800, unit: "颗" },
  { id: 10, name: "隐形矫正", categoryId: 7, price: 12000, unit: "例" },
  { id: 11, name: "口腔检查", categoryId: 8, price: 50, unit: "次" },
  { id: 12, name: "窝沟封闭", categoryId: 9, price: 120, unit: "颗" },
  { id: 13, name: "树脂充填（补牙）", categoryId: 20, price: 680, unit: "颗" },
  { id: 14, name: "儿童全口涂氟", categoryId: 9, price: 200, unit: "次" },
  { id: 15, name: "龈下刮治（牙周）", categoryId: 21, price: 1200, unit: "次" },
  { id: 16, name: "冷光美白", categoryId: 22, price: 1800, unit: "次" },
  { id: 17, name: "金属自锁托槽矫正", categoryId: 7, price: 15800, unit: "例" },
  { id: 18, name: "瓷贴面修复", categoryId: 3, price: 3600, unit: "颗" },
  { id: 19, name: "活动义齿修复", categoryId: 3, price: 3200, unit: "副" },
];

const FINANCE_RECURRING = [
  { id: 1, type: "EXPENSE", categoryId: 11, amount: 12000, dayOfMonth: 1, counterparty: "阳光大厦物业", enabled: 1, lastGeneratedMonth: "" },
  { id: 2, type: "EXPENSE", categoryId: 12, amount: 1800, dayOfMonth: 5, counterparty: "国家电网", enabled: 1, lastGeneratedMonth: "" },
  { id: 3, type: "EXPENSE", categoryId: 13, amount: 38000, dayOfMonth: 10, counterparty: "员工工资", enabled: 1, lastGeneratedMonth: "" },
];


const FINANCE_CONSUMABLE_CATS = [
  "一次性用品",
  "麻醉",
  "洁牙",
  "充填修复",
  "根管",
  "修复",
  "种植",
  "正畸",
  "儿童预防",
  "牙周",
  "美白",
  "消毒",
  "其他",
];

/* ---------------- 口腔医用耗材库 ---------------- */
const FINANCE_CONSUMABLES = [
  { id: 1, name: "一次性口腔器械盒", spec: "检查盘/口镜/探针/镊子", unit: "套", unitPrice: 3.5, stockQty: 300, allowDecimal: 0, category: "一次性用品", categories: ["一次性用品"] },
  { id: 2, name: "一次性医用手套", spec: "丁腈 M/L", unit: "副", unitPrice: 0.8, stockQty: 600, allowDecimal: 0, category: "一次性用品", categories: ["一次性用品"] },
  { id: 3, name: "医用外科口罩", spec: "独立包装", unit: "只", unitPrice: 0.6, stockQty: 800, allowDecimal: 0, category: "一次性用品", categories: ["一次性用品"] },
  { id: 4, name: "吸唾管", spec: "可弯", unit: "根", unitPrice: 0.4, stockQty: 600, allowDecimal: 0, category: "一次性用品", categories: ["一次性用品"] },
  { id: 5, name: "一次性治疗巾", spec: "45×60cm", unit: "张", unitPrice: 1.2, stockQty: 300, allowDecimal: 0, category: "一次性用品", categories: ["一次性用品"] },
  { id: 6, name: "棉球", spec: "500g", unit: "包", unitPrice: 2.5, stockQty: 200, allowDecimal: 1, category: "一次性用品", categories: ["一次性用品"] },
  { id: 7, name: "一次性注射器", spec: "5ml", unit: "支", unitPrice: 1.5, stockQty: 300, allowDecimal: 0, category: "一次性用品", categories: ["一次性用品"] },
  { id: 8, name: "阿替卡因肾上腺素注射液", spec: "1.7ml/支", unit: "支", unitPrice: 12, stockQty: 200, allowDecimal: 0, category: "麻醉", categories: ["麻醉"] },
  { id: 9, name: "超声洁牙工作尖", spec: "龈上/龈下", unit: "个", unitPrice: 35, stockQty: 40, allowDecimal: 0, category: "洁牙", categories: ["洁牙"] },
  { id: 10, name: "抛光膏", spec: "无氟", unit: "支", unitPrice: 28, stockQty: 30, allowDecimal: 1, category: "洁牙", categories: ["洁牙"] },
  { id: 11, name: "喷砂粉", spec: "碳酸氢钠", unit: "瓶", unitPrice: 45, stockQty: 20, allowDecimal: 1, category: "洁牙", categories: ["洁牙"] },
  { id: 12, name: "光固化复合树脂", spec: "A2/A3 4g", unit: "支", unitPrice: 180, stockQty: 60, allowDecimal: 1, category: "充填修复", categories: ["充填修复"] },
  { id: 13, name: "牙釉质酸蚀剂", spec: "37% 磷酸", unit: "支", unitPrice: 25, stockQty: 40, allowDecimal: 1, category: "充填修复", categories: ["充填修复"] },
  { id: 14, name: "牙科粘接剂", spec: "第五代", unit: "瓶", unitPrice: 160, stockQty: 30, allowDecimal: 1, category: "充填修复", categories: ["充填修复"] },
  { id: 15, name: "成形片", spec: "邻面成形", unit: "盒", unitPrice: 60, stockQty: 25, allowDecimal: 1, category: "充填修复", categories: ["充填修复"] },
  { id: 16, name: "玻璃离子水门汀", spec: "粉液对装", unit: "盒", unitPrice: 130, stockQty: 20, allowDecimal: 1, category: "充填修复", categories: ["充填修复"] },
  { id: 17, name: "机用根管锉", spec: "镍钛各型号", unit: "盒", unitPrice: 220, stockQty: 30, allowDecimal: 1, category: "根管", categories: ["根管"] },
  { id: 18, name: "根管冲洗液（次氯酸钠）", spec: "3%", unit: "瓶", unitPrice: 30, stockQty: 40, allowDecimal: 1, category: "根管", categories: ["根管"] },
  { id: 19, name: "牙胶尖", spec: "0.2/0.4 锥度", unit: "盒", unitPrice: 45, stockQty: 35, allowDecimal: 1, category: "根管", categories: ["根管"] },
  { id: 20, name: "根管封闭剂", spec: "树脂型", unit: "支", unitPrice: 120, stockQty: 25, allowDecimal: 1, category: "根管", categories: ["根管"] },
  { id: 21, name: "橡皮障", spec: "6×6 套装", unit: "盒", unitPrice: 55, stockQty: 30, allowDecimal: 1, category: "根管", categories: ["根管"] },
  { id: 22, name: "吸潮纸尖", spec: "各型号", unit: "盒", unitPrice: 26, stockQty: 30, allowDecimal: 1, category: "根管", categories: ["根管"] },
  { id: 23, name: "藻酸盐印模材料", spec: "1kg", unit: "袋", unitPrice: 60, stockQty: 30, allowDecimal: 1, category: "修复", categories: ["修复"] },
  { id: 24, name: "硅橡胶印模材料", spec: "重体+轻体", unit: "套", unitPrice: 260, stockQty: 15, allowDecimal: 1, category: "修复", categories: ["修复"] },
  { id: 25, name: "临时冠材料", spec: "双组份", unit: "套", unitPrice: 90, stockQty: 20, allowDecimal: 1, category: "修复", categories: ["修复"] },
  { id: 26, name: "全瓷冠（加工）", spec: "二氧化锆", unit: "颗", unitPrice: 800, stockQty: 50, allowDecimal: 0, category: "修复", categories: ["修复"] },
  { id: 27, name: "瓷贴面（加工）", spec: "铸瓷", unit: "颗", unitPrice: 900, stockQty: 30, allowDecimal: 0, category: "修复", categories: ["修复"] },
  { id: 28, name: "种植体", spec: "4.0×10mm", unit: "颗", unitPrice: 3200, stockQty: 20, allowDecimal: 0, category: "种植", categories: ["种植"] },
  { id: 29, name: "种植基台", spec: "标准/个性化", unit: "个", unitPrice: 900, stockQty: 20, allowDecimal: 0, category: "种植", categories: ["种植"] },
  { id: 30, name: "骨粉", spec: "0.25g/瓶", unit: "瓶", unitPrice: 1200, stockQty: 15, allowDecimal: 1, category: "种植", categories: ["种植"] },
  { id: 31, name: "胶原膜", spec: "15×20mm", unit: "张", unitPrice: 1500, stockQty: 10, allowDecimal: 1, category: "种植", categories: ["种植"] },
  { id: 32, name: "金属自锁托槽", spec: "全口套装", unit: "套", unitPrice: 1200, stockQty: 15, allowDecimal: 0, category: "正畸", categories: ["正畸"] },
  { id: 33, name: "正畸弓丝", spec: "镍钛圆丝/方丝", unit: "套", unitPrice: 300, stockQty: 20, allowDecimal: 1, category: "正畸", categories: ["正畸"] },
  { id: 34, name: "隐形矫治器（加工）", spec: "全口方案", unit: "套", unitPrice: 6800, stockQty: 10, allowDecimal: 0, category: "正畸", categories: ["正畸"] },
  { id: 35, name: "窝沟封闭剂", spec: "光固化", unit: "支", unitPrice: 90, stockQty: 25, allowDecimal: 1, category: "儿童预防", categories: ["儿童预防"] },
  { id: 36, name: "氟保护漆", spec: "含氟 5%", unit: "支", unitPrice: 85, stockQty: 20, allowDecimal: 1, category: "儿童预防", categories: ["儿童预防"] },
  { id: 37, name: "牙周刮治器", spec: "Gracey 套装", unit: "把", unitPrice: 260, stockQty: 10, allowDecimal: 0, category: "牙周", categories: ["牙周"] },
  { id: 38, name: "冷光美白剂", spec: "全口套装", unit: "套", unitPrice: 380, stockQty: 12, allowDecimal: 1, category: "美白", categories: ["美白"] },
  { id: 39, name: "可吸收缝线", spec: "3-0/4-0", unit: "包", unitPrice: 30, stockQty: 20, allowDecimal: 1, category: "种植", categories: ["种植"] },
  { id: 40, name: "消毒酶洗液", spec: "1L", unit: "桶", unitPrice: 180, stockQty: 15, allowDecimal: 1, category: "消毒", categories: ["消毒"] },
  { id: 41, name: "烤瓷冠（加工）", spec: "钴铬合金", unit: "颗", unitPrice: 450, stockQty: 40, allowDecimal: 0, category: "修复", categories: ["修复"] },
  { id: 42, name: "正畸结扎丝/橡皮圈", spec: "混合装", unit: "盒", unitPrice: 40, stockQty: 20, allowDecimal: 1, category: "正畸", categories: ["正畸"] },
  { id: 43, name: "义齿基托树脂", spec: "粉+液", unit: "盒", unitPrice: 150, stockQty: 20, allowDecimal: 1, category: "修复", categories: ["修复"] },
  { id: 44, name: "人工牙", spec: "树脂牙各型号", unit: "盒", unitPrice: 120, stockQty: 20, allowDecimal: 1, category: "修复", categories: ["修复"] },
];

/* 诊疗项目 → 默认耗材清单（BOM） */
const FINANCE_BOMS = [
  { itemId: 1, lines: [[1, 1], [2, 2], [3, 1], [4, 1], [5, 1], [9, 1], [10, 0.1]] },
  { itemId: 2, lines: [[1, 1], [2, 1], [4, 1], [11, 0.1], [10, 0.1]] },
  { itemId: 3, lines: [[1, 1], [2, 2], [3, 1], [4, 1], [5, 1], [6, 0.2], [7, 1], [8, 1]] },
  { itemId: 4, lines: [[1, 1], [2, 2], [3, 1], [4, 1], [5, 1], [6, 0.2], [7, 1], [8, 2], [39, 0.2]] },
  { itemId: 5, lines: [[23, 0.2], [24, 0.5], [41, 1], [25, 0.2]] },
  { itemId: 6, lines: [[23, 0.2], [24, 0.5], [26, 1], [25, 0.2]] },
  { itemId: 7, lines: [[1, 1], [2, 2], [3, 1], [4, 1], [8, 1], [17, 0.2], [18, 0.2], [19, 0.2], [20, 0.1], [21, 0.2], [22, 0.2]] },
  { itemId: 8, lines: [[1, 1], [2, 2], [3, 1], [4, 1], [8, 1], [17, 0.4], [18, 0.2], [19, 0.2], [20, 0.1], [21, 0.2], [22, 0.2]] },
  { itemId: 9, lines: [[1, 1], [2, 2], [3, 1], [4, 1], [8, 2], [28, 1], [29, 1], [30, 0.3], [31, 0.3], [39, 0.5], [26, 1]] },
  { itemId: 10, lines: [[23, 0.2], [24, 0.3], [34, 1]] },
  { itemId: 11, lines: [[1, 1], [2, 1], [3, 1], [6, 0.1]] },
  { itemId: 12, lines: [[1, 1], [2, 1], [4, 1], [35, 0.1]] },
  { itemId: 13, lines: [[1, 1], [2, 2], [3, 1], [4, 1], [12, 0.2], [13, 0.1], [14, 0.1], [15, 0.2]] },
  { itemId: 14, lines: [[1, 1], [2, 1], [4, 1], [36, 0.1]] },
  { itemId: 15, lines: [[1, 1], [2, 2], [3, 1], [4, 1], [8, 1], [37, 1]] },
  { itemId: 16, lines: [[1, 1], [2, 1], [4, 1], [38, 0.5], [10, 0.1]] },
  { itemId: 17, lines: [[23, 0.2], [24, 0.3], [32, 1], [33, 0.5], [42, 0.3]] },
  { itemId: 18, lines: [[23, 0.2], [24, 0.3], [27, 1], [25, 0.2]] },
  { itemId: 19, lines: [[23, 0.2], [43, 0.3], [44, 0.2]] },
];

function buildFinance(today, rand) {
  const pad = (n) => String(n).padStart(2, "0");
  const d0 = new Date(`${today}T00:00:00`);
  const months = [];
  for (let i = 5; i >= 0; i--) {
    const dt = new Date(d0.getFullYear(), d0.getMonth() - i, 1);
    months.push({
      y: dt.getFullYear(),
      m: dt.getMonth() + 1,
      days: new Date(dt.getFullYear(), dt.getMonth() + 1, 0).getDate(),
    });
  }
  const payments = ["WECHAT", "WECHAT", "WECHAT", "ALIPAY", "ALIPAY", "CASH", "CARD", "TRANSFER"];
  const pick = (arr) => arr[Math.floor(rand() * arr.length)];
  const bills = [];
  const daySeq = {};
  let seq = 0;

  const add = (type, categoryId, amount, date, extra = {}) => {
    const n = (daySeq[date] = (daySeq[date] || 0) + 1);
    seq += 1;
    bills.push({
      id: seq,
      billNo: `FB${date.replace(/-/g, "")}${String(n).padStart(3, "0")}`,
      type,
      categoryId,
      amount: Math.round(Number(amount) * 100) / 100,
      occurredOn: date,
      paymentMethod: extra.paymentMethod || pick(payments),
      patientId: extra.patientId ?? null,
      doctorId: extra.doctorId ?? null,
      description: extra.description || "",
      counterparty: extra.counterparty || "",
      invoiceNo: extra.invoiceNo || "",
      source: "MANUAL",
      status: "NORMAL",
      voidReason: "",
      createdBy: 1,
      createdAt: `${date}T10:00:00`,
    });
  };

  months.forEach((mo, mi) => {
    const isCurrent = mi === months.length - 1;
    const lastDay = isCurrent ? Number(today.slice(-2)) : mo.days;
    const dateOf = (day) => `${mo.y}-${pad(mo.m)}-${pad(Math.min(day, lastDay))}`;
    const key = `${mo.y}-${pad(mo.m)}`;

    if (lastDay >= 1) add("EXPENSE", 11, 12000, dateOf(1), { counterparty: "阳光大厦物业", description: "门诊房租" });
    if (lastDay >= 5) add("EXPENSE", 12, 1800 + Math.round(rand() * 4) * 100, dateOf(5), { counterparty: "国家电网", description: "水电费" });
    if (lastDay >= 10) add("EXPENSE", 13, 42000, dateOf(10), { counterparty: "员工工资", description: "医护与前台工资" });

    /* 耗材：树脂、器械盘、根管材料等 */
    for (let k = 0; k < 5; k++) {
      add("EXPENSE", 15, 2500 + Math.round(rand() * 25) * 100, dateOf(2 + Math.floor(rand() * Math.max(1, lastDay - 2))), {
        counterparty: pick(["康泰齿科耗材", "华润医疗器械", "登士柏代理"]),
        description: pick(["树脂/粘接剂", "一次性器械盘", "根管锉与糊剂", "印模材料", "麻药与棉球"]),
      });
    }
    /* 义齿加工：计入耗材成本 */
    for (let k = 0; k < 2; k++) {
      add("EXPENSE", 15, 4500 + Math.round(rand() * 15) * 100, dateOf(6 + Math.floor(rand() * Math.max(1, lastDay - 6))), {
        counterparty: "现代齿科加工中心",
        description: pick(["全瓷冠/嵌体加工", "活动义齿加工", "种植导板加工"]),
      });
    }
    if (mi === 2 && lastDay >= 15) {
      add("EXPENSE", 14, 6800, dateOf(15), { counterparty: "西诺德设备", description: "综合治疗台配件更换" });
    }
    add("EXPENSE", 16, 3000 + Math.round(rand() * 15) * 100, dateOf(8), {
      counterparty: "本地点评推广",
      description: "点评/小红书探店投放",
    });
    add("EXPENSE", 17, 800 + Math.round(rand() * 8) * 100, dateOf(12), {
      counterparty: "物业/办公",
      description: "办公与杂项",
    });

    for (let day = 1; day <= lastDay; day++) {
      const count = 1 + Math.floor(rand() * 3);
      for (let k = 0; k < count; k++) {
        const item = pick(FINANCE_ITEMS);
        const qty = rand() < 0.18 ? 2 : 1;
        const discount = 0.85 + rand() * 0.15;
        const amount = Math.round((item.price * qty * discount) / 10) * 10;
        const date = `${mo.y}-${pad(mo.m)}-${pad(day)}`;
        add("INCOME", item.categoryId, amount, date, {
          patientId: 1 + Math.floor(rand() * 12),
          doctorId: 1 + Math.floor(rand() * 5),
          description: qty > 1 ? `${item.name} ×${qty}` : item.name,
        });
      }
    }
  });

  /* 少量作废样本，验证红冲与统计口径 */
  bills
    .filter((b) => b.type === "INCOME")
    .slice(24, 27)
    .forEach((b) => {
      b.status = "VOID";
      b.voidReason = "患者退费/重复记账";
    });

  return { categories: FINANCE_CATEGORIES, items: FINANCE_ITEMS, recurring: FINANCE_RECURRING, bills, consumables: FINANCE_CONSUMABLES, boms: FINANCE_BOMS };
}

async function build() {
  const today = toDateStr();
  const rand = mulberry32(20261117);
  const hq = await sha256("Patient@123");
  const hd = await sha256("Doctor@123");
  const ha = await sha256("Admin@123");
  const now = new Date().toISOString();

  /* ---------- 账户 ---------- */
  const users = [
    {
      id: 1,
      username: "admin",
      password: ha,
      role: "ADMIN",
      realName: "诊所管理员",
      phone: "057188886666",
      status: 1,
      isOwner: 1,
      remark: "系统内置账号",
      createdBy: null,
      lastLoginAt: now,
      createdAt: now,
    },
    {
      id: 20,
      username: "admin2",
      password: ha,
      role: "ADMIN",
      realName: "张敏",
      phone: "13800000000",
      status: 1,
      isOwner: 0,
      remark: "运营负责人",
      createdBy: 1,
      lastLoginAt: null,
      createdAt: now,
    },
    ...DOCTORS.map((d, i) => ({
      id: 2 + i,
      username: d.username,
      password: hd,
      role: "DOCTOR",
      realName: d.name,
      phone: `1390000000${i + 1}`,
      status: d.active ? 1 : 0,
      createdAt: now,
    })),
    ...PATIENTS.map((p, i) => ({
      id: 8 + i,
      username: p.phone,
      password: hq,
      role: "PATIENT",
      realName: p.name,
      phone: p.phone,
      status: 1,
      createdAt: now,
    })),
  ];

  const patientRows = PATIENTS.map((p) => ({
    id: p.id,
    userId: 7 + p.id,
    gender: p.gender,
    birthday: p.birthday,
    allergy: p.allergy,
    history: p.history,
    createdAt: now,
  }));

  const doctorRows = DOCTORS.map((d) => ({
    id: d.id,
    userId: 1 + d.id,
    deptId: d.deptId,
    title: d.title,
    education: d.education,
    years: d.years,
    specialty: d.specialty,
    intro: d.intro,
    status: d.active ? 1 : 0,
    sort: d.id,
    nation: "汉族",
    politics: d.id % 3 === 0 ? "党员" : "群众",
    gender: d.gender,
    birthday: d.birthday,
    idCard: `330106${d.birthday.replace(/-/g, "")}${String(1000 + d.id)}`,
    createdAt: now,
  }));

  /* ---------- 号源 ---------- */
  const schedules = [];
  let sid = 1;
  const scheduleIndex = new Map();
  const keyOf = (doctorId, date, start) => `${doctorId}|${date}|${start}`;

  function addSchedule(doctorId, date, start, end, opts = {}) {
    const s = {
      id: sid++,
      doctorId,
      date,
      start,
      end,
      slot: `${start}-${end}`,
      capacity: opts.capacity || 1,
      booked: opts.booked || 0,
      suspended: !!opts.suspended,
    };
    schedules.push(s);
    scheduleIndex.set(keyOf(doctorId, date, start), s);
    return s;
  }

  const suspended = new Set([
    `3|${addDays(today, 2)}|ALL`,
    `2|${addDays(today, 6)}|ALL`,
    `5|${addDays(today, 4)}|14:00`,
    `5|${addDays(today, 4)}|14:30`,
    `5|${addDays(today, 4)}|15:00`,
  ]);

  for (let day = 0; day < 7; day++) {
    const date = addDays(today, day);
    [1, 2, 3, 4, 5].forEach((doctorId) => {
      SLOT_TIMES.forEach(([start, end]) => {
        const isSuspended =
          suspended.has(`${doctorId}|${date}|ALL`) || suspended.has(`${doctorId}|${date}|${start}`);
        addSchedule(doctorId, date, start, end, { suspended: isSuspended });
      });
    });
  }

  /* ---------- 预约 ---------- */
  const appointments = [];
  let aid = 1;

  function addAppointment(data) {
    const no = apptNo(data.date, aid);
    const row = {
      id: aid,
      no,
      patientId: data.patientId,
      doctorId: data.doctorId,
      scheduleId: data.scheduleId ?? null,
      date: data.date,
      slot: data.slot,
      purpose: data.purpose || "检查",
      complaint: data.complaint || "",
      status: data.status,
      source: data.source || "ONLINE",
      cancelReason: data.cancelReason || "",
      cancelledBy: data.cancelledBy || "",
      createdAt: data.createdAt || now,
    };
    appointments.push(row);
    aid++;
    return row;
  }

  function futureAppt(patientId, doctorId, dayOffset, start, status, purpose, complaint) {
    const date = addDays(today, dayOffset);
    const s = scheduleIndex.get(keyOf(doctorId, date, start));
    if (!s || s.suspended || s.booked >= s.capacity) return null;
    s.booked += 1;
    return addAppointment({
      patientId,
      doctorId,
      scheduleId: s.id,
      date,
      slot: s.slot,
      purpose,
      complaint,
      status,
    });
  }

  /* 演示患者（id=1）的未来预约 */
  futureAppt(1, 1, 1, "10:00", "CONFIRMED", "补牙", "右下后牙补牙后复查，咬合略高。");
  futureAppt(1, 1, 2, "09:30", "PENDING", "复诊", "上次根管治疗后偶有酸胀，想复查一次。");
  futureAppt(1, 2, 3, "14:30", "CONFIRMED", "正畸咨询", "前牙不齐，想了解隐形矫正的方案和周期。");
  futureAppt(1, 3, 4, "09:00", "PENDING", "种植咨询", "右下缺失一颗磨牙，咨询种植方案。");

  /* 其他患者随机填充，制造真实密度 */
  schedules.forEach((s) => {
    if (s.suspended || s.booked >= s.capacity) return;
    if (s.date === today && s.start < "12:00" && new Date().getHours() >= 12) return;
    const r = rand();
    if (r > 0.17) return;
    const patientId = 2 + Math.floor(rand() * 11);
    const status = rand() < 0.55 ? "CONFIRMED" : "PENDING";
    s.booked += 1;
    addAppointment({
      patientId,
      doctorId: s.doctorId,
      scheduleId: s.id,
      date: s.date,
      slot: s.slot,
      purpose: PURPOSES[Math.floor(rand() * PURPOSES.length)],
      complaint: "按预约时间到店就诊。",
      status,
    });
  });

  /* 历史预约（含已完成 / 已取消 / 已拒绝 / 已过期） */
  const history = [
    { days: -30, doctorId: 1, start: "10:00", status: "COMPLETED", purpose: "补牙", complaint: "右下后牙冷热刺激痛 3 天。", patientId: 1 },
    { days: -60, doctorId: 1, start: "14:00", status: "COMPLETED", purpose: "复诊", complaint: "根管治疗后复查。", patientId: 1 },
    { days: -90, doctorId: 2, start: "09:30", status: "COMPLETED", purpose: "正畸咨询", complaint: "牙齿不齐，咨询矫正。", patientId: 1 },
    { days: -10, doctorId: 1, start: "09:00", status: "CANCELLED", purpose: "洗牙", complaint: "", cancelReason: "临时出差，改期再约", cancelledBy: "PATIENT", patientId: 1 },
    { days: -15, doctorId: 3, start: "14:30", status: "REJECTED", purpose: "种植咨询", complaint: "咨询种植。", cancelReason: "医生外出学习，暂停接诊", cancelledBy: "DOCTOR", patientId: 1 },
    { days: -3, doctorId: 1, start: "10:00", status: "EXPIRED", purpose: "检查", complaint: "例行检查。", patientId: 1 },
  ];

  history.forEach((h) => {
    const date = addDays(today, h.days);
    const end = SLOT_TIMES.find(([s]) => s === h.start)?.[1] || "10:30";
    const s = addSchedule(h.doctorId, date, h.start, end, { booked: 1 });
    addAppointment({
      patientId: h.patientId,
      doctorId: h.doctorId,
      scheduleId: s.id,
      date,
      slot: s.slot,
      purpose: h.purpose,
      complaint: h.complaint,
      status: h.status,
      cancelReason: h.cancelReason,
      cancelledBy: h.cancelledBy,
    });
  });

  /* 其他患者的历史完成记录（供后续医护端使用） */
  [2, 3, 4, 5, 6, 7].forEach((patientId, i) => {
    const date = addDays(today, -(12 + i * 9));
    const doctorId = 1 + (i % 4);
    const s = addSchedule(doctorId, date, "10:00", "10:30", { booked: 1 });
    addAppointment({
      patientId,
      doctorId,
      scheduleId: s.id,
      date,
      slot: s.slot,
      purpose: "复诊",
      complaint: "按期复诊。",
      status: "COMPLETED",
    });
  });

  /* ---------- 病例 ---------- */
  const cases = [];
  let cid = 1;
  function addCase(data) {
    const c = {
      id: cid,
      caseNo: caseNo(data.visitDate, cid),
      patientId: data.patientId,
      doctorId: data.doctorId,
      appointmentId: data.appointmentId || null,
      visitDate: data.visitDate,
      chiefComplaint: data.chiefComplaint,
      pastHistory: data.pastHistory || "",
      diagnosis: data.diagnosis,
      clinicalDiagnosis: data.clinicalDiagnosis || "",
      treatmentPlan: data.treatmentPlan,
      advice: data.advice || "",
      nextVisit: data.nextVisit || "",
      visitCount: data.visitCount || 1,
      status: data.status || "ARCHIVED",
      createdAt: data.visitDate + "T10:00:00.000Z",
    };
    cases.push(c);
    cid++;
    return c;
  }

  const p1 = (days) => addDays(today, days);
  addCase({
    patientId: 1,
    doctorId: 1,
    visitDate: p1(-90),
    chiefComplaint: "右下后牙遇冷热疼痛 3 天，夜间加重。",
    pastHistory: "高血压 5 年，规律服药；青霉素过敏。",
    diagnosis: "36 牙慢性牙髓炎",
    clinicalDiagnosis: "36 牙合面深龋，探及穿髓点，冷测激发痛（++），叩诊（±），松动度 0 度。",
    treatmentPlan: "1. 局麻下 36 牙根管治疗（预计 3 次）；2. 术后 1 周评估，行全瓷冠修复。",
    advice: "治疗期间避免患侧咀嚼硬物；如出现肿胀、发热请及时复诊；忌烟酒。",
    nextVisit: p1(-60) + " 14:00",
    visitCount: 1,
  });
  addCase({
    patientId: 1,
    doctorId: 1,
    visitDate: p1(-60),
    chiefComplaint: "根管治疗第二次复诊。",
    pastHistory: "高血压 5 年，规律服药；青霉素过敏。",
    diagnosis: "36 牙根管治疗中",
    clinicalDiagnosis: "36 牙根管已充填，根尖区无叩痛，牙龈无红肿。",
    treatmentPlan: "完成根管充填，观察 2 周后行冠修复。",
    advice: "两周内勿用患侧咀嚼；如临时充填物脱落请及时就诊。",
    nextVisit: p1(-30) + " 10:00",
    visitCount: 2,
  });
  addCase({
    patientId: 1,
    doctorId: 1,
    visitDate: p1(-30),
    chiefComplaint: "36 牙冠修复后复查。",
    pastHistory: "高血压 5 年，规律服药；青霉素过敏。",
    diagnosis: "36 牙根管治疗后",
    clinicalDiagnosis: "36 牙全瓷冠就位良好，边缘密合，咬合无高点。",
    treatmentPlan: "每年复查一次，注意口腔卫生。",
    advice: "使用牙线清洁邻面；避免咬硬壳类食物。",
    nextVisit: p1(4) + " 10:00",
    visitCount: 3,
  });
  addCase({
    patientId: 1,
    doctorId: 1,
    visitDate: toDateStr(),
    chiefComplaint: "36 牙冠修复后轻微咬合不适 2 天。",
    pastHistory: "高血压 5 年，规律服药；青霉素过敏。",
    diagnosis: "36 牙冠修复后咬合不适（待评估）",
    clinicalDiagnosis: "36 全瓷冠边缘密合，正中咬合略高约 0.2mm。",
    treatmentPlan: "调改咬合，观察 1 周；必要时重新取模。",
    advice: "近一周避免患侧咀嚼硬物。",
    nextVisit: "",
    status: "DRAFT",
  });
  addCase({
    patientId: 4,
    doctorId: 1,
    visitDate: addDays(toDateStr(), -1),
    chiefComplaint: "左上后牙咬物酸痛 3 天。",
    pastHistory: "磺胺类过敏；否认高血压、糖尿病。",
    diagnosis: "26 牙隐裂（待确认修复方案）",
    clinicalDiagnosis: "26 牙近中舌尖隐裂线，咬诊（+），冷测一过性敏感。",
    treatmentPlan: "拟全冠修复保护，观察 2 周后再定方案。",
    advice: "避免用患侧咬硬物。",
    status: "DRAFT",
  });
  addCase({
    patientId: 2,
    doctorId: 2,
    visitDate: p1(-45),
    chiefComplaint: "前牙不齐，要求改善美观。",
    diagnosis: "安氏 II 类错颌畸形",
    clinicalDiagnosis: "上下前牙拥挤 4mm，覆盖 4mm，磨牙远中关系。",
    treatmentPlan: "隐形矫正，预计 24 个月，每 8 周更换矫治器。",
    advice: "每日佩戴 22 小时以上；注意口腔清洁。",
    visitCount: 1,
  });
  addCase({
    patientId: 3,
    doctorId: 3,
    visitDate: p1(-21),
    chiefComplaint: "右下后牙缺失 2 年，要求修复。",
    diagnosis: "46 牙缺失",
    clinicalDiagnosis: "46 缺失，牙槽嵴宽度可，邻牙无倾斜。",
    treatmentPlan: "46 即刻种植 + 延期修复，术后 4 个月取模。",
    advice: "术后 24 小时冷敷；一周内软食。",
    visitCount: 1,
  });
  addCase({
    patientId: 4,
    doctorId: 1,
    visitDate: p1(-14),
    chiefComplaint: "左上后牙咀嚼无力 1 周。",
    diagnosis: "26 牙隐裂",
    clinicalDiagnosis: "26 牙近中舌尖隐裂线，咬诊（+），冷测一过性敏感。",
    treatmentPlan: "26 牙全冠修复保护，必要时根管治疗。",
    advice: "避免用患侧咬硬物；两周内复诊评估。",
    visitCount: 1,
  });
  addCase({
    patientId: 5,
    doctorId: 5,
    visitDate: p1(-7),
    chiefComplaint: "全口牙龈出血、口气重 3 个月。",
    diagnosis: "慢性牙周炎（中度）",
    clinicalDiagnosis: "全口 PD 3-5mm，BOP 阳性 42%，下前牙舌侧牙石 II 度。",
    treatmentPlan: "1. 全口洁治 + 抛光；2. 一月后复查，必要时分区刮治。",
    advice: "巴氏刷牙法，每日牙线；戒烟。",
    nextVisit: p1(23) + " 09:00",
    visitCount: 1,
  });
  addCase({
    patientId: 6,
    doctorId: 4,
    visitDate: p1(-11),
    chiefComplaint: "前牙缝隙大，影响美观。",
    diagnosis: "前牙散在间隙",
    clinicalDiagnosis: "11-21 之间间隙 2mm，牙龈健康。",
    treatmentPlan: "11、21 超薄瓷贴面修复。",
    advice: "贴面后避免啃咬硬物。",
    visitCount: 1,
  });
  addCase({
    patientId: 7,
    doctorId: 5,
    visitDate: p1(-5),
    chiefComplaint: "刷牙时牙龈出血 2 周。",
    diagnosis: "牙龈炎",
    clinicalDiagnosis: "全口牙龈边缘红肿，牙石 I 度。",
    treatmentPlan: "全口洁治，改善刷牙方式。",
    advice: "使用软毛牙刷，早晚各一次。",
    visitCount: 1,
  });
  addCase({
    patientId: 8,
    doctorId: 2,
    visitDate: p1(-40),
    chiefComplaint: "儿童乳牙排列拥挤。",
    diagnosis: "乳牙列拥挤",
    clinicalDiagnosis: "混合牙列早期，间隙不足 2mm。",
    treatmentPlan: "观察，必要时序列拔牙或扩弓。",
    advice: "半年复查一次。",
    visitCount: 1,
  });

  /* ---------- 公告 ---------- */
  const notices = [
    {
      id: 1,
      title: "11 月 20 日设备检修停诊通知",
      summary: "本周四全院设备例行检修，门诊暂停一天，已预约患者将电话改期。",
      content:
        "各位患者朋友：\n\n因全院口腔设备例行检修，11 月 20 日（周四）门诊暂停一天，当日不接待任何诊疗。\n\n已预约当天的患者，前台会在 24 小时内电话联系改期，您也可以直接在「我的预约」中自助改约其他时间。\n\n给您带来不便，敬请谅解。\n\n余弦度口腔诊所 · 前台\n2026-11-17",
      target: "ALL",
      status: "PUBLISHED",
      top: 1,
      publishAt: "2026-11-17 09:00",
      views: 128,
    },
    {
      id: 2,
      title: "王建国医生新增周六上午门诊",
      summary: "为方便上班族就诊，自本周起王医生增加周六 09:00–12:00 出诊。",
      content:
        "为方便上班族患者就诊，自本周起，王建国主任医师增加周六上午门诊（09:00–12:00），可预约根管治疗、嵌体修复等项目。\n\n号源有限，建议提前 3–5 天预约。",
      target: "ALL",
      status: "PUBLISHED",
      top: 0,
      publishAt: "2026-11-15 10:30",
      views: 86,
    },
    {
      id: 3,
      title: "冬季洗牙套餐上线",
      summary: "即日起至 12 月 31 日，超声波洁牙 + 抛光 + 口腔检查套餐 198 元。",
      content:
        "即日起至 12 月 31 日，会员专享冬季洁牙套餐：\n\n· 超声波洁治\n· 抛光\n· 全口口腔检查\n· 口腔卫生指导\n\n套餐价 198 元（原价 320 元），可在预约时选择「洗牙」。",
      target: "PATIENT",
      status: "PUBLISHED",
      top: 0,
      publishAt: "2026-11-12 14:00",
      views: 203,
    },
    {
      id: 4,
      title: "复诊提醒已上线，请留意首页提示",
      summary: "医生填写复诊时间后，首页会自动显示提醒，避免错过复查。",
      content:
        "为了方便大家按时复查，系统已上线「复诊提醒」：\n\n医生在病例中填写复诊时间后，您的首页会出现提醒卡片，点击即可直接预约该医生。\n\n如时间不便，也可以自行改约。",
      target: "PATIENT",
      status: "PUBLISHED",
      top: 0,
      publishAt: "2026-11-08 09:20",
      views: 64,
    },
    {
      id: 5,
      title: "关于就诊须知与停车指引",
      summary: "到店请提前 10 分钟签到，楼下 B1 可免费停车 2 小时。",
      content:
        "就诊须知：\n\n1. 请提前 10 分钟到店，在前台报预约手机号签到；\n2. 如需取消，请至少提前 2 小时操作；\n3. 陪同人员建议不超过 1 位。\n\n停车：大厦 B1 停车场，凭前台盖章可免费停车 2 小时。",
      target: "ALL",
      status: "PUBLISHED",
      top: 0,
      publishAt: "2026-11-01 08:00",
      views: 331,
    },
    {
      id: 6,
      title: "（草稿）12 月医生排班调整",
      summary: "内部草稿，尚未发布。",
      content: "12 月排班调整草案，待确认后发布。",
      target: "ALL",
      status: "DRAFT",
      top: 0,
      publishAt: "",
      views: 0,
    },
  ];

  const finance = buildFinance(today, rand);

  /* 用收入流水反推历史就诊记录，保证「营收 / 人次 / 客单价」口径一致 */
  const incomeBills = finance.bills.filter((b) => b.type === "INCOME" && b.status === "NORMAL");
  let apptId = Math.max(0, ...appointments.map((a) => a.id));
  const slots = ["09:00-09:30", "10:00-10:30", "14:00-14:30", "15:00-15:30"];
  incomeBills.forEach((b, i) => {
    const cat = finance.categories.find((c) => c.id === b.categoryId);
    apptId += 1;
    appointments.push({
      id: apptId,
      no: `AP${b.occurredOn.replace(/-/g, "")}${String(i + 1).padStart(4, "0")}`,
      patientId: b.patientId,
      doctorId: b.doctorId,
      scheduleId: null,
      date: b.occurredOn,
      slot: slots[i % slots.length],
      purpose: cat?.name || "复诊",
      complaint: "",
      status: "COMPLETED",
      source: "WALK_IN",
      createdAt: `${b.occurredOn}T08:00:00`,
      completedAt: `${b.occurredOn}T16:00:00`,
    });
  });

  return {
    [KEYS.META]: { schemaVersion: SCHEMA_VERSION, seededAt: now, version: "2.0.0" },
    [KEYS.CLINIC_PROFILE]: {
      name: CLINIC.name,
      address: CLINIC.address,
      phone: CLINIC.phone,
      hours: "周一至周日 09:00–18:00",
      cbctUrl: CBCT_URL,
      updatedAt: now,
    },
    [KEYS.USERS]: users,
    [KEYS.PATIENTS]: patientRows,
    [KEYS.DOCTORS]: doctorRows,
    [KEYS.DEPARTMENTS]: DEPARTMENTS,
    [KEYS.SCHEDULES]: schedules,
    [KEYS.APPOINTMENTS]: appointments,
    [KEYS.CASES]: cases,
    [KEYS.NOTICES]: notices,
    [KEYS.FINANCE_CATEGORIES]: finance.categories,
    [KEYS.FINANCE_ITEMS]: finance.items,
    [KEYS.FINANCE_BILLS]: finance.bills,
    [KEYS.FINANCE_RECURRING]: finance.recurring,
    [KEYS.FINANCE_CONSUMABLES]: finance.consumables,
    [KEYS.FINANCE_CONSUMABLE_CATS]: FINANCE_CONSUMABLE_CATS,
    [KEYS.MEDIA]: [],
    [KEYS.MEDIA_REPORTS]: [],
    [KEYS.FINANCE_BOMS]: finance.boms.map((b, i) => ({ id: i + 1, itemId: b.itemId, lines: b.lines.map(([consumableId, qty]) => ({ consumableId, qty })) })),
    [KEYS.OP_LOGS]: [],
    [KEYS.FINANCE_LOCKS]: [],
    [KEYS.LEAVE_REQUESTS]: [
      {
        id: 1,
        doctorId: 5,
        date: addDays(today, 3),
        slots: ["09:00", "09:30"],
        reason: "参加口腔正畸学术会议",
        status: "PENDING",
        createdAt: now,
        reviewedBy: null,
        reviewedAt: null,
        remark: "",
      },
    ],
  };
}

let seeding = null;

export async function ensureSeeded() {
  const meta = read(KEYS.META);
  if (meta && meta.schemaVersion === SCHEMA_VERSION) return;
  if (seeding) return seeding;
  seeding = (async () => {
    const data = await build();
    transaction(() => {
      Object.entries(data).forEach(([key, value]) => write(key, value));
    });
    broadcast({ seeded: true });
  })();
  try {
    await seeding;
  } finally {
    seeding = null;
  }
}

export async function resetSeed() {
  await build().then((data) => {
    transaction(() => {
      Object.entries(data).forEach(([key, value]) => write(key, value));
    });
  });
  broadcast({ reset: true });
}
