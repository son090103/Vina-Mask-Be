const { z } = require("zod");
const { httpError } = require("../util/http-error");
const {
  parse,
  fieldsSchema,
  idParamSchema,
  listQuerySchema,
  queryBoolean,
} = require("./validate");
const {
  FIELDS_TASK,
  TASK_STATUS,
  TASK_STAGE,
  APPROVAL_STATUS,
  EXTENSION_REASON_TYPE,
  COMPLETION_NOTE_MAX,
} = require("../../share/fields_task.js");

// "A,B,C" -> ["A","B","C"] (bỏ trùng), từng giá trị phải thuộc values
const commaEnum = (values, message) =>
  z
    .string()
    .transform((v) => [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))])
    .pipe(z.array(z.enum(values, { error: message })).min(1, { error: message }));

const DUE_BEFORE_START = "Hạn hoàn thành phải từ ngày giao task trở đi";

// Ngày dạng yyyy-mm-dd và là ngày có thật
const dateString = (label) =>
  z
    .string({ error: `${label} không hợp lệ` })
    .regex(/^\d{4}-\d{2}-\d{2}$/, { error: `${label} phải có dạng yyyy-mm-dd` })
    .refine((v) => new Date(`${v}T00:00:00Z`).toISOString().slice(0, 10) === v, {
      error: `${label} không hợp lệ`,
    });

// Giao việc: các ô theo FIELDS_TASK + hạn không được trước ngày bắt đầu
const createSchema = fieldsSchema(FIELDS_TASK, "create").refine(
  (v) => v.original_due_date >= v.start_date,
  { error: DUE_BEFORE_START, path: ["original_due_date"] },
);

// Sửa: gửi field nào sửa field đó (không sửa được hạn gốc, đổi hạn dùng gia hạn)
const updateSchema = fieldsSchema(FIELDS_TASK, "update").refine(
  (v) => Object.keys(v).length > 0,
  { error: "Không có thông tin nào để cập nhật" },
);

// GET /api/tasks?from=&to=&keyword=&assignee_id=&status=TODO,DOING&page=&limit=&sort=
const listQuerySchemaTask = listQuerySchema
  .extend({
    from: dateString("Từ ngày").optional(),
    to: dateString("Đến ngày").optional(),
    assignee_id: z.coerce
      .number({ error: "Người phụ trách không hợp lệ" })
      .int({ error: "Người phụ trách không hợp lệ" })
      .positive({ error: "Người phụ trách không hợp lệ" })
      .optional(),
    // 1 hoặc nhiều trạng thái, cách nhau dấu phẩy: ?status=TODO,DOING
    approval_status: z
      .enum(Object.values(APPROVAL_STATUS), { error: "Trạng thái duyệt không hợp lệ" })
      .optional(),
    status: commaEnum(Object.values(TASK_STATUS), "Trạng thái không hợp lệ").optional(),
    // Giai đoạn: ?stage=TODO,DOING,PENDING | APPROVED
    stage: commaEnum(Object.values(TASK_STAGE), "Giai đoạn không hợp lệ").optional(),
    // ?mine=true: việc của mình | ?exclude_me=true: việc của người khác
    mine: queryBoolean.optional(),
    exclude_me: queryBoolean.optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    error: "Từ ngày phải trước hoặc bằng đến ngày",
    path: ["to"],
  });

// Ghi chú khi hoàn thành / sửa bài nộp
const completionNote = z
  .string({ error: "Ghi chú không hợp lệ" })
  .transform((v) => v.replace(/\r\n?/g, "\n").trim()) // form gửi xuống dòng dạng \r\n
  .pipe(z.string().max(COMPLETION_NOTE_MAX, { error: `Ghi chú tối đa ${COMPLETION_NOTE_MAX} ký tự` }));

// Người phụ trách tự đổi trạng thái: chưa bắt đầu / đang làm / hoàn thành
const statusSchema = z.object({
  status: z.enum([TASK_STATUS.TODO, TASK_STATUS.DOING, TASK_STATUS.DONE], {
    error: "Trạng thái chỉ được là Chưa bắt đầu, Đang làm hoặc Hoàn thành",
  }),
  // Ghi chú khi hoàn thành (không bắt buộc), người duyệt đọc
  note: completionNote.optional(),
});

// Sửa bài nộp khi đang đợi duyệt: ghi chú (gửi "" để xóa), bỏ tệp kết quả cũ, thêm tệp mới (multipart)
const submissionSchema = z.object({
  note: completionNote.optional(),
  // "12,15": id tệp kết quả muốn bỏ
  remove_file_ids: z
    .string()
    .transform((v) => [...new Set(v.split(",").map((s) => s.trim()).filter(Boolean))])
    .pipe(z.array(z.coerce.number().int().positive({ error: "Tệp cần bỏ không hợp lệ" })))
    .optional(),
});

// Gia hạn: hạn mới + lý do
const extendSchema = z.object({
  new_due_date: dateString("Hạn mới"),
  reason: z
    .string({ error: "Lý do gia hạn là bắt buộc" })
    .trim()
    .min(1, { error: "Lý do gia hạn là bắt buộc" })
    .max(1000, { error: "Lý do tối đa 1000 ký tự" }),
  // Admin đánh giá lý do: hợp lý / bất hợp lý
  reason_type: z.enum(Object.values(EXTENSION_REASON_TYPE), {
    error: "Vui lòng chọn lý do gia hạn hợp lý hay bất hợp lý",
  }),
});

// Duyệt / trả lại: trả lại thì bắt buộc ghi lý do
const reviewSchema = z
  .object({
    decision: z.enum([APPROVAL_STATUS.APPROVED, APPROVAL_STATUS.REJECTED], {
      error: "Chỉ được Duyệt hoặc Trả lại",
    }),
    note: z.string().trim().max(1000, { error: "Nhận xét tối đa 1000 ký tự" }).optional(),
  })
  .refine((v) => v.decision !== APPROVAL_STATUS.REJECTED || v.note, {
    error: "Vui lòng ghi lý do trả lại",
    path: ["note"],
  });

// /:id/files/:fileId
const fileParamsSchema = idParamSchema.extend({
  fileId: z.coerce
    .number({ error: "ID tệp không hợp lệ" })
    .int({ error: "ID tệp không hợp lệ" })
    .positive({ error: "ID tệp không hợp lệ" }),
});

const id = (params) => parse(idParamSchema, params).id;
const fileParams = (params) => parse(fileParamsSchema, params);
const listQuery = (query) => parse(listQuerySchemaTask, query);
const create = (body) => parse(createSchema, body);
// Sửa chỉ được các ô inForm "both" / "update" (tên công việc, người phụ trách); gửi ô khác -> 400
const EDITABLE = FIELDS_TASK.filter((f) => !f.readonly && ["both", "update"].includes(f.inForm));
const update = (body) => {
  const locked = Object.keys(body ?? {}).filter((k) => !EDITABLE.some((f) => f.name === k));
  if (locked.length) {
    const message = `Chỉ được sửa ${EDITABLE.map((f) => f.label.toLowerCase()).join(" và ")}`;
    throw httpError(400, message, Object.fromEntries(locked.map((k) => [k, message])));
  }
  return parse(updateSchema, body);
};
const status = (body) => parse(statusSchema, body);
const extend = (body) => parse(extendSchema, body);
const review = (body) => parse(reviewSchema, body);
const submission = (body) => parse(submissionSchema, body);

module.exports = { id, fileParams, listQuery, create, update, status, extend, review, submission, DUE_BEFORE_START };
