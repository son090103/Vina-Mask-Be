const db = require("../../models");
const { httpError } = require("../util/http-error");
const socket = require("../socket/socket");
const { SOCKET_EVENT, NOTIFICATION_PAGE_SIZE } = require("../../share/notifications.js");
const { access_rules } = require("../../share/rules.js");

const { QueryTypes } = db.Sequelize;
const select = (sql, replacements) => db.sequelize.query(sql, { replacements, type: QueryTypes.SELECT });

const COLUMNS = `n.id, n.type, n.title, n.body, n.task_id, n.actor_id, a.full_name AS actor_name,
  n.read_at, n.created_at`;

const unreadCounts = async (userIds) => {
  const rows = await select(
    `SELECT user_id, count(*)::int AS unread FROM notifications
     WHERE read_at IS NULL AND user_id IN (:userIds) GROUP BY user_id`,
    { userIds },
  );
  return Object.fromEntries(userIds.map((id) => [id, rows.find((r) => r.user_id === id)?.unread ?? 0]));
};

const unreadOf = async (userId) => (await unreadCounts([userId]))[userId];

// Người quản lý công việc: tài khoản đang hoạt động có quyền giao / duyệt việc (DATA_PAGES.ADD)
const managerIds = async () =>
  (
    await select(
      `SELECT DISTINCT u.id FROM users u JOIN permissions p ON p.user_id = u.id
       WHERE u.is_active = TRUE AND p.acl_role IN (:roles)`,
      { roles: access_rules.DATA_PAGES.ADD },
    )
  ).map((r) => r.id);

// Tạo 1 thông báo cho nhiều người (bỏ người thao tác trừ khi includeActor, bỏ trùng) rồi đẩy qua socket cho từng người
const send = async (
  recipientIds,
  { type, actorId = null, taskId = null, title, body = null, includeActor = false },
) => {
  const userIds = [...new Set(recipientIds)].filter(
    (id) => Number.isInteger(id) && (includeActor || id !== actorId),
  );
  if (!userIds.length) return [];
  const rows = await select(
    `WITH ins AS (
       INSERT INTO notifications (user_id, actor_id, task_id, type, title, body)
       SELECT u.id, :actorId, :taskId, :type, :title, :body
       FROM users u WHERE u.id IN (:userIds) AND u.is_active = TRUE
       RETURNING *
     )
     SELECT n.user_id, ${COLUMNS} FROM ins n LEFT JOIN users a ON a.id = n.actor_id`,
    {
      userIds,
      actorId,
      taskId,
      type,
      title: String(title).slice(0, 500),
      body: body ? String(body).slice(0, 1000) : null,
    },
  );
  if (!rows.length) return rows;
  const counts = await unreadCounts(rows.map((r) => r.user_id));
  for (const { user_id: userId, ...notification } of rows) {
    socket.toUsers([userId], SOCKET_EVENT.NOTIFICATION_NEW, { notification, unread: counts[userId] });
  }
  return rows;
};

// GET /api/notifications?before=<id>&limit=: mới nhất trước, tải thêm bằng id nhỏ nhất đã có
const list = async (userId, { before, limit = NOTIFICATION_PAGE_SIZE, unread_only: unreadOnly } = {}) => {
  const conditions = ["n.user_id = :userId"];
  if (before) conditions.push("n.id < :before");
  if (unreadOnly) conditions.push("n.read_at IS NULL");
  const rows = await select(
    `SELECT ${COLUMNS} FROM notifications n LEFT JOIN users a ON a.id = n.actor_id
     WHERE ${conditions.join(" AND ")} ORDER BY n.id DESC LIMIT :limit`,
    { userId, before, limit: limit + 1 },
  );
  return { rows: rows.slice(0, limit), has_more: rows.length > limit, unread: await unreadOf(userId) };
};

// Đọc xong: báo các tab khác của chính người đó cập nhật số chưa đọc
const afterRead = async (userId, ids) => {
  const unread = await unreadOf(userId);
  socket.toUsers([userId], SOCKET_EVENT.NOTIFICATION_READ, { ids, unread });
  return { unread };
};

// PATCH /api/notifications/:id/read (chỉ thông báo của chính mình; không có / của người khác -> bỏ qua)
const markRead = async (userId, id) => {
  const [row] = await db.sequelize.query(
    "UPDATE notifications SET read_at = COALESCE(read_at, now()) WHERE id = :id AND user_id = :userId RETURNING id",
    { replacements: { id, userId }, type: db.sequelize.QueryTypes.SELECT },
  );
  if (!row) throw httpError(404, "Không tìm thấy thông báo");
  return afterRead(userId, [id]);
};

// PATCH /api/notifications/read-all
const markAllRead = async (userId) => {
  await db.sequelize.query("UPDATE notifications SET read_at = now() WHERE user_id = :userId AND read_at IS NULL", {
    replacements: { userId },
  });
  return afterRead(userId, "all");
};

module.exports = { send, list, markRead, markAllRead, managerIds };
