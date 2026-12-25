const db = require("../../models");
const { verifyAccessToken } = require("../util/jwt.util");
const tokenBlacklist = require("../service/token-blacklist.service");
const { canDo, toAclRoles } = require("../../share/constants.js");
const { isAllowed } = require("../../share/rules.js");

// Tất cả quyền của user (1 user nhiều quyền, mỗi quyền 1 dòng trong permissions)
const ROLES_SQL = `COALESCE(array_agg(p.acl_role) FILTER (WHERE p.acl_role IS NOT NULL), '{}') AS acl_roles`;

// Trạng thái + các quyền hiện tại của 1 user (null = không tồn tại); dùng cho cả HTTP và socket
const loadAccount = async (userId) => {
  const [account] = await db.sequelize.query(
    `SELECT u.is_active, ${ROLES_SQL} FROM users u
     LEFT JOIN permissions p ON p.user_id = u.id
     WHERE u.id = :userId GROUP BY u.id`,
    { replacements: { userId }, type: db.sequelize.QueryTypes.SELECT },
  );
  return account ? { is_active: account.is_active, acl_roles: toAclRoles(account.acl_roles) } : null;
};

const unauthorized = (res, message) =>
  res.status(401).json({ success: false, message });

const authenticate = async (req, res, next) => {
  const header = req.headers.authorization || "";
  const [type, token] = header.split(" ");
  if (!/^Bearer$/i.test(type) || !token) {
    return unauthorized(res, "Bạn chưa đăng nhập");
  }

  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return unauthorized(res, "Token không hợp lệ hoặc đã hết hạn");
  }
  if (await tokenBlacklist.isBlacklisted(payload)) {
    return unauthorized(
      res,
      "Phiên đăng nhập đã kết thúc, vui lòng đăng nhập lại",
    );
  }

  // Đọc DB mỗi request: tài khoản bị khóa thì bị đăng xuất ngay (không đợi token hết hạn),
  // đổi quyền cũng có hiệu lực ngay. Lưu luôn danh sách quyền để guard không phải hỏi DB lần nữa.
  const account = await loadAccount(payload.id);
  if (!account?.is_active) {
    return unauthorized(res, "Tài khoản không tồn tại hoặc đã bị khóa");
  }

  req.user = payload;
  req.aclRoles = account.acl_roles;
  next();
};

// Danh sách quyền của user đang đăng nhập (bảng permissions), [] = không có quyền
const getAclRoles = async (req) => {
  if (req.aclRoles === undefined) {
    const [row] = await db.sequelize.query(
      `SELECT ${ROLES_SQL} FROM permissions p
       JOIN users u ON u.id = p.user_id AND u.is_active = TRUE
       WHERE p.user_id = :userId`,
      { replacements: { userId: req.user.id }, type: db.sequelize.QueryTypes.SELECT },
    );
    req.aclRoles = toAclRoles(row?.acl_roles);
  }
  return req.aclRoles;
};

const guard = (isOk, message) => async (req, res, next) => {
  if (!req.user) return res.status(401).json({ success: false, message: "Bạn chưa đăng nhập" });
  if (!isOk(await getAclRoles(req))) return res.status(403).json({ success: false, message });
  next();
};

// Theo thao tác: authorize(ACL_ACTION.EDIT) -> gộp các quyền có thao tác EDIT không (ACL_ROLE_ACTIONS)
const authorize = (...actions) => {
  if (actions.length === 0) throw new Error("authorize: cần ít nhất một thao tác");
  return guard((roles) => canDo(roles, ...actions), "Bạn không có quyền truy cập");
};

// Theo danh sách: authorizeRoles(access_rules.DATA_PAGES.ADD) -> có ít nhất 1 quyền nằm trong danh sách
const authorizeRoles = (allowedRoles) => {
  if (!allowedRoles?.length) throw new Error("authorizeRoles: cần danh sách acl_role");
  return guard((roles) => isAllowed(roles, allowedRoles), "Bạn không có quyền thực hiện thao tác này");
};

module.exports = { authenticate, authorize, authorizeRoles, getAclRoles, loadAccount };
