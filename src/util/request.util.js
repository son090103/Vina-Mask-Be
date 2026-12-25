// Phân trang từ query: ?page=1&limit=20 (limit tối đa 100)
const parsePaging = ({ page, limit } = {}) => {
  const safeLimit = Math.min(Math.max(parseInt(limit, 10) || 20, 1), 100);
  const safePage = Math.max(parseInt(page, 10) || 1, 1);
  return { page: safePage, limit: safeLimit, offset: (safePage - 1) * safeLimit };
};

// Sắp xếp từ query: ?sort=created_at:desc. Chỉ nhận cột nằm trong danh sách cho phép.
const parseSort = (sort, allowed, fallback = [["id", "DESC"]]) => {
  const [field, dir = "asc"] = String(sort || "").split(":");
  if (!allowed.includes(field)) return fallback;
  return [[field, dir.toLowerCase() === "desc" ? "DESC" : "ASC"]];
};

// Chuỗi tìm kiếm cho ILIKE: thoát ký tự đặc biệt % _ \
const likePattern = (keyword) => `%${String(keyword).trim().replace(/[\\%_]/g, "\\$&")}%`;

module.exports = { parsePaging, parseSort, likePattern };
