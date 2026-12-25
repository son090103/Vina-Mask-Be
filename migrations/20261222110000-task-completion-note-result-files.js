"use strict";

// Người làm bấm Hoàn thành: kèm ghi chú (tasks.completion_note) và tệp kết quả
// (task_files.kind = RESULT) để người duyệt xem. Tệp lúc giao việc: kind = ASSIGN.
const FILE_KINDS = ["ASSIGN", "RESULT"];

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface, Sequelize) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.addColumn(
        "tasks",
        "completion_note",
        { type: Sequelize.STRING(2000), allowNull: true },
        { transaction },
      );
      await queryInterface.addColumn(
        "task_files",
        "kind",
        { type: Sequelize.STRING(10), allowNull: false, defaultValue: "ASSIGN" },
        { transaction },
      );
      await queryInterface.addConstraint("task_files", {
        type: "check",
        fields: ["kind"],
        name: "task_files_kind_check",
        where: { kind: FILE_KINDS },
        transaction,
      });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.removeConstraint("task_files", "task_files_kind_check", { transaction });
      await queryInterface.removeColumn("task_files", "kind", { transaction });
      await queryInterface.removeColumn("tasks", "completion_note", { transaction });
    });
  },
};
