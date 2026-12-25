"use strict";

// Dữ liệu mẫu cho DB mới (vd vừa nối Supabase): thành viên đủ các quyền, công việc ở mọi trạng thái
// (chưa bắt đầu, đang làm, đợi duyệt, đã duyệt, bị trả lại, quá hạn, đã gia hạn), cả tháng trước
// để trang Đánh giá / xuất Excel có số liệu. Thông báo và lịch sử thay đổi tự sinh ra vì đi qua service như API thật.
//
// Chỉ chạy khi: SEED_DEMO_DATA khác "false", DB chưa có công việc nào và chưa có tài khoản mẫu.
// Mật khẩu chung các tài khoản mẫu: SEED_DEMO_PASSWORD (bỏ trống thì tạo ngẫu nhiên, in ra log).

const crypto = require("crypto");
const bcrypt = require("bcryptjs");

const MEMBERS = [
  { key: "an", email: "an.nguyen@vinamask.local", full_name: "Nguyễn Văn An", job_title: "Trưởng phòng", roles: ["OPERATOR"] },
  { key: "binh", email: "binh.tran@vinamask.local", full_name: "Trần Thị Bình", job_title: "Nhân viên kinh doanh", roles: ["WRITER"] },
  { key: "cuong", email: "cuong.le@vinamask.local", full_name: "Lê Văn Cường", job_title: "Nhân viên kho", roles: ["WRITER"] },
  { key: "dung", email: "dung.pham@vinamask.local", full_name: "Phạm Thị Dung", job_title: "Kế toán", roles: ["READER"] },
  { key: "em", email: "em.hoang@vinamask.local", full_name: "Hoàng Văn Em", job_title: "Nhân viên giao hàng", roles: [] },
  { key: "giang", email: "giang.vu@vinamask.local", full_name: "Vũ Thị Giang", job_title: "Nhân viên (đã nghỉ)", roles: ["WRITER"] },
];

const VN_OFFSET_MS = 7 * 3600e3;
const todayVn = () => new Date(Date.now() + VN_OFFSET_MS).toISOString().slice(0, 10);
const addDays = (iso, n) => new Date(Date.parse(iso) + n * 864e5).toISOString().slice(0, 10);
// 9 giờ sáng giờ Việt Nam của ngày iso
const morningOf = (iso) => new Date(Date.parse(`${iso}T09:00:00+07:00`));
// Loại công việc theo độ dài: tới 1 ngày / 1 tuần / dài hơn
const periodOf = (start, due) => {
  const days = (Date.parse(due) - Date.parse(start)) / 864e5;
  return days <= 1 ? "DAY" : days <= 7 ? "WEEK" : "MONTH";
};

module.exports = {
  async up(queryInterface) {
    if (process.env.SEED_DEMO_DATA === "false") return;
    const { sequelize } = queryInterface;
    const select = (sql, replacements) =>
      sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT });

    const [{ tasks }] = await select("SELECT count(*)::int AS tasks FROM tasks");
    const [{ demo }] = await select("SELECT count(*)::int AS demo FROM users WHERE email IN (:emails)", {
      emails: MEMBERS.map((m) => m.email),
    });
    if (tasks > 0 || demo > 0) return;

    const leaderEmail = (process.env.SEED_LEADER_EMAIL || "leader@vinamask.local").toLowerCase();
    const [leaderRow] = await select("SELECT id, email FROM users WHERE email = :email", { email: leaderEmail });
    if (!leaderRow) return;

    // Nạp service lúc chạy (không nạp khi Sequelize chỉ đọc danh sách seeder)
    const db = require("../models");
    const taskService = require("../src/service/task.service");
    const { withActor } = require("../src/util/actor.util");

    // ----- Thành viên
    const password = process.env.SEED_DEMO_PASSWORD || crypto.randomBytes(9).toString("base64url");
    const hash = await bcrypt.hash(password, 10);
    const u = { leader: { id: leaderRow.id, email: leaderRow.email } };
    await withActor(leaderRow.id, async (transaction) => {
      for (const m of MEMBERS) {
        const user = await db.User.create(
          { email: m.email, password: hash, full_name: m.full_name, job_title: m.job_title, is_active: true },
          { transaction },
        );
        for (const role of m.roles) {
          await sequelize.query(
            "INSERT INTO permissions (user_id, acl_role, created_at, updated_at) VALUES (:id, :role, now(), now())",
            { replacements: { id: user.id, role }, transaction },
          );
        }
        u[m.key] = { id: user.id, email: m.email };
      }
    });

    // ----- Thao tác công việc (như người dùng bấm trên giao diện)
    const T = todayVn();
    const give = (by, assignee, title, start, due, description = null) =>
      taskService
        .create(
          { title, description, assignee_id: assignee.id, period_type: periodOf(start, due), start_date: start, original_due_date: due },
          by,
        )
        .then((task) => task.id);
    // Bắt đầu làm (việc đã tới ngày giao có thể đã tự ở "đang làm" thì bỏ qua)
    const start = (id, user) => taskService.updateStatus(id, "DOING", user).catch((e) => { if (e.status !== 409) throw e; });
    const finish = async (id, user, note = null) => {
      await start(id, user);
      await taskService.updateStatus(id, "DONE", user, { note });
    };
    // Hoàn thành vào 1 ngày trong quá khứ (dữ liệu tháng trước)
    const finishedOn = (id, user, iso, note = null) =>
      withActor(user.id, async (transaction) => {
        const task = await db.Task.findByPk(id, { transaction });
        await task.update({ completed_at: morningOf(iso), manual_status: null, completion_note: note }, { transaction });
      });
    const approve = (id, by, note = null) => taskService.review(id, { decision: "APPROVED", note }, by);
    const reject = (id, by, note) => taskService.review(id, { decision: "REJECTED", note }, by);
    const extend = (id, by, newDue, reason, reasonType = "REASONABLE") =>
      taskService.extend(id, { new_due_date: newDue, reason, reason_type: reasonType }, by);

    // Tháng trước: đã duyệt hết (đúng hạn, trễ hạn, có gia hạn) -> trang Đánh giá / xuất Excel có số liệu
    const P = addDays(`${T.slice(0, 8)}01`, -1).slice(0, 8) + "01";
    let id = await give(u.an, u.binh, "Tổng hợp đơn hàng tháng", addDays(P, 1), addDays(P, 6));
    await finishedOn(id, u.binh, addDays(P, 5), "Đã tổng hợp đủ đơn hàng");
    await approve(id, u.an, "Tốt");

    id = await give(u.an, u.cuong, "Nhập hàng đợt 1", addDays(P, 2), addDays(P, 8));
    await finishedOn(id, u.cuong, addDays(P, 7));
    await approve(id, u.an);

    id = await give(u.leader, u.binh, "Gặp khách hàng Minh Phát", addDays(P, 9), addDays(P, 12));
    await finishedOn(id, u.binh, addDays(P, 14), "Khách dời lịch 2 ngày");
    await approve(id, u.leader, "Lần sau báo trước khi trễ hạn");

    id = await give(u.an, u.cuong, "Sửa kệ kho số 3", addDays(P, 13), addDays(P, 17));
    await extend(id, u.an, addDays(P, 22), "Chờ nhà cung cấp giao vật tư");
    await finishedOn(id, u.cuong, addDays(P, 21));
    await approve(id, u.an);

    id = await give(u.an, u.em, "Giao hàng cho đại lý Hòa Bình", addDays(P, 18), addDays(P, 20));
    await finishedOn(id, u.em, addDays(P, 20));
    await approve(id, u.an, "Đúng hẹn");

    id = await give(u.an, u.giang, "Bàn giao tài liệu trước khi nghỉ", addDays(P, 3), addDays(P, 10));
    await finishedOn(id, u.giang, addDays(P, 9), "Đã bàn giao cho chị Bình");
    await approve(id, u.leader);

    // Tháng này: đủ các trạng thái
    await give(u.an, u.binh, "Chuẩn bị báo cáo quý", addDays(T, 2), addDays(T, 9), "Số liệu doanh thu theo từng khu vực");

    id = await give(u.an, u.binh, "Cập nhật bảng giá khách sỉ", addDays(T, -2), addDays(T, 4));
    await start(id, u.binh);

    id = await give(u.an, u.cuong, "Kiểm kê kho cuối tháng", addDays(T, -4), addDays(T, 2));
    await finish(id, u.cuong, "Đã kiểm kê xong, lệch 2 thùng hàng mẫu");

    id = await give(u.leader, u.cuong, "Gửi hóa đơn cho đối tác", addDays(T, -6), addDays(T, 1));
    await finish(id, u.cuong);
    await approve(id, u.an, "Tốt");

    id = await give(u.an, u.binh, "Soạn hợp đồng mẫu", addDays(T, -5), addDays(T, 3));
    await finish(id, u.binh, "Gửi anh xem bản nháp");
    await reject(id, u.an, "Thiếu điều khoản thanh toán, bổ sung giúp anh");

    await give(u.an, u.em, "Đối soát công nợ với tài xế", addDays(T, -7), addDays(T, -2));

    id = await give(u.an, u.cuong, "Thiết kế tờ rơi khuyến mãi", addDays(T, -8), addDays(T, -1));
    await extend(id, u.an, addDays(T, 3), "Chờ phòng kinh doanh chốt nội dung");
    await start(id, u.cuong);

    id = await give(u.an, u.em, "Sắp xếp lại kho hàng", addDays(T, -1), addDays(T, 5));
    await start(id, u.em);

    await give(u.leader, u.an, "Lập kế hoạch kinh doanh năm sau", addDays(T, -1), addDays(T, 10));

    // Người đã nghỉ: khóa tài khoản (giữ lại việc đã làm)
    await withActor(leaderRow.id, (transaction) =>
      db.User.update({ is_active: false }, { where: { id: u.giang.id }, transaction }),
    );

    console.log(
      `[seed] Đã tạo dữ liệu mẫu: ${MEMBERS.length} thành viên, 15 công việc. ` +
        (process.env.SEED_DEMO_PASSWORD
          ? "Mật khẩu: SEED_DEMO_PASSWORD"
          : `Mật khẩu chung các tài khoản mẫu: ${password} (vd ${MEMBERS[0].email})`),
    );
  },

  async down() {},
};
