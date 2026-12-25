const evaluationService = require("../service/evaluation.service");
const evaluationValidation = require("../validation/evaluation.validation");
const { getAclRoles } = require("../middleware/auth.middleware");

const context = async (req) => ({ user: req.user, aclRoles: await getAclRoles(req) });

// GET /api/evaluations?period=MONTH|QUARTER|YEAR&date=yyyy-mm-dd
const report = async (req, res) => {
  const query = evaluationValidation.query(req.query);
  res.json({ success: true, data: await evaluationService.report(query, await context(req)) });
};

// GET /api/evaluations/export/excel (cùng tham số): chỉ khi kỳ đã kết thúc, theo file mẫu src/templates
const exportExcel = async (req, res) => {
  const query = evaluationValidation.query(req.query);
  const { fileName, buffer } = await evaluationService.exportXlsx(query, await context(req));
  res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName}"`);
  res.send(Buffer.from(buffer));
};

module.exports = { report, exportExcel };
