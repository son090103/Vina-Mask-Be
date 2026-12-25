"use strict";

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
CREATE FUNCTION current_actor() RETURNS integer
LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('app.actor_id', true), '')::integer
$$;

-- Tự cập nhật updated_at khi sửa dòng

CREATE TABLE tasks (
  id                 SERIAL PRIMARY KEY,
  title              VARCHAR(255) NOT NULL,
  description        TEXT,
  assignee_id        INTEGER      NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  assigned_by        INTEGER      NOT NULL DEFAULT current_actor()
                                  REFERENCES users(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  assigned_at        TIMESTAMPTZ  NOT NULL DEFAULT now(),
  period_type        VARCHAR(10)  NOT NULL DEFAULT 'DAY',
  start_date         DATE         NOT NULL,
  original_due_date  DATE         NOT NULL,                -- hạn ban đầu, không sửa (gia hạn qua task_extensions)
  manual_status      VARCHAR(10),
  completed_at       TIMESTAMPTZ,
  completed_by       INTEGER      REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  approval_status    VARCHAR(10)  NOT NULL DEFAULT 'NONE',
  reviewed_by        INTEGER      REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  reviewed_at        TIMESTAMPTZ,
  review_note        VARCHAR(1000),
  created_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ  NOT NULL DEFAULT now(),
  deleted_at         TIMESTAMPTZ,                          -- xóa mềm
  CONSTRAINT tasks_title_check        CHECK (btrim(title) <> ''),
  CONSTRAINT tasks_dates_check        CHECK (original_due_date >= start_date),
  CONSTRAINT tasks_period_type_check  CHECK (period_type IN ('DAY', 'WEEK', 'MONTH', 'QUARTER', 'YEAR')),
  CONSTRAINT tasks_manual_status_check
    CHECK (manual_status IS NULL OR (manual_status IN ('TODO', 'DOING', 'EXTENDED', 'LATE') AND completed_at IS NULL)),
  CONSTRAINT tasks_approval_status_check
    CHECK (approval_status IN ('NONE', 'PENDING', 'APPROVED', 'REJECTED')),
  -- Chỉ việc đã hoàn thành mới chờ duyệt / được duyệt
  CONSTRAINT tasks_approval_done_check
    CHECK (approval_status NOT IN ('PENDING', 'APPROVED') OR completed_at IS NOT NULL),
  -- Đã duyệt / trả lại thì phải có người duyệt và thời điểm
  CONSTRAINT tasks_review_check
    CHECK ((approval_status IN ('APPROVED', 'REJECTED')) = (reviewed_by IS NOT NULL AND reviewed_at IS NOT NULL)),
  CONSTRAINT tasks_completed_by_check CHECK (completed_at IS NOT NULL OR completed_by IS NULL)
);
CREATE INDEX tasks_assignee_idx ON tasks (assignee_id, start_date) WHERE deleted_at IS NULL;
CREATE INDEX tasks_period_idx   ON tasks (start_date, original_due_date) WHERE deleted_at IS NULL;
CREATE INDEX tasks_approval_idx ON tasks (approval_status) WHERE deleted_at IS NULL AND approval_status = 'PENDING';

-- Lịch sử gia hạn: chỉ thêm, không sửa.
-- Api chỉ cần INSERT (task_id, new_due_date, reason); old_due_date,
-- extended_by, extended_at do trigger điền.

CREATE FUNCTION tasks_before_write() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.assigned_by := COALESCE(current_actor(), NEW.assigned_by);
    NEW.assigned_at := now();
    NEW.approval_status := CASE WHEN NEW.completed_at IS NULL THEN 'NONE' ELSE 'PENDING' END;
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    IF NEW.completed_at IS NOT NULL THEN
      NEW.completed_by := COALESCE(current_actor(), NEW.completed_by);
    END IF;
    IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.assignee_id AND is_active) THEN
      RAISE EXCEPTION 'Người nhận không hợp lệ hoặc đã bị khóa' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- UPDATE
  IF NEW.original_due_date IS DISTINCT FROM OLD.original_due_date THEN
    RAISE EXCEPTION 'Không sửa hạn gốc, hãy gia hạn qua task_extensions' USING ERRCODE = 'check_violation';
  END IF;

  IF NEW.assignee_id IS DISTINCT FROM OLD.assignee_id THEN
    IF NOT EXISTS (SELECT 1 FROM users WHERE id = NEW.assignee_id AND is_active) THEN
      RAISE EXCEPTION 'Người nhận không hợp lệ hoặc đã bị khóa' USING ERRCODE = 'check_violation';
    END IF;
    NEW.assigned_by := COALESCE(current_actor(), NEW.assigned_by);
    NEW.assigned_at := now();
  ELSE
    NEW.assigned_by := OLD.assigned_by;
    NEW.assigned_at := OLD.assigned_at;
  END IF;

  -- Phê duyệt / trả lại
  IF NEW.approval_status IS DISTINCT FROM OLD.approval_status
     AND NEW.approval_status IN ('APPROVED', 'REJECTED') THEN
    IF OLD.approval_status <> 'PENDING' THEN
      RAISE EXCEPTION 'Chỉ duyệt được công việc đang chờ duyệt' USING ERRCODE = 'check_violation';
    END IF;
    NEW.reviewed_by := COALESCE(current_actor(), NEW.reviewed_by);
    NEW.reviewed_at := now();
    IF NEW.approval_status = 'REJECTED' THEN
      NEW.completed_at := NULL;              -- trả lại: việc mở lại
    END IF;
  END IF;

  -- Hoàn thành / mở lại
  IF OLD.completed_at IS NULL AND NEW.completed_at IS NOT NULL THEN
    NEW.completed_by := COALESCE(current_actor(), NEW.completed_by);
    NEW.manual_status := NULL;
    NEW.approval_status := 'PENDING';
    NEW.reviewed_by := NULL;
    NEW.reviewed_at := NULL;
    NEW.review_note := NULL;
  ELSIF OLD.completed_at IS NOT NULL AND NEW.completed_at IS NULL THEN
    NEW.completed_by := NULL;
    IF NEW.approval_status <> 'REJECTED' THEN
      NEW.approval_status := 'NONE';
      NEW.reviewed_by := NULL;
      NEW.reviewed_at := NULL;
      NEW.review_note := NULL;
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END
$$;

CREATE TRIGGER tasks_before_write
BEFORE INSERT OR UPDATE ON tasks
FOR EACH ROW EXECUTE FUNCTION tasks_before_write();

-- Gia hạn: khóa công việc, lấy hạn hiện tại làm old_due_date
`, { transaction });
    });
  },

  async down(queryInterface) {
    await queryInterface.sequelize.transaction(async (transaction) => {
      await queryInterface.sequelize.query(`
        DROP TABLE tasks;
        DROP FUNCTION tasks_before_write();
        DROP FUNCTION current_actor();
`, { transaction });
    });
  },
};
