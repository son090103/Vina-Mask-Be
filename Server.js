require("dotenv").config({ quiet: true });

const http = require("http");
const express = require("express");
const cors = require("cors");

const corsOptions = require("./src/config/cors.config");
const authRoutes = require("./src/router/auth/auth.routes");
const appRoutes = require("./src/router/app.routes");
const { authenticate } = require("./src/middleware/auth.middleware");
const { notFound, errorHandler } = require("./src/middleware/error.middleware");
const { initDatabase } = require("./src/config/database");
const socket = require("./src/socket/socket");
const { startTokenBlacklistJob } = require("./src/jobs/token-blacklist.job");
const { startTaskOverdueJob } = require("./src/jobs/task-overdue.job");

const app = express();
const port = process.env.PORT || 3000;

// ===== Middleware chung =====
app.use(cors(corsOptions));
app.use(express.json());
app.use(express.urlencoded({ extended: true }));

// ===== Routes =====
app.use("/api/auth", authRoutes);
app.use("/api", authenticate, appRoutes);

app.use(notFound);
app.use(errorHandler);

// ===== Socket.io: thông báo + làm mới công việc realtime (src/socket/socket.js) =====
const server = http.createServer(app);
socket.init(server);

// ===== Khởi động: chạy migration + seeder xong mới mở cổng =====
const start = async () => {
  try {
    await initDatabase();
  } catch (error) {
    console.error("[db] Không khởi tạo được database:", error.message);
    process.exit(1);
  }
  startTokenBlacklistJob();
  startTaskOverdueJob();
  server.listen(port, () => {
    console.log(`API đang chạy tại http://localhost:${port}`);
  });
};

start();
