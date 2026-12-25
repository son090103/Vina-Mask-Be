"use strict";

const { Model } = require("sequelize");

// Tệp đính kèm của công việc
module.exports = (sequelize, DataTypes) => {
  class TaskFile extends Model {
    static associate(models) {
      TaskFile.belongsTo(models.Task, { foreignKey: "task_id", as: "task" });
      TaskFile.belongsTo(models.User, { foreignKey: "uploaded_by", as: "uploader" });
    }
  }

  TaskFile.init(
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      task_id: { type: DataTypes.INTEGER, allowNull: false },
      file_path: { type: DataTypes.STRING(1024), allowNull: false },
      display_name: { type: DataTypes.STRING(255), allowNull: false },
      mime_type: { type: DataTypes.STRING(150), allowNull: true },
      size_bytes: { type: DataTypes.BIGINT, allowNull: false },
      meta_data: { type: DataTypes.JSONB, allowNull: true },
      kind: { type: DataTypes.STRING(10), allowNull: false, defaultValue: "ASSIGN" }, // ASSIGN | RESULT
      uploaded_by: { type: DataTypes.INTEGER },
      uploaded_at: { type: DataTypes.DATE },
      deleted_at: { type: DataTypes.DATE, allowNull: true },
    },
    {
      sequelize,
      modelName: "TaskFile",
      tableName: "task_files",
      underscored: true,
      timestamps: false,
    },
  );

  return TaskFile;
};
