"use strict";

// Bảng permissions: mỗi user 1 dòng (user_id, acl_role), không còn entity.
// Chuyển users.acl_role sang permissions rồi bỏ cột đó. User không có dòng nào = NONE.
const ACL_ROLES = ["ADMIN", "OPERATOR", "WRITER", "READER", "NONE"];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.createTable(
        "permissions",
        {
          id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
          user_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            unique: true,
            references: { model: "users", key: "id" },
            onUpdate: "CASCADE",
            onDelete: "CASCADE",
          },
          acl_role: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "NONE" },
          created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
          updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
        },
        { transaction },
      );
      await queryInterface.addConstraint("permissions", {
        type: "check",
        fields: ["acl_role"],
        where: { acl_role: ACL_ROLES },
        name: "permissions_acl_role_check",
        transaction,
      });

      await queryInterface.sequelize.query(
        "INSERT INTO permissions (user_id, acl_role) SELECT id, acl_role FROM users ORDER BY id",
        { transaction },
      );
      await queryInterface.removeConstraint("users", "users_acl_role_check", { transaction });
      await queryInterface.removeColumn("users", "acl_role", { transaction });

      // Ghi lịch sử ai đổi quyền của ai (hàm audit_row có từ migration change-history)
      await queryInterface.sequelize.query(
        `CREATE TRIGGER audit_permissions AFTER INSERT OR UPDATE OR DELETE ON permissions
         FOR EACH ROW EXECUTE FUNCTION audit_row()`,
        { transaction },
      );
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "users",
        "acl_role",
        { type: Sequelize.STRING(20), allowNull: false, defaultValue: "READER" },
        { transaction },
      );
      await queryInterface.sequelize.query(
        "UPDATE users u SET acl_role = COALESCE((SELECT p.acl_role FROM permissions p WHERE p.user_id = u.id), 'NONE')",
        { transaction },
      );
      await queryInterface.addConstraint("users", {
        type: "check",
        fields: ["acl_role"],
        where: { acl_role: ACL_ROLES },
        name: "users_acl_role_check",
        transaction,
      });
      await queryInterface.dropTable("permissions", { transaction });
    });
  },
};
