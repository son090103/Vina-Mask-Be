import { ACL_ROLE, SELECT_FIELD_MODE } from "./constants.js";

export const TASK_EXTEND_ROLES = Object.freeze([
  ACL_ROLE.ADMIN,
  ACL_ROLE.OPERATOR,
]);

export const TASK_FILE_RULES = Object.freeze({
  MAX_FILES: 10,
  MAX_SIZE_MB: 20, // mỗi tệp
  EXTENSIONS: Object.freeze([
    "pdf",
    "doc",
    "docx",
    "xls",
    "xlsx",
    "ppt",
    "pptx",
    "txt",
    "csv",
    "jpg",
    "jpeg",
    "png",
    "gif",
    "webp",
    "zip",
    "rar",
    "7z",
  ]),
});

export const EXTENSION_REASON_TYPE = Object.freeze({
  REASONABLE: "REASONABLE",
  UNREASONABLE: "UNREASONABLE",
});

export const EXTENSION_REASON_TYPE_OPTIONS = Object.freeze([
  { value: EXTENSION_REASON_TYPE.REASONABLE, label: "Lý do gia hạn hợp lý" },
  {
    value: EXTENSION_REASON_TYPE.UNREASONABLE,
    label: "Lý do gia hạn bất hợp lý",
  },
]);

// Loại tệp đính kèm: lúc giao việc / người làm nộp khi hoàn thành
export const TASK_FILE_KIND = Object.freeze({
  ASSIGN: "ASSIGN",
  RESULT: "RESULT",
});

// Ghi chú khi bấm Hoàn thành (người duyệt đọc)
export const COMPLETION_NOTE_MAX = 2000;

export const TASK_PERIOD = Object.freeze({
  DAY: "DAY",
  WEEK: "WEEK",
  MONTH: "MONTH",
  QUARTER: "QUARTER",
  YEAR: "YEAR",
});

export const TASK_PERIOD_OPTIONS = Object.freeze([
  { value: TASK_PERIOD.DAY, label: "Ngày" },
  { value: TASK_PERIOD.WEEK, label: "Tuần" },
  { value: TASK_PERIOD.MONTH, label: "Tháng" },
  { value: TASK_PERIOD.QUARTER, label: "Quý" },
  { value: TASK_PERIOD.YEAR, label: "Năm" },
]);

export const TASK_STATUS = Object.freeze({
  TODO: "TODO",
  DOING: "DOING",
  EXTENDED: "EXTENDED",
  LATE: "LATE",
  DONE: "DONE",
});

export const TASK_STATUS_LABEL = Object.freeze({
  [TASK_STATUS.TODO]: "Chưa bắt đầu",
  [TASK_STATUS.DOING]: "Đang làm",
  [TASK_STATUS.EXTENDED]: "Đã gia hạn",
  [TASK_STATUS.LATE]: "Quá hạn",
  [TASK_STATUS.DONE]: "Hoàn thành",
});

export const TASK_STAGE = Object.freeze({
  TODO: "TODO",
  DOING: "DOING",
  LATE: "LATE",
  EXTENDED: "EXTENDED",
  PENDING: "PENDING",
  APPROVED: "APPROVED",
});

export const TASK_STAGE_LABEL = Object.freeze({
  [TASK_STAGE.TODO]: "Chưa bắt đầu",
  [TASK_STAGE.DOING]: "Đang làm",
  [TASK_STAGE.LATE]: "Quá hạn",
  [TASK_STAGE.EXTENDED]: "Đã gia hạn",
  [TASK_STAGE.PENDING]: "Đợi duyệt",
  [TASK_STAGE.APPROVED]: "Đã duyệt",
});

export const MY_TASK_STATS = Object.freeze([
  // Ô đầu tiên = ô được chọn sẵn khi mở trang
  {
    key: "TODO",
    label: "Chưa bắt đầu",
    stages: [TASK_STAGE.TODO],
    tone: "muted",
    showCompletedAt: false, // ẩn cột "Ngày hoàn thành"
  },
  // Đang làm: gồm cả việc đã được gia hạn (đang làm tiếp theo hạn mới)
  {
    key: "DOING",
    label: "Đang làm",
    stages: [TASK_STAGE.DOING, TASK_STAGE.EXTENDED],
    tone: "info",
    showCompletedAt: false,
  },
  // Công việc quá thời gian: chỉ việc đang quá hạn (khóa, chờ gia hạn)
  {
    key: "OVERDUE",
    label: "Công việc quá thời gian",
    stages: [TASK_STAGE.LATE],
    tone: "danger",
    showCompletedAt: false,
  },
  {
    key: "PENDING",
    label: "Đợi duyệt",
    stages: [TASK_STAGE.PENDING],
    tone: "success",
  },
]);

export const MY_TASK_HISTORY = Object.freeze({
  label: "Lịch sử hoàn thành công việc",
  stages: [TASK_STAGE.APPROVED],
  sort: "reviewed_at:desc",
});

export const nextSelfStatus = (task) => {
  if (task.approval_status === "APPROVED") return null;
  if (task.status === TASK_STATUS.DONE || task.status === TASK_STATUS.LATE)
    return null;
  const notStarted =
    task.stage === TASK_STAGE.TODO ||
    (task.stage === TASK_STAGE.EXTENDED &&
      task.manual_status !== TASK_STATUS.DOING &&
      task.approval_status !== "REJECTED");
  return notStarted ? TASK_STATUS.DOING : TASK_STATUS.DONE;
};

export const APPROVAL_STATUS = Object.freeze({
  NONE: "NONE",
  PENDING: "PENDING",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
});

/** @type {readonly import("./types").Field[]} */
export const FIELDS_TASK = Object.freeze([
  {
    name: "id",
    label: "ID",
    type: "text",
    inTable: false,
    inForm: false,
    readonly: true,
  },
  {
    name: "title",
    label: "Tên công việc",
    type: "text",
    required: true,
    maxLength: 255,
    inTable: true,
    inForm: "both",
  },
  {
    name: "description",
    label: "Mô tả",
    type: "textarea",
    maxLength: 5000,
    inTable: false,
    inForm: "create",
  },
  {
    name: "assignee_id",
    label: "Người phụ trách",
    type: "select",
    required: true,
    select: { mode: SELECT_FIELD_MODE.API, url: "/api/tasks/assignees" },
    inTable: true,
    inForm: "both",
  },
  {
    name: "period_type",
    label: "Loại công việc",
    type: "select",
    required: true,
    select: { mode: SELECT_FIELD_MODE.ARRAY, options: TASK_PERIOD_OPTIONS },
    defaultValue: TASK_PERIOD.DAY,
    inTable: true,
    inForm: "create",
  },
  {
    name: "start_date",
    label: "Ngày giao task",
    type: "date",
    required: true,
    inTable: true,
    inForm: "create",
  },
  {
    name: "original_due_date",
    label: "Hạn hoàn thành",
    type: "date",
    required: true,
    inTable: true,
    inForm: "create",
  },
  {
    name: "assigned_by",
    label: "Người giao",
    type: "text",
    inTable: false,
    inForm: false,
    readonly: true,
  },
  {
    name: "assigned_at",
    label: "Ngày giao",
    type: "datetime",
    inTable: false,
    inForm: false,
    readonly: true,
  },
  {
    name: "completed_at",
    label: "Ngày hoàn thành",
    type: "datetime",
    inTable: true,
    inForm: false,
    readonly: true,
  },
  {
    name: "approval_status",
    label: "Phê duyệt",
    type: "text",
    inTable: false,
    inForm: false,
    readonly: true,
  },
  {
    name: "created_at",
    label: "Ngày tạo",
    type: "datetime",
    inTable: false,
    inForm: false,
    readonly: true,
  },
  {
    name: "updated_at",
    label: "Ngày cập nhật",
    type: "datetime",
    inTable: false,
    inForm: false,
    readonly: true,
  },
]);
