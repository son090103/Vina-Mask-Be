const ExcelJS = require("exceljs");

// Điền dữ liệu vào file Excel mẫu (src/templates) mà vẫn giữ định dạng của mẫu.
// Cột ghi dữ liệu lấy từ field.export[key] (Share/fields_*.js), số dòng không cố định:
// dòng mẫu chỉ dùng để lấy định dạng, dòng tổng cộng luôn nằm ngay dưới dòng dữ liệu cuối.

const loadTemplate = async (file) => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.readFile(file);
  wb.calcProperties.fullCalcOnLoad = true; // Excel tính lại công thức (SUM) khi mở
  return wb;
};

const norm = (s) => String(s ?? "").replace(/\s+/g, " ").trim().toLowerCase();
const clone = (style) => JSON.parse(JSON.stringify(style ?? {}));
const colLetter = (n) => (n > 26 ? colLetter(Math.floor((n - 1) / 26)) : "") + String.fromCharCode(65 + ((n - 1) % 26));

// Ô header của mẫu phải khớp label của field (không phân biệt hoa thường, khoảng trắng)
const assertHeaders = (ws, key, fields, headerRow) => {
  const wrong = fields
    .filter((f) => f.export?.[key])
    .map((f) => ({ f, col: f.export[key], text: ws.getCell(`${f.export[key]}${headerRow}`).text }))
    .filter(({ f, text }) => norm(text) !== norm(f.label))
    .map(({ f, col, text }) => `${col}${headerRow} là "${text}" nhưng field ${f.name} là "${f.label}"`);
  if (wrong.length) {
    throw new Error(`File mẫu sheet "${ws.name}" không khớp header (${key}): ${wrong.join("; ")}`);
  }
};

// Ngày "yyyy-mm-dd" / giờ "yyyy-mm-ddTHH:MM" (giờ VN) -> Date UTC để Excel hiện đúng ngày giờ đó
const toExcelDate = (text) => {
  const [d, t = "00:00"] = String(text).split("T");
  const [y, m, day] = d.split("-").map(Number);
  const [hh, mm] = t.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, day, hh, mm));
};

const toCellValue = (field, value) => {
  if (value === null || value === undefined || value === "") return null;
  switch (field.type) {
    case "number":
      return Number(value);
    case "percent":
      return Number(value) / 100; // ô mẫu định dạng %, giá trị là phần (0,625 = 62,5%)
    case "date":
    case "datetime":
      return toExcelDate(value);
    default:
      return String(value);
  }
};

const DEFAULT_NUM_FMT = { date: "dd/mm/yyyy", datetime: "dd/mm/yyyy hh:mm" };

/**
 * @param ws         worksheet của file mẫu
 * @param o.key      tên mẫu trong field.export (vd "evalSummary")
 * @param o.fields   danh sách field (Share)
 * @param o.headerRow dòng header trong mẫu
 * @param o.styleRows các dòng dữ liệu mẫu, lặp vòng để lấy định dạng (vd [6, 7] = dòng lẻ/chẵn)
 * @param o.totalStyleRow dòng tổng cộng trong mẫu (nếu có o.total)
 * @param o.texts    { "A1": "..." } ghi đè chữ tiêu đề
 * @param o.rows     dữ liệu, mỗi phần tử là object theo field.name
 * @param o.cellTone (field, row) => { fill, font } | undefined: tô màu riêng 1 ô
 * @param o.neutralColumn cột lấy màu nền/chữ "bình thường" khi ô mẫu có màu riêng mà cellTone trả null
 * @param o.total    { label, merge: ["A","C"], sumFields, row }: dòng tổng cộng
 */
const fillTemplateSheet = (ws, o) => {
  assertHeaders(ws, o.key, o.fields, o.headerRow);
  const firstRow = o.styleRows[0];
  const lastCol = ws.columnCount;
  const cols = Array.from({ length: lastCol }, (_, i) => colLetter(i + 1));

  // Lấy định dạng trước khi xóa vùng mẫu
  const grab = (r) => ({
    height: ws.getRow(r).height,
    styles: Object.fromEntries(cols.map((c) => [c, clone(ws.getCell(`${c}${r}`).style)])),
  });
  const rowStyles = o.styleRows.map(grab);
  const totalStyle = o.totalStyleRow ? grab(o.totalStyleRow) : null;

  // Xóa vùng dữ liệu mẫu (gộp ô, giá trị, định dạng) từ dòng dữ liệu đầu tiên trở xuống
  for (const range of [...(ws.model.merges ?? [])]) {
    const top = Number(range.split(":")[0].replace(/[A-Z]+/, ""));
    if (top >= firstRow) ws.unMergeCells(range);
  }
  for (let r = firstRow; r <= ws.rowCount; r++) {
    const row = ws.getRow(r);
    row.height = undefined;
    for (const c of cols) {
      const cell = ws.getCell(`${c}${r}`);
      cell.value = null;
      cell.style = {};
    }
  }

  for (const [addr, text] of Object.entries(o.texts ?? {})) ws.getCell(addr).value = text;

  const exported = o.fields.filter((f) => f.export?.[o.key]);
  const neutral = (style) => (o.neutralColumn ? style.styles[o.neutralColumn] : null);

  o.rows.forEach((data, i) => {
    const r = firstRow + i;
    const style = rowStyles[i % rowStyles.length];
    if (style.height) ws.getRow(r).height = style.height;
    for (const c of cols) ws.getCell(`${c}${r}`).style = clone(style.styles[c]);

    for (const field of exported) {
      const cell = ws.getCell(`${field.export[o.key]}${r}`);
      cell.value = toCellValue(field, data[field.name]);
      if (DEFAULT_NUM_FMT[field.type] && (!cell.numFmt || cell.numFmt === "General")) {
        cell.numFmt = DEFAULT_NUM_FMT[field.type];
      }
      const tone = o.cellTone?.(field, data);
      if (tone) {
        cell.fill = { type: "pattern", pattern: "solid", fgColor: { argb: tone.fill } };
        cell.font = { ...(cell.font ?? {}), color: { argb: tone.font } };
      } else if (tone === null && neutral(style)) {
        const base = neutral(style);
        cell.fill = clone(base.fill);
        cell.font = { ...clone(base.font), bold: false };
      }
    }
  });

  if (o.total && totalStyle) {
    const r = firstRow + o.rows.length;
    const lastData = r - 1;
    if (totalStyle.height) ws.getRow(r).height = totalStyle.height;
    for (const c of cols) ws.getCell(`${c}${r}`).style = clone(totalStyle.styles[c]);

    for (const field of exported) {
      const col = field.export[o.key];
      const cell = ws.getCell(`${col}${r}`);
      const value = toCellValue(field, o.total.row[field.name]);
      // Cột số cộng bằng công thức theo đúng vùng dữ liệu (số dòng thay đổi theo số người)
      cell.value =
        o.total.sumFields?.includes(field.name) && o.rows.length
          ? { formula: `SUM(${col}${firstRow}:${col}${lastData})`, result: value ?? 0 }
          : value;
    }
    const [from, to] = o.total.merge ?? [];
    if (from && to) {
      ws.mergeCells(`${from}${r}:${to}${r}`);
      ws.getCell(`${from}${r}`).value = o.total.label;
    }
  }
};

module.exports = { loadTemplate, fillTemplateSheet };
