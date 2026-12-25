const express = require("express");
const { authorize, authorizeRoles } = require("../../middleware/auth.middleware");
const { access_rules } = require("../../../share/rules.js");
const { ACL_ACTION } = require("../../../share/constants.js");
const memberController = require("../../controller/member.controller");

const router = express.Router();
const can = (action) => authorize(action);

// /api/members (đã qua authenticate ở Server.js; dữ liệu đầu vào kiểm tra trong controller)
// /export/excel phải khai báo trước /:id để không bị hiểu "export" là id
router.get("/export/excel", can(ACL_ACTION.EXPORT), memberController.exportExcel);
router.get("/", can(ACL_ACTION.READ), memberController.list);
router.get("/:id", can(ACL_ACTION.READ), memberController.getById);
// Thêm thành viên: chỉ ADMIN, OPERATOR (Share/rules.js SETTINGS_PAGES.ADD)
router.post("/", authorizeRoles(access_rules.SETTINGS_PAGES.ADD), memberController.create);
router.put("/:id", can(ACL_ACTION.EDIT), memberController.update);
// Không có DELETE: thành viên nghỉ việc thì khóa tài khoản (PUT is_active = false) để giữ lịch sử công việc

module.exports = router;
