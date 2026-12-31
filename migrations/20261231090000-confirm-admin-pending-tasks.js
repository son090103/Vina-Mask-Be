"use strict";

// Việc của ADMIN không cần duyệt nữa: xác nhận luôn các việc ADMIN đã hoàn thành từ trước còn kẹt ở "đợi duyệt"
// (không tự duyệt việc của mình được nên không có cách nào thoát ra). reviewed_at do trigger điền.
/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
UPDATE tasks t
SET approval_status = 'APPROVED', reviewed_by = t.assignee_id
WHERE t.approval_status = 'PENDING'
  AND t.deleted_at IS NULL
  AND EXISTS (SELECT 1 FROM permissions p WHERE p.user_id = t.assignee_id AND p.acl_role = 'ADMIN');
`);
  },

  // Chỉ sửa dữ liệu: không quay lại được trạng thái đợi duyệt
  async down() {},
};
