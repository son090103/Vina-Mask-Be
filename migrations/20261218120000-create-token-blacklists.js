"use strict";

// Token đã đăng xuất (hoặc refresh token đã dùng). Chỉ lưu jti (mã định danh của token), không lưu token.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.createTable("token_blacklists", {
      id: { type: Sequelize.INTEGER, autoIncrement: true, primaryKey: true, allowNull: false },
      jti: { type: Sequelize.STRING(64), allowNull: false, unique: true },
      token_type: { type: Sequelize.STRING(10), allowNull: false }, // ACCESS | REFRESH
      user_id: {
        type: Sequelize.INTEGER,
        allowNull: true,
        references: { model: "users", key: "id" },
        onUpdate: "CASCADE",
        onDelete: "CASCADE",
      },
      // Thời điểm token tự hết hạn: sau mốc này token vô dụng, có thể xóa khỏi blacklist
      expires_at: { type: Sequelize.DATE, allowNull: false },
      created_at: { type: Sequelize.DATE, allowNull: false, defaultValue: Sequelize.fn("NOW") },
    });
    await queryInterface.addIndex("token_blacklists", ["created_at"], { name: "token_blacklists_created_at_idx" });
  },

  async down(queryInterface) {
    await queryInterface.dropTable("token_blacklists");
  },
};
