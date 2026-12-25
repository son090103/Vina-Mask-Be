const express = require("express");
const authService = require("../../service/auth.service");
const profileService = require("../../service/profile.service");
const profileValidation = require("../../validation/profile.validation");

const router = express.Router();

// Hồ sơ của chính mình: ai đăng nhập cũng xem/sửa được, không cần quyền
router.get("/", async (req, res) => {
  res.json({ success: true, data: await authService.getMe(req.user.id) });
});
// Đổi tên / đổi mật khẩu (kèm mật khẩu hiện tại)
router.put("/", async (req, res) => {
  const body = profileValidation.update(req.body);
  const data = await profileService.update(req.user.id, body);
  res.json({ success: true, message: body.new_password ? "Đã đổi mật khẩu" : "Đã cập nhật hồ sơ", data });
});

module.exports = router;
