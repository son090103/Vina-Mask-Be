"use strict";

// Gia hạn: admin đánh giá lý do là hợp lý hay bất hợp lý (dùng để đánh giá từng người sau này).
// Các lần gia hạn cũ chưa đánh giá thì để NULL; từ nay api bắt buộc chọn.
const REASON_TYPES = ["REASONABLE", "UNREASONABLE"];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "task_extensions",
        "reason_type",
        { type: Sequelize.STRING(15), allowNull: true },
        { transaction },
      );
      await queryInterface.addConstraint("task_extensions", {
        type: "check",
        fields: ["reason_type"],
        name: "task_extensions_reason_type_check",
        where: { reason_type: REASON_TYPES },
        transaction,
      });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeConstraint("task_extensions", "task_extensions_reason_type_check", { transaction });
      await queryInterface.removeColumn("task_extensions", "reason_type", { transaction });
    });
  },
};
