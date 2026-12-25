const { zodErrors } = require("../validation/validate");

const validate = (schema, source = "body") => (req, res, next) => {
  const result = schema.safeParse(req[source] ?? {});
  if (!result.success) {
    return res.status(400).json({
      success: false,
      message: "Dữ liệu không hợp lệ",
      errors: zodErrors(result.error),
    });
  }
  req.validated = { ...req.validated, [source]: result.data };
  if (source === "body") req.body = result.data;
  next();
};

module.exports = { validate };
