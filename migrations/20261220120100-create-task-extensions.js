"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
CREATE TABLE task_extensions (
  id            SERIAL PRIMARY KEY,
  task_id       INTEGER       NOT NULL REFERENCES tasks(id) ON UPDATE CASCADE ON DELETE CASCADE,
  old_due_date  DATE          NOT NULL,
  new_due_date  DATE          NOT NULL,
  reason        VARCHAR(1000) NOT NULL,
  extended_by   INTEGER       NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  extended_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  CONSTRAINT task_extensions_dates_check  CHECK (new_due_date > old_due_date),
  CONSTRAINT task_extensions_reason_check CHECK (btrim(reason) <> ''),
  CONSTRAINT task_extensions_step_unique  UNIQUE (task_id, old_due_date),
  CONSTRAINT task_extensions_date_unique  UNIQUE (task_id, new_due_date)
);

-- Tệp đính kèm của công việc (file_path là khóa lưu trữ, không lưu URL tạm)

CREATE FUNCTION task_extensions_before_insert() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_original date;
  v_latest   date;
BEGIN
  SELECT original_due_date INTO v_original
  FROM tasks
  WHERE id = NEW.task_id AND completed_at IS NULL AND deleted_at IS NULL
  FOR UPDATE;                                    -- 2 người gia hạn cùng lúc thì xếp hàng

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Không tìm thấy công việc đang mở để gia hạn' USING ERRCODE = 'check_violation';
  END IF;

  SELECT max(new_due_date) INTO v_latest FROM task_extensions WHERE task_id = NEW.task_id;

  NEW.old_due_date := COALESCE(v_latest, v_original);
  NEW.extended_by  := COALESCE(current_actor(), NEW.extended_by);
  NEW.extended_at  := now();

  IF NEW.new_due_date <= NEW.old_due_date THEN
    RAISE EXCEPTION 'Hạn mới phải sau hạn hiện tại (%)', to_char(NEW.old_due_date, 'DD/MM/YYYY')
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER task_extensions_before_insert
BEFORE INSERT ON task_extensions
FOR EACH ROW EXECUTE FUNCTION task_extensions_before_insert();

-- Lịch sử gia hạn không được sửa
CREATE FUNCTION reject_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Bảng % chỉ được thêm, không được sửa', TG_TABLE_NAME USING ERRCODE = 'check_violation';
END
$$;

CREATE TRIGGER task_extensions_no_update
BEFORE UPDATE ON task_extensions
FOR EACH ROW EXECUTE FUNCTION reject_update();

-- Người tải tệp không đổi được
`, { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        DROP TABLE task_extensions;
        DROP FUNCTION reject_update();
        DROP FUNCTION task_extensions_before_insert();
`, { transaction });
    });
  },
};
