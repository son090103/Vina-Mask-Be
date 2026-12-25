const { z } = require("zod");
const { parse } = require("./validate");

// Tự sửa hồ sơ: đổi tên và/hoặc đổi mật khẩu (phải nhập đúng mật khẩu hiện tại)
const updateSchema = z
  .object({
    full_name: z
      .string({ error: "Họ và tên không hợp lệ" })
      .trim()
      .min(1, { error: "Họ và tên là bắt buộc" })
      .max(255, { error: "Họ và tên tối đa 255 ký tự" })
      .optional(),
    current_password: z.string({ error: "Mật khẩu hiện tại không hợp lệ" }).max(72).optional(),
    new_password: z
      .string({ error: "Mật khẩu mới không hợp lệ" })
      .min(8, { error: "Mật khẩu mới tối thiểu 8 ký tự" })
      .max(72, { error: "Mật khẩu mới tối đa 72 ký tự" })
      .optional(),
  })
  .refine((v) => v.full_name !== undefined || v.new_password !== undefined, {
    error: "Không có thông tin nào để cập nhật",
  })
  .refine((v) => v.new_password === undefined || v.current_password, {
    error: "Vui lòng nhập mật khẩu hiện tại",
    path: ["current_password"],
  });

const update = (body) => parse(updateSchema, body); // { full_name?, current_password?, new_password? }

module.exports = { update };
