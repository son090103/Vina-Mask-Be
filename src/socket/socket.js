const { Server } = require("socket.io");
const corsOptions = require("../config/cors.config");
const { verifyAccessToken } = require("../util/jwt.util");
const tokenBlacklist = require("../service/token-blacklist.service");
const { loadAccount } = require("../middleware/auth.middleware");
const { access_rules, isAllowed } = require("../../share/rules.js");
const { SOCKET_ERROR, SOCKET_EVENT } = require("../../share/notifications.js");

// Phòng:
//   user:<id>     mọi kết nối (nhiều tab / thiết bị) của 1 người -> thông báo riêng
//   token:<jti>   kết nối dùng 1 access token -> đăng xuất thì ngắt đúng phiên đó
//   task-viewers  người xem được mọi công việc (access_rules.DATA_PAGES.READ) -> làm mới bảng công việc
const ROOM = Object.freeze({
  user: (id) => `user:${id}`,
  token: (jti) => `token:${jti}`,
  TASK_VIEWERS: "task-viewers",
});

const canSeeAllTasks = (roles) => isAllowed(roles, access_rules.DATA_PAGES.READ);

let io = null;

// setTimeout tối đa ~24.8 ngày
const MAX_TIMER_MS = 2 ** 31 - 1;

const socketError = (message, code) => Object.assign(new Error(message), { data: { code } });

// Client: io(URL, { auth: { token } }). Token hết hạn -> TOKEN_INVALID để client làm mới token rồi nối lại
const authenticate = async (socket, next) => {
  const token = socket.handshake.auth?.token;
  if (!token) return next(socketError("Bạn chưa đăng nhập", SOCKET_ERROR.UNAUTHORIZED));
  let payload;
  try {
    payload = verifyAccessToken(token);
  } catch {
    return next(socketError("Token không hợp lệ hoặc đã hết hạn", SOCKET_ERROR.TOKEN_INVALID));
  }
  try {
    if (await tokenBlacklist.isBlacklisted(payload)) {
      return next(socketError("Phiên đăng nhập đã kết thúc", SOCKET_ERROR.UNAUTHORIZED));
    }
    const account = await loadAccount(payload.id);
    if (!account?.is_active) {
      return next(socketError("Tài khoản không tồn tại hoặc đã bị khóa", SOCKET_ERROR.UNAUTHORIZED));
    }
    socket.data = { userId: payload.id, jti: payload.jti, exp: payload.exp, roles: account.acl_roles };
    next();
  } catch (err) {
    next(err);
  }
};

const init = (server) => {
  io = new Server(server, { cors: corsOptions });
  io.use(authenticate);
  io.on("connection", (socket) => {
    const { userId, jti, exp, roles } = socket.data;
    socket.join(ROOM.user(userId));
    if (jti) socket.join(ROOM.token(jti));
    if (canSeeAllTasks(roles)) socket.join(ROOM.TASK_VIEWERS);
    // Access token hết hạn: báo client làm mới token rồi nối lại, không giữ kết nối bằng token cũ
    if (exp) {
      const timer = setTimeout(
        () => {
          socket.emit(SOCKET_EVENT.SESSION_EXPIRED);
          socket.disconnect(true);
        },
        Math.min(Math.max(exp * 1000 - Date.now(), 0), MAX_TIMER_MS),
      );
      socket.on("disconnect", () => clearTimeout(timer));
    }
  });
  return io;
};

const unique = (ids) => [...new Set(ids.filter((id) => Number.isInteger(id)))];

// Gửi cho các user (mọi tab của họ)
const toUsers = (userIds, event, payload) => {
  const rooms = unique(userIds).map(ROOM.user);
  if (io && rooms.length) io.to(rooms).emit(event, payload);
};

// Gửi cho người xem được mọi việc + các user liên quan (vd người phụ trách không có quyền xem chung).
// 1 kết nối nằm trong nhiều phòng vẫn chỉ nhận 1 lần
const toTaskWatchers = (userIds, event, payload) => {
  if (!io) return;
  io.to([ROOM.TASK_VIEWERS, ...unique(userIds).map(ROOM.user)]).emit(event, payload);
};

// Sau khi đổi quyền / khóa tài khoản: đổi quyền thì vào / ra phòng xem việc;
// bị khóa thì báo cho mọi tab của người đó (giao diện tự đăng xuất) rồi ngắt hết kết nối
const syncUser = async (userId) => {
  if (!io) return;
  const sockets = io.in(ROOM.user(userId));
  const account = await loadAccount(userId);
  if (!account?.is_active) {
    io.to(ROOM.user(userId)).emit(SOCKET_EVENT.ACCOUNT_LOCKED, {
      message: "Tài khoản của bạn đã bị khóa. Vui lòng liên hệ quản trị viên.",
    });
    return sockets.disconnectSockets(true);
  }
  if (canSeeAllTasks(account.acl_roles)) sockets.socketsJoin(ROOM.TASK_VIEWERS);
  else sockets.socketsLeave(ROOM.TASK_VIEWERS);
};

// Đăng xuất: ngắt các kết nối dùng access token đó (tab / thiết bị khác vẫn giữ)
const disconnectToken = (jti) => {
  if (io && jti) io.in(ROOM.token(jti)).disconnectSockets(true);
};

module.exports = { init, toUsers, toTaskWatchers, syncUser, disconnectToken };
