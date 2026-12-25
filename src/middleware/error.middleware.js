const notFound = (req, res) => {
  res.status(404).json({ success: false, message: `Không tìm thấy ${req.method} ${req.originalUrl}` });
};

// Express 5 tự chuyển lỗi từ hàm async về đây, không cần try/catch trong controller.
// Muốn trả mã lỗi riêng: throw httpError(400, "...") (src/util/http-error.js)
// eslint-disable-next-line no-unused-vars
const errorHandler = (err, req, res, next) => {
  // Body JSON gửi lên sai cú pháp
  if (err.type === "entity.parse.failed") {
    return res.status(400).json({ success: false, message: "Dữ liệu gửi lên không đúng định dạng JSON" });
  }
  // Lỗi từ ràng buộc / trigger của database (vd: "Người nhận không hợp lệ", hạn trước ngày bắt đầu)
  const pgCode = err.parent?.code;
  if (pgCode === "23514" || pgCode === "23503") {
    return res.status(400).json({
      success: false,
      message: pgCode === "23503" ? "Dữ liệu liên kết không tồn tại" : err.parent.message,
    });
  }
  const status = err.status || 500;
  if (status >= 500) console.error(err);
  res.status(status).json({
    success: false,
    message: status >= 500 ? "Lỗi máy chủ" : err.message,
    // Lỗi theo từng field (vd { email: "Email không đúng định dạng" }) để ui hiện dưới ô nhập
    ...(err.errors && status < 500 && { errors: err.errors }),
  });
};

module.exports = { notFound, errorHandler };
