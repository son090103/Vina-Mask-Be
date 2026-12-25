// Tên miền được phép gọi API, khai báo trong .env: FRONTEND_URL (giao diện chính) và CORS_ORIGINS=https://a.com,https://b.com
const whitelist = [process.env.FRONTEND_URL, ...(process.env.CORS_ORIGINS || "").split(",")]
  .filter(Boolean)
  .map((origin) => origin.trim().replace(/\/$/, ""))
  .filter(Boolean);

const isOriginAllowed = (origin) => {
  if (!origin) return true; // Postman, app mobile, server-to-server
  if (whitelist.includes(origin)) return true;
  if (/^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return true;
  // IP mạng LAN (dùng khi test trên điện thoại)
  if (/^http:\/\/(192\.168\.\d+\.\d+|10\.\d+\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?$/.test(origin)) {
    return true;
  }
  return false;
};

module.exports = {
  origin(origin, callback) {
    if (isOriginAllowed(origin)) return callback(null, true);
    console.error("Bị chặn bởi CORS:", origin);
    callback(new Error("Not allowed by CORS"));
  },
  credentials: true,
};
