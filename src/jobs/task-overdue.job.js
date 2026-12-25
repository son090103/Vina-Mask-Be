const cron = require("node-cron");
const db = require("../../models");
const taskEvents = require("../service/task-events.service");
const { NOTIFICATION_TYPE, OVERDUE_NOTIFY_WINDOW_DAYS } = require("../../share/notifications.js");

// Vài phút kiểm tra 1 lần: việc chưa xong mà đã qua 10:00 (giờ VN) ngày hạn hiện tại (đã tính gia hạn)
// -> báo người phụ trách + người quản lý + người giao việc, mỗi hạn 1 lần
// (đã có thông báo quá hạn tạo sau hạn đó và sau lần gia hạn cuối thì bỏ qua; gia hạn rồi lại trễ thì báo lần nữa).
// Chỉ xét hạn trong OVERDUE_NOTIFY_WINDOW_DAYS ngày gần nhất để lần chạy đầu không báo dồn việc trễ cũ.
const SCHEDULE = process.env.TASK_OVERDUE_CRON || "*/5 * * * *";

const DUE_SQL = `
WITH ext AS (
  SELECT task_id, max(new_due_date) AS last_due, max(extended_at) AS last_extended_at
  FROM task_extensions GROUP BY task_id
),
due AS (
  SELECT t.id, t.title, t.assignee_id, t.assigned_by, a.full_name AS assignee_name,
         COALESCE(ext.last_due, t.original_due_date) AS due_date,
         (COALESCE(ext.last_due, t.original_due_date) + TIME '10:00') AT TIME ZONE 'Asia/Ho_Chi_Minh' AS deadline,
         ext.last_extended_at
  FROM tasks t
  JOIN users a ON a.id = t.assignee_id
  LEFT JOIN ext ON ext.task_id = t.id
  WHERE t.deleted_at IS NULL AND t.completed_at IS NULL
)
SELECT d.id, d.title, d.assignee_id, d.assigned_by, d.assignee_name,
       to_char(d.due_date, 'YYYY-MM-DD') AS due_date
FROM due d
WHERE d.deadline <= now()
  AND d.deadline > now() - make_interval(days => :windowDays)
  AND NOT EXISTS (
    SELECT 1 FROM notifications n
    WHERE n.task_id = d.id AND n.type = :type
      AND n.created_at >= GREATEST(d.deadline, d.last_extended_at)
  )
ORDER BY d.id`;

let running = false;
const runOverdueCheck = async () => {
  if (running) return 0; // lần trước chưa xong thì bỏ lượt này
  running = true;
  try {
    const tasks = await db.sequelize.query(DUE_SQL, {
      replacements: { windowDays: OVERDUE_NOTIFY_WINDOW_DAYS, type: NOTIFICATION_TYPE.TASK_OVERDUE },
      type: db.Sequelize.QueryTypes.SELECT,
    });
    for (const task of tasks) await taskEvents.overdue(task);
    if (tasks.length) console.log(`[cron] Báo quá hạn: ${tasks.length} công việc`);
    return tasks.length;
  } catch (error) {
    console.error("[cron] Báo quá hạn lỗi:", error.message);
    return 0;
  } finally {
    running = false;
  }
};

const startTaskOverdueJob = () => {
  if (!cron.validate(SCHEDULE)) {
    console.error(`[cron] Lịch TASK_OVERDUE_CRON không hợp lệ: ${SCHEDULE}`);
    return;
  }
  cron.schedule(SCHEDULE, runOverdueCheck, { name: "task-overdue" });
  runOverdueCheck(); // chạy ngay khi khởi động: bù lúc api tắt đúng giờ hạn
};

module.exports = { startTaskOverdueJob, runOverdueCheck };
