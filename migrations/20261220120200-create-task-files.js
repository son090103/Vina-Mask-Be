"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
CREATE TABLE task_files (
  id            SERIAL PRIMARY KEY,
  task_id       INTEGER       NOT NULL REFERENCES tasks(id) ON UPDATE CASCADE ON DELETE CASCADE,
  file_path     VARCHAR(1024) NOT NULL,
  display_name  VARCHAR(255)  NOT NULL,
  mime_type     VARCHAR(150),
  size_bytes    BIGINT        NOT NULL,
  meta_data     JSONB,
  uploaded_by   INTEGER       NOT NULL DEFAULT current_actor()
                              REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  uploaded_at   TIMESTAMPTZ   NOT NULL DEFAULT now(),
  deleted_at    TIMESTAMPTZ,
  CONSTRAINT task_files_path_check CHECK (btrim(file_path) <> '' AND btrim(display_name) <> ''),
  CONSTRAINT task_files_size_check CHECK (size_bytes >= 0)
);
CREATE INDEX task_files_task_idx ON task_files (task_id) WHERE deleted_at IS NULL;

-- Đánh giá công việc (trang Đánh giá): mỗi người đánh giá 1 lần / việc

CREATE FUNCTION task_files_before_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.uploaded_by := COALESCE(current_actor(), NEW.uploaded_by);
    NEW.uploaded_at := now();
  ELSE
    NEW.task_id     := OLD.task_id;
    NEW.uploaded_by := OLD.uploaded_by;
    NEW.uploaded_at := OLD.uploaded_at;
  END IF;
  RETURN NEW;
END
$$;

CREATE TRIGGER task_files_before_write
BEFORE INSERT OR UPDATE ON task_files
FOR EACH ROW EXECUTE FUNCTION task_files_before_write();

-- updated_at
`, { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        DROP TABLE task_files;
        DROP FUNCTION task_files_before_write();
`, { transaction });
    });
  },
};
