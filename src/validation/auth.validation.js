const { z } = require("zod");
const { parse } = require("./validate");

const loginSchema = z.object({
  email: z
    .string({ error: "Vui lòng nhập email" })
    .trim()
    .toLowerCase()
    .min(1, { error: "Vui lòng nhập email" })
    .pipe(z.email({ error: "Email không đúng định dạng" }).max(255)),
  password: z
    .string({ error: "Vui lòng nhập mật khẩu" })
    .min(1, { error: "Vui lòng nhập mật khẩu" })
    .max(72, { error: "Mật khẩu tối đa 72 ký tự" }),
});

const refreshSchema = z.object({
  refreshToken: z
    .string({ error: "Thiếu refresh token" })
    .min(1, { error: "Thiếu refresh token" }),
});

const logoutSchema = z.object({
  refreshToken: z.string().optional(),
});

const login = (body) => parse(loginSchema, body); // { email, password }
const refresh = (body) => parse(refreshSchema, body); // { refreshToken }
const logout = (body) => parse(logoutSchema, body); // { refreshToken? }

module.exports = { login, refresh, logout };
