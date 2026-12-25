"use strict";

const { Model } = require("sequelize");
const { ACL_ROLE_ORDER } = require("../share/constants.js");

// Quyền của user: mỗi quyền 1 dòng, 1 user có thể nhiều quyền (không trùng cặp user_id + acl_role).
// Không có dòng nào = không có quyền
module.exports = (sequelize, DataTypes) => {
  class Permission extends Model {
    static associate(models) {
      Permission.belongsTo(models.User, { foreignKey: "user_id", as: "user" });
    }
  }

  Permission.init(
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      user_id: { type: DataTypes.INTEGER, allowNull: false, unique: "permissions_user_role_unique" },
      acl_role: {
        type: DataTypes.STRING(20),
        allowNull: false,
        unique: "permissions_user_role_unique",
        validate: { isIn: [[...ACL_ROLE_ORDER]] },
      },
    },
    {
      sequelize,
      modelName: "Permission",
      tableName: "permissions",
      underscored: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
    },
  );

  return Permission;
};
