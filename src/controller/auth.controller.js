const authService = require("../service/auth.service");
const authValidation = require("../validation/auth.validation");
const socket = require("../socket/socket");
const loginLimiter = require("../util/login-limiter");

// Đăng nhập sai nhiều lần -> 429 (util/login-limiter.js), đúng thì xóa bộ đếm
const login = async (req, res) => {
  const { email, password } = authValidation.login(req.body);
  let data;
  try {
    loginLimiter.assertAllowed(req.ip, email);
    data = await authService.login({ email, password });
  } catch (err) {
    if (err.status === 401) loginLimiter.fail(req.ip, email);
    if (err.retryAfter) res.set("Retry-After", String(err.retryAfter));
    throw err;
  }
  loginLimiter.reset(req.ip, email);
  res.json({ success: true, data });
};

const refresh = async (req, res) => {
  const { refreshToken } = authValidation.refresh(req.body);
  const data = await authService.refresh({ refreshToken });
  res.json({ success: true, data });
};

const logout = async (req, res) => {
  const { refreshToken } = authValidation.logout(req.body);
  await authService.logout(req.user, refreshToken);
  socket.disconnectToken(req.user.jti); // ngắt kết nối realtime của phiên này
  res.json({ success: true, message: "Đã đăng xuất" });
};

const me = async (req, res) => {
  const data = await authService.getMe(req.user.id);
  res.json({ success: true, data });
};

module.exports = { login, refresh, logout, me };
