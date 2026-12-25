const { z } = require("zod");
const { httpError } = require("../util/http-error");
const { validateFields } = require("../../share/fields.js");

// Lỗi zod -> { tên_field: "câu báo lỗi" } (mỗi field lấy lỗi đầu tiên)
const zodErrors = (error) => {
  const errors = {};
  for (const issue of error.issues) {
    const key = issue.path.length ? issue.path.join(".") : "_";
    if (!errors[key]) errors[key] = issue.message;
  }
  return errors;
};

// Schema zod từ danh sách Field (Share/fields_*.js). Quy tắc kiểm tra nằm ở validateFields
// (dùng chung với ui) nên api và ui báo cùng một lỗi. Chỉ giữ lại các field có trong form.
const fieldsSchema = (fields, mode = "create") =>
  z
    .record(z.string(), z.unknown(), { error: "Dữ liệu phải là object" })
    .transform((data, ctx) => {
      const { valid, errors, values } = validateFields(fields, data, { mode });
      if (valid) return values;
      for (const [name, message] of Object.entries(errors)) {
        ctx.addIssue({ code: "custom", path: [name], message });
      }
      return z.NEVER;
    });

const parse = (schema, data) => {
  const result = schema.safeParse(data ?? {});
  if (!result.success)
    throw httpError(400, "Dữ liệu không hợp lệ", zodErrors(result.error));
  return result.data;
};

const idParamSchema = z.object({
  id: z.coerce
    .number({ error: "ID không hợp lệ" })
    .int({ error: "ID không hợp lệ" })
    .positive({ error: "ID không hợp lệ" }),
});

const queryBoolean = z
  .enum(["true", "false"], { error: "Giá trị chỉ được là true hoặc false" })
  .transform((v) => v === "true");

const listQuerySchema = z.object({
  keyword: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).catch(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).catch(20).default(20),
  sort: z.string().max(50).optional(),
});

module.exports = {
  parse,
  zodErrors,
  fieldsSchema,
  idParamSchema,
  queryBoolean,
  listQuerySchema,
};
