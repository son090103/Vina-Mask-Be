const path = require("path");
const { Sequelize } = require("sequelize");
const { Umzug, SequelizeStorage, memoryStorage } = require("umzug");
const db = require("../../models");

const ROOT = path.resolve(__dirname, "../..");
const toPosix = (p) => p.replace(/\\/g, "/");

// File migration/seeder viết theo kiểu sequelize-cli: up(queryInterface, Sequelize)
const createUmzug = (folder, storage) =>
  new Umzug({
    migrations: {
      glob: toPosix(path.join(ROOT, folder, "*.js")),
      resolve: ({ name, path: filePath, context }) => {
        const file = require(filePath);
        return {
          name,
          up: () => file.up(context, Sequelize),
          down: () => file.down(context, Sequelize),
        };
      },
    },
    context: db.sequelize.getQueryInterface(),
    storage,
    logger: undefined,
  });

// Migration: ghi vào bảng SequelizeMeta (giống sequelize-cli), file đã chạy thì bỏ qua.
const runMigrations = async () => {
  const umzug = createUmzug("migrations", new SequelizeStorage({ sequelize: db.sequelize }));
  const done = await umzug.up();
  console.log(done.length ? `[db] Đã chạy ${done.length} migration: ${done.map((m) => m.name).join(", ")}` : "[db] Migration: không có gì mới");
};

// Seeder: chạy mỗi lần khởi động. Từng seeder tự bỏ qua dữ liệu đã có (theo code, email...).
const runSeeders = async () => {
  const umzug = createUmzug("seeders", memoryStorage());
  const done = await umzug.up();
  console.log(`[db] Đã kiểm tra ${done.length} seeder`);
};

// Chưa có database thì tạo (chỉ khi không chạy production)
const ensureDatabase = async () => {
  try {
    await db.sequelize.authenticate();
  } catch (error) {
    const notExists = error.original?.code === "3D000";
    if (!notExists || process.env.NODE_ENV === "production") throw error;

    const { database, username, password, host, port } = db.sequelize.config;
    const admin = new Sequelize("postgres", username, password, { host, port, dialect: "postgres", logging: false });
    try {
      await admin.query(`CREATE DATABASE "${database.replace(/"/g, '""')}"`);
      console.log(`[db] Đã tạo database "${database}"`);
    } finally {
      await admin.close();
    }
    await db.sequelize.authenticate();
  }
};

const initDatabase = async () => {
  await ensureDatabase();
  await runMigrations();
  await runSeeders();
};

module.exports = { initDatabase, runMigrations, runSeeders };
