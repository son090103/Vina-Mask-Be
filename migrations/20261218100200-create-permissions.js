"use strict";

// Bảng nối users <-> entities: mỗi user có một mức quyền (ACL_ROLE) trên mỗi entity.
// Không có dòng nào cho cặp (user, entity) thì coi như NONE.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("permissions", {
      id: {
        type: Sequelize.INTEGER,
        autoIncrement: true,
        primaryKey: true,
        allowNull: false,
      },
      user_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: "users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE", // xóa user thì xóa luôn quyền của user đó
      },
      entity_id: {
        type: Sequelize.INTEGER,
        allowNull: false,
        references: { model: "entities", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE", // xóa chức năng thì xóa luôn các quyền trên chức năng đó
      },
      acl_role: {
        type: Sequelize.STRING(20),
        allowNull: false,
        defaultValue: "NONE",
      },
      created_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn("NOW"),
      },
      updated_at: {
        type: Sequelize.DATE,
        allowNull: false,
        defaultValue: Sequelize.fn("NOW"),
      },
    });

    await queryInterface.addConstraint("permissions", {
      fields: ["user_id", "entity_id"],
      type: "unique",
      name: "permissions_user_entity_unique",
    });
    await queryInterface.addIndex("permissions", ["entity_id"], {
      name: "permissions_entity_id_idx",
    });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("permissions");
  },
};
