const express = require("express");
const { authorizeRoles } = require("../../middleware/auth.middleware");
const { access_rules } = require("../../../share/rules.js");
const { TASK_EXTEND_ROLES } = require("../../../share/fields_task.js");
const taskController = require("../../controller/task.controller");
const { uploadTaskFiles } = require("../../middleware/upload.middleware");

const router = express.Router();
const allow = (roles) => authorizeRoles(roles);

router.get(
  "/assignees",
  allow(access_rules.DATA_PAGES.ADD),
  taskController.assignees,
);
router.get("/", taskController.list);
router.get("/:id", taskController.getById);
// Giao việc: JSON, hoặc multipart/form-data kèm tệp ở trường "files" (nhiều tệp)
router.post("/", allow(access_rules.DATA_PAGES.ADD), uploadTaskFiles, taskController.create);
// Tải tệp đính kèm: ai xem được việc thì tải được tệp của việc đó
router.get("/:id/files/:fileId", taskController.downloadFile);
router.put("/:id", allow(access_rules.DATA_PAGES.EDIT), taskController.update);
// Đổi trạng thái: chỉ người phụ trách (kiểm tra trong service), không cần acl_role
// Hoàn thành có thể kèm tệp kết quả (multipart, trường "files")
router.patch("/:id/status", uploadTaskFiles, taskController.updateStatus);
// Sửa bài nộp (ghi chú, tệp kết quả) khi đang đợi duyệt: chỉ người phụ trách (kiểm tra trong service)
router.patch("/:id/submission", uploadTaskFiles, taskController.editSubmission);
// Gia hạn: ADMIN, OPERATOR (Share/fields_task.js TASK_EXTEND_ROLES)
router.post("/:id/extensions", allow(TASK_EXTEND_ROLES), taskController.extend);
// Duyệt / trả lại việc đã hoàn thành: cùng quyền với giao việc (DATA_PAGES.ADD)
router.patch("/:id/approval", allow(access_rules.DATA_PAGES.ADD), taskController.review);
router.delete("/:id", allow(access_rules.DATA_PAGES.DELETE), taskController.remove);

module.exports = router;
