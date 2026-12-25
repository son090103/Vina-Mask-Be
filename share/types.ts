import type {
  ACL_ACTION,
  ACL_ROLE,
  SELECT_FIELD_MODE,
} from "./constants.js";
type ValueOf<T> = T[keyof T];

export type AclAction = ValueOf<typeof ACL_ACTION>;
export type AclRole = ValueOf<typeof ACL_ROLE>;

export type SelectFieldMode = ValueOf<typeof SELECT_FIELD_MODE>;
export type FieldType =
  | "text"
  | "textarea"
  | "email"
  | "password"
  | "select"
  | "multiselect"
  | "boolean"
  | "date"
  | "datetime";
export type FormMode = "create" | "update";

export type SelectOption = { value: string; label: string };

export type FieldSelect = {
  mode: SelectFieldMode;
  options?: readonly SelectOption[]; // mode ARRAY: danh sách cố định
  url?: string; // mode API: lấy danh sách từ server, giá trị là id
};

export type Field = {
  name: string;
  label: string;
  type: FieldType;
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  select?: FieldSelect;
  inTable?: boolean;
  inForm?: FormMode | "both" | false;
  readonly?: boolean;
  hidden?: boolean;
  defaultValue?: unknown;
  // Xuất Excel theo mẫu: { <tên mẫu>: "<cột>" }, vd { evalSummary: "D" }
  export?: Readonly<Record<string, string>>;
};

// Cột báo cáo (chỉ hiển thị / xuất file, không có trong form)
export type ReportField = Pick<Field, "name" | "label" | "inTable" | "export"> & {
  type: "number" | "percent" | "score" | "text" | "date" | "datetime";
};

export type ValidationResult = {
  valid: boolean;
  errors: Record<string, string>;
  values: Record<string, unknown>;
};

export type ToFields = {
  (
    fields: readonly Field[],
    data: readonly unknown[],
  ): Record<string, unknown>[];
  (fields: readonly Field[], data: unknown): Record<string, unknown> | null;
};
