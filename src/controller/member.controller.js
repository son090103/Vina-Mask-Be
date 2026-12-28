const memberService = require("../service/member.service");
const memberValidation = require("../validation/member.validation");

// GET /api/members
const list = async (req, res) => {
  const query = memberValidation.listQuery(req.query);
  res.json({ success: true, data: await memberService.list(query) });
};

// GET /api/members/:id
const getById = async (req, res) => {
  const id = memberValidation.id(req.params);
  res.json({ success: true, data: await memberService.getById(id) });
};

// POST /api/members
const create = async (req, res) => {
  const body = memberValidation.create(req.body);
  const data = await memberService.create(body, req.user, req.aclRoles);
  res.status(201).json({ success: true, message: "Đã thêm thành viên", data });
};

// PUT /api/members/:id
const update = async (req, res) => {
  const id = memberValidation.id(req.params);
  const body = memberValidation.update(req.body);
  const data = await memberService.update(id, body, req.user, req.aclRoles);
  res.json({ success: true, message: "Đã cập nhật thành viên", data });
};

// GET /api/members/export/excel
const exportExcel = async (req, res) => {
  const query = memberValidation.listQuery(req.query);
  const { fileName, buffer } = await memberService.exportXlsx(query);
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.send(Buffer.from(buffer));
};

module.exports = { list, getById, create, update, exportExcel };
