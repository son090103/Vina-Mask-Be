"use strict";

const { Model } = require("sequelize");

// Token đã đăng xuất / refresh token đã dùng (chỉ lưu jti)
module.exports = (sequelize, DataTypes) => {
  class TokenBlacklist extends Model {
    static associate(models) {
      TokenBlacklist.belongsTo(models.User, {
        foreignKey: "user_id",
        as: "user",
      });
    }
  }

  TokenBlacklist.init(
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      jti: { type: DataTypes.STRING(64), allowNull: false, unique: true },
      token_type: {
        type: DataTypes.STRING(10),
        allowNull: false,
        validate: { isIn: [["ACCESS", "REFRESH"]] },
      },
      user_id: { type: DataTypes.INTEGER, allowNull: true },
      expires_at: { type: DataTypes.DATE, allowNull: false },
    },
    {
      sequelize,
      modelName: "TokenBlacklist",
      tableName: "token_blacklists",
      underscored: true,
      createdAt: "created_at",
      updatedAt: false,
    },
  );

  return TokenBlacklist;
};
