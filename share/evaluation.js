import { ACL_ROLE } from "./constants.js";

// Đánh giá nhân viên theo kỳ. Dùng chung cho api (tính) và ui (hiển thị) để luôn khớp nhau.

export const EVAL_PERIOD = Object.freeze({
  MONTH: "MONTH",
  QUARTER: "QUARTER",
  YEAR: "YEAR",
});

export const EVAL_PERIOD_OPTIONS = Object.freeze([
  { value: EVAL_PERIOD.MONTH, label: "Tháng" },
  { value: EVAL_PERIOD.QUARTER, label: "Quý" },
  { value: EVAL_PERIOD.YEAR, label: "Năm" },
]);

// Ai xem được đánh giá của mọi người; quyền khác chỉ xem của chính mình
export const EVAL_VIEW_ALL_ROLES = Object.freeze([ACL_ROLE.ADMIN, ACL_ROLE.OPERATOR]);

// Màu ô Excel theo tone (ARGB): nền + chữ, theo bộ màu Good/Neutral/Bad của Excel và file mẫu
export const EVAL_TONE_XLSX = Object.freeze({
  success: { fill: "FFC6EFCE", font: "FF006100" },
  warn: { fill: "FFFFEB9C", font: "FF9C5700" },
  danger: { fill: "FFFFC7CE", font: "FF9C0006" },
});

// % hoàn thành = đã xong ÷ tổng việc trong kỳ, null khi không có việc
export const evalCompletionRate = ({ completed = 0, total = 0 }) =>
  total ? Math.round((completed / total) * 1000) / 10 : null;

// ---- Kỳ đánh giá: tính trên chuỗi yyyy-mm-dd, không dùng Date để tránh lệch múi giờ ----
const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1–12

// yyyy-mm-dd và là ngày có thật (30/02 không hợp lệ)
export const isIsoDate = (s) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(s ?? ""))) return false;
  const [y, m, d] = s.split("-").map(Number);
  return m >= 1 && m <= 12 && d >= 1 && d <= lastDay(y, m);
};

// Khoảng ngày của kỳ chứa ngày `date`: { from, to, label }
export function evalPeriodRange(period, date) {
  const [y, m] = String(date).split("-").map(Number);
  if (period === EVAL_PERIOD.YEAR) {
    return { from: iso(y, 1, 1), to: iso(y, 12, 31), label: `Năm ${y}` };
  }
  if (period === EVAL_PERIOD.QUARTER) {
    const q = Math.ceil(m / 3);
    const first = (q - 1) * 3 + 1;
    return { from: iso(y, first, 1), to: iso(y, first + 2, lastDay(y, first + 2)), label: `Quý ${q}/${y}` };
  }
  return { from: iso(y, m, 1), to: iso(y, m, lastDay(y, m)), label: `Tháng ${m}/${y}` };
}

// Chỉ xuất Excel khi kỳ đã kết thúc: tháng 12 xuất được từ 01/01 năm sau.
// Trong kỳ vẫn xem được số liệu tính tới thời điểm hiện tại.
export const evalExportFrom = (range) => {
  const [y, m, d] = range.to.split("-").map(Number);
  return d < lastDay(y, m) ? iso(y, m, d + 1) : m < 12 ? iso(y, m + 1, 1) : iso(y + 1, 1, 1);
};
export const evalCanExport = (range, today) => today >= evalExportFrom(range);

// Lùi/tiến k kỳ, trả về ngày đầu kỳ mới (yyyy-mm-dd)
export function evalStepPeriod(period, date, k) {
  const [y, m] = String(date).split("-").map(Number);
  const months = period === EVAL_PERIOD.YEAR ? 12 : period === EVAL_PERIOD.QUARTER ? 3 : 1;
  const index = y * 12 + (m - 1) + months * k;
  return iso(Math.floor(index / 12), (index % 12) + 1, 1);
}
