const express = require("express");
const { authorize } = require("../../middleware/auth.middleware");
const { ACL_ACTION } = require("../../../share/constants.js");
const evaluationController = require("../../controller/evaluation.controller");

const router = express.Router();

// /api/evaluations: ai có quyền xem đều vào được; ADMIN/OPERATOR thấy mọi người,
// quyền khác chỉ thấy đánh giá của chính mình (Share/evaluation.js EVAL_VIEW_ALL_ROLES)
router.get("/export/excel", authorize(ACL_ACTION.EXPORT), evaluationController.exportExcel);
router.get("/", authorize(ACL_ACTION.READ), evaluationController.report);

module.exports = router;
