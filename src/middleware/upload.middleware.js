const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const multer = require("multer");
const { httpError } = require("../util/http-error");
const { TASK_FILE_RULES } = require("../../share/fields_task.js");

// Thư mục lưu tệp (đổi bằng UPLOAD_DIR trong .env). Trong DB chỉ lưu đường dẫn tương đối.
const UPLOAD_ROOT = path.resolve(process.env.UPLOAD_DIR || path.join(__dirname, "../../uploads"));
const TASK_DIR = "tasks";

const extOf = (name) => path.extname(name).slice(1).toLowerCase();

// Trình duyệt gửi tên tệp UTF-8 nhưng multer đọc thành latin1 -> đổi lại để giữ tiếng Việt
const fixName = (name) => Buffer.from(name, "latin1").toString("utf8").normalize("NFC");

const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    const month = new Date().toISOString().slice(0, 7); // tasks/2026-12
    const dir = path.join(UPLOAD_ROOT, TASK_DIR, month);
    fs.mkdir(dir, { recursive: true }, (err) => cb(err, dir));
  },
  // Tên lưu trên đĩa ngẫu nhiên (không đoán được, không trùng), tên gốc lưu ở display_name
  filename: (req, file, cb) => {
    cb(null, `${crypto.randomUUID()}.${extOf(file.originalname)}`);
  },
});

const allowed = new Set(TASK_FILE_RULES.EXTENSIONS);
const taskUpload = multer({
  storage,
  limits: {
    files: TASK_FILE_RULES.MAX_FILES,
    fileSize: TASK_FILE_RULES.MAX_SIZE_MB * 1024 * 1024,
    fields: 20,
  },
  // Chạy trước storage: sửa tên 1 lần ở đây
  fileFilter: (req, file, cb) => {
    const name = (file.originalname = fixName(file.originalname));
    if (allowed.has(extOf(name))) return cb(null, true);
    cb(httpError(400, `Không hỗ trợ loại tệp "${name}"`, { files: `Chỉ nhận: ${TASK_FILE_RULES.EXTENSIONS.join(", ")}` }));
  },
}).array("files");

const MULTER_MESSAGES = {
  LIMIT_FILE_SIZE: `Mỗi tệp tối đa ${TASK_FILE_RULES.MAX_SIZE_MB}MB`,
  LIMIT_FILE_COUNT: `Tối đa ${TASK_FILE_RULES.MAX_FILES} tệp`,
  LIMIT_UNEXPECTED_FILE: "Tệp phải gửi trong trường files",
};

// Xóa các tệp đã ghi xuống đĩa (khi request lỗi)
const removeUploaded = (files = []) =>
  Promise.all(files.map((f) => fs.promises.unlink(f.path).catch(() => {})));

// Nhận tệp ở trường "files" (multipart/form-data). Body JSON thường vẫn đi qua bình thường.
const uploadTaskFiles = (req, res, next) =>
  taskUpload(req, res, (err) => {
    if (!err) return next();
    removeUploaded(req.files);
    if (err instanceof multer.MulterError) {
      const message = MULTER_MESSAGES[err.code] || "Tệp tải lên không hợp lệ";
      return next(httpError(400, message, { files: message }));
    }
    next(err);
  });

// Đường dẫn lưu trong DB (tương đối, dấu /) và đường dẫn tuyệt đối để đọc lại
const toStoredPath = (absPath) => path.relative(UPLOAD_ROOT, absPath).split(path.sep).join("/");
const toAbsolutePath = (storedPath) => {
  const abs = path.resolve(UPLOAD_ROOT, storedPath);
  if (!abs.startsWith(UPLOAD_ROOT + path.sep)) throw httpError(404, "Không tìm thấy tệp");
  return abs;
};

module.exports = { uploadTaskFiles, removeUploaded, toStoredPath, toAbsolutePath };
