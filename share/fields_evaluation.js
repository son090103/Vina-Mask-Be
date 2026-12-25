import { TASK_PERIOD_OPTIONS } from "./fields_task.js";

export const EVAL_EXPORT = Object.freeze({
  SUMMARY: "evalSummary",
  DETAIL: "evalDetail",
});

export const FIELDS_EVALUATION = Object.freeze([
  {
    name: "stt",
    label: "STT",
    type: "number",
    inTable: true,
    export: { [EVAL_EXPORT.SUMMARY]: "A" },
  },
  {
    name: "full_name",
    label: "Họ tên",
    type: "text",
    inTable: true,
    export: { [EVAL_EXPORT.SUMMARY]: "B" },
  },
  {
    name: "job_title",
    label: "Chức vụ",
    type: "text",
    inTable: false,
    export: { [EVAL_EXPORT.SUMMARY]: "C" },
  },
  {
    name: "completed",
    label: "Hoàn thành",
    type: "number",
    inTable: true,
    export: { [EVAL_EXPORT.SUMMARY]: "D" },
  },
  {
    name: "late_or_missed",
    label: "Trễ / không hoàn thành",
    type: "number",
    inTable: true,
    export: { [EVAL_EXPORT.SUMMARY]: "E" },
  },
  {
    name: "in_progress",
    label: "Đang làm",
    type: "number",
    inTable: true,
    export: { [EVAL_EXPORT.SUMMARY]: "F" },
  },
  {
    name: "extended",
    label: "Gia hạn",
    type: "number",
    inTable: true,
    export: { [EVAL_EXPORT.SUMMARY]: "G" },
  },
  {
    name: "completion_rate",
    label: "% hoàn thành",
    type: "percent",
    inTable: true,
    export: { [EVAL_EXPORT.SUMMARY]: "H" },
  },
]);

export const FIELDS_EVALUATION_DETAIL = Object.freeze([
  {
    name: "assignee_name",
    label: "Người thực hiện",
    type: "text",
    export: { [EVAL_EXPORT.DETAIL]: "A" },
  },
  {
    name: "title",
    label: "Công việc",
    type: "text",
    export: { [EVAL_EXPORT.DETAIL]: "B" },
  },
  {
    name: "period_label",
    label: "Chu kỳ",
    type: "text",
    export: { [EVAL_EXPORT.DETAIL]: "C" },
  },
  {
    name: "original_due_date",
    label: "Hạn",
    type: "date",
    export: { [EVAL_EXPORT.DETAIL]: "D" },
  },
  {
    name: "status_label",
    label: "Trạng thái",
    type: "text",
    export: { [EVAL_EXPORT.DETAIL]: "E" },
  },
  {
    name: "completed_at",
    label: "Hoàn thành lúc",
    type: "datetime",
    export: { [EVAL_EXPORT.DETAIL]: "F" },
  },
  {
    name: "pending_reason",
    label: "Lý do chưa hoàn thành",
    type: "text",
    export: { [EVAL_EXPORT.DETAIL]: "G" },
  },
  {
    name: "extended_due",
    label: "Gia hạn đến",
    type: "date",
    export: { [EVAL_EXPORT.DETAIL]: "H" },
  },
  {
    name: "files",
    label: "Tài liệu đính kèm",
    type: "text",
    export: { [EVAL_EXPORT.DETAIL]: "I" },
  },
  {
    name: "completion_note",
    label: "Ghi chú",
    type: "text",
    export: { [EVAL_EXPORT.DETAIL]: "J" },
  },
]);

export const EVAL_TASK_STATUS = Object.freeze({
  ON_TIME: "ON_TIME",
  LATE_DONE: "LATE_DONE",
  REJECTED: "REJECTED",
  OVERDUE: "OVERDUE",
  EXTENDED: "EXTENDED",
  DOING: "DOING",
  TODO: "TODO",
});

export const EVAL_TASK_STATUS_INFO = Object.freeze({
  [EVAL_TASK_STATUS.ON_TIME]: { label: "Hoàn thành đúng hạn", tone: "success" },
  [EVAL_TASK_STATUS.LATE_DONE]: { label: "Hoàn thành trễ", tone: "warn" },
  [EVAL_TASK_STATUS.REJECTED]: { label: "Bị trả lại", tone: "danger" },
  [EVAL_TASK_STATUS.OVERDUE]: { label: "Quá hạn", tone: "danger" },
  [EVAL_TASK_STATUS.EXTENDED]: { label: "Đã gia hạn", tone: "warn" },
  [EVAL_TASK_STATUS.DOING]: { label: "Đang làm", tone: null },
  [EVAL_TASK_STATUS.TODO]: { label: "Chưa bắt đầu", tone: null },
});

export const periodTypeLabel = (value) =>
  TASK_PERIOD_OPTIONS.find((o) => o.value === value)?.label ?? value;
