import { ACL_ROLE, ACL_ROLE_ORDER, SELECT_FIELD_MODE } from "./constants.js";

// Mức quyền tăng dần: READER < WRITER < OPERATOR < ADMIN
export const ACL_ROLE_OPTIONS = Object.freeze([
  { value: ACL_ROLE.ADMIN, label: "Quản trị (toàn quyền)" },
  { value: ACL_ROLE.OPERATOR, label: "Giao, sửa, duyệt, gia hạn việc; quản lý thành viên; xuất file" },
  { value: ACL_ROLE.WRITER, label: "Xem, sửa công việc" },
  { value: ACL_ROLE.READER, label: "Chỉ xem" },
  { value: ACL_ROLE.NONE, label: "Không có quyền" },
]);

export const ACL_ROLE_SHORT_LABEL = Object.freeze({
  [ACL_ROLE.ADMIN]: "Quản trị",
  [ACL_ROLE.OPERATOR]: "Điều hành",
  [ACL_ROLE.WRITER]: "Nhập liệu",
  [ACL_ROLE.READER]: "Chỉ xem",
  [ACL_ROLE.NONE]: "Không có quyền",
});

export const USER_EXPORT = Object.freeze({
  LIST: "userList",
});

export const FIELDS_USER_EXPORT = Object.freeze([
  { name: "stt", label: "STT", type: "number", export: { [USER_EXPORT.LIST]: "A" } },
  { name: "full_name", label: "Họ và tên", type: "text", export: { [USER_EXPORT.LIST]: "B" } },
  { name: "job_title", label: "Chức vụ", type: "text", export: { [USER_EXPORT.LIST]: "C" } },
  { name: "email", label: "Email", type: "text", export: { [USER_EXPORT.LIST]: "D" } },
  { name: "role_label", label: "Quyền", type: "text", export: { [USER_EXPORT.LIST]: "E" } },
  { name: "status_label", label: "Trạng thái", type: "text", export: { [USER_EXPORT.LIST]: "F" } },
  { name: "created_date", label: "Ngày tạo", type: "date", export: { [USER_EXPORT.LIST]: "G" } },
]);

/** @type {readonly import("./types").Field[]} */
export const FIELDS_USER = Object.freeze([
  {
    name: "id",
    label: "ID",
    type: "text",
    inTable: true,
    inForm: false,
    readonly: true,
  },
  {
    name: "full_name",
    label: "Họ và tên",
    type: "text",
    required: true,
    maxLength: 255,
    inTable: true,
    inForm: "both",
  },
  {
    name: "job_title",
    label: "Chức vụ",
    type: "text",
    maxLength: 100,
    inTable: true,
    inForm: "both",
  },
  {
    name: "email",
    label: "Email",
    type: "email",
    required: true,
    maxLength: 255,
    inTable: true,
    inForm: "both",
  },
  {
    name: "password",
    label: "Mật khẩu",
    type: "password",
    hidden: true,
    required: true,
    minLength: 8,
    maxLength: 72,
    inTable: false,
    inForm: "both",
  },
  {
    name: "acl_roles",
    label: "Quyền",
    type: "multiselect",
    select: {
      mode: SELECT_FIELD_MODE.ARRAY,
      options: ACL_ROLE_OPTIONS.filter((o) => ACL_ROLE_ORDER.includes(o.value)),
    },
    defaultValue: [ACL_ROLE.READER],
    inTable: true,
    inForm: "both",
  },
  {
    name: "is_active",
    label: "Đang hoạt động",
    type: "boolean",
    defaultValue: true,
    inTable: true,
    inForm: "update",
  },
  {
    name: "created_at",
    label: "Ngày tạo",
    type: "datetime",
    inTable: true,
    inForm: false,
    readonly: true,
  },
  {
    name: "updated_at",
    label: "Ngày cập nhật",
    type: "datetime",
    inTable: false,
    inForm: false,
    readonly: true,
  },
]);
