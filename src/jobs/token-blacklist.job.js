const cron = require("node-cron");
const tokenBlacklist = require("../service/token-blacklist.service");
const SCHEDULE = process.env.BLACKLIST_CLEANUP_CRON || "0 2 * * *";
const KEEP_DAYS = Number(process.env.BLACKLIST_KEEP_DAYS) || 2;
const runCleanup = async () => {
  try {
    const deleted = await tokenBlacklist.cleanup(KEEP_DAYS);
    console.log(`[cron] Dọn token blacklist: đã xóa ${deleted} dòng`);
  } catch (error) {
    console.error("[cron] Dọn token blacklist lỗi:", error.message);
  }
};
const startTokenBlacklistJob = () => {
  if (!cron.validate(SCHEDULE)) {
    console.error(
      `[cron] Lịch BLACKLIST_CLEANUP_CRON không hợp lệ: ${SCHEDULE}`,
    );
    return;
  }
  cron.schedule(SCHEDULE, runCleanup, { name: "token-blacklist-cleanup" });
};
module.exports = { startTokenBlacklistJob, runCleanup };
