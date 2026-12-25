"use strict";

// Bỏ phân quyền theo chức năng (entities + permissions).
// Mỗi user chỉ còn 1 mức quyền: users.acl_role (thay cho users.role LEADER/MEMBER).
//   LEADER -> ADMIN, MEMBER -> mức quyền cao nhất đang có trong permissions (không có thì READER)
const ACL_ROLES = ["ADMIN", "OPERATOR", "WRITER", "READER", "NONE"];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "users",
        "acl_role",
        { type: Sequelize.STRING(20), allowNull: false, defaultValue: "READER" },
        { transaction },
      );

      await queryInterface.sequelize.query(
        `UPDATE users u SET acl_role = CASE
           WHEN u.role = 'LEADER' THEN 'ADMIN'
           ELSE COALESCE((
             SELECT p.acl_role FROM permissions p WHERE p.user_id = u.id
             ORDER BY array_position(ARRAY['ADMIN','OPERATOR','WRITER','READER','NONE']::varchar[], p.acl_role)
             LIMIT 1
           ), 'READER')
         END`,
        { transaction },
      );

      await queryInterface.addConstraint("users", {
        type: "check",
        fields: ["acl_role"],
        where: { acl_role: ACL_ROLES },
        name: "users_acl_role_check",
        transaction,
      });

      await queryInterface.removeColumn("users", "role", { transaction });
      await queryInterface.dropTable("permissions", { transaction });
      await queryInterface.dropTable("entities", { transaction });
    });
  },

  async down(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "users",
        "role",
        { type: Sequelize.STRING(20), allowNull: false, defaultValue: "MEMBER" },
        { transaction },
      );
      await queryInterface.sequelize.query(
        "UPDATE users SET role = CASE WHEN acl_role = 'ADMIN' THEN 'LEADER' ELSE 'MEMBER' END",
        { transaction },
      );

      const timestamps = {
        created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
        updated_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
      };
      await queryInterface.createTable(
        "entities",
        {
          id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
          code: { type: Sequelize.STRING(50), allowNull: false, unique: true },
          name: { type: Sequelize.STRING(255), allowNull: false },
          description: { type: Sequelize.TEXT, allowNull: true },
          is_active: { type: Sequelize.BOOLEAN, allowNull: false, defaultValue: true },
          ...timestamps,
        },
        { transaction },
      );
      await queryInterface.createTable(
        "permissions",
        {
          id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
          user_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: "users", key: "id" },
            onUpdate: "CASCADE",
            onDelete: "CASCADE",
          },
          entity_id: {
            type: Sequelize.INTEGER,
            allowNull: false,
            references: { model: "entities", key: "id" },
            onUpdate: "CASCADE",
            onDelete: "CASCADE",
          },
          acl_role: { type: Sequelize.STRING(20), allowNull: false, defaultValue: "NONE" },
          ...timestamps,
        },
        { transaction },
      );
      await queryInterface.addConstraint("permissions", {
        type: "unique",
        fields: ["user_id", "entity_id"],
        name: "permissions_user_entity_unique",
        transaction,
      });

      await queryInterface.removeConstraint("users", "users_acl_role_check", { transaction });
      await queryInterface.removeColumn("users", "acl_role", { transaction });
    });
  },
};
