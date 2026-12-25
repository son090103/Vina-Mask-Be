"use strict";

const crypto = require("crypto");
const bcrypt = require("bcryptjs");
const { ACL_ROLE } = require("../share/constants.js");

const leaderEmail = () =>
  (process.env.SEED_LEADER_EMAIL || "leader@vinamask.local").toLowerCase();

module.exports = {
  async up(queryInterface) {
    const email = leaderEmail();
    const [existing] = await queryInterface.sequelize.query(
      "SELECT id FROM users WHERE email = :email LIMIT 1",
      {
        replacements: { email },
        type: queryInterface.sequelize.QueryTypes.SELECT,
      },
    );
    if (existing) return; // đã có thì bỏ qua, không ghi đè mật khẩu
    const password =
      process.env.SEED_LEADER_PASSWORD ||
      crypto.randomBytes(9).toString("base64url");
    const now = new Date();
    await queryInterface.bulkInsert(
      "users",
      [
        {
          email,
          password: await bcrypt.hash(password, 10),
          full_name: "Leader",
          is_active: true,
          created_at: now,
          updated_at: now,
        },
      ],
      { ignoreDuplicates: true },
    );
    await queryInterface.sequelize.query(
      `INSERT INTO permissions (user_id, acl_role, created_at, updated_at)
       SELECT id, :aclRole, now(), now() FROM users WHERE email = :email
       ON CONFLICT (user_id, acl_role) DO NOTHING`,
      { replacements: { email, aclRole: ACL_ROLE.ADMIN } },
    );

    if (!process.env.SEED_LEADER_PASSWORD) {
      console.log(
        `[seed] Đã tạo leader ${email} với mật khẩu ngẫu nhiên: ${password} (hãy đổi sau khi đăng nhập)`,
      );
    } else {
      console.log(`[seed] Đã tạo leader ${email} (acl_role ADMIN)`);
    }
  },
  async down(queryInterface) {
    await queryInterface.bulkDelete("users", { email: leaderEmail() });
  },
};
