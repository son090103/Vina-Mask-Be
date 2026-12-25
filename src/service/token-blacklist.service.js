const db = require("../../models");

const TOKEN_TYPE = Object.freeze({ ACCESS: "ACCESS", REFRESH: "REFRESH" });

// Đưa token (đã giải mã) vào blacklist. Đã có thì bỏ qua.
// Trả về true nếu vừa thêm (false = token đã nằm trong blacklist từ trước)
const add = async (payload, tokenType) => {
  if (!payload?.jti || !payload?.exp) return false;
  const [, result] = await db.sequelize.query(
    `INSERT INTO token_blacklists (jti, token_type, user_id, expires_at, created_at)
     VALUES (:jti, :tokenType, :userId, TO_TIMESTAMP(:exp), NOW())
     ON CONFLICT (jti) DO NOTHING`,
    { replacements: { jti: payload.jti, tokenType, userId: payload.id ?? null, exp: payload.exp } },
  );
  // INSERT: Sequelize trả về số dòng (không phải object kết quả của pg)
  const inserted = typeof result === "number" ? result : (result?.rowCount ?? 0);
  return inserted > 0;
};

// Token không có jti (tạo trước khi có blacklist) cũng coi như không hợp lệ.
const isBlacklisted = async (payload) => {
  if (!payload?.jti) return true;
  const [row] = await db.sequelize.query("SELECT 1 FROM token_blacklists WHERE jti = :jti LIMIT 1", {
    replacements: { jti: payload.jti },
    type: db.sequelize.QueryTypes.SELECT,
  });
  return Boolean(row);
};

// Xóa các dòng đã lưu quá `days` ngày VÀ token đã tự hết hạn.
// Điều kiện hết hạn giữ cho refresh token (sống 7 ngày) không bị dùng lại sau khi dòng của nó bị xóa.
const cleanup = async (days = 2) => {
  const [, result] = await db.sequelize.query(
    `DELETE FROM token_blacklists
     WHERE created_at < NOW() - make_interval(days => :days)
       AND expires_at < NOW()`,
    { replacements: { days } },
  );
  return result?.rowCount ?? 0;
};

module.exports = { TOKEN_TYPE, add, isBlacklisted, cleanup };
