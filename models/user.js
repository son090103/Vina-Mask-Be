"use strict";

const { Model } = require("sequelize");

module.exports = (sequelize, DataTypes) => {
  class User extends Model {
    static associate(models) {
      User.hasMany(models.Permission, { foreignKey: "user_id", as: "permissions" });
      User.hasMany(models.TokenBlacklist, { foreignKey: "user_id", as: "blacklistedTokens" });
    }

    // Không trả mật khẩu khi chuyển sang JSON (res.json(user))
    toJSON() {
      const { password, ...values } = this.get();
      return values;
    }
  }

  User.init(
    {
      id: { type: DataTypes.INTEGER, autoIncrement: true, primaryKey: true },
      email: {
        type: DataTypes.STRING(255),
        allowNull: false,
        unique: true,
        validate: { isEmail: true },
        set(value) {
          this.setDataValue("email", String(value).trim().toLowerCase());
        },
      },
      password: { type: DataTypes.STRING(255), allowNull: true },
      full_name: { type: DataTypes.STRING(255), allowNull: false },
      job_title: { type: DataTypes.STRING(100), allowNull: true }, // Chức vụ
      is_active: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
    },
    {
      sequelize,
      modelName: "User",
      tableName: "users",
      underscored: true,
      createdAt: "created_at",
      updatedAt: "updated_at",
      // Mặc định không lấy cột password; cần thì dùng User.scope("withPassword")
      defaultScope: { attributes: { exclude: ["password"] } },
      scopes: { withPassword: { attributes: { include: ["password"] } } },
    },
  );

  return User;
};
