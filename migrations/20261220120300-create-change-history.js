"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
CREATE TABLE change_history (
  id           BIGSERIAL PRIMARY KEY,
  change_time  TIMESTAMPTZ  NOT NULL DEFAULT now(),
  user_id      INTEGER,                 -- không khóa ngoại: giữ lịch sử cả khi user bị xóa
  user_name    VARCHAR(255) NOT NULL,   -- email người thao tác tại thời điểm đó
  ref_table    VARCHAR(64)  NOT NULL,
  ref_id       VARCHAR(64)  NOT NULL,
  mode         SMALLINT     NOT NULL,
  old_data     JSONB,
  new_data     JSONB,
  CONSTRAINT change_history_mode_check CHECK (mode IN (1, 2, 3, 4))
);
CREATE INDEX change_history_record_idx ON change_history (ref_table, ref_id, change_time);
CREATE INDEX change_history_actor_idx  ON change_history (user_id, change_time);

-- =====================================================================
-- C. TRIGGER NGHIỆP VỤ
-- =====================================================================

-- Giao việc / đổi người nhận / hoàn thành / phê duyệt

CREATE FUNCTION audit_row() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_actor integer := current_actor();
  v_name  varchar(255);
  v_old   jsonb;
  v_new   jsonb;
  v_mode  smallint;
BEGIN
  IF TG_OP <> 'INSERT' THEN v_old := to_jsonb(OLD) - 'password'; END IF;
  IF TG_OP <> 'DELETE' THEN v_new := to_jsonb(NEW) - 'password'; END IF;

  IF TG_OP = 'UPDATE' THEN
    -- Đổi mật khẩu: ghi nhận là có đổi, không lưu mật khẩu
    IF (to_jsonb(OLD) ->> 'password') IS DISTINCT FROM (to_jsonb(NEW) ->> 'password') THEN
      v_new := v_new || '{"password_changed": true}';
    END IF;
    -- Không có gì đổi ngoài updated_at thì bỏ qua
    IF (v_old - 'updated_at') = (v_new - 'updated_at') THEN
      RETURN NULL;
    END IF;
  END IF;

  v_mode := CASE
    WHEN TG_OP = 'INSERT' THEN 1
    WHEN TG_OP = 'DELETE' THEN 3
    WHEN v_old ? 'deleted_at' AND v_old ->> 'deleted_at' IS NULL AND v_new ->> 'deleted_at' IS NOT NULL THEN 3
    WHEN v_old ? 'deleted_at' AND v_old ->> 'deleted_at' IS NOT NULL AND v_new ->> 'deleted_at' IS NULL THEN 4
    ELSE 2
  END;

  SELECT email INTO v_name FROM users WHERE id = v_actor;

  INSERT INTO change_history (user_id, user_name, ref_table, ref_id, mode, old_data, new_data)
  VALUES (v_actor, COALESCE(v_name, 'system'), TG_TABLE_NAME,
          COALESCE(v_new ->> 'id', v_old ->> 'id'), v_mode, v_old, v_new);
  RETURN NULL;
END
$$;

CREATE TRIGGER audit_tasks AFTER INSERT OR UPDATE OR DELETE ON tasks FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_task_extensions AFTER INSERT OR DELETE ON task_extensions FOR EACH ROW EXECUTE FUNCTION audit_row();
CREATE TRIGGER audit_task_files AFTER INSERT OR UPDATE OR DELETE ON task_files FOR EACH ROW EXECUTE FUNCTION audit_row();
`, { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        DROP TRIGGER audit_task_files ON task_files;
        DROP TRIGGER audit_task_extensions ON task_extensions;
        DROP TRIGGER audit_tasks ON tasks;
        DROP TABLE change_history;
        DROP FUNCTION audit_row();
`, { transaction });
    });
  },
};
