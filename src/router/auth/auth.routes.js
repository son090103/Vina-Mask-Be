const express = require("express");
const { authenticate } = require("../../middleware/auth.middleware");
const authController = require("../../controller/auth.controller");

const router = express.Router();

// /api/auth (dữ liệu đầu vào được kiểm tra trong controller, xem src/validation/auth.validation.js)
router.post("/login", authController.login);
router.post("/refresh", authController.refresh);
router.get("/me", authenticate, authController.me);
router.post("/logout", authenticate, authController.logout);

module.exports = router;
