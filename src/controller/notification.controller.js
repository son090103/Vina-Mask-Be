const notificationService = require("../service/notification.service");
const notificationValidation = require("../validation/notification.validation");

// GET /api/notifications?before=&limit=&unread_only= (chỉ thông báo của người đang đăng nhập)
const list = async (req, res) => {
  const query = notificationValidation.listQuery(req.query);
  res.json({ success: true, data: await notificationService.list(req.user.id, query) });
};

// PATCH /api/notifications/:id/read
const markRead = async (req, res) => {
  const id = notificationValidation.id(req.params);
  res.json({ success: true, data: await notificationService.markRead(req.user.id, id) });
};

// PATCH /api/notifications/read-all
const markAllRead = async (req, res) => {
  res.json({ success: true, data: await notificationService.markAllRead(req.user.id) });
};

module.exports = { list, markRead, markAllRead };
