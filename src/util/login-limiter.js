const { httpError } = require("./http-error");

// Chặn dò mật khẩu: đếm số lần đăng nhập SAI trong 1 khoảng thời gian (lưu trong bộ nhớ, khởi động lại là xóa)
//   theo IP + email: LOGIN_MAX_FAILS lần (mặc định 5)  -> khóa đăng nhập email đó từ IP đó
//   theo IP:         LOGIN_MAX_FAILS_PER_IP (mặc định 100, cả văn phòng có thể chung 1 IP) -> chặn 1 máy thử nhiều email khác nhau
// Đăng nhập đúng thì xóa bộ đếm của IP + email đó.
const MAX_FAILS = Number(process.env.LOGIN_MAX_FAILS) || 5;
const MAX_FAILS_PER_IP = Number(process.env.LOGIN_MAX_FAILS_PER_IP) || 100;
const WINDOW_MS = (Number(process.env.LOGIN_WINDOW_MINUTES) || 15) * 60 * 1000;

const fails = new Map(); // key -> { count, first }

const keysOf = (ip, email) => [`ip:${ip}`, `ue:${ip}|${String(email).trim().toLowerCase()}`];
const limitOf = (key) => (key.startsWith("ip:") ? MAX_FAILS_PER_IP : MAX_FAILS);

const entry = (key, now) => {
  const e = fails.get(key);
  if (e && now - e.first < WINDOW_MS) return e;
  fails.delete(key);
  return null;
};

// Đã vượt giới hạn -> 429 kèm số giây phải đợi
const assertAllowed = (ip, email, now = Date.now()) => {
  for (const key of keysOf(ip, email)) {
    const e = entry(key, now);
    if (e && e.count >= limitOf(key)) {
      const retryAfter = Math.ceil((e.first + WINDOW_MS - now) / 1000);
      const minutes = Math.max(1, Math.ceil(retryAfter / 60));
      throw Object.assign(
        httpError(429, `Bạn đã đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${minutes} phút`),
        { retryAfter },
      );
    }
  }
};

const fail = (ip, email, now = Date.now()) => {
  for (const key of keysOf(ip, email)) {
    const e = entry(key, now);
    if (e) e.count += 1;
    else fails.set(key, { count: 1, first: now });
  }
};

const reset = (ip, email) => fails.delete(keysOf(ip, email)[1]);

// Dọn các mục đã hết hạn để bộ nhớ không phình
setInterval(() => {
  const now = Date.now();
  for (const [key, e] of fails) if (now - e.first >= WINDOW_MS) fails.delete(key);
}, WINDOW_MS).unref();

module.exports = { assertAllowed, fail, reset };
