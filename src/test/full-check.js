// Kiểm thử tổng hợp API + socket + thông báo + job quá hạn.
// Tự tạo database tạm, bật api ở cổng riêng, chạy toàn bộ kiểm tra rồi dọn dẹp (xóa DB, thư mục tệp tạm).
// Không đụng tới database thật và api đang chạy.
//
//   cd api && node src/test/full-check.js
//
// Tùy chọn (biến môi trường): TEST_PORT (mặc định 3999), TEST_KEEP_DB=1 (giữ lại DB tạm để xem).
// Kết quả chi tiết: src/test/full-check.result.json. Thoát mã 1 nếu có kiểm tra hỏng.
// Cần: PostgreSQL theo api/.env, đã `npm install` trong api.
const path = require("path");
const fs = require("fs");
const os = require("os");
const crypto = require("crypto");
const { spawn } = require("child_process");

const API_DIR = path.resolve(__dirname, "../..");
require("dotenv").config({ path: path.join(API_DIR, ".env"), quiet: true });
const { Client } = require("pg");
const bcrypt = require("bcryptjs");
const ExcelJS = require("exceljs");
const jwt = require("jsonwebtoken");
const { io } = require("socket.io-client");

const PORT = Number(process.env.TEST_PORT) || 3999;
const URL = `http://localhost:${PORT}`;
const B = URL + "/api";
const DB_NAME = `vinamask_check_${Date.now()}`;
const UPLOAD_DIR = fs.mkdtempSync(path.join(os.tmpdir(), "vinamask-check-"));
const LOG_FILE = path.join(UPLOAD_DIR, "api.log");
const OUT = path.join(__dirname, "full-check.result.json");
const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "dev-access-secret";
const LEADER_EMAIL = (process.env.SEED_LEADER_EMAIL || "leader@vinamask.local").toLowerCase();

const results = [];
let section = "";
const sec = (name) => {
  section = name;
  console.log(`\n=== ${name}`);
};
const check = (name, cond, detail) => {
  results.push({ section, name, pass: Boolean(cond), detail: cond ? undefined : detail });
  console.log(cond ? "✓" : "✗", name, cond ? "" : JSON.stringify(detail)?.slice(0, 300));
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- HTTP
const raw = (m, u, t, init = {}) =>
  fetch(B + u, { method: m, ...init, headers: { ...(t && { Authorization: `Bearer ${t}` }), ...init.headers } });
const parse = async (r) => {
  const txt = await r.text();
  try {
    return JSON.parse(txt);
  } catch {
    return txt;
  }
};
const call = async (m, u, t, b) => {
  const r = await raw(m, u, t, b === undefined ? {} : { body: JSON.stringify(b), headers: { "Content-Type": "application/json" } });
  return { status: r.status, body: await parse(r), headers: r.headers };
};
const form = async (m, u, t, fields, files = []) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.append(k, String(v));
  for (const f of files) fd.append("files", new Blob([f.content ?? "x"], { type: f.type ?? "application/octet-stream" }), f.name);
  const r = await raw(m, u, t, { body: fd });
  return { status: r.status, body: await parse(r) };
};

// ---------- Socket
const connect = (token) =>
  new Promise((resolve) => {
    const s = io(URL, { auth: { token }, transports: ["websocket"], reconnection: false });
    const got = { task: [], notif: [], read: [], expired: false, locked: null, disconnected: false };
    s.on("task:changed", (p) => got.task.push(p));
    s.on("notification:new", (p) => got.notif.push(p));
    s.on("notification:read", (p) => got.read.push(p));
    s.on("account:locked", (p) => {
      got.locked = p;
    });
    s.on("session:expired", () => {
      got.expired = true;
    });
    s.on("disconnect", () => {
      got.disconnected = true;
    });
    s.on("connect", () => resolve({ s, got }));
    s.on("connect_error", (e) => resolve({ s, got, error: { message: e.message, code: e.data?.code } }));
  });
const clear = (...cs) =>
  cs.forEach((c) => {
    c.got.task = [];
    c.got.notif = [];
    c.got.read = [];
  });

// ---------- Ngày theo giờ Việt Nam
const TODAY = new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10);
const add = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);

// ---------- Database tạm + api
// PostgreSQL dùng để test: TEST_DB_HOST, TEST_DB_PORT, TEST_DB_USER, TEST_DB_PASSWORD (mặc định lấy DB_* trong .env).
// Chỉ chạy trên máy (localhost): test tạo / xóa database, không được đụng DB thật trên cloud (vd Supabase)
const TEST_DB = {
  host: process.env.TEST_DB_HOST || process.env.DB_HOST || "127.0.0.1",
  port: Number(process.env.TEST_DB_PORT || process.env.DB_PORT) || 5432,
  user: process.env.TEST_DB_USER || process.env.DB_USER || "postgres",
  password: process.env.TEST_DB_PASSWORD ?? process.env.DB_PASSWORD,
};
if (!["localhost", "127.0.0.1", "::1"].includes(TEST_DB.host)) {
  console.error(`Dừng: DB test đang trỏ tới ${TEST_DB.host}. Đặt TEST_DB_HOST=127.0.0.1 (và TEST_DB_PASSWORD) để test trên PostgreSQL ở máy.`);
  process.exit(1);
}
const pgClient = (database) => new Client({ ...TEST_DB, database });

const adminQuery = async (sql) => {
  const c = pgClient("postgres");
  await c.connect();
  try {
    await c.query(sql);
  } finally {
    await c.end();
  }
};

const startApi = (dbName = DB_NAME, logFile = LOG_FILE, extraEnv = {}) =>
  new Promise((resolve, reject) => {
    const log = fs.openSync(logFile, "a");
    const child = spawn(process.execPath, ["Server.js"], {
      cwd: API_DIR,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: "test",
        PORT: String(PORT),
        DATABASE_URL: "",
        DB_HOST: TEST_DB.host,
        DB_PORT: String(TEST_DB.port),
        DB_USER: TEST_DB.user,
        DB_PASSWORD: TEST_DB.password ?? "",
        DB_SSL: "false",
        DB_NAME: dbName,
        DB_NAME_TEST: dbName,
        UPLOAD_DIR,
        TASK_OVERDUE_CRON: "* * * * *",
        SEED_LEADER_PASSWORD: crypto.randomUUID(),
        LOGIN_MAX_FAILS: "5",
        LOGIN_MAX_FAILS_PER_IP: "1000",
        SEED_DEMO_DATA: "false",
        ...extraEnv,
      },
    });
    let ready = false;
    const timer = setTimeout(() => reject(new Error("api không khởi động được sau 60 giây, xem " + logFile)), 60000);
    const onData = (chunk) => {
      fs.writeSync(log, chunk);
      if (!ready && chunk.toString().includes("API đang chạy")) {
        ready = true;
        clearTimeout(timer);
        resolve(child);
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", (code) => {
      if (!ready) {
        clearTimeout(timer);
        reject(new Error(`api thoát (mã ${code}) trước khi chạy, xem ${logFile}`));
      }
    });
  });

// ---------- Kiểm tra
const run = async (pg) => {
  const hash = await bcrypt.hash("Passw0rd!", 10);
  const ids = {};
  const people = [
    ["admin", ["ADMIN"], "Quản Trị"],
    ["op", ["OPERATOR"], "Điều Hành"],
    ["wr", ["WRITER"], "Nhập Liệu"],
    ["rd", ["READER"], "Chỉ Xem"],
    ["none", [], "Không Quyền"],
    ["locked", ["WRITER"], "Đã Khóa"],
    ["brute", ["READER"], "Dò Mật Khẩu"],
    ["prof", [], "Hồ Sơ Cũ"],
  ];
  for (const [n, roles, name] of people) {
    ids[n] = (await pg.query("INSERT INTO users (email,password,full_name,is_active) VALUES ($1,$2,$3,$4) RETURNING id", [`${n}@t.local`, hash, name, n !== "locked"])).rows[0].id;
    for (const r of roles) await pg.query("INSERT INTO permissions (user_id, acl_role) VALUES ($1,$2)", [ids[n], r]);
  }
  await pg.query("UPDATE users SET is_active = false WHERE email = $1", [LEADER_EMAIL]);
  const tok = {};
  const ref = {};
  const login = (n, pw = "Passw0rd!") => call("POST", "/auth/login", null, { email: `${n}@t.local`, password: pw });

  // ================= XÁC THỰC
  sec("Xác thực");
  for (const n of ["admin", "op", "wr", "rd", "none"]) {
    const r = await login(n);
    tok[n] = r.body.data?.accessToken;
    ref[n] = r.body.data?.refreshToken;
  }
  check("5 tài khoản đăng nhập được", Object.values(tok).filter(Boolean).length === 5, tok);
  const wrongPw = await login("admin", "sai");
  check("sai mật khẩu -> 401", wrongPw.status === 401);
  const unk = await call("POST", "/auth/login", null, { email: "khongco@t.local", password: "x" });
  check("email không tồn tại -> 401 (cùng thông báo với sai mật khẩu)", unk.status === 401 && unk.body.message === wrongPw.body.message, unk.body);
  check("email sai định dạng -> 400", (await call("POST", "/auth/login", null, { email: "abc", password: "x" })).status === 400);
  const lk = await login("locked");
  check("tài khoản khóa không đăng nhập được", lk.status === 401 || lk.status === 403, lk);
  check("đăng nhập email viết hoa/khoảng trắng vẫn được", (await call("POST", "/auth/login", null, { email: "  ADMIN@T.LOCAL ", password: "Passw0rd!" })).status === 200);
  const me = await call("GET", "/auth/me", tok.op);
  check("/auth/me trả acl_roles", me.status === 200 && JSON.stringify(me.body.data.acl_roles) === '["OPERATOR"]', me.body);
  check("không token -> 401", (await call("GET", "/auth/me")).status === 401);
  check("token rác -> 401", (await call("GET", "/auth/me", "abc.def.ghi")).status === 401);

  const rf = await call("POST", "/auth/refresh", null, { refreshToken: ref.rd });
  check("refresh token -> access mới dùng được", rf.status === 200 && (await call("GET", "/auth/me", rf.body.data.accessToken)).status === 200, rf.body);
  check("refresh có xoay vòng (refresh token mới khác cũ)", rf.body.data?.refreshToken && rf.body.data.refreshToken !== ref.rd, rf.body.data);
  check("refresh token cũ dùng lại -> 401", (await call("POST", "/auth/refresh", null, { refreshToken: ref.rd })).status === 401);
  const rf2 = await call("POST", "/auth/refresh", null, { refreshToken: rf.body.data?.refreshToken });
  check("refresh token mới dùng tiếp được", rf2.status === 200 && rf2.body.data.refreshToken !== rf.body.data.refreshToken, rf2.body);
  const [p1, p2] = await Promise.all([1, 2].map(() => call("POST", "/auth/refresh", null, { refreshToken: rf2.body.data?.refreshToken })));
  check("2 lần refresh cùng lúc bằng 1 token: chỉ 1 lần thành công", [p1.status, p2.status].sort().join() === "200,401", [p1.status, p2.status]);
  check("refresh rác -> 401", (await call("POST", "/auth/refresh", null, { refreshToken: "x" })).status === 401);
  check("refresh thiếu token -> 400", (await call("POST", "/auth/refresh", null, {})).status === 400);

  const tmp = (await login("rd")).body.data;
  const lo = await call("POST", "/auth/logout", tmp.accessToken, { refreshToken: tmp.refreshToken });
  check("đăng xuất 200", lo.status === 200, lo.body);
  check("access token sau đăng xuất -> 401", (await call("GET", "/auth/me", tmp.accessToken)).status === 401);
  check("refresh token sau đăng xuất -> 401", (await call("POST", "/auth/refresh", null, { refreshToken: tmp.refreshToken })).status === 401);
  check("phiên khác của cùng người vẫn dùng được", (await call("GET", "/auth/me", tok.rd)).status === 200);

  const tries = [];
  for (let i = 0; i < 8; i++) tries.push((await login("brute", "sai" + i)).status);
  check("sai 5 lần đầu -> 401, từ lần 6 -> 429", tries.slice(0, 5).every((s) => s === 401) && tries.slice(5).every((s) => s === 429), tries);
  const blocked = await login("brute");
  check("đang bị chặn thì mật khẩu đúng cũng 429 (kèm Retry-After)", blocked.status === 429 && Number(blocked.headers.get("retry-after")) > 0, { status: blocked.status, retryAfter: blocked.headers.get("retry-after") });
  check("email khác cùng máy vẫn đăng nhập được", (await login("wr")).status === 200);
  await login("op", "sai");
  await login("op", "sai");
  await login("op");
  const afterReset = [];
  for (let i = 0; i < 4; i++) afterReset.push((await login("op", "sai")).status);
  check("đăng nhập đúng thì xóa bộ đếm sai", afterReset.every((s) => s === 401), afterReset);
  await login("op");

  // ================= HỒ SƠ
  sec("Hồ sơ");
  const ptok = (await login("prof")).body.data.accessToken;
  const pf = await call("GET", "/profile", ptok);
  check("GET /profile (cả người không quyền)", pf.status === 200 && pf.body.data.id === ids.prof, pf.body);
  check("PUT /profile rỗng -> 400", (await call("PUT", "/profile", ptok, {})).status === 400);
  const pfn = await call("PUT", "/profile", ptok, { full_name: "  Hồ Sơ Mới  " });
  check("đổi họ tên", pfn.status === 200 && pfn.body.data?.full_name === "Hồ Sơ Mới", pfn.body);
  const pfNoCur = await call("PUT", "/profile", ptok, { new_password: "NewPassw0rd!" });
  check("đổi mật khẩu thiếu mật khẩu hiện tại -> 400", pfNoCur.status === 400 && pfNoCur.body.errors?.current_password, pfNoCur.body);
  const pfWrong = await call("PUT", "/profile", ptok, { current_password: "sai-roi", new_password: "NewPassw0rd!" });
  check("mật khẩu hiện tại sai -> 400", pfWrong.status === 400 && pfWrong.body.errors?.current_password, pfWrong.body);
  check("mật khẩu mới < 8 ký tự -> 400", (await call("PUT", "/profile", ptok, { current_password: "Passw0rd!", new_password: "123" })).status === 400);
  check("mật khẩu mới trùng mật khẩu cũ -> 400", (await call("PUT", "/profile", ptok, { current_password: "Passw0rd!", new_password: "Passw0rd!" })).status === 400);
  const pfPw = await call("PUT", "/profile", ptok, { current_password: "Passw0rd!", new_password: "NewPassw0rd!" });
  check("đổi mật khẩu", pfPw.status === 200, pfPw.body);
  check("đăng nhập bằng mật khẩu mới được, mật khẩu cũ thì không", (await login("prof", "NewPassw0rd!")).status === 200 && (await login("prof")).status === 401);
  check("không đăng nhập -> 401", (await call("PUT", "/profile", null, { full_name: "x" })).status === 401);
  const pfEmail = await call("PUT", "/profile", ptok, { full_name: "Hồ Sơ Mới", email: "hack@t.local", acl_roles: ["ADMIN"] });
  const pfAfter = (await call("GET", "/profile", ptok)).body.data;
  check("không tự đổi được email / quyền qua hồ sơ", pfAfter.email === "prof@t.local" && !(pfAfter.acl_roles ?? []).includes("ADMIN"), { status: pfEmail.status, pfAfter });

  // ================= THÀNH VIÊN
  sec("Thành viên");
  const ml = await call("GET", "/members?limit=50", tok.admin);
  check("ADMIN xem danh sách", ml.status === 200 && ml.body.data.rows.length >= 6, ml.body);
  check("danh sách không trả password", ml.body.data.rows.every((r) => !("password" in r)), ml.body.data.rows[0]);
  check("WRITER/READER xem được (có READ)", (await call("GET", "/members", tok.wr)).status === 200 && (await call("GET", "/members", tok.rd)).status === 200);
  check("không quyền -> 403", (await call("GET", "/members", tok.none)).status === 403);
  const act = await call("GET", "/members?is_active=true&limit=50", tok.admin);
  check("lọc đang hoạt động bỏ người khóa", act.body.data.rows.every((r) => r.is_active) && !act.body.data.rows.some((r) => r.id === ids.locked), act.body.data.rows.map((r) => r.email));
  const names = async (kw) => (await call("GET", "/members?limit=50&keyword=" + encodeURIComponent(kw), tok.admin)).body.data.rows.map((r) => r.id);
  check("tìm theo tên có dấu", (await names("điều")).includes(ids.op));
  check("tìm không dấu ('dieu' ra 'Điều Hành')", (await names("dieu")).includes(ids.op));
  check("tìm không dấu, chữ hoa ('DIEU HANH')", (await names("DIEU HANH")).includes(ids.op));
  check("tìm 1 phần tên không dấu ('hanh' ra 'Điều Hành')", (await names("hanh")).includes(ids.op));
  check("từ khóa không khớp ai -> rỗng", (await names("zzz khong co")).length === 0);
  check("tìm theo email", (await names("wr@t")).includes(ids.wr));
  check("ký tự % _ trong từ khóa được coi là chữ thường", (await names("%")).length === 0 && (await names("_")).length === 0);
  const srt = await call("GET", "/members?sort=full_name:asc&limit=50", tok.admin);
  const sorted = srt.body.data.rows.map((r) => r.full_name);
  check("sắp xếp tên A→Z", JSON.stringify(sorted) === JSON.stringify([...sorted].sort((a, b) => a.localeCompare(b, "vi"))), sorted);
  const pg2 = await call("GET", "/members?limit=2&page=2", tok.admin);
  check("phân trang", pg2.body.data.rows.length === 2 && pg2.body.data.pagination.page === 2, pg2.body.data.pagination);
  check("limit không hợp lệ -> dùng mặc định, không lỗi", (await call("GET", "/members?limit=100000", tok.admin)).status === 200);
  check("sort cột lạ không lỗi", (await call("GET", "/members?sort=password:asc", tok.admin)).status === 200);
  check("GET /members/:id", (await call("GET", `/members/${ids.wr}`, tok.admin)).body.data?.email === "wr@t.local");
  check("GET /members/999999 -> 404", (await call("GET", "/members/999999", tok.admin)).status === 404);
  check("GET /members/abc -> 400", (await call("GET", "/members/abc", tok.admin)).status === 400);
  const cm0 = await call("POST", "/members", tok.admin, { email: "x@t.local" });
  check("tạo thiếu tên + mật khẩu -> 400 có lỗi từng ô", cm0.status === 400 && cm0.body.errors?.full_name && cm0.body.errors?.password, cm0.body);
  check("mật khẩu < 8 ký tự -> 400", (await call("POST", "/members", tok.admin, { full_name: "A", email: "a1@t.local", password: "123" })).status === 400);
  check("email sai định dạng -> 400", (await call("POST", "/members", tok.admin, { full_name: "A", email: "abc", password: "Passw0rd!" })).status === 400);
  check("email trùng -> 409", (await call("POST", "/members", tok.admin, { full_name: "A", email: "wr@t.local", password: "Passw0rd!" })).status === 409);
  check("email trùng khác hoa/thường -> 409", (await call("POST", "/members", tok.admin, { full_name: "A", email: "WR@T.LOCAL", password: "Passw0rd!" })).status === 409);
  const up = await call("POST", "/members", tok.admin, { full_name: "Hoa Thường", email: "Mixed.Case@T.Local", password: "Passw0rd!" });
  const upLogin = await call("POST", "/auth/login", null, { email: "Mixed.Case@T.Local", password: "Passw0rd!" });
  check("tạo email có chữ hoa rồi đăng nhập được", up.status === 201 && upLogin.status === 200, { created: up.body.data?.email, login: upLogin.status });
  const inj = await call("POST", "/members", tok.admin, { full_name: '=HYPERLINK("http://x")', email: "inj@t.local", password: "Passw0rd!", job_title: "Kế toán" });
  check("tạo kèm chức vụ", inj.status === 201 && inj.body.data.job_title === "Kế toán", inj.body);
  const injId = inj.body.data.id;
  const mxR = await raw("GET", "/members/export/excel?keyword=HYPERLINK", tok.admin);
  const mx = { status: mxR.status, type: mxR.headers.get("content-type") };
  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(Buffer.from(await mxR.arrayBuffer()));
    const ws = wb.getWorksheet("Thành viên");
    mx.header = [1, 2, 3, 4, 5, 6, 7].map((c) => ws.getRow(4).getCell(c).text);
    mx.subtitle = ws.getCell("A2").text;
    mx.name = ws.getCell("B5").value;
    mx.role = ws.getCell("E5").text;
    mx.status = ws.getCell("F5").text;
    mx.date = ws.getCell("G5").value;
    mx.next = ws.getCell("B6").value;
    mx.page = ws.pageSetup;
  } catch (e) {
    mx.error = e.message;
  }
  check("xuất Excel thành viên -> xlsx theo mẫu", mxR.status === 200 && mx.type?.includes("spreadsheetml") && mx.header?.join("|") === "STT|Họ và tên|Chức vụ|Email|Quyền|Trạng thái|Ngày tạo", mx);
  check("Excel thành viên: đúng bộ lọc, 1 dòng", mx.name === '=HYPERLINK("http://x")' && mx.next === null && mx.subtitle?.includes("1 thành viên") && mx.subtitle?.includes('Từ khóa: "HYPERLINK"'), mx);
  check("Excel thành viên: tên dạng công thức ghi thành chữ", typeof mx.name === "string", mx.name);
  check("Excel thành viên: quyền nhãn ngắn, trạng thái, ngày", mx.role === "Chỉ xem" && mx.status === "Đang hoạt động" && mx.date instanceof Date, mx);
  check("Excel thành viên: khổ ngang A4, vừa 1 trang ngang", mx.page?.orientation === "landscape" && mx.page?.paperSize === 9 && mx.page?.fitToWidth === 1 && mx.page?.fitToHeight === 0, mx.page);
  check("WRITER xuất Excel thành viên -> 403", (await raw("GET", "/members/export/excel", tok.wr)).status === 403);
  const cl = await call("PUT", `/members/${injId}`, tok.admin, { job_title: "" });
  check("xóa trắng chức vụ -> null", cl.body.data?.job_title === null, cl.body);
  const pw = await call("PUT", `/members/${injId}`, tok.admin, { password: "NewPassw0rd!" });
  check("đổi mật khẩu thành viên -> đăng nhập bằng mật khẩu mới", pw.status === 200 && (await call("POST", "/auth/login", null, { email: "inj@t.local", password: "NewPassw0rd!" })).status === 200);
  check("đổi email trùng -> 409", (await call("PUT", `/members/${injId}`, tok.admin, { email: "op@t.local" })).status === 409);
  check("tự khóa mình -> bị chặn", (await call("PUT", `/members/${ids.admin}`, tok.admin, { is_active: false })).status >= 400);
  check("WRITER sửa thành viên -> 403", (await call("PUT", `/members/${injId}`, tok.wr, { full_name: "x" })).status === 403);
  check("WRITER thêm thành viên -> 403", (await call("POST", "/members", tok.wr, { full_name: "A", email: "w1@t.local", password: "Passw0rd!" })).status === 403);
  check("OPERATOR sửa thành viên thường được", (await call("PUT", `/members/${injId}`, tok.op, { job_title: "Thủ quỹ" })).status === 200);
  const opPw = await call("PUT", `/members/${ids.admin}`, tok.op, { password: "Hacked123!" });
  check("OPERATOR KHÔNG đổi được mật khẩu của Quản trị", opPw.status === 403, opPw.status);
  if (opPw.status === 200) await pg.query("UPDATE users SET password=$1 WHERE id=$2", [hash, ids.admin]);
  const opLock = await call("PUT", `/members/${ids.admin}`, tok.op, { is_active: false });
  check("OPERATOR KHÔNG khóa được Quản trị", opLock.status === 403, opLock.status);
  if (opLock.status === 200) {
    await pg.query("UPDATE users SET is_active=true WHERE id=$1", [ids.admin]);
    tok.admin = (await login("admin")).body.data.accessToken;
  }
  const opEmail = await call("PUT", `/members/${ids.admin}`, tok.op, { email: "admin2@t.local" });
  check("OPERATOR KHÔNG đổi được email Quản trị", opEmail.status === 403, opEmail.status);
  if (opEmail.status === 200) await pg.query("UPDATE users SET email='admin@t.local' WHERE id=$1", [ids.admin]);
  check("OPERATOR KHÔNG cấp được quyền Quản trị", (await call("PUT", `/members/${injId}`, tok.op, { acl_roles: ["ADMIN"] })).status === 403);
  const vic = (await call("POST", "/members", tok.admin, { full_name: "Nạn Nhân", email: "vic@t.local", password: "Passw0rd!", acl_roles: ["WRITER"] })).body.data;
  const vicTok = (await call("POST", "/auth/login", null, { email: "vic@t.local", password: "Passw0rd!" })).body.data.accessToken;
  await call("PUT", `/members/${vic.id}`, tok.admin, { is_active: false });
  check("khóa -> token đang dùng bị từ chối ngay", (await call("GET", "/auth/me", vicTok)).status === 401);
  await call("PUT", `/members/${vic.id}`, tok.admin, { is_active: true });
  check("mở khóa -> đăng nhập lại được", (await call("POST", "/auth/login", null, { email: "vic@t.local", password: "Passw0rd!" })).status === 200);
  check("không có DELETE thành viên", (await call("DELETE", `/members/${vic.id}`, tok.admin)).status === 404);

  // ================= CÔNG VIỆC
  sec("Công việc – giao việc");
  const T = (o = {}) => ({ title: "Việc thử", assignee_id: ids.wr, start_date: TODAY, original_due_date: add(TODAY, 3), ...o });
  const c0 = await call("POST", "/tasks", tok.admin, {});
  check("thiếu dữ liệu -> 400 có lỗi từng ô", c0.status === 400 && c0.body.errors?.title, c0.body);
  check("hạn trước ngày giao -> 400", (await call("POST", "/tasks", tok.admin, T({ original_due_date: add(TODAY, -1) }))).status === 400);
  check("ngày không có thật 2026-02-30 -> 400", (await call("POST", "/tasks", tok.admin, T({ start_date: "2026-02-30" }))).status === 400);
  check("giao cho người bị khóa -> 400", (await call("POST", "/tasks", tok.admin, T({ assignee_id: ids.locked }))).status === 400);
  check("giao cho người không tồn tại -> 400", (await call("POST", "/tasks", tok.admin, T({ assignee_id: 999999 }))).status === 400);
  check("WRITER giao việc -> 403", (await call("POST", "/tasks", tok.wr, T())).status === 403);
  check("OPERATOR giao việc", (await call("POST", "/tasks", tok.op, T({ title: "Op giao" }))).status === 201);
  check("tên việc quá dài -> 400", (await call("POST", "/tasks", tok.admin, T({ title: "x".repeat(600) }))).status === 400);
  const ft = await form("POST", "/tasks", tok.admin, T({ title: "Có tệp" }), [{ name: "Báo cáo tháng 12.pdf", content: "%PDF-1.4 test" }, { name: "số liệu.xlsx", content: "x" }]);
  check("giao việc kèm 2 tệp (tên tiếng Việt)", ft.status === 201, ft.body);
  const ftId = ft.body.data?.id;
  const fdet = await call("GET", `/tasks/${ftId}`, tok.admin);
  check("chi tiết có 2 tệp, giữ tên gốc", fdet.body.data?.files?.length === 2 && fdet.body.data.files.some((f) => f.display_name === "Báo cáo tháng 12.pdf"), fdet.body.data?.files);
  check("tệp .exe bị từ chối", (await form("POST", "/tasks", tok.admin, T({ title: "exe" }), [{ name: "virus.exe" }])).status === 400);
  check("11 tệp -> 400", (await form("POST", "/tasks", tok.admin, T({ title: "11 tệp" }), Array.from({ length: 11 }, (_, i) => ({ name: `f${i}.pdf` })))).status === 400);
  const big = await form("POST", "/tasks", tok.admin, T({ title: "to" }), [{ name: "big.pdf", content: Buffer.alloc(21 * 1024 * 1024) }]);
  check("tệp > 20MB -> 400", big.status === 400, big.body?.message);
  check("lỗi dữ liệu kèm tệp -> 400 (tệp bị dọn)", (await form("POST", "/tasks", tok.admin, { title: "" }, [{ name: "a.pdf" }])).status === 400);
  const f1 = fdet.body.data.files[0];
  const dl = await raw("GET", `/tasks/${ftId}/files/${f1.id}`, tok.wr);
  check("tải tệp (người phụ trách)", dl.status === 200 && (dl.headers.get("content-disposition") || "").includes("filename"), dl.status);
  check("tải tệp không thuộc việc -> 404", (await raw("GET", `/tasks/1/files/${f1.id}`, tok.admin)).status === 404);
  check("người không liên quan (không quyền) tải tệp -> 404", (await raw("GET", `/tasks/${ftId}/files/${f1.id}`, tok.none)).status === 404);

  sec("Công việc – danh sách & phạm vi");
  const noneTask = (await call("POST", "/tasks", tok.admin, T({ title: "Việc của none", assignee_id: ids.none }))).body.data.id;
  const lsA = await call("GET", "/tasks?limit=100", tok.admin);
  check("ADMIN thấy mọi việc", lsA.body.data.rows.length >= 3, lsA.body.data.pagination);
  const lsN = await call("GET", "/tasks?limit=100", tok.none);
  check("người không quyền chỉ thấy việc của mình", lsN.status === 200 && lsN.body.data.rows.every((r) => r.assignee_id === ids.none), lsN.body.data?.rows?.map((r) => r.assignee_id));
  check("người không quyền xem việc người khác -> 404", (await call("GET", `/tasks/${ftId}`, tok.none)).status === 404);
  check("READER xem mọi việc", (await call("GET", `/tasks/${ftId}`, tok.rd)).status === 200);
  check("lọc mine", (await call("GET", "/tasks?mine=true", tok.wr)).body.data.rows.every((r) => r.assignee_id === ids.wr));
  check("lọc exclude_me", (await call("GET", "/tasks?exclude_me=true", tok.wr)).body.data.rows.every((r) => r.assignee_id !== ids.wr));
  const tkw = async (kw) => (await call("GET", "/tasks?limit=100&keyword=" + encodeURIComponent(kw), tok.admin)).body.data.rows.map((r) => r.id);
  check("lọc keyword có dấu", (await tkw("có tệp")).includes(ftId));
  check("lọc keyword không dấu ('co tep' ra 'Có tệp')", (await tkw("co tep")).includes(ftId));
  check("lọc status nhiều giá trị", (await call("GET", "/tasks?status=TODO,DOING", tok.admin)).status === 200);
  check("status sai -> 400", (await call("GET", "/tasks?status=ABC", tok.admin)).status === 400);
  check("from > to -> 400", (await call("GET", `/tasks?from=${add(TODAY, 5)}&to=${TODAY}`, tok.admin)).status === 400);
  const sumR = await call("GET", "/tasks?limit=1", tok.admin);
  check("summary/stage_summary/by_assignee có mặt", sumR.body.data.summary && sumR.body.data.stage_summary && Array.isArray(sumR.body.data.by_assignee), Object.keys(sumR.body.data));
  check("summary.ALL = tổng", sumR.body.data.summary.ALL === sumR.body.data.pagination.total, { all: sumR.body.data.summary.ALL, total: sumR.body.data.pagination.total });
  check("assignees chỉ người đang hoạt động", !(await call("GET", "/tasks/assignees", tok.admin)).body.data.some((u) => u.id === ids.locked));
  check("WRITER xem assignees -> 403", (await call("GET", "/tasks/assignees", tok.wr)).status === 403);

  sec("Công việc – sửa / trạng thái / nộp bài / duyệt");
  const fut = (await call("POST", "/tasks", tok.admin, T({ title: "Tương lai", start_date: add(TODAY, 2), original_due_date: add(TODAY, 6) }))).body.data;
  check("ngày giao tương lai -> Chưa bắt đầu", fut.status === "TODO", fut.status);
  check("WRITER sửa việc", (await call("PUT", `/tasks/${fut.id}`, tok.wr, { title: "Tương lai" })).status === 200);
  check("READER sửa việc -> 403", (await call("PUT", `/tasks/${fut.id}`, tok.rd, { title: "x" })).status === 403);
  for (const [k, v] of [["start_date", add(TODAY, 1)], ["description", "mô tả"], ["period_type", "WEEK"]]) {
    const r = await call("PUT", `/tasks/${fut.id}`, tok.admin, { title: "Tương lai", [k]: v });
    check(`sửa ${k} -> 400 (chỉ sửa tên, người phụ trách)`, r.status === 400 && r.body.errors?.[k] && r.body.message === "Chỉ được sửa tên công việc và người phụ trách", r.body);
  }
  const reasg = await call("PUT", `/tasks/${fut.id}`, tok.admin, { assignee_id: ids.op });
  check("đổi người phụ trách được", reasg.status === 200 && reasg.body.data.assignee_id === ids.op, reasg.body);
  check("chuyển việc: người nhận ở Chưa bắt đầu", reasg.body.data.status === "TODO" && reasg.body.data.stage === "TODO", reasg.body.data);
  await call("PUT", `/tasks/${fut.id}`, tok.admin, { assignee_id: ids.wr });
  check("sửa body rỗng -> 400", (await call("PUT", `/tasks/${fut.id}`, tok.admin, {})).status === 400);
  const ruE = await call("PUT", `/tasks/${fut.id}`, tok.admin, { original_due_date: add(TODAY, 20) });
  const afterDue = (await call("GET", `/tasks/${fut.id}`, tok.admin)).body.data.original_due_date;
  check("không sửa được hạn gốc qua PUT (phải gia hạn)", afterDue === add(TODAY, 6), { status: ruE.status, due: afterDue });
  check("người khác đổi trạng thái -> 403", (await call("PATCH", `/tasks/${fut.id}/status`, tok.op, { status: "DOING" })).status === 403);
  check("Chưa bắt đầu -> Hoàn thành luôn -> 409", (await call("PATCH", `/tasks/${fut.id}/status`, tok.wr, { status: "DONE" })).status === 409);
  check("Bắt đầu làm", (await call("PATCH", `/tasks/${fut.id}/status`, tok.wr, { status: "DOING" })).body.data?.status === "DOING");
  check("Đang làm -> Chưa bắt đầu (quay lui) bị chặn", (await call("PATCH", `/tasks/${fut.id}/status`, tok.wr, { status: "TODO" })).status === 409);
  check("kèm ghi chú khi chưa hoàn thành -> 400", (await call("PATCH", `/tasks/${ftId}/status`, tok.wr, { status: "DOING", note: "x" })).status >= 400);
  check("việc tới ngày giao vẫn Chưa bắt đầu", (await call("GET", `/tasks/${ftId}`, tok.wr)).body.data.status === "TODO");
  await call("PATCH", `/tasks/${ftId}/status`, tok.wr, { status: "DOING" });
  const done = await form("PATCH", `/tasks/${ftId}/status`, tok.wr, { status: "DONE", note: "Đã xong\r\ndòng 2" }, [{ name: "kết quả.docx" }]);
  check("Hoàn thành kèm ghi chú + tệp kết quả", done.status === 200 && done.body.data.approval_status === "PENDING" && done.body.data.stage === "PENDING", done.body);
  check("ghi chú xuống dòng chuẩn hóa \\n", done.body.data?.completion_note === "Đã xong\ndòng 2", done.body.data?.completion_note);
  check("hoàn thành lần 2 -> 409", (await call("PATCH", `/tasks/${ftId}/status`, tok.wr, { status: "DONE" })).status === 409);
  const det2 = (await call("GET", `/tasks/${ftId}`, tok.wr)).body.data;
  const resFile = det2.files.find((f) => f.kind === "RESULT");
  const sub = await form("PATCH", `/tasks/${ftId}/submission`, tok.wr, { note: "Sửa ghi chú", remove_file_ids: String(resFile.id) }, [{ name: "kết quả v2.pdf" }]);
  check("sửa bài nộp: đổi ghi chú, bỏ tệp cũ, thêm tệp mới", sub.status === 200 && sub.body.data.completion_note === "Sửa ghi chú" && sub.body.data.files.filter((f) => f.kind === "RESULT").map((f) => f.display_name).join() === "kết quả v2.pdf", sub.body.data?.files);
  check("bỏ tệp không thuộc bài nộp -> 400", (await call("PATCH", `/tasks/${ftId}/submission`, tok.wr, { remove_file_ids: String(f1.id) })).status === 400);
  check("người khác sửa bài nộp -> 403", (await call("PATCH", `/tasks/${ftId}/submission`, tok.op, { note: "x" })).status === 403);
  check("tự duyệt việc của mình -> 403", (await call("PATCH", `/tasks/${noneTask}/approval`, tok.none, { decision: "APPROVED" })).status === 403);
  check("WRITER duyệt -> 403", (await call("PATCH", `/tasks/${ftId}/approval`, tok.wr, { decision: "APPROVED" })).status === 403);
  check("trả lại thiếu lý do -> 400", (await call("PATCH", `/tasks/${ftId}/approval`, tok.op, { decision: "REJECTED" })).status === 400);
  const rej = await call("PATCH", `/tasks/${ftId}/approval`, tok.op, { decision: "REJECTED", note: "Thiếu bảng" });
  check("trả lại -> mở lại việc (chưa hoàn thành)", rej.status === 200 && rej.body.data.approval_status === "REJECTED" && !rej.body.data.completed_at, rej.body.data);
  check("bị trả lại -> Đang làm (không phải bấm bắt đầu lại)", rej.body.data.status === "DOING" && rej.body.data.stage === "DOING", rej.body.data);
  check("sửa bài nộp khi đã bị trả lại -> 409", (await call("PATCH", `/tasks/${ftId}/submission`, tok.wr, { note: "x" })).status === 409);
  const redo = await call("PATCH", `/tasks/${ftId}/status`, tok.wr, { status: "DONE", note: "Đã bổ sung" });
  check("hoàn thành lại sau khi trả lại -> đợi duyệt", redo.status === 200 && redo.body.data.approval_status === "PENDING", redo.body);
  const appr = await call("PATCH", `/tasks/${ftId}/approval`, tok.admin, { decision: "APPROVED", note: "Tốt" });
  check("duyệt", appr.status === 200 && appr.body.data.stage === "APPROVED", appr.body);
  check("duyệt lần 2 -> 409", (await call("PATCH", `/tasks/${ftId}/approval`, tok.admin, { decision: "APPROVED" })).status === 409);
  check("duyệt việc không tồn tại -> 404", (await call("PATCH", "/tasks/999999/approval", tok.admin, { decision: "APPROVED" })).status === 404);
  check("việc đã duyệt không sửa được -> 409", (await call("PUT", `/tasks/${ftId}`, tok.admin, { title: "x" })).status === 409);
  check("việc đã duyệt không gia hạn được", (await call("POST", `/tasks/${ftId}/extensions`, tok.admin, { new_due_date: add(TODAY, 30), reason: "x", reason_type: "REASONABLE" })).status === 409);
  check("việc đã duyệt KHÔNG xóa được (giữ lịch sử đánh giá)", (await call("DELETE", `/tasks/${ftId}`, tok.admin)).status === 409);
  check("việc đã duyệt vẫn còn", (await call("GET", `/tasks/${ftId}`, tok.admin)).status === 200);

  sec("Công việc – gia hạn / quá hạn / xóa");
  const late = (await call("POST", "/tasks", tok.admin, T({ title: "Đã trễ", start_date: add(TODAY, -6), original_due_date: add(TODAY, -2) }))).body.data;
  check("hạn đã qua -> Quá hạn", late.status === "LATE", late.status);
  check("việc quá hạn: người làm không đổi trạng thái được (cần gia hạn)", (await call("PATCH", `/tasks/${late.id}/status`, tok.wr, { status: "DONE" })).status === 409);
  check("gia hạn thiếu reason_type -> 400", (await call("POST", `/tasks/${late.id}/extensions`, tok.admin, { new_due_date: add(TODAY, 2), reason: "x" })).status === 400);
  check("gia hạn hạn mới <= hạn cũ -> 400", (await call("POST", `/tasks/${late.id}/extensions`, tok.admin, { new_due_date: add(TODAY, -3), reason: "x", reason_type: "REASONABLE" })).status === 400);
  check("WRITER gia hạn -> 403", (await call("POST", `/tasks/${late.id}/extensions`, tok.wr, { new_due_date: add(TODAY, 2), reason: "x", reason_type: "REASONABLE" })).status === 403);
  const ext = await call("POST", `/tasks/${late.id}/extensions`, tok.op, { new_due_date: add(TODAY, 2), reason: "Chờ số liệu", reason_type: "REASONABLE" });
  check("OPERATOR gia hạn -> hết quá hạn, giai đoạn Đã gia hạn", ext.status === 201 && ext.body.data.status !== "LATE" && ext.body.data.stage === "EXTENDED" && ext.body.data.due_date === add(TODAY, 2), ext.body.data);
  check("gia hạn việc chưa bắt đầu: vẫn phải bấm bắt đầu trước", (await call("PATCH", `/tasks/${late.id}/status`, tok.wr, { status: "DONE" })).status === 409);
  await call("PATCH", `/tasks/${late.id}/status`, tok.wr, { status: "DOING" });
  check("sau gia hạn người làm hoàn thành được", (await call("PATCH", `/tasks/${late.id}/status`, tok.wr, { status: "DONE" })).status === 200);
  check("đã hoàn thành không gia hạn được -> 409", (await call("POST", `/tasks/${late.id}/extensions`, tok.admin, { new_due_date: add(TODAY, 9), reason: "x", reason_type: "REASONABLE" })).status === 409);
  const dTask = (await call("POST", "/tasks", tok.admin, T({ title: "Sẽ xóa" }))).body.data.id;
  check("OPERATOR xóa -> 403 (chỉ ADMIN)", (await call("DELETE", `/tasks/${dTask}`, tok.op)).status === 403);
  check("ADMIN xóa", (await call("DELETE", `/tasks/${dTask}`, tok.admin)).status === 200);
  check("việc đã xóa -> 404", (await call("GET", `/tasks/${dTask}`, tok.admin)).status === 404);
  check("xóa lần 2 -> 404", (await call("DELETE", `/tasks/${dTask}`, tok.admin)).status === 404);
  const hist = (await pg.query("SELECT count(*)::int n FROM change_history WHERE ref_table='tasks' AND ref_id=$1", [String(dTask)])).rows[0].n;
  check("lịch sử thay đổi ghi lại thêm + xóa", hist >= 2, hist);

  const dueToday = (await call("POST", "/tasks", tok.admin, T({ title: "Hạn hôm nay", original_due_date: TODAY }))).body.data;
  check("hạn hôm nay: chưa quá hạn cho tới hết ngày", dueToday.status === "TODO", dueToday.status);

  sec("Chuyển giao & việc của ADMIN");
  const mv = (await call("POST", "/tasks", tok.admin, T({ title: "Chuyển giao" }))).body.data;
  check("ADMIN giao việc bắt đầu hôm nay -> Chưa bắt đầu", mv.status === "TODO" && mv.stage === "TODO", mv);
  const moveTo = async (who) => (await call("PUT", `/tasks/${mv.id}`, tok.admin, { assignee_id: ids[who] })).body.data;
  const setSt = (who, status, id = mv.id) => call("PATCH", `/tasks/${id}/status`, tok[who], { status, ...(status === "DONE" ? { note: "bài của " + who } : {}) });
  await setSt("wr", "DOING");
  const m1 = await moveTo("op");
  check("chuyển việc đang làm -> người nhận Chưa bắt đầu", m1.status === "TODO" && m1.stage === "TODO", m1);
  check("người nhận chưa bấm bắt đầu thì chưa hoàn thành được", (await setSt("op", "DONE")).status === 409);
  await setSt("op", "DOING");
  await setSt("op", "DONE");
  const m2 = await moveTo("wr");
  check("chuyển việc đang đợi duyệt -> Chưa bắt đầu, bỏ bài nộp", m2.stage === "TODO" && m2.approval_status === "NONE" && !m2.completed_at && !m2.completion_note, m2);
  await setSt("wr", "DOING");
  await setSt("wr", "DONE");
  await call("PATCH", `/tasks/${mv.id}/approval`, tok.admin, { decision: "REJECTED", note: "Làm lại" });
  const m3 = await moveTo("op");
  check("chuyển việc bị trả lại -> Chưa bắt đầu, bỏ nhận xét cũ", m3.status === "TODO" && m3.approval_status === "NONE" && !m3.review_note && !m3.reviewed_by, m3);
  await call("POST", `/tasks/${mv.id}/extensions`, tok.admin, { new_due_date: add(TODAY, 8), reason: "x", reason_type: "REASONABLE" });
  const m4x = (await call("GET", `/tasks/${mv.id}`, tok.admin)).body.data;
  check("gia hạn sau khi chuyển -> giai đoạn Đã gia hạn", m4x.stage === "EXTENDED", m4x);
  await setSt("op", "DOING");
  const m4 = await moveTo("wr");
  check("chuyển việc đã gia hạn -> Chưa bắt đầu", m4.status === "TODO" && m4.stage === "TODO", m4);
  const m5 = (await call("PUT", `/tasks/${mv.id}`, tok.admin, { title: "Chuyển giao (đổi tên)", assignee_id: ids.wr })).body.data;
  await setSt("wr", "DOING");
  const m6 = (await call("PUT", `/tasks/${mv.id}`, tok.admin, { title: "Chuyển giao 2", assignee_id: ids.wr })).body.data;
  check("chỉ đổi tên (cùng người) không làm mất trạng thái", m5.status === "TODO" && m6.status === "DOING", [m5.status, m6.status]);

  const own = (await call("POST", "/tasks", tok.admin, T({ title: "Việc của admin", assignee_id: ids.admin }))).body.data;
  check("ADMIN tự giao -> Chưa bắt đầu", own.status === "TODO" && own.stage === "TODO", own);
  check("danh sách công ty có việc của ADMIN", [tok.admin, tok.rd].length === (await Promise.all([tok.admin, tok.rd].map((t) => call("GET", `/tasks?limit=100&assignee_id=${ids.admin}`, t)))).filter((r) => r.body.data.rows.some((x) => x.id === own.id)).length);
  check("ADMIN chưa bắt đầu thì chưa hoàn thành được", (await setSt("admin", "DONE", own.id)).status === 409);
  check("ADMIN bấm bắt đầu -> Đang làm", (await setSt("admin", "DOING", own.id)).body.data?.status === "DOING");
  const ownDone = await setSt("admin", "DONE", own.id);
  check("ADMIN hoàn thành -> xác nhận luôn, không đợi duyệt", ownDone.status === 200 && ownDone.body.data.stage === "APPROVED" && ownDone.body.data.reviewed_by === ids.admin && ownDone.body.data.completion_note === "bài của admin", ownDone.body);
  check("việc của ADMIN vào Lịch sử hoàn thành", (await call("GET", "/tasks?mine=true&stage=APPROVED&limit=100", tok.admin)).body.data.rows.some((r) => r.id === own.id));
  const own2 = (await call("POST", "/tasks", tok.admin, T({ title: "Việc admin sửa xóa", assignee_id: ids.admin }))).body.data.id;
  check("sửa việc của ADMIN", (await call("PUT", `/tasks/${own2}`, tok.admin, { title: "Đã sửa" })).body.data?.title === "Đã sửa");
  check("xóa việc của ADMIN", (await call("DELETE", `/tasks/${own2}`, tok.admin)).status === 200);
  const opOwn = (await call("POST", "/tasks", tok.op, T({ title: "Việc của op", assignee_id: ids.op }))).body.data.id;
  await setSt("op", "DOING", opOwn);
  check("OPERATOR hoàn thành vẫn phải đợi duyệt", (await setSt("op", "DONE", opOwn)).body.data?.stage === "PENDING");
  const stuck = (await call("POST", "/tasks", tok.admin, T({ title: "Admin kẹt đợi duyệt", assignee_id: ids.admin }))).body.data.id;
  await pg.query("UPDATE tasks SET completed_at = now() WHERE id = $1", [stuck]);
  const stageOf = async (id) => (await call("GET", `/tasks/${id}`, tok.admin)).body.data;
  const stuckBefore = (await stageOf(stuck)).stage;
  await require("../../migrations/20261231090000-confirm-admin-pending-tasks.js").up({ sequelize: { query: (sql) => pg.query(sql) } });
  const stuckAfter = await stageOf(stuck);
  check("migration: việc ADMIN kẹt đợi duyệt -> đã xác nhận", stuckBefore === "PENDING" && stuckAfter.stage === "APPROVED" && stuckAfter.reviewed_by === ids.admin && Boolean(stuckAfter.reviewed_at), [stuckBefore, stuckAfter]);
  check("migration: không đụng việc đợi duyệt của người khác", (await stageOf(opOwn)).stage === "PENDING");

  sec("Đồng thời");
  for (let round = 1; round <= 3; round++) {
    const cc = (await call("POST", "/tasks", tok.admin, T({ title: `Đồng thời ${round}` }))).body.data.id;
    await call("PATCH", `/tasks/${cc}/status`, tok.wr, { status: "DOING" });
    await call("PATCH", `/tasks/${cc}/status`, tok.wr, { status: "DONE" });
    const [a1, a2] = await Promise.all([
      call("PATCH", `/tasks/${cc}/approval`, tok.admin, { decision: "APPROVED" }),
      call("PATCH", `/tasks/${cc}/approval`, tok.op, { decision: "REJECTED", note: "Không đạt" }),
    ]);
    check(`duyệt + trả lại cùng lúc (lần ${round}): 1 người thành công, người kia 409`, [a1.status, a2.status].sort().join() === "200,409", [a1.status, a2.status, a1.body.message, a2.body.message]);
  }
  const ce = (await call("POST", "/tasks", tok.admin, T({ title: "Gia hạn đôi" }))).body.data.id;
  const [e1, e2] = await Promise.all([1, 2].map(() => call("POST", `/tasks/${ce}/extensions`, tok.admin, { new_due_date: add(TODAY, 10), reason: "x", reason_type: "REASONABLE" })));
  check("2 lần gia hạn cùng hạn mới cùng lúc: 1 thành công, 1 lỗi 4xx (không 500)", [e1.status, e2.status].includes(201) && [e1.status, e2.status].every((s) => s < 500), [e1.status, e2.status, e2.body.message]);

  sec("Xử lý lỗi chung");
  const badJson = await raw("POST", "/tasks", tok.admin, { body: "{bad", headers: { "Content-Type": "application/json" } });
  check("JSON hỏng -> 400 (không 500)", badJson.status === 400, badJson.status);
  check("route lạ -> 404", (await call("GET", "/khong-co", tok.admin)).status === 404);
  check("id rất lớn -> 400/404 (không 500)", [400, 404].includes((await call("GET", "/tasks/99999999999", tok.admin)).status));
  const sqli = await call("GET", "/tasks?keyword=" + encodeURIComponent("' OR 1=1 --"), tok.none);
  check("keyword kiểu SQL injection không lộ dữ liệu", sqli.status === 200 && sqli.body.data.rows.every((r) => r.assignee_id === ids.none), sqli.body.data?.rows?.length);

  // ================= ĐÁNH GIÁ
  sec("Đánh giá & Excel");
  const ev = await call("GET", `/evaluations?period=MONTH&date=${TODAY}`, tok.admin);
  check("báo cáo tháng (ADMIN xem tất cả)", ev.status === 200 && ev.body.data.view_all && ev.body.data.rows.length > 0, ev.body);
  check("không còn cột điểm/xếp loại", ev.body.data.rows.every((r) => !("score" in r) && !("grade" in r)));
  const wrRow = ev.body.data.rows.find((r) => r.id === ids.wr);
  check("số liệu WRITER có mặt + % hợp lệ", wrRow && wrRow.completion_rate >= 0 && wrRow.completion_rate <= 100, wrRow);
  check("tổng = cộng các dòng", ["completed", "late_or_missed", "in_progress", "extended"].every((k) => ev.body.data.summary[k] === ev.body.data.rows.reduce((s, r) => s + r[k], 0)), ev.body.data.summary);
  const ew = await call("GET", `/evaluations?period=MONTH&date=${TODAY}`, tok.wr);
  check("WRITER chỉ thấy dòng của mình", ew.body.data.view_all === false && ew.body.data.rows.every((r) => r.id === ids.wr), ew.body.data.rows.map((r) => r.id));
  check("quý / năm", (await call("GET", `/evaluations?period=QUARTER&date=${TODAY}`, tok.admin)).status === 200 && (await call("GET", `/evaluations?period=YEAR&date=${TODAY}`, tok.admin)).status === 200);
  check("period sai -> 400", (await call("GET", "/evaluations?period=WEEK", tok.admin)).status === 400);
  check("ngày sai -> 400", (await call("GET", "/evaluations?date=2026-02-30", tok.admin)).status === 400);
  check("không quyền -> 403", (await call("GET", "/evaluations", tok.none)).status === 403);
  check("xuất Excel kỳ chưa kết thúc -> 409", (await raw("GET", `/evaluations/export/excel?period=MONTH&date=${TODAY}`, tok.admin)).status === 409);
  const prev = add(TODAY.slice(0, 8) + "01", -1).slice(0, 8) + "01";
  const exPrev = await raw("GET", `/evaluations/export/excel?period=MONTH&date=${prev}`, tok.admin);
  const buf = Buffer.from(await exPrev.arrayBuffer());
  let sheets = [];
  const evx = {};
  try {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    sheets = wb.worksheets.map((w) => w.name);
    const ws = wb.getWorksheet("Tổng hợp");
    evx.header = ["D", "E", "F", "G", "H"].map((c) => ws.getCell(`${c}4`).text);
    evx.subtitle = ws.getCell("A2").text;
    evx.pages = wb.worksheets.map((w) => [w.pageSetup.orientation, w.pageSetup.paperSize, w.pageSetup.fitToWidth, w.pageSetup.printTitlesRow]);
  } catch (e) {
    sheets = ["LỖI " + e.message];
  }
  check("xuất Excel kỳ đã qua -> file xlsx đọc được", exPrev.status === 200 && sheets.includes("Tổng hợp") && sheets.includes("Chi tiết"), { status: exPrev.status, sheets });
  check("Excel đánh giá: header viết hoa chữ đầu", evx.header?.every((t) => t[0] === t[0].toUpperCase()) && evx.header.includes("Trễ / không hoàn thành"), evx.header);
  check("Excel đánh giá: phụ đề không lặp tên kỳ", /^Tháng \d+\/\d{4} · từ /.test(evx.subtitle ?? ""), evx.subtitle);
  check("Excel đánh giá: khổ ngang A4, lặp dòng header khi in", evx.pages?.length === 2 && evx.pages.every((p) => p.join() === "landscape,9,1,4:4"), evx.pages);
  // Mốc trễ = hết ngày hạn (giờ VN): xong 23:30 ngày hạn là đúng hạn, 00:30 hôm sau là trễ
  const yday = add(TODAY, -1);
  const evalOfWr = async () => (await call("GET", `/evaluations?period=MONTH&date=${yday}`, tok.admin)).body.data.rows.find((r) => r.id === ids.wr) ?? { on_time: 0, late_done: 0 };
  const evBefore = await evalOfWr();
  for (const [title, at] of [["Xong 23:30 ngày hạn", `${yday}T23:30:00+07:00`], ["Xong 00:30 hôm sau", `${TODAY}T00:30:00+07:00`]]) {
    const id = (await call("POST", "/tasks", tok.admin, T({ title, start_date: add(TODAY, -4), original_due_date: yday }))).body.data.id;
    await pg.query("UPDATE tasks SET completed_at = $2 WHERE id = $1", [id, at]);
  }
  const evAfter = await evalOfWr();
  check("đánh giá: xong trước 24:00 ngày hạn là đúng hạn, sau đó là trễ", evAfter.on_time - evBefore.on_time === 1 && evAfter.late_done - evBefore.late_done === 1, [evBefore, evAfter]);
  check("READER xuất Excel -> 403", (await raw("GET", `/evaluations/export/excel?period=MONTH&date=${prev}`, tok.rd)).status === 403);

  // ================= REALTIME & THÔNG BÁO
  sec("Realtime & thông báo");
  const bad1 = await connect(undefined);
  check("socket không token bị từ chối", bad1.error?.code === "UNAUTHORIZED", bad1.error);
  bad1.s.close();
  const bad2 = await connect("abc.def.ghi");
  check("socket token hỏng -> TOKEN_INVALID (client sẽ làm mới token)", bad2.error?.code === "TOKEN_INVALID", bad2.error);
  bad2.s.close();
  const c = {};
  for (const n of ["admin", "op", "wr", "rd", "none"]) c[n] = await connect(tok[n]);
  check("5 người kết nối socket", Object.values(c).every((x) => !x.error), Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.error])));
  clear(...Object.values(c));
  const rt = (await call("POST", "/tasks", tok.admin, T({ title: "Realtime", start_date: add(TODAY, 1), original_due_date: add(TODAY, 4) }))).body.data.id;
  await sleep(400);
  check("giao việc: mọi người xem chung nhận task:changed", ["admin", "op", "wr", "rd"].every((n) => c[n].got.task.some((p) => p.id === rt)), Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.got.task.length])));
  check("người không quyền không nhận task:changed việc người khác", c.none.got.task.length === 0);
  check("người phụ trách nhận thông báo giao việc", c.wr.got.notif.some((x) => x.notification.type === "TASK_ASSIGNED" && x.notification.task_id === rt));
  clear(...Object.values(c));
  await call("PATCH", `/tasks/${rt}/status`, tok.wr, { status: "DOING" });
  await sleep(400);
  check("bắt đầu làm: ADMIN + OPERATOR nhận thông báo", c.admin.got.notif.some((x) => x.notification.type === "TASK_STARTED") && c.op.got.notif.some((x) => x.notification.type === "TASK_STARTED"));
  check("READER không nhận thông báo nhưng bảng vẫn làm mới", c.rd.got.notif.length === 0 && c.rd.got.task.length === 1);
  clear(...Object.values(c));
  await call("PATCH", `/tasks/${rt}/status`, tok.wr, { status: "DONE", note: "xong" });
  await sleep(400);
  check("hoàn thành: quản lý nhận 'đợi duyệt'", c.admin.got.notif.some((x) => x.notification.type === "TASK_SUBMITTED"));
  clear(...Object.values(c));
  await call("PATCH", `/tasks/${rt}/approval`, tok.op, { decision: "APPROVED", note: "ok" });
  await sleep(400);
  check("duyệt: người làm nhận 'đã duyệt'", c.wr.got.notif.some((x) => x.notification.type === "TASK_APPROVED"));
  check("người duyệt không tự nhận thông báo", c.op.got.notif.length === 0);
  clear(...Object.values(c));
  await call("PUT", `/tasks/${noneTask}`, tok.admin, { title: "Việc của none (sửa)" });
  await sleep(400);
  check("người không quyền vẫn nhận realtime + thông báo việc của mình", c.none.got.task.length === 1 && c.none.got.notif.some((x) => x.notification.type === "TASK_UPDATED"), c.none.got);
  const rtDel = (await call("POST", "/tasks", tok.admin, T({ title: "Realtime xóa", start_date: add(TODAY, 1), original_due_date: add(TODAY, 4) }))).body.data.id;
  await sleep(400);
  clear(...Object.values(c));
  await call("DELETE", `/tasks/${rtDel}`, tok.admin);
  await sleep(400);
  check("xóa việc: mọi người xem chung nhận task:changed DELETED", ["admin", "op", "wr", "rd"].every((n) => c[n].got.task.some((p) => p.id === rtDel && p.action === "DELETED")), Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.got.task])));
  check("xóa việc: người phụ trách nhận thông báo 'đã xóa'", c.wr.got.notif.some((x) => x.notification.type === "TASK_DELETED" && x.notification.task_id === rtDel), c.wr.got.notif);
  check("xóa việc: biến mất khỏi danh sách", !(await call("GET", `/tasks?limit=100`, tok.wr)).body.data.rows.some((r) => r.id === rtDel));
  clear(...Object.values(c));
  const tr = (await call("POST", "/tasks", tok.admin, T({ title: "Bàn giao" }))).body.data.id;
  await sleep(400);
  const transferNotif = async (who) => {
    clear(...Object.values(c));
    await call("PUT", `/tasks/${tr}`, tok.admin, { assignee_id: ids[who] });
    await sleep(400);
    return Object.fromEntries(Object.entries(c).map(([k, v]) => [k, v.got.notif.filter((x) => x.notification.task_id === tr && x.notification.type === "TASK_REASSIGNED").map((x) => x.notification.title)]));
  };
  const t1 = await transferNotif("op");
  check("chuyển việc: người giao lại + người nhận đều nhận thông báo", t1.wr.length === 1 && t1.op.length === 1 && t1.admin.length === 0, t1);
  const t2 = await transferNotif("admin");
  check("ADMIN tự nhận việc: cả 2 vẫn nhận thông báo", t2.op.length === 1 && t2.admin.length === 1 && t2.admin[0].startsWith("Bạn đã chuyển"), t2);
  const t3 = await transferNotif("wr");
  check("ADMIN chuyển việc của mình: cả 2 vẫn nhận thông báo", t3.wr.length === 1 && t3.admin.length === 1 && t3.admin[0].startsWith("Bạn đã chuyển"), t3);
  await call("PUT", `/tasks/${tr}`, tok.admin, { assignee_id: ids.admin });
  await call("PATCH", `/tasks/${tr}/status`, tok.admin, { status: "DOING" });
  await sleep(400);
  clear(...Object.values(c));
  await call("PATCH", `/tasks/${tr}/status`, tok.admin, { status: "DONE" });
  await sleep(400);
  check("ADMIN hoàn thành: không báo 'đợi duyệt', bảng vẫn làm mới", c.op.got.notif.length === 0 && c.op.got.task.some((p) => p.id === tr), c.op.got);
  clear(...Object.values(c));
  const nl = await call("GET", "/notifications", tok.wr);
  check("API thông báo: danh sách + số chưa đọc", nl.status === 200 && nl.body.data.unread > 0 && nl.body.data.rows.length > 0, nl.body);
  check("trang mặc định tối đa 15", nl.body.data.rows.length <= 15);
  if (nl.body.data.has_more) {
    const older = await call("GET", `/notifications?before=${nl.body.data.rows.at(-1).id}`, tok.wr);
    check("tải thêm (before) ra thông báo cũ hơn", older.body.data.rows.every((r) => r.id < nl.body.data.rows.at(-1).id), older.body.data.rows.map((r) => r.id));
  }
  clear(c.wr);
  const mr = await call("PATCH", `/notifications/${nl.body.data.rows[0].id}/read`, tok.wr);
  await sleep(300);
  check("đánh dấu đã đọc (+ báo các tab khác)", mr.status === 200 && mr.body.data.unread === nl.body.data.unread - 1 && c.wr.got.read.length === 1, { body: mr.body, read: c.wr.got.read });
  check("đọc hết", (await call("PATCH", "/notifications/read-all", tok.wr)).body.data.unread === 0);
  const foreign = (await pg.query("SELECT id FROM notifications WHERE user_id = $1 LIMIT 1", [ids.admin])).rows[0];
  if (foreign) check("không đánh dấu được thông báo của người khác", (await call("PATCH", `/notifications/${foreign.id}/read`, tok.wr)).status === 404);
  check("danh sách chỉ có thông báo của mình", (await call("GET", "/notifications", tok.admin)).body.data.rows.every((r) => r.user_id === undefined || r.user_id === ids.admin));
  const noSelf = (await pg.query("SELECT count(*)::int n FROM notifications WHERE user_id = actor_id AND type <> 'TASK_REASSIGNED'")).rows[0].n;
  check("không có thông báo tự gửi cho chính mình (trừ chuyển việc)", noSelf === 0, noSelf);

  const vicTask = (await call("POST", "/tasks", tok.admin, T({ title: "Việc của người sắp nghỉ", assignee_id: vic.id }))).body.data.id;
  const vs = await connect((await call("POST", "/auth/login", null, { email: "vic@t.local", password: "Passw0rd!" })).body.data.accessToken);
  await call("PUT", `/members/${vic.id}`, tok.admin, { is_active: false });
  await sleep(400);
  check("khóa tài khoản -> socket bị ngắt", vs.got.disconnected);
  check("khóa tài khoản -> báo account:locked trước khi ngắt (giao diện tự đăng xuất)", Boolean(vs.got.locked?.message), vs.got.locked);
  const afterLock = (await call("GET", "/tasks?limit=100&keyword=" + encodeURIComponent("người sắp nghỉ"), tok.admin)).body.data;
  check("người đã khóa: việc của họ không còn trong danh sách công việc", afterLock.rows.length === 0 && !afterLock.by_assignee.some((a) => a.assignee_id === vic.id), afterLock.rows.map((r) => r.title));
  check("người đã khóa: không còn trong trang Đánh giá", !(await call("GET", `/evaluations?period=MONTH&date=${TODAY}`, tok.admin)).body.data.rows.some((r) => r.id === vic.id));
  check("người đã khóa: vẫn mở được chi tiết việc cũ (vd từ thông báo)", (await call("GET", `/tasks/${vicTask}`, tok.admin)).status === 200);
  vs.s.close();
  await call("PUT", `/members/${ids.rd}`, tok.admin, { acl_roles: [] });
  clear(c.rd);
  await call("POST", "/tasks", tok.admin, T({ title: "Sau khi gỡ quyền" }));
  await sleep(400);
  check("gỡ hết quyền -> thôi nhận task:changed", c.rd.got.task.length === 0 && !c.rd.got.disconnected, c.rd.got);
  await call("PUT", `/members/${ids.rd}`, tok.admin, { acl_roles: ["READER"] });

  const logoutSess = (await login("none")).body.data;
  const ls = await connect(logoutSess.accessToken);
  await call("POST", "/auth/logout", logoutSess.accessToken, { refreshToken: logoutSess.refreshToken });
  await sleep(400);
  check("đăng xuất -> ngắt socket của phiên đó, phiên khác giữ nguyên", ls.got.disconnected && !c.none.got.disconnected);
  ls.s.close();

  const shortTok = jwt.sign({ id: ids.wr, email: "wr@t.local" }, ACCESS_SECRET, { expiresIn: 2, jwtid: crypto.randomUUID() });
  const ex = await connect(shortTok);
  check("socket nối được bằng token còn hạn", !ex.error, ex.error);
  const exEnd = Date.now() + 6000;
  while (Date.now() < exEnd && !ex.got.disconnected) await sleep(200);
  check("token hết hạn -> server báo session:expired rồi ngắt socket", ex.got.expired && ex.got.disconnected, ex.got);
  ex.s.close();
  Object.values(c).forEach((x) => x.s.close());

  sec("Job quá hạn");
  const ow = await connect(tok.wr);
  await call("POST", "/tasks", tok.admin, T({ title: "Trễ hôm qua (job)", start_date: add(TODAY, -4), original_due_date: add(TODAY, -1) }));
  const isJob = (x) => x.notification.type === "TASK_OVERDUE" && x.notification.title.includes("job");
  const end = Date.now() + 75000;
  while (Date.now() < end && !ow.got.notif.some(isJob)) await sleep(1000);
  check("job báo quá hạn cho người phụ trách (trong ~1 phút)", ow.got.notif.some(isJob), ow.got.notif.map((x) => x.notification.title));
  ow.s.close();
};

const stopApi = async (child) => {
  if (!child || child.exitCode !== null) return;
  const exited = new Promise((r) => child.once("exit", r));
  child.kill();
  await exited;
};

const logErrors = (file) =>
  (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "")
    .split(/\r?\n/)
    .filter((l) => /^\s*(\w*Error\b|Unhandled|\[.*\] .*(lỗi|error))/i.test(l));

// Dữ liệu mẫu (seeders/20261225120000-seed-demo.js): DB mới, bật SEED_DEMO_DATA, khởi động 2 lần
const DEMO_DB = `${DB_NAME}_demo`;
const DEMO_LOG = path.join(UPLOAD_DIR, "api-demo.log");
const checkDemoSeed = async () => {
  sec("Dữ liệu mẫu (seeder)");
  const env = { SEED_DEMO_DATA: "true", SEED_DEMO_PASSWORD: "Demo12345!", SEED_LEADER_PASSWORD: "Leader12345!" };
  await adminQuery(`CREATE DATABASE ${DEMO_DB}`);
  const pgDemo = pgClient(DEMO_DB);
  let api = null;
  try {
    api = await startApi(DEMO_DB, DEMO_LOG, env);
    await pgDemo.connect();
    const count = async (sql) => (await pgDemo.query(sql)).rows[0].n;
    const snapshot = async () => ({
      users: await count("SELECT count(*)::int n FROM users"),
      permissions: await count("SELECT count(*)::int n FROM permissions"),
      tasks: await count("SELECT count(*)::int n FROM tasks"),
      extensions: await count("SELECT count(*)::int n FROM task_extensions"),
    });
    const first = await snapshot();
    check("có log tạo dữ liệu mẫu", fs.readFileSync(DEMO_LOG, "utf8").includes("[seed] Đã tạo dữ liệu mẫu"));
    check("7 tài khoản (leader + 6 mẫu), 15 công việc, 2 lần gia hạn", first.users === 7 && first.tasks === 15 && first.extensions === 2, first);
    check("người đã nghỉ bị khóa", (await count("SELECT count(*)::int n FROM users WHERE NOT is_active")) === 1);

    const leader = (await call("POST", "/auth/login", null, { email: LEADER_EMAIL, password: "Leader12345!" })).body.data?.accessToken;
    const an = await call("POST", "/auth/login", null, { email: "an.nguyen@vinamask.local", password: "Demo12345!" });
    check("đăng nhập tài khoản mẫu bằng SEED_DEMO_PASSWORD", Boolean(leader) && an.status === 200, an.body);
    const em = await call("POST", "/auth/login", null, { email: "em.hoang@vinamask.local", password: "Demo12345!" });
    const emTasks = await call("GET", "/tasks?limit=100", em.body.data?.accessToken);
    check("người không quyền chỉ thấy việc của mình", emTasks.status === 200 && emTasks.body.data.rows.length > 0 && emTasks.body.data.rows.every((r) => r.assignee_name === "Hoàng Văn Em" || r.assignee_id === emTasks.body.data.rows[0].assignee_id), emTasks.body.data?.rows?.length);
    check("tài khoản đã khóa không đăng nhập được", (await call("POST", "/auth/login", null, { email: "giang.vu@vinamask.local", password: "Demo12345!" })).status !== 200);

    const all = (await call("GET", "/tasks?limit=100", leader)).body.data.rows;
    const statuses = new Set(all.map((r) => r.status));
    const approvals = new Set(all.map((r) => r.approval_status));
    check("có đủ trạng thái: chưa bắt đầu, đang làm, quá hạn, hoàn thành", ["TODO", "DOING", "LATE", "DONE"].every((s) => statuses.has(s)), [...statuses]);
    check("có việc đợi duyệt, đã duyệt, bị trả lại", ["PENDING", "APPROVED", "REJECTED"].every((s) => approvals.has(s)), [...approvals]);
    check("có việc đã gia hạn", all.some((r) => r.stage === "EXTENDED"), all.map((r) => r.stage));

    await sleep(500);
    const notif = (await call("GET", "/notifications", leader)).body.data;
    check("leader có thông báo (đợi duyệt, bắt đầu làm...)", notif.unread > 0, notif);
    check("không có thông báo tự gửi cho chính mình", (await count("SELECT count(*)::int n FROM notifications WHERE user_id = actor_id")) === 0);
    check("có lịch sử thay đổi", (await count("SELECT count(*)::int n FROM change_history")) > 15);

    const P = add(TODAY.slice(0, 8) + "01", -1).slice(0, 8) + "01";
    const ev = (await call("GET", `/evaluations?period=MONTH&date=${P}`, leader)).body.data;
    check("tháng trước có số liệu đánh giá", ev.summary.completed >= 5, ev.summary);
    check("xuất Excel tháng trước được", (await raw("GET", `/evaluations/export/excel?period=MONTH&date=${P}`, leader)).status === 200);

    await stopApi(api);
    api = await startApi(DEMO_DB, DEMO_LOG, env);
    const second = await snapshot();
    check("khởi động lại không tạo trùng dữ liệu mẫu", JSON.stringify(second) === JSON.stringify(first), { first, second });
    check("log dữ liệu mẫu không có lỗi", logErrors(DEMO_LOG).length === 0, logErrors(DEMO_LOG).slice(0, 10));
  } finally {
    await pgDemo.end().catch(() => {});
    await stopApi(api);
    await adminQuery(`DROP DATABASE IF EXISTS ${DEMO_DB} WITH (FORCE)`).catch(() => {});
  }
};

// Schema SQL (database/vinamask-postgres.sql) chạy được trên DB trống và có vn_fold
const checkSchemaSql = async () => {
  sec("File schema SQL");
  const file = path.resolve(API_DIR, "../database/vinamask-postgres.sql");
  if (!fs.existsSync(file)) return console.log("Bỏ qua: không có", file);
  const name = `${DB_NAME}_sql`;
  await adminQuery(`CREATE DATABASE ${name}`);
  const c = pgClient(name);
  try {
    await c.connect();
    await c.query(fs.readFileSync(file, "utf8"));
    check("chạy được trên DB trống", true);
    const r = await c.query("SELECT vn_fold('ĐIỀU Hành Ổn Định') v");
    check("vn_fold bỏ dấu đúng", r.rows[0].v === "dieu hanh on dinh", r.rows[0]);
  } catch (e) {
    check("chạy được trên DB trống", false, e.message);
  } finally {
    await c.end().catch(() => {});
    await adminQuery(`DROP DATABASE IF EXISTS ${name}`);
  }
};

(async () => {
  let api = null;
  let pg = null;
  let crash = null;
  try {
    console.log(`DB tạm: ${DB_NAME}, api: ${URL}, log: ${LOG_FILE}`);
    await adminQuery(`CREATE DATABASE ${DB_NAME}`);
    api = await startApi();
    pg = pgClient(DB_NAME);
    await pg.connect();
    await run(pg);
    await pg.end();
    pg = null;
    await stopApi(api);
    api = null;
    await checkSchemaSql();
    await checkDemoSeed();
  } catch (e) {
    crash = e.stack;
    console.error("\nLỖI", e.stack);
  } finally {
    await pg?.end().catch(() => {});
    await stopApi(api);
    if (!crash) {
      section = "Log api";
      const errors = logErrors(LOG_FILE);
      check("api không có lỗi 500 / lỗi chưa bắt", errors.length === 0, errors.slice(0, 10));
    }
    if (process.env.TEST_KEEP_DB === "1") {
      console.log(`Giữ lại DB ${DB_NAME} và thư mục ${UPLOAD_DIR}`);
    } else {
      await adminQuery(`DROP DATABASE IF EXISTS ${DB_NAME} WITH (FORCE)`).catch((e) => console.error("Không xóa được DB tạm:", e.message));
      fs.rmSync(UPLOAD_DIR, { recursive: true, force: true });
    }
  }
  const passed = results.filter((r) => r.pass).length;
  const failed = results.length - passed;
  console.log(`\n${passed} ✓ / ${failed} ✗${crash ? " (dừng giữa chừng vì lỗi)" : ""}`);
  fs.writeFileSync(OUT, JSON.stringify({ today: TODAY, passed, total: results.length, crash, results }, null, 1));
  process.exit(failed || crash ? 1 : 0);
})();
