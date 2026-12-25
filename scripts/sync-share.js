// Chép code dùng chung từ ../Share vào api/share để api chạy được độc lập (repo chỉ có api, vd khi deploy).
// Chạy tự động trước `npm start` / `npm run dev`. Không có ../Share (máy chủ) thì giữ nguyên bản đã commit.
// Sửa code dùng chung ở ../Share, đừng sửa trực tiếp api/share.
const fs = require("fs");
const path = require("path");

const source = path.resolve(__dirname, "../../Share");
const target = path.resolve(__dirname, "../share");
const isCode = (name) => /\.(js|ts)$/.test(name);

if (!fs.existsSync(source)) {
  console.log("[sync-share] Không có ../Share, dùng api/share sẵn có");
  process.exit(0);
}

fs.mkdirSync(target, { recursive: true });
for (const name of fs.readdirSync(target)) if (isCode(name)) fs.rmSync(path.join(target, name));
const files = fs.readdirSync(source).filter(isCode);
for (const name of files) fs.copyFileSync(path.join(source, name), path.join(target, name));
// Code Share viết kiểu ES module, api là CommonJS: đánh dấu riêng thư mục này
fs.writeFileSync(path.join(target, "package.json"), JSON.stringify({ private: true, type: "module" }, null, 2) + "\n");
console.log(`[sync-share] Đã chép ${files.length} file từ ../Share`);
