const toPlain = (record) =>
  record && typeof record.get === "function"
    ? record.get({ plain: true })
    : record;

export const toFields = (fields, data) => {
  if (Array.isArray(data))
    return /** @type {any} */ (data.map((item) => toFields(fields, item)));
  const plain = toPlain(data);
  if (plain == null) return /** @type {any} */ (null);

  const result = {};
  for (const field of fields) {
    if (field.hidden) continue;
    if (plain[field.name] !== undefined) result[field.name] = plain[field.name];
  }
  return /** @type {any} */ (result);
};

export const fieldNames = (fields) =>
  fields.filter((field) => !field.hidden).map((field) => field.name);

const DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const toBoolean = (value) => {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === 1 || value === "1") return true;
  if (value === "false" || value === 0 || value === "0") return false;
  return undefined;
};

const isInForm = (field, mode) =>
  field.inForm === "both" || field.inForm === mode;

export const validateFields = (fields, data = {}, { mode = "create" } = {}) => {
  const errors = {};
  const values = {};

  for (const field of fields) {
    if (field.readonly || !isInForm(field, mode)) continue;

    const sent = Object.prototype.hasOwnProperty.call(data, field.name);
    let value = data[field.name];
    if (field.type === "multiselect" && typeof value === "string")
      value = value.split(",").map((v) => v.trim()).filter(Boolean);
    if (typeof value === "string" && field.type !== "password")
      value = value.trim();

    if (value === undefined || value === null || value === "") {
      if (mode === "create" && field.defaultValue !== undefined) {
        values[field.name] = field.defaultValue;
        continue;
      }
      const mustHave = mode === "create" || (sent && field.type !== "password");
      if (field.required && mustHave)
        errors[field.name] = `${field.label} là bắt buộc`;
      // Sửa mà xóa trắng ô không bắt buộc (vd chức vụ, mô tả) -> lưu NULL, không giữ giá trị cũ
      else if (mode === "update" && sent && !field.required && field.type !== "password")
        values[field.name] = null;
      continue;
    }

    switch (field.type) {
      case "date": {
        // yyyy-mm-dd và phải là ngày có thật (vd 2026-02-30 là sai)
        const text = String(value);
        const date = new Date(`${text}T00:00:00Z`);
        if (!DATE_PATTERN.test(text) || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== text)
          errors[field.name] = `${field.label} không hợp lệ`;
        else value = text;
        break;
      }
      case "boolean": {
        const bool = toBoolean(value);
        if (bool === undefined)
          errors[field.name] = `${field.label} không hợp lệ`;
        else value = bool;
        break;
      }
      case "multiselect": {
        const options = field.select?.options ?? [];
        if (!Array.isArray(value) || value.some((v) => !options.some((o) => o.value === v))) {
          errors[field.name] = `${field.label} không hợp lệ`;
        } else {
          value = options.map((o) => o.value).filter((v) => value.includes(v));
          if (field.required && value.length === 0)
            errors[field.name] = `${field.label} là bắt buộc`;
        }
        break;
      }
      case "select": {
        if (field.select?.options) {
          if (!field.select.options.some((option) => option.value === value)) {
            errors[field.name] = `${field.label} không hợp lệ`;
          }
        } else if (field.select?.url) {
          // Lựa chọn lấy từ server: giá trị là id
          const id = Number(value);
          if (!Number.isInteger(id) || id <= 0)
            errors[field.name] = `${field.label} không hợp lệ`;
          else value = id;
        }
        break;
      }
      default: {
        value = String(value);
        if (field.type === "email") {
          value = value.toLowerCase();
          if (!EMAIL_PATTERN.test(value))
            errors[field.name] = `${field.label} không đúng định dạng`;
        }
        if (field.minLength && value.length < field.minLength) {
          errors[field.name] =
            `${field.label} phải có ít nhất ${field.minLength} ký tự`;
        }
        if (field.maxLength && value.length > field.maxLength) {
          errors[field.name] = `${field.label} tối đa ${field.maxLength} ký tự`;
        }
      }
    }

    if (!errors[field.name]) values[field.name] = value;
  }

  return { valid: Object.keys(errors).length === 0, errors, values };
};
