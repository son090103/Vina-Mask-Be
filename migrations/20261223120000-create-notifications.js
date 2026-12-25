"use strict";

// Thông báo cho từng người nhận (giao việc, đổi trạng thái, gia hạn, duyệt...), đẩy realtime qua socket
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
CREATE TABLE notifications (
  id          SERIAL PRIMARY KEY,
  user_id     INTEGER      NOT NULL REFERENCES users(id) ON UPDATE CASCADE ON DELETE CASCADE,
  actor_id    INTEGER      NULL     REFERENCES users(id) ON UPDATE CASCADE ON DELETE SET NULL,
  task_id     INTEGER      NULL     REFERENCES tasks(id) ON UPDATE CASCADE ON DELETE SET NULL,
  type        VARCHAR(40)  NOT NULL,
  title       VARCHAR(500) NOT NULL,
  body        VARCHAR(1000) NULL,
  read_at     TIMESTAMPTZ  NULL,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT now()
);
CREATE INDEX notifications_user_id_idx ON notifications (user_id, id DESC);
CREATE INDEX notifications_unread_idx ON notifications (user_id) WHERE read_at IS NULL;
`);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP TABLE IF EXISTS notifications");
  },
};
