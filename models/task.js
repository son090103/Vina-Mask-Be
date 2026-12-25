"use strict";

const { Model } = require("sequelize");

// Công việc được giao. Nhiều cột do trigger của database tự điền
// (assigned_by, assigned_at, completed_by, approval_status...): xem migration create-tasks.
module.exports = (sequelize, DataTypes) => {
  class Task extends Model {
    static associate(models) {
      Task.belongsTo(models.User, { foreignKey: "assignee_id", as: "assignee" });
      Task.belongsTo(models.User, { foreignKey: "assigned_by", as: "assigner" });
      Task.hasMany(models.TaskExtension, { foreignKey: "task_id", as: "extensions" });
      Task.hasMany(models.TaskFile, { foreignKey: "task_id", as: "files" });
    }
  }

  Task.init(
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      title: { type: DataTypes.STRING(255), allowNull: false },
      description: { type: DataTypes.TEXT, allowNull: true },
      assignee_id: { type: DataTypes.INTEGER, allowNull: false },
      assigned_by: { type: DataTypes.INTEGER },
      assigned_at: { type: DataTypes.DATE },
      period_type: { type: DataTypes.STRING(10), allowNull: false },
      start_date: { type: DataTypes.DATEONLY, allowNull: false },
      original_due_date: { type: DataTypes.DATEONLY, allowNull: false },
      manual_status: { type: DataTypes.STRING(10), allowNull: true },
      completed_at: { type: DataTypes.DATE, allowNull: true },
      completed_by: { type: DataTypes.INTEGER, allowNull: true },
      completion_note: { type: DataTypes.STRING(2000), allowNull: true }, // ghi chú khi hoàn thành
      approval_status: { type: DataTypes.STRING(10) },
      reviewed_by: { type: DataTypes.INTEGER, allowNull: true },
      reviewed_at: { type: DataTypes.DATE, allowNull: true },
      review_note: { type: DataTypes.STRING(1000), allowNull: true },
      deleted_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize,
      modelName: "Task",
      tableName: "tasks",
      underscored: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  );

  return Task;
};
