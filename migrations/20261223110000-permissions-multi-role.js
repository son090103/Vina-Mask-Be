"use strict";

// Một thành viên có nhiều quyền: mỗi quyền 1 dòng (user_id, acl_role), không trùng cặp.
// Không có dòng nào = không có quyền, nên bỏ các dòng NONE và không cho lưu NONE nữa.
// down: mỗi người giữ lại quyền cao nhất (ADMIN > OPERATOR > WRITER > READER).
const ROLES = ["ADMIN", "OPERATOR", "WRITER", "READER"];
const RANK_SQL = `CASE acl_role WHEN 'ADMIN' THEN 1 WHEN 'OPERATOR' THEN 2 WHEN 'WRITER' THEN 3 WHEN 'READER' THEN 4 ELSE 5 END`;

// Tên ràng buộc unique trên đúng 1 cột user_id (Postgres tự đặt khi tạo bảng)
const userIdUniqueName = async (queryInterface, transaction) => {
  const [rows] = await queryInterface.sequelize.query(
    `SELECT c.conname FROM pg_constraint c
     WHERE c.conrelid = 'permissions'::regclass AND c.contype = 'u'
       AND c.conkey = ARRAY[(SELECT attnum FROM pg_attribute
                             WHERE attrelid = 'permissions'::regclass AND attname = 'user_id')]::smallint[]`,
    { transaction },
  );
  return rows[0]?.conname;
};

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const q = (sql) => queryInterface.sequelize.query(sql, { transaction });
      await q(`DELETE FROM permissions WHERE acl_role NOT IN (${ROLES.map((r) => `'${r}'`).join(", ")})`);
      const name = await userIdUniqueName(queryInterface, transaction);
      if (name) await q(`ALTER TABLE permissions DROP CONSTRAINT "${name}"`);
      await q(`ALTER TABLE permissions ADD CONSTRAINT permissions_user_role_unique UNIQUE (user_id, acl_role)`);
      await q(`ALTER TABLE permissions DROP CONSTRAINT permissions_acl_role_check`);
      await q(
        `ALTER TABLE permissions ADD CONSTRAINT permissions_acl_role_check
         CHECK (acl_role IN (${ROLES.map((r) => `'${r}'`).join(", ")}))`,
      );
      await q(`ALTER TABLE permissions ALTER COLUMN acl_role DROP DEFAULT`);
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      const q = (sql) => queryInterface.sequelize.query(sql, { transaction });
      await q(
        `DELETE FROM permissions p USING (
           SELECT id, row_number() OVER (PARTITION BY user_id ORDER BY ${RANK_SQL}) AS rn FROM permissions
         ) x WHERE p.id = x.id AND x.rn > 1`,
      );
      await q(`ALTER TABLE permissions DROP CONSTRAINT permissions_user_role_unique`);
      await q(`ALTER TABLE permissions ADD CONSTRAINT permissions_user_id_key UNIQUE (user_id)`);
      await q(`ALTER TABLE permissions DROP CONSTRAINT permissions_acl_role_check`);
      await q(
        `ALTER TABLE permissions ADD CONSTRAINT permissions_acl_role_check
         CHECK (acl_role IN ('ADMIN', 'OPERATOR', 'WRITER', 'READER', 'NONE'))`,
      );
      await q(`ALTER TABLE permissions ALTER COLUMN acl_role SET DEFAULT 'NONE'`);
    });
  },
};
