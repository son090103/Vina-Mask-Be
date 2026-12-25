"use strict";

const { Model } = require("sequelize");

// Lịch sử gia hạn: chỉ thêm (task_id, new_due_date, reason), trigger điền phần còn lại
module.exports = (sequelize, DataTypes) => {
  class TaskExtension extends Model {
    static associate(models) {
      TaskExtension.belongsTo(models.Task, { foreignKey: "task_id", as: "task" });
      TaskExtension.belongsTo(models.User, { foreignKey: "extended_by", as: "extender" });
    }
  }

  TaskExtension.init(
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      task_id: { type: DataTypes.INTEGER, allowNull: false },
      old_due_date: { type: DataTypes.DATEONLY },
      new_due_date: { type: DataTypes.DATEONLY, allowNull: false },
      reason: { type: DataTypes.STRING(1000), allowNull: false },
      reason_type: { type: DataTypes.STRING(15), allowNull: true }, // REASONABLE | UNREASONABLE
      extended_by: { type: DataTypes.INTEGER },
      extended_at: { type: DataTypes.DATE },
    },
    {
      sequelize,
      modelName: "TaskExtension",
      tableName: "task_extensions",
      underscored: true,
      timestamps: false,
    },
  );

  return TaskExtension;
};
