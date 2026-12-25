const bcrypt = require("bcryptjs");
const { Op, UniqueConstraintError } = require("sequelize");
const db = require("../../models");
const { httpError } = require("../util/http-error");
const { parsePaging, parseSort, likePattern } = require("../util/request.util");
const { toFields } = require("../../share/fields.js");
const { FIELDS_USER } = require("../../share/fields_user.js");
const { ACL_ROLE, toAclRoles } = require("../../share/constants.js");
const { isAllowed } = require("../../share/rules.js");
const { withActor } = require("../util/actor.util");
const socket = require("../socket/socket");

const withPermission = {
  association: "permissions",
  attributes: ["acl_role"],
  separate: true,
};
const toRow = (user) => {
  if (!user) return user;
  const { permissions, ...rest } = user.get({ plain: true });
  return {
    ...rest,
    acl_roles: toAclRoles((permissions ?? []).map((p) => p.acl_role)),
  };
};
const toMember = (data) =>
  toFields(FIELDS_USER, Array.isArray(data) ? data.map(toRow) : toRow(data));

const SORTABLE = ["id", "full_name", "email", "is_active", "created_at"];

// Sắp tên theo bảng chữ cái tiếng Việt (D trước Đ...). PostgreSQL không có collation tiếng Việt thì sắp mặc định
const VI_COLLATIONS = ["vi-x-icu", "vi-VN-x-icu", "vi_VN", "vi-VN", "vi"];
let viCollation;
const getViCollation = async () => {
  if (viCollation === undefined) {
    const [row] = await db.sequelize.query(
      "SELECT collname FROM pg_collation WHERE collname = ANY(ARRAY[:names]::text[]) ORDER BY array_position(ARRAY[:names]::text[], collname::text) LIMIT 1",
      { replacements: { names: VI_COLLATIONS }, type: db.sequelize.QueryTypes.SELECT },
    );
    viCollation = row?.collname ?? null;
  }
  return viCollation;
};
const toOrder = async (sort) => {
  const order = parseSort(sort, SORTABLE);
  const collation = order[0][0] === "full_name" ? await getViCollation() : null;
  if (!collation) return order;
  return [
    [db.sequelize.literal(`"User"."full_name" COLLATE "${collation}"`), order[0][1]],
    ["id", "ASC"],
  ];
};

// Điều kiện lọc (query đã qua memberListQuerySchema: is_active là boolean, acl_role hợp lệ)
const buildWhere = ({
  keyword,
  acl_role: aclRole,
  is_active: isActive,
} = {}) => {
  const where = {};
  if (keyword && String(keyword).trim()) {
    const pattern = likePattern(keyword);
    const folded = db.sequelize.fn("vn_fold", pattern);
    where[Op.or] = ["full_name", "email"].map((column) =>
      db.sequelize.where(
        db.sequelize.fn("vn_fold", db.sequelize.col(column)),
        Op.like,
        folded,
      ),
    );
  }
  // Lọc theo 1 quyền: người có quyền đó (trong các quyền của họ); NONE = chưa có quyền nào
  if (aclRole === ACL_ROLE.NONE) {
    where.id = {
      [Op.notIn]: db.sequelize.literal("(SELECT user_id FROM permissions)"),
    };
  } else if (Object.values(ACL_ROLE).includes(aclRole)) {
    where.id = {
      [Op.in]: db.sequelize.literal(
        `(SELECT user_id FROM permissions WHERE acl_role = ${db.sequelize.escape(aclRole)})`,
      ),
    };
  }
  if (typeof isActive === "boolean") where.is_active = isActive;
  return where;
};

const findOrFail = async (id) => {
  const user = await db.User.findByPk(id, { include: [withPermission] });
  if (!user) throw httpError(404, "Không tìm thấy thành viên");
  return user;
};

// Báo lỗi 409 nếu email đã có người dùng (bỏ qua chính user đang sửa)
const assertEmailFree = async (email, exceptId) => {
  const where = { email };
  if (exceptId) where.id = { [Op.ne]: exceptId };
  if (await db.User.count({ where })) {
    throw httpError(409, "Email đã được sử dụng", {
      email: "Email đã được sử dụng",
    });
  }
};

// Bắt lỗi trùng email khi hai request tạo/sửa cùng lúc
const saveOrConflict = async (action) => {
  try {
    return await action();
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      throw httpError(409, "Email đã được sử dụng", {
        email: "Email đã được sử dụng",
      });
    }
    throw error;
  }
};

// GET /api/members?keyword=&acl_role=&is_active=&page=1&limit=20&sort=created_at:desc
const list = async (query = {}) => {
  const { page, limit, offset } = parsePaging(query);
  const { rows, count } = await db.User.findAndCountAll({
    where: buildWhere(query),
    include: [withPermission],
    order: await toOrder(query.sort),
    limit,
    offset,
  });
  return {
    rows: toMember(rows),
    pagination: {
      page,
      limit,
      total: count,
      totalPages: Math.ceil(count / limit),
    },
  };
};

// GET /api/members/:id
const getById = async (id) => toMember(await findOrFail(id));

// Chỉ Quản trị mới được cấp / gỡ quyền Quản trị (Điều hành sửa được thành viên nhưng không tự nâng ai lên Quản trị)
const assertCanChangeAdmin = (before, after, currentRoles) => {
  const touched =
    before.includes(ACL_ROLE.ADMIN) !== after.includes(ACL_ROLE.ADMIN);
  if (touched && !isAllowed(currentRoles, [ACL_ROLE.ADMIN])) {
    throw httpError(403, "Chỉ Quản trị mới được cấp hoặc gỡ quyền Quản trị", {
      acl_roles: "Chỉ Quản trị mới được cấp hoặc gỡ quyền Quản trị",
    });
  }
};

// Ghi lại bộ quyền của user: thêm quyền mới tick, xóa quyền bỏ tick
const saveRoles = async (userId, before, after, transaction) => {
  const removed = before.filter((r) => !after.includes(r));
  const added = after.filter((r) => !before.includes(r));
  if (removed.length) {
    await db.Permission.destroy({
      where: { user_id: userId, acl_role: removed },
      transaction,
    });
  }
  if (added.length) {
    await db.Permission.bulkCreate(
      added.map((acl_role) => ({ user_id: userId, acl_role })),
      { transaction },
    );
  }
};

// POST /api/members (data đã qua memberCreateSchema): tạo user + các dòng quyền trong 1 transaction
const create = async (
  { acl_roles: aclRoles, ...values },
  currentUser,
  currentRoles,
) => {
  const roles = toAclRoles(aclRoles ?? [ACL_ROLE.READER]);
  assertCanChangeAdmin([], roles, currentRoles);
  await assertEmailFree(values.email);
  values.password = await bcrypt.hash(values.password, 10);
  const id = await saveOrConflict(() =>
    withActor(currentUser.id, async (transaction) => {
      const user = await db.User.create(values, { transaction });
      await saveRoles(user.id, [], roles, transaction);
      return user.id;
    }),
  );
  return toMember(await findOrFail(id));
};

// Không có xóa thành viên: người nghỉ việc thì khóa (is_active = false) để giữ lại
// công việc đã giao / được giao và lịch sử, cấp trên vẫn tra được ai chịu trách nhiệm.

// PUT /api/members/:id: chỉ sửa field có gửi lên; password để trống là giữ nguyên (data đã qua memberUpdateSchema)
const update = async (
  id,
  { acl_roles: aclRoles, ...values },
  currentUser,
  currentRoles,
) => {
  const user = await findOrFail(id);
  const before = toRow(user).acl_roles;
  const after = aclRoles === undefined ? before : toAclRoles(aclRoles);
  const rolesChanged = before.join() !== after.join();

  // Tài khoản Quản trị chỉ Quản trị khác mới sửa được (mật khẩu, email, tên, khóa...):
  // tránh Điều hành đổi mật khẩu Quản trị rồi đăng nhập thay, hoặc khóa hết Quản trị
  if (before.includes(ACL_ROLE.ADMIN) && !isAllowed(currentRoles, [ACL_ROLE.ADMIN])) {
    throw httpError(403, "Chỉ Quản trị mới được sửa tài khoản Quản trị");
  }
  if (id === currentUser.id && values.is_active === false) {
    throw httpError(400, "Không thể tự khóa tài khoản của chính mình", {
      is_active: "Không thể tự khóa tài khoản",
    });
  }
  if (id === currentUser.id && rolesChanged) {
    throw httpError(400, "Không thể tự đổi quyền của chính mình", {
      acl_roles: "Không thể tự đổi quyền của chính mình",
    });
  }
  assertCanChangeAdmin(before, after, currentRoles);
  if (values.email && values.email !== user.email)
    await assertEmailFree(values.email, id);
  if (values.password) values.password = await bcrypt.hash(values.password, 10);

  await saveOrConflict(() =>
    withActor(currentUser.id, async (transaction) => {
      if (Object.keys(values).length)
        await user.update(values, { transaction });
      if (rolesChanged) await saveRoles(id, before, after, transaction);
    }),
  );
  // Khóa tài khoản -> ngắt kết nối realtime; đổi quyền -> vào / ra phòng nhận cập nhật công việc
  if (rolesChanged || "is_active" in values) {
    socket.syncUser(id).catch((err) => console.error("[socket] syncUser:", err.message));
  }
  return toMember(await findOrFail(id));
};

// GET /api/members/export/excel: file CSV (Excel mở được), cùng bộ lọc với danh sách
const exportCsv = async (query = {}) => {
  const columns = FIELDS_USER.filter((field) => field.inTable && !field.hidden);
  const users = await db.User.findAll({
    where: buildWhere(query),
    include: [withPermission],
    order: await toOrder(query.sort),
  });

  const cell = (value) => {
    if (value === null || value === undefined) return "";
    const text =
      value instanceof Date
        ? value.toISOString()
        : Array.isArray(value)
          ? value.join("; ")
          : String(value);
    // Chặn công thức Excel (=, +, -, @) và thoát dấu ngoặc kép
    const safe = /^[=+\-@]/.test(text) ? `'${text}` : text;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  // Ô chọn (select / multiselect) xuất nhãn thay cho mã
  const display = (field, value) => {
    const options = field.select?.options;
    if (!options) return value;
    const label = (v) => options.find((o) => o.value === v)?.label ?? v;
    return Array.isArray(value) ? value.map(label) : value;
  };

  const lines = [
    columns.map((field) => cell(field.label)).join(","),
    ...toMember(users).map((row) =>
      columns.map((field) => cell(display(field, row[field.name]))).join(","),
    ),
  ];
  return "\uFEFF" + lines.join("\r\n"); // BOM để Excel đọc đúng tiếng Việt
};

module.exports = { list, getById, create, update, exportCsv };
