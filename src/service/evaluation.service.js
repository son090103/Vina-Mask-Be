const path = require("node:path");
const { QueryTypes } = require("sequelize");
const db = require("../../models");
const { httpError } = require("../util/http-error");
const { fillTemplateSheet, loadTemplate } = require("../util/xlsx-template.util");
const { ACL_ROLE } = require("../../share/constants.js");
const { isAllowed } = require("../../share/rules.js");
const {
  EVAL_PERIOD_OPTIONS,
  EVAL_VIEW_ALL_ROLES,
  EVAL_TONE_XLSX,
  evalPeriodRange,
  evalCompletionRate,
  evalCanExport,
  evalExportFrom,
} = require("../../share/evaluation.js");
const {
  EVAL_EXPORT,
  FIELDS_EVALUATION,
  FIELDS_EVALUATION_DETAIL,
  EVAL_TASK_STATUS,
  EVAL_TASK_STATUS_INFO,
  periodTypeLabel,
} = require("../../share/fields_evaluation.js");

const TEMPLATE_FILE = path.join(__dirname, "..", "templates", "bao-cao-tien-do.xlsx");

const todayVN = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Ho_Chi_Minh" });
const fmtDate = (iso) => (iso ? iso.split("-").reverse().join("/") : "");

/*
  Quy tắc đếm (các việc có HẠN BAN ĐẦU nằm trong kỳ, bỏ việc đã xóa). Số liệu tính tới thời điểm hiện tại.
  - Hạn tính: gia hạn HỢP LÝ (hoặc chưa phân loại) thì lấy hạn mới nhất; gia hạn BẤT HỢP LÝ
    không được dời hạn -> vẫn tính theo hạn trước đó. Mốc trễ giống trang công việc: 10:00 ngày hạn.
  - Đã xong: có completed_at và không bị admin trả lại (REJECTED).
  - Xong trễ: thời điểm hoàn thành sau hạn tính điểm.
  - Trễ / không hoàn thành = xong trễ + chưa xong mà đã qua hạn tính điểm.
  - Đang làm: chưa xong, chưa tới hạn tính điểm.
*/
const TASKS_SQL = `
WITH vn AS (
  SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AS now_local
),
ext AS (
  SELECT task_id,
    count(*)::int AS ext_count,
    count(*) FILTER (WHERE reason_type = 'UNREASONABLE')::int AS ext_bad,
    max(new_due_date) FILTER (WHERE reason_type IS DISTINCT FROM 'UNREASONABLE') AS ok_due,
    max(new_due_date) AS last_due
  FROM task_extensions
  GROUP BY task_id
),
last_ext AS (
  SELECT DISTINCT ON (task_id) task_id, reason
  FROM task_extensions
  ORDER BY task_id, new_due_date DESC, id DESC
),
et AS (
  SELECT
    t.*, a.full_name AS assignee_name, vn.now_local,
    ext.last_due, COALESCE(ext.ext_count, 0) AS ext_count, COALESCE(ext.ext_bad, 0) AS ext_bad,
    GREATEST(t.original_due_date, COALESCE(ext.ok_due, t.original_due_date)) + TIME '10:00' AS deadline,
    (t.completed_at IS NOT NULL AND t.approval_status <> 'REJECTED') AS done,
    t.completed_at AT TIME ZONE 'Asia/Ho_Chi_Minh' AS done_local,
    le.reason AS last_reason
  FROM tasks t
  CROSS JOIN vn
  JOIN users a ON a.id = t.assignee_id
  LEFT JOIN ext ON ext.task_id = t.id
  LEFT JOIN last_ext le ON le.task_id = t.id
  WHERE t.deleted_at IS NULL
    AND t.original_due_date BETWEEN :from AND :to
    AND (CAST(:userId AS int) IS NULL OR t.assignee_id = CAST(:userId AS int))
)
SELECT
  et.id, et.assignee_id, et.assignee_name, et.title, et.period_type,
  to_char(et.original_due_date, 'YYYY-MM-DD') AS original_due_date,
  to_char(et.last_due, 'YYYY-MM-DD') AS extended_due,
  to_char(et.done_local, 'YYYY-MM-DD"T"HH24:MI') AS completed_at,
  et.completion_note, et.review_note, et.last_reason,
  et.ext_count, et.ext_bad,
  (et.now_local > et.deadline) AS past_deadline,
  CASE
    WHEN et.done AND et.done_local <= et.deadline THEN 'ON_TIME'
    WHEN et.done THEN 'LATE_DONE'
    WHEN et.approval_status = 'REJECTED' THEN 'REJECTED'
    WHEN et.now_local > et.deadline THEN 'OVERDUE'
    WHEN et.ext_count > 0 THEN 'EXTENDED'
    WHEN et.now_local::date >= et.start_date THEN 'DOING'
    ELSE 'TODO'
  END AS status,
  (SELECT string_agg(f.display_name, ', ' ORDER BY f.kind, f.id)
     FROM task_files f WHERE f.task_id = et.id AND f.deleted_at IS NULL) AS files
FROM et
ORDER BY et.assignee_name, et.original_due_date, et.id
`;

// Người được đánh giá: có việc trong kỳ (kể cả đã khóa, để tra trách nhiệm),
// hoặc đang hoạt động và không phải quản trị
const USERS_SQL = `
SELECT u.id, u.full_name, u.job_title, u.is_active
FROM users u
WHERE (CAST(:userId AS int) IS NULL OR u.id = CAST(:userId AS int))
  AND (u.id IN (:assigneeIds)
       OR (u.is_active AND NOT EXISTS (SELECT 1 FROM permissions p WHERE p.user_id = u.id AND p.acl_role = :admin)))
`;

const COUNT_KEYS = ["total", "completed", "on_time", "late_done", "overdue", "in_progress", "extended", "extended_bad"];
const DONE = [EVAL_TASK_STATUS.ON_TIME, EVAL_TASK_STATUS.LATE_DONE];

// Đếm số liệu của 1 người từ danh sách việc
const countTasks = (tasks) => {
  const c = Object.fromEntries(COUNT_KEYS.map((k) => [k, 0]));
  for (const t of tasks) {
    const done = DONE.includes(t.status);
    c.total++;
    if (done) c.completed++;
    if (t.status === EVAL_TASK_STATUS.ON_TIME) c.on_time++;
    if (t.status === EVAL_TASK_STATUS.LATE_DONE) c.late_done++;
    if (!done && t.past_deadline) c.overdue++;
    if (!done && !t.past_deadline) c.in_progress++;
    if (t.ext_count > 0) c.extended++;
    if (t.ext_bad > 0) c.extended_bad++;
  }
  return c;
};

// Thêm các số suy ra (hàm trong Share để ui hiển thị cùng một kết quả)
const withRates = (row) => ({
  ...row,
  late_or_missed: row.late_done + row.overdue,
  completion_rate: evalCompletionRate(row),
});

const byName = (a, b) => a.full_name.localeCompare(b.full_name, "vi");

// Số liệu của kỳ: { range, rows (mỗi người), summary, tasks (chi tiết) }
const build = async ({ period, date }, { user, aclRoles }) => {
  const today = todayVN();
  const range = evalPeriodRange(period, date || today);
  const viewAll = isAllowed(aclRoles, EVAL_VIEW_ALL_ROLES);
  const userId = viewAll ? null : user.id;

  const tasks = await db.sequelize.query(TASKS_SQL, {
    replacements: { from: range.from, to: range.to, userId },
    type: QueryTypes.SELECT,
  });
  const assigneeIds = [...new Set(tasks.map((t) => t.assignee_id))];
  const users = await db.sequelize.query(USERS_SQL, {
    replacements: { userId, assigneeIds: assigneeIds.length ? assigneeIds : [0], admin: ACL_ROLE.ADMIN },
    type: QueryTypes.SELECT,
  });

  const rows = users
    .map((u) => withRates({ ...u, ...countTasks(tasks.filter((t) => t.assignee_id === u.id)) }))
    .sort(byName)
    .map((r, i) => ({ stt: i + 1, ...r }));
  const sum = Object.fromEntries(COUNT_KEYS.map((k) => [k, rows.reduce((s, r) => s + r[k], 0)]));

  return { today, range, viewAll, rows, summary: withRates(sum), tasks };
};

// GET /api/evaluations?period=&date=
const report = async (query, ctx) => {
  const { today, range, viewAll, rows, summary } = await build(query, ctx);
  return {
    period: query.period,
    ...range,
    today,
    view_all: viewAll,
    // Hết kỳ mới xuất Excel (vd tháng 12 từ 01/01); trong kỳ vẫn xem số liệu tới hiện tại
    can_export: evalCanExport(range, today),
    export_from: evalExportFrom(range),
    rows,
    summary,
  };
};

// Dòng chi tiết công việc -> giá trị theo FIELDS_EVALUATION_DETAIL
const detailRow = (t) => {
  const done = DONE.includes(t.status);
  return {
    ...t,
    period_label: periodTypeLabel(t.period_type),
    status_label: EVAL_TASK_STATUS_INFO[t.status].label,
    // Chưa xong: lý do gia hạn gần nhất; bị trả lại: ghi chú của người duyệt
    pending_reason: done ? "" : t.status === EVAL_TASK_STATUS.REJECTED ? t.review_note || "Bị trả lại" : t.last_reason || "",
  };
};

const xlsxTone = (tone) => EVAL_TONE_XLSX[tone] ?? null;

// GET /api/evaluations/export/excel: điền file mẫu src/templates/bao-cao-tien-do.xlsx
const exportXlsx = async (query, ctx) => {
  const { today, range, rows, summary, tasks } = await build(query, ctx);
  if (!evalCanExport(range, today)) {
    throw httpError(
      409,
      `${range.label} chưa kết thúc. Xuất Excel được từ ngày ${fmtDate(evalExportFrom(range))}; ` +
        "trong kỳ vẫn xem được số liệu tới hiện tại trên trang Đánh giá.",
    );
  }

  const periodName = EVAL_PERIOD_OPTIONS.find((o) => o.value === query.period)?.label ?? "";
  const subtitle = `${periodName} · ${range.label} · từ ${fmtDate(range.from)} đến ${fmtDate(range.to)} · xuất ngày ${fmtDate(today)}`;
  const wb = await loadTemplate(TEMPLATE_FILE);

  // Sheet "Tổng hợp": dòng 4 là header, dòng 5/6 là mẫu dòng lẻ/chẵn, dòng 8 là mẫu dòng tổng
  fillTemplateSheet(wb.getWorksheet("Tổng hợp"), {
    key: EVAL_EXPORT.SUMMARY,
    fields: FIELDS_EVALUATION,
    headerRow: 4,
    styleRows: [5, 6],
    totalStyleRow: 8,
    texts: { A1: `BÁO CÁO TIẾN ĐỘ CÔNG VIỆC – ${range.label.toUpperCase()}`, A2: subtitle },
    rows,
    total: {
      label: "Tổng cộng",
      merge: ["A", "C"],
      sumFields: ["completed", "late_or_missed", "in_progress", "extended"],
      row: summary,
    },
  });

  // Sheet "Chi tiết": dòng 4 là header, dòng 5 là mẫu dòng dữ liệu
  fillTemplateSheet(wb.getWorksheet("Chi tiết"), {
    key: EVAL_EXPORT.DETAIL,
    fields: FIELDS_EVALUATION_DETAIL,
    headerRow: 4,
    styleRows: [5],
    texts: { A1: `CHI TIẾT CÔNG VIỆC – ${range.label.toUpperCase()}`, A2: subtitle },
    rows: tasks.map(detailRow),
    neutralColumn: "A", // ô không tô màu thì lấy màu nền/chữ của cột A
    cellTone: (field, row) =>
      field.name === "status_label" ? xlsxTone(EVAL_TASK_STATUS_INFO[row.status].tone) : undefined,
  });

  return {
    fileName: `bao-cao-tien-do-${query.period.toLowerCase()}-${range.from.slice(0, 7)}.xlsx`,
    buffer: await wb.xlsx.writeBuffer(),
  };
};

module.exports = { report, exportXlsx };
