const bcrypt = require("bcryptjs");
const db = require("../../models");
const { httpError } = require("../util/http-error");
const { withActor } = require("../util/actor.util");
const authService = require("./auth.service");

// PUT /api/profile: người đăng nhập tự đổi tên / mật khẩu của mình.
// Email, chức vụ, quyền, trạng thái do Quản trị / Điều hành đổi ở trang Thành viên.
const update = async (userId, { full_name: fullName, current_password: current, new_password: next }) => {
  const user = await db.User.scope("withPassword").findByPk(userId);
  if (!user || !user.is_active) throw httpError(401, "Tài khoản không tồn tại hoặc đã bị khóa");

  const values = {};
  if (fullName !== undefined) values.full_name = fullName;
  if (next !== undefined) {
    if (!(await bcrypt.compare(String(current), user.password))) {
      throw httpError(400, "Mật khẩu hiện tại không đúng", { current_password: "Mật khẩu hiện tại không đúng" });
    }
    if (await bcrypt.compare(next, user.password)) {
      throw httpError(400, "Mật khẩu mới phải khác mật khẩu hiện tại", {
        new_password: "Mật khẩu mới phải khác mật khẩu hiện tại",
      });
    }
    values.password = await bcrypt.hash(next, 10);
  }
  await withActor(userId, (transaction) => user.update(values, { transaction }));
  return authService.getMe(userId);
};

module.exports = { update };
