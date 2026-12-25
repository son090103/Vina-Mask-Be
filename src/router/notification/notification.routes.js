const express = require("express");
const notificationController = require("../../controller/notification.controller");

const router = express.Router();

// /api/notifications: ai đăng nhập cũng dùng được, mỗi người chỉ thấy / đánh dấu thông báo của mình
// /read-all khai báo trước /:id/read
router.get("/", notificationController.list);
router.patch("/read-all", notificationController.markAllRead);
router.patch("/:id/read", notificationController.markRead);

module.exports = router;
