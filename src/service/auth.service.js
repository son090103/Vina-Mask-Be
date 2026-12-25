const bcrypt = require("bcryptjs");
const db = require("../../models");
const { signAccessToken, signRefreshToken, verifyRefreshToken } = require("../util/jwt.util");
const tokenBlacklist = require("./token-blacklist.service");
const { toAclRoles } = require("../../share/constants.js");

const httpError = (status, message) =>
  Object.assign(new Error(message), { status });

const findUser = async (where, value) => {
  const [user] = await db.sequelize.query(
    `SELECT id, email, password, full_name, is_active FROM users WHERE ${where} = :value LIMIT 1`,
    { replacements: { value }, type: db.sequelize.QueryTypes.SELECT },
  );
  return user || null;
};

const toPublicUser = ({ password, ...user }) => user;

const issueToken = (user) => ({
  accessToken: signAccessToken({
    id: user.id,
    email: user.email,
  }),
  refreshToken: signRefreshToken({ id: user.id }),
  user: toPublicUser(user),
});

const login = async ({ email, password }) => {
  if (!email || !password)
    throw httpError(400, "Vui lòng nhập email và mật khẩu");
  const user = await findUser("email", String(email).trim().toLowerCase());
  if (
    !user ||
    !user.password ||
    !(await bcrypt.compare(String(password), user.password))
  ) {
    throw httpError(401, "Email hoặc mật khẩu không đúng");
  }
  if (!user.is_active) throw httpError(403, "Tài khoản đã bị khóa");
  return issueToken(user);
};

const getMe = async (id) => {
  const [user] = await db.sequelize.query(
    `SELECT u.id, u.email, u.full_name, u.is_active,
            COALESCE(array_agg(p.acl_role) FILTER (WHERE p.acl_role IS NOT NULL), '{}') AS acl_roles
     FROM users u LEFT JOIN permissions p ON p.user_id = u.id
     WHERE u.id = :id GROUP BY u.id`,
    { replacements: { id }, type: db.sequelize.QueryTypes.SELECT },
  );
  if (!user || !user.is_active) throw httpError(401, "Tài khoản không tồn tại hoặc đã bị khóa");
  return { ...user, acl_roles: toAclRoles(user.acl_roles) };
};

const refresh = async ({ refreshToken }) => {
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    throw httpError(401, "Phiên đăng nhập đã hết hạn");
  }
  if (await tokenBlacklist.isBlacklisted(payload)) throw httpError(401, "Phiên đăng nhập đã kết thúc");
  const user = await findUser("id", payload.id);
  if (!user || !user.is_active) throw httpError(401, "Tài khoản không tồn tại hoặc đã bị khóa");
  // Xoay vòng: cấp refresh token mới, thu hồi token cũ (lộ token cũ cũng không dùng lại được)
  // 2 request cùng dùng 1 refresh token: chỉ request thu hồi được token đó mới được cấp token mới
  if (!(await tokenBlacklist.add(payload, tokenBlacklist.TOKEN_TYPE.REFRESH))) {
    throw httpError(401, "Phiên đăng nhập đã kết thúc");
  }
  return {
    accessToken: signAccessToken({ id: user.id, email: user.email }),
    refreshToken: signRefreshToken({ id: user.id }),
  };
};

const logout = async (user, refreshToken) => {
  await tokenBlacklist.add(user, tokenBlacklist.TOKEN_TYPE.ACCESS);
  if (!refreshToken) return;
  let payload;
  try {
    payload = verifyRefreshToken(refreshToken);
  } catch {
    return;
  }
  if (payload.id === user.id) await tokenBlacklist.add(payload, tokenBlacklist.TOKEN_TYPE.REFRESH);
};

module.exports = { login, getMe, refresh, logout };
