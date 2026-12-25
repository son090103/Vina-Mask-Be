import { SELECT_FIELD_MODE } from "./constants.js";
export const TOKEN_TYPE_OPTIONS = Object.freeze([
  { value: "ACCESS", label: "Access token" },
  { value: "REFRESH", label: "Refresh token" },
]);
export const FIELDS_TOKEN_BLACKLIST = Object.freeze([
  {
    name: "id",
    label: "ID",
    type: "text",
    inTable: false,
    inForm: false,
    readonly: true,
  },
  {
    name: "jti",
    label: "Mã token",
    type: "text",
    hidden: true,
    inTable: false,
    inForm: false,
    readonly: true,
  },
  {
    name: "token_type",
    label: "Loại token",
    type: "select",
    select: { mode: SELECT_FIELD_MODE.ARRAY, options: TOKEN_TYPE_OPTIONS },
    inTable: true,
    inForm: false,
    readonly: true,
  },
  {
    name: "user_id",
    label: "Thành viên",
    type: "text",
    inTable: true,
    inForm: false,
    readonly: true,
  },
  {
    name: "expires_at",
    label: "Hết hạn lúc",
    type: "datetime",
    inTable: true,
    inForm: false,
    readonly: true,
  },
  {
    name: "created_at",
    label: "Đăng xuất lúc",
    type: "datetime",
    inTable: true,
    inForm: false,
    readonly: true,
  },
]);
