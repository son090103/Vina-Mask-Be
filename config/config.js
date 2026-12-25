require("dotenv").config({ quiet: true });

// Kết nối PostgreSQL: dùng DATABASE_URL (vd chuỗi kết nối Supabase) hoặc từng biến DB_HOST, DB_PORT...
const fromUrl = (value) => {
  const url = new URL(value);
  return {
    username: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: decodeURIComponent(url.pathname.slice(1)) || "postgres",
    host: url.hostname,
    port: Number(url.port) || 5432,
  };
};

const connection = process.env.DATABASE_URL
  ? fromUrl(process.env.DATABASE_URL)
  : {
      username: process.env.DB_USER || "postgres",
      password: process.env.DB_PASSWORD || null,
      database: process.env.DB_NAME || "vinamask",
      host: process.env.DB_HOST || "127.0.0.1",
      port: Number(process.env.DB_PORT) || 5432,
    };

// Supabase / DB trên cloud cần SSL: DB_SSL=true (host *.supabase.co / *.supabase.com tự bật)
const useSsl =
  process.env.DB_SSL === "true" ||
  (process.env.DB_SSL !== "false" && /\.supabase\.(co|com)$/.test(connection.host));

const base = {
  ...connection,
  dialect: "postgres",
  logging: false,
  dialectOptions: useSsl ? { ssl: { require: true, rejectUnauthorized: false } } : {},
};

module.exports = {
  development: { ...base, logging: console.log },
  test: {
    ...base,
    database: process.env.DATABASE_URL ? base.database : process.env.DB_NAME_TEST || "vinamask_test",
  },
  production: base,
};
