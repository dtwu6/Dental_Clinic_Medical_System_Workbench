/* 全局配置：诊所信息、存储命名空间、演示参数 */
export const CLINIC = {
  name: "余弦度口腔诊所",
  systemName: "余弦度口腔诊所运营管理系统",
  en: "COSINE DENTAL",
  fullName: "余弦度口腔诊所运营管理系统",
  slogan: "让每一次就诊，都有迹可循",
  phone: "0571-8888 6666",
  address: "天津市河西区陵水道云山里",
  version: "V2.6 · 三端预览",
};

export const NS = "dc2.";

/* 外部平台：CBCT 阅片（牙影）。仅跳转，不传患者数据。
   管理员可在「诊所设置」里改（存 clinicProfile.cbctUrl）；这里只是未配置时的默认值。 */
export const CBCT_URL = "https://cbct.example.com:4173";

export const POLICY = {
  /* 距就诊不足该分钟数，会员不可自助取消 */
  cancelMinutes: 120,
  /* 最多可提前预约天数 */
  advanceDays: 14,
  /* 空闲多久自动登出（分钟） */
  idleMinutes: 30,
  /* 分页大小 */
  pageSize: 10,
};

export const DEMO_ACCOUNTS = [
  { label: "会员", role: "PATIENT", username: "13800000001", password: "Patient@123" },
  { label: "医护", role: "DOCTOR", username: "doctor1", password: "Doctor@123" },
  { label: "管理员", role: "ADMIN", username: "admin", password: "Admin@123" },
];
