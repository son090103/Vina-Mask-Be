const taskService = require("../service/task.service");
const taskValidation = require("../validation/task.validation");
const { getAclRoles } = require("../middleware/auth.middleware");
const { removeUploaded } = require("../middleware/upload.middleware");
const { access_rules, isAllowed } = require("../../share/rules.js");

// Ai được xem tất cả công việc (access_rules.DATA_PAGES.READ: ADMIN, OPERATOR, WRITER, READER);
// còn lại chỉ xem việc được giao cho mình
const scopeOf = async (req) => ({
  user: req.user,
  canSeeAll: isAllowed(await getAclRoles(req), access_rules.DATA_PAGES.READ),
});

// GET /api/tasks
const list = async (req, res) => {
  const query = taskValidation.listQuery(req.query);
  res.json({ success: true, data: await taskService.list(query, await scopeOf(req)) });
};

// GET /api/tasks/:id
const getById = async (req, res) => {
  const id = taskValidation.id(req.params);
  res.json({ success: true, data: await taskService.getById(id, await scopeOf(req)) });
};

// POST /api/tasks (giao việc)
// Lỗi (dữ liệu sai, DB lỗi) thì xóa các tệp vừa tải lên để không để rác trên đĩa
const create = async (req, res) => {
  try {
    const body = taskValidation.create(req.body);
    const data = await taskService.create(body, req.user, req.files);
    res.status(201).json({ success: true, message: "Đã giao việc", data });
  } catch (err) {
    await removeUploaded(req.files);
    throw err;
  }
};

// GET /api/tasks/:id/files/:fileId (tải tệp đính kèm, giữ tên gốc)
const downloadFile = async (req, res) => {
  const { id, fileId } = taskValidation.fileParams(req.params);
  const file = await taskService.getFile(id, fileId, await scopeOf(req));
  res.download(file.absPath, file.display_name, { dotfiles: "allow" }, (err) => {
    if (err && !res.headersSent) res.status(404).json({ success: false, message: "Không tìm thấy tệp" });
  });
};

// PUT /api/tasks/:id
const update = async (req, res) => {
  const id = taskValidation.id(req.params);
  const body = taskValidation.update(req.body);
  const data = await taskService.update(id, body, req.user);
  res.json({ success: true, message: "Đã cập nhật công việc", data });
};

// DELETE /api/tasks/:id
const remove = async (req, res) => {
  const id = taskValidation.id(req.params);
  await taskService.remove(id, req.user);
  res.json({ success: true, message: "Đã xóa công việc" });
};

// PATCH /api/tasks/:id/status (người phụ trách)
// Hoàn thành: JSON hoặc multipart (ghi chú "note" + tệp kết quả "files"); lỗi thì xóa tệp vừa tải
const updateStatus = async (req, res) => {
  try {
    const id = taskValidation.id(req.params);
    const { status, note } = taskValidation.status(req.body);
    const data = await taskService.updateStatus(id, status, req.user, { note, files: req.files });
    res.json({ success: true, message: status === "DONE" ? "Đã gửi duyệt" : "Đã cập nhật trạng thái", data });
  } catch (err) {
    await removeUploaded(req.files);
    throw err;
  }
};

// POST /api/tasks/:id/extensions (ADMIN, OPERATOR)
const extend = async (req, res) => {
  const id = taskValidation.id(req.params);
  const body = taskValidation.extend(req.body);
  const data = await taskService.extend(id, body, req.user);
  res.status(201).json({ success: true, message: "Đã gia hạn công việc", data });
};

// PATCH /api/tasks/:id/submission (người phụ trách sửa bài nộp khi đang đợi duyệt)
const editSubmission = async (req, res) => {
  try {
    const id = taskValidation.id(req.params);
    const { note, remove_file_ids: removeIds } = taskValidation.submission(req.body);
    const data = await taskService.editSubmission(id, req.user, { note, removeIds, files: req.files });
    res.json({ success: true, message: "Đã cập nhật bài nộp", data });
  } catch (err) {
    await removeUploaded(req.files);
    throw err;
  }
};

// PATCH /api/tasks/:id/approval (cùng quyền với giao việc)
const review = async (req, res) => {
  const id = taskValidation.id(req.params);
  const body = taskValidation.review(req.body);
  const data = await taskService.review(id, body, req.user);
  res.json({
    success: true,
    message: body.decision === "APPROVED" ? "Đã duyệt công việc" : "Đã trả lại công việc",
    data,
  });
};

// GET /api/tasks/assignees
const assignees = async (req, res) => {
  res.json({ success: true, data: await taskService.assignees() });
};

module.exports = {
  list,
  getById,
  create,
  update,
  remove,
  updateStatus,
  editSubmission,
  extend,
  review,
  assignees,
  downloadFile,
};
