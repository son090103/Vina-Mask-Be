export const SOCKET_EVENT = Object.freeze({
  TASK_CHANGED: "task:changed",
  NOTIFICATION_NEW: "notification:new",
  NOTIFICATION_READ: "notification:read",
  SESSION_EXPIRED: "session:expired",
  ACCOUNT_LOCKED: "account:locked",
});

export const SOCKET_ERROR = Object.freeze({
  UNAUTHORIZED: "UNAUTHORIZED",
  TOKEN_INVALID: "TOKEN_INVALID",
});

export const TASK_CHANGE = Object.freeze({
  CREATED: "CREATED",
  UPDATED: "UPDATED",
  DELETED: "DELETED",
  STATUS: "STATUS",
  SUBMISSION: "SUBMISSION",
  EXTENDED: "EXTENDED",
  REVIEWED: "REVIEWED",
  OVERDUE: "OVERDUE",
});

export const NOTIFICATION_TYPE = Object.freeze({
  TASK_ASSIGNED: "TASK_ASSIGNED",
  TASK_REASSIGNED: "TASK_REASSIGNED",
  TASK_UPDATED: "TASK_UPDATED",
  TASK_DELETED: "TASK_DELETED",
  TASK_STARTED: "TASK_STARTED",
  TASK_SUBMITTED: "TASK_SUBMITTED",
  TASK_SUBMISSION_EDITED: "TASK_SUBMISSION_EDITED",
  TASK_EXTENDED: "TASK_EXTENDED",
  TASK_APPROVED: "TASK_APPROVED",
  TASK_REJECTED: "TASK_REJECTED",
  TASK_OVERDUE: "TASK_OVERDUE",
});

export const NOTIFICATION_INFO = Object.freeze({
  [NOTIFICATION_TYPE.TASK_ASSIGNED]: { label: "Việc mới", tone: "info" },
  [NOTIFICATION_TYPE.TASK_REASSIGNED]: { label: "Chuyển việc", tone: "warn" },
  [NOTIFICATION_TYPE.TASK_UPDATED]: { label: "Sửa việc", tone: "info" },
  [NOTIFICATION_TYPE.TASK_DELETED]: { label: "Xóa việc", tone: "danger" },
  [NOTIFICATION_TYPE.TASK_STARTED]: { label: "Bắt đầu làm", tone: "info" },
  [NOTIFICATION_TYPE.TASK_SUBMITTED]: { label: "Đợi duyệt", tone: "success" },
  [NOTIFICATION_TYPE.TASK_SUBMISSION_EDITED]: { label: "Sửa bài nộp", tone: "info" },
  [NOTIFICATION_TYPE.TASK_EXTENDED]: { label: "Gia hạn", tone: "warn" },
  [NOTIFICATION_TYPE.TASK_APPROVED]: { label: "Đã duyệt", tone: "success" },
  [NOTIFICATION_TYPE.TASK_REJECTED]: { label: "Bị trả lại", tone: "danger" },
  [NOTIFICATION_TYPE.TASK_OVERDUE]: { label: "Quá hạn", tone: "danger" },
});

export const NOTIFICATION_PAGE_SIZE = 15;

export const OVERDUE_NOTIFY_WINDOW_DAYS = 3;
