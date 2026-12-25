const express = require("express");

const evaluationRoutes = require("./evaluation/evaluation.routes");
const memberRoutes = require("./member/member.routes");
const notificationRoutes = require("./notification/notification.routes");
const profileRoutes = require("./profile/profile.routes");
const taskRoutes = require("./task/task.routes");
const router = express.Router();
router.use("/evaluations", evaluationRoutes);
router.use("/members", memberRoutes);
router.use("/notifications", notificationRoutes);
router.use("/profile", profileRoutes);
router.use("/tasks", taskRoutes);

module.exports = router;
