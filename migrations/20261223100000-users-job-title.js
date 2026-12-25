"use strict";

// Chức vụ của thành viên (Nhân viên, Trưởng phòng...): không bắt buộc.
// Dùng ở trang Thành viên và cột "Chức vụ" của báo cáo tiến độ (src/templates).

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.addColumn("users", "job_title", { type: Sequelize.STRING(100), allowNull: true });
  },

  async down(queryInterface) {
    await queryInterface.removeColumn("users", "job_title");
  },
};
