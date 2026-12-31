const db = require("../../models");
const { httpError } = require("../util/http-error");
const { parsePaging, likePattern } = require("../util/request.util");
const { withActor } = require("../util/actor.util");
const taskEvents = require("./task-events.service");
const { toStoredPath, toAbsolutePath } = require("../middleware/upload.middleware");
const {
  APPROVAL_STATUS,
  TASK_STATUS,
  TASK_STAGE,
  TASK_FILE_KIND,
  TASK_FILE_RULES,
  nextSelfStatus,
} = require("../../share/fields_task.js");
const { ACL_ROLE } = require("../../share/constants.js");

const { QueryTypes } = db.Sequelize;

// Công việc đang có (chưa xóa mềm) kèm các cột tính sẵn:
//   due_date        hạn hiện tại = lần gia hạn cuối, chưa gia hạn thì là hạn ban đầu
//   status          TODO | DOING | EXTENDED | LATE | DONE (giống giao diện):
//                   xong -> DONE; quá 10:00 sáng (giờ VN) ngày hạn -> LATE;
//                   người phụ trách đã bấm bắt đầu -> DOING (manual_status); bị trả lại -> DOING (làm tiếp);
//                   đã gia hạn -> EXTENDED; còn lại -> TODO (tới ngày giao cũng không tự chuyển sang DOING)
const BASE_CTE = `
WITH vn AS (
  SELECT (now() AT TIME ZONE 'Asia/Ho_Chi_Minh') AS now_local
),
ext AS (
  SELECT task_id, max(new_due_date) AS last_due, count(*)::int AS total
  FROM task_extensions
  GROUP BY task_id
),
base AS (
  SELECT
    t.id, t.title, t.description, t.period_type,
    t.assignee_id, a.full_name AS assignee_name,
    t.assigned_by, g.full_name AS assigned_by_name, t.assigned_at,
    t.start_date, t.original_due_date,
    COALESCE(ext.last_due, t.original_due_date) AS due_date,
    COALESCE(ext.total, 0) AS extension_count,
    (COALESCE(ext.last_due, t.original_due_date) - t.start_date + 1) AS total_days,
    t.manual_status, t.completed_at, t.completed_by, t.completion_note,
    t.approval_status, t.reviewed_by, r.full_name AS reviewed_by_name, t.reviewed_at, t.review_note,
    t.created_at, t.updated_at,
    CASE
      WHEN t.completed_at IS NOT NULL THEN 'DONE'
      WHEN vn.now_local > COALESCE(ext.last_due, t.original_due_date) + TIME '10:00' THEN 'LATE'
      WHEN t.manual_status IS NOT NULL THEN t.manual_status
      WHEN t.approval_status = 'REJECTED' THEN 'DOING'
      WHEN COALESCE(ext.total, 0) > 0 THEN 'EXTENDED'
      ELSE 'TODO'
    END AS status,
    -- Giai đoạn (Share TASK_STAGE): đã duyệt / đợi duyệt / quá hạn / đã gia hạn / đang làm / chưa bắt đầu
    CASE
      WHEN t.approval_status = 'APPROVED' THEN 'APPROVED'
      WHEN t.completed_at IS NOT NULL THEN 'PENDING'
      WHEN vn.now_local > COALESCE(ext.last_due, t.original_due_date) + TIME '10:00' THEN 'LATE'
      -- manual_status TODO: vừa chuyển cho người khác, làm lại từ đầu dù trước đó đã gia hạn
      WHEN t.manual_status = 'TODO' THEN 'TODO'
      WHEN COALESCE(ext.total, 0) > 0 THEN 'EXTENDED'
      WHEN t.manual_status IS NOT NULL THEN t.manual_status
      WHEN t.approval_status = 'REJECTED' THEN 'DOING'
      ELSE 'TODO'
    END AS stage
  FROM tasks t
  CROSS JOIN vn
  JOIN users a ON a.id = t.assignee_id
  JOIN users g ON g.id = t.assigned_by
  LEFT JOIN users r ON r.id = t.reviewed_by
  LEFT JOIN ext ON ext.task_id = t.id
  WHERE t.deleted_at IS NULL
)`;

// Ngày trả về dạng chuỗi yyyy-mm-dd (tránh lệch múi giờ khi đổi sang Date)
const SELECT_COLUMNS = `
  b.id, b.title, b.description, b.period_type,
  b.assignee_id, b.assignee_name, b.assigned_by, b.assigned_by_name, b.assigned_at,
  to_char(b.start_date, 'YYYY-MM-DD') AS start_date,
  to_char(b.original_due_date, 'YYYY-MM-DD') AS original_due_date,
  to_char(b.due_date, 'YYYY-MM-DD') AS due_date,
  b.extension_count, b.total_days, b.status, b.stage, b.manual_status,
  b.completed_at, b.completed_by, b.completion_note, b.approval_status, b.reviewed_by, b.reviewed_by_name, b.reviewed_at, b.review_note,
  b.created_at, b.updated_at`;

// Cột được phép sắp xếp: ?sort=due_date:desc
const SORTABLE = {
  id: "b.id",
  title: "b.title",
  assignee_name: "b.assignee_name",
  start_date: "b.start_date",
  due_date: "b.due_date",
  status: "b.status",
  completed_at: "b.completed_at",
  reviewed_at: "b.reviewed_at",
  created_at: "b.created_at",
};
// Mặc định nhóm theo người phụ trách như giao diện
const DEFAULT_ORDER = "b.assignee_name ASC, b.assignee_id ASC, b.start_date ASC, b.id ASC";

const orderBy = (sort) => {
  const [field, dir = "asc"] = String(sort || "").split(":");
  if (!SORTABLE[field]) return DEFAULT_ORDER;
  return `${SORTABLE[field]} ${dir.toLowerCase() === "desc" ? "DESC" : "ASC"}, b.id ASC`;
};

// scope: { user, canSeeAll } — không có quyền xem tất cả thì chỉ thấy việc của mình
const buildFilters = (query, scope, { withStatus = true, withAssignee = true, activeOnly = true } = {}) => {
  const conditions = [];
  const replacements = {};

  // Người phụ trách đã bị khóa (nghỉ việc): ẩn việc của họ khỏi danh sách
  // (xem chi tiết 1 việc vẫn được, vd mở từ thông báo cũ)
  if (activeOnly) {
    conditions.push("EXISTS (SELECT 1 FROM users ua WHERE ua.id = b.assignee_id AND ua.is_active)");
  }

  if (!scope.canSeeAll) {
    conditions.push("b.assignee_id = :me");
    replacements.me = scope.user.id;
  }
  // Việc nằm trong kỳ [from, to]: chưa hết hạn trước from và bắt đầu không sau to
  if (query.from) {
    conditions.push("b.due_date >= :from");
    replacements.from = query.from;
  }
  if (query.to) {
    conditions.push("b.start_date <= :to");
    replacements.to = query.to;
  }
  if (query.keyword && query.keyword.trim()) {
    conditions.push("vn_fold(b.title) LIKE vn_fold(:keyword)");
    replacements.keyword = likePattern(query.keyword);
  }
  // Trang "Công việc của tôi": chỉ việc của mình (ai cũng xem được việc của mình)
  if (query.mine) {
    conditions.push("b.assignee_id = :self");
    replacements.self = scope.user.id;
  }
  // Chỉ việc của người khác
  if (query.exclude_me) {
    conditions.push("b.assignee_id <> :self");
    replacements.self = scope.user.id;
  }
  if (withAssignee && query.assignee_id) {
    conditions.push("b.assignee_id = :assigneeId");
    replacements.assigneeId = query.assignee_id;
  }
  if (query.approval_status) {
    conditions.push("b.approval_status = :approvalStatus");
    replacements.approvalStatus = query.approval_status;
  }
  if (withStatus && query.status?.length) {
    conditions.push("b.status IN (:status)");
    replacements.status = [].concat(query.status);
  }
  if (withStatus && query.stage?.length) {
    conditions.push("b.stage IN (:stage)");
    replacements.stage = [].concat(query.stage);
  }

  return { where: conditions.length ? `WHERE ${conditions.join(" AND ")}` : "", replacements };
};

const select = (sql, replacements, transaction) =>
  db.sequelize.query(sql, { replacements, type: QueryTypes.SELECT, transaction });

// Danh sách: kèm lịch sử gia hạn và tên tệp đầu tiên để hiện ngay trên bảng
const LIST_EXTRA_COLUMNS = `,
  (SELECT COALESCE(json_agg(json_build_object(
            'old_due_date', to_char(e.old_due_date, 'YYYY-MM-DD'),
            'new_due_date', to_char(e.new_due_date, 'YYYY-MM-DD'),
            'reason', e.reason, 'reason_type', e.reason_type,
            'extended_at', e.extended_at) ORDER BY e.id), '[]'::json)
   FROM task_extensions e WHERE e.task_id = b.id) AS extensions,
  (SELECT f.display_name FROM task_files f
   WHERE f.task_id = b.id AND f.deleted_at IS NULL AND f.kind = 'ASSIGN' ORDER BY f.id LIMIT 1) AS file_name,
  (SELECT count(*)::int FROM task_files f
   WHERE f.task_id = b.id AND f.deleted_at IS NULL AND f.kind = 'ASSIGN') AS file_count,
  (SELECT count(*)::int FROM task_files f
   WHERE f.task_id = b.id AND f.deleted_at IS NULL AND f.kind = 'RESULT') AS result_file_count`;

// GET /api/tasks (phân trang: ui tải từng trang khi cuộn)
// Trả thêm (tính trên toàn bộ kết quả, không chỉ trang hiện tại):
//   summary:     số việc theo từng trạng thái (không tính lọc trạng thái) cho các ô thống kê
//   by_assignee: mỗi người phụ trách (không tính lọc người phụ trách):
//                total / done: tổng / đã xong (không tính lọc trạng thái) cho tiêu đề nhóm
//                matched: số việc khớp cả lọc trạng thái (0 thì ui ẩn người đó)
const list = async (query, scope) => {
  const { page, limit, offset } = parsePaging(query);
  const filters = buildFilters(query, scope);
  const summaryFilters = buildFilters(query, scope, { withStatus: false });
  const peopleFilters = buildFilters(query, scope, { withStatus: false, withAssignee: false });
  const statuses = query.status?.length ? [].concat(query.status) : null;
  const stages = query.stage?.length ? [].concat(query.stage) : null;
  const matchedConds = [
    statuses && "b.status IN (:matchStatus)",
    stages && "b.stage IN (:matchStage)",
  ].filter(Boolean);
  const matchedExpr = matchedConds.length
    ? `count(*) FILTER (WHERE ${matchedConds.join(" AND ")})::int`
    : "count(*)::int";

  const [rows, [{ total }], counts, stageCounts, byAssignee] = await Promise.all([
    select(
      `${BASE_CTE} SELECT ${SELECT_COLUMNS}${LIST_EXTRA_COLUMNS} FROM base b ${filters.where}
       ORDER BY ${orderBy(query.sort)} LIMIT :limit OFFSET :offset`,
      { ...filters.replacements, limit, offset },
    ),
    select(`${BASE_CTE} SELECT count(*)::int AS total FROM base b ${filters.where}`, filters.replacements),
    select(
      `${BASE_CTE} SELECT b.status, count(*)::int AS total FROM base b ${summaryFilters.where} GROUP BY b.status`,
      summaryFilters.replacements,
    ),
    select(
      `${BASE_CTE} SELECT b.stage, count(*)::int AS total FROM base b ${summaryFilters.where} GROUP BY b.stage`,
      summaryFilters.replacements,
    ),
    select(
      `${BASE_CTE} SELECT b.assignee_id, b.assignee_name, count(*)::int AS total,
         count(*) FILTER (WHERE b.status = 'DONE')::int AS done, ${matchedExpr} AS matched
       FROM base b ${peopleFilters.where}
       GROUP BY b.assignee_id, b.assignee_name ORDER BY b.assignee_name, b.assignee_id`,
      { ...peopleFilters.replacements, matchStatus: statuses, matchStage: stages },
    ),
  ]);

  const summary = Object.fromEntries(Object.values(TASK_STATUS).map((s) => [s, 0]));
  for (const row of counts) summary[row.status] = row.total;
  summary.ALL = Object.values(TASK_STATUS).reduce((sum, s) => sum + summary[s], 0);
  // Số việc theo giai đoạn (không tính lọc trạng thái / giai đoạn)
  const stageSummary = Object.fromEntries(Object.values(TASK_STAGE).map((s) => [s, 0]));
  for (const row of stageCounts) stageSummary[row.stage] = row.total;

  return {
    rows,
    summary,
    stage_summary: stageSummary,
    by_assignee: byAssignee,
    pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
  };
};

// GET /api/tasks/:id: kèm lịch sử gia hạn và tệp đính kèm.
// Việc ngoài phạm vi được xem cũng báo 404 (không lộ là việc đó có tồn tại).
const getById = async (id, scope) => {
  const filters = buildFilters({}, scope, { activeOnly: false });
  const where = filters.where ? `${filters.where} AND b.id = :id` : "WHERE b.id = :id";
  const [task] = await select(`${BASE_CTE} SELECT ${SELECT_COLUMNS} FROM base b ${where}`, {
    ...filters.replacements,
    id,
  });
  if (!task) throw httpError(404, "Không tìm thấy công việc");

  const [extensions, files] = await Promise.all([
    select(
      `SELECT e.id, to_char(e.old_due_date, 'YYYY-MM-DD') AS old_due_date,
              to_char(e.new_due_date, 'YYYY-MM-DD') AS new_due_date,
              e.reason, e.reason_type, e.extended_by, u.full_name AS extended_by_name, e.extended_at
       FROM task_extensions e JOIN users u ON u.id = e.extended_by
       WHERE e.task_id = :id ORDER BY e.id`,
      { id },
    ),
    select(
      `SELECT f.id, f.kind, f.display_name, f.mime_type, f.size_bytes, f.uploaded_by,
              u.full_name AS uploaded_by_name, f.uploaded_at
       FROM task_files f JOIN users u ON u.id = f.uploaded_by
       WHERE f.task_id = :id AND f.deleted_at IS NULL ORDER BY f.id`,
      { id },
    ),
  ]);

  return { ...task, extensions, files };
};

// Ghi tệp multer đã lưu xuống đĩa vào task_files (cùng transaction với thao tác chính)
const saveFiles = (taskId, files, kind, transaction) =>
  db.TaskFile.bulkCreate(
    files.map((f) => ({
      task_id: taskId,
      kind,
      file_path: toStoredPath(f.path),
      display_name: f.originalname.slice(0, 255),
      mime_type: f.mimetype?.slice(0, 150) || null,
      size_bytes: f.size,
    })),
    { transaction },
  );

// Tệp đính kèm của 1 việc: phải xem được việc đó (ngoài phạm vi -> 404 như getById)
const getFile = async (id, fileId, scope) => {
  await getById(id, scope);
  const [file] = await select(
    `SELECT file_path, display_name FROM task_files
     WHERE id = :fileId AND task_id = :id AND deleted_at IS NULL`,
    { id, fileId },
  );
  if (!file) throw httpError(404, "Không tìm thấy tệp");
  return { ...file, absPath: toAbsolutePath(file.file_path) };
};

// Người nhận phải là tài khoản đang hoạt động
const assertAssignee = async (assigneeId, transaction) => {
  const user = await db.User.findOne({
    where: { id: assigneeId, is_active: true },
    attributes: ["id"],
    transaction,
  });
  if (!user) {
    const message = "Người phụ trách không tồn tại hoặc đã bị khóa";
    throw httpError(400, message, { assignee_id: message });
  }
};

const findOpenTask = async (id) => {
  const task = await db.Task.findOne({ where: { id, deleted_at: null } });
  if (!task) throw httpError(404, "Không tìm thấy công việc");
  return task;
};

// Đọc lại và khóa dòng task trong transaction: 2 thao tác cùng lúc thì người sau thấy đúng trạng thái mới
const lockOpenTask = async (id, transaction) => {
  const task = await db.Task.findOne({
    where: { id, deleted_at: null },
    transaction,
    lock: transaction.LOCK.UPDATE,
  });
  if (!task) throw httpError(404, "Không tìm thấy công việc");
  return task;
};

// Việc của ADMIN không cần duyệt
const isAdmin = async (userId, transaction) =>
  (
    await select(
      "SELECT 1 FROM permissions WHERE user_id = :userId AND acl_role = :role LIMIT 1",
      { userId, role: ACL_ROLE.ADMIN },
      transaction,
    )
  ).length > 0;

// Chuyển việc cho người khác: người nhận bắt đầu lại từ đầu (chưa bắt đầu, chưa nộp, chưa duyệt).
// Tệp đã nộp vẫn giữ để người nhận tham khảo; dữ liệu cũ nằm trong change_history
const RESET_FOR_NEW_ASSIGNEE = Object.freeze({
  manual_status: TASK_STATUS.TODO,
  completed_at: null,
  completion_note: null,
  approval_status: APPROVAL_STATUS.NONE,
  reviewed_by: null,
  reviewed_at: null,
  review_note: null,
});

const formatDate = (iso) => iso.split("-").reverse().join("/");

// POST /api/tasks: giao việc (người giao = người đăng nhập, trigger tự điền)
// files: tệp multer đã lưu xuống đĩa -> ghi vào task_files trong cùng transaction
const create = async (body, user, files = []) => {
  await assertAssignee(body.assignee_id);
  const id = await withActor(user.id, async (transaction) => {
    const task = await db.Task.create(body, { transaction });
    if (files.length) {
      await saveFiles(task.id, files, TASK_FILE_KIND.ASSIGN, transaction);
    }
    return task.id;
  });
  const created = await getById(id, { user, canSeeAll: true });
  taskEvents.created(created, user);
  return created;
};

// PUT /api/tasks/:id: sửa tên, người phụ trách (validation chặn các ô khác)
const update = async (id, body, user) => {
  const before = await withActor(user.id, async (transaction) => {
    const task = await lockOpenTask(id, transaction);
    if (task.approval_status === APPROVAL_STATUS.APPROVED) {
      throw httpError(409, "Công việc đã được duyệt, không sửa được nữa");
    }
    const transferred = Boolean(body.assignee_id) && body.assignee_id !== task.assignee_id;
    if (transferred) await assertAssignee(body.assignee_id, transaction);

    const old = { ...task.get({ plain: true }) }; // sao chép: get() trả về chính dataValues, update sẽ ghi đè
    await task.update(transferred ? { ...body, ...RESET_FOR_NEW_ASSIGNEE } : body, { transaction });
    return old;
  });
  const updated = await getById(id, { user, canSeeAll: true });
  taskEvents.updated(before, updated, body, user);
  return updated;
};

// DELETE /api/tasks/:id: xóa mềm (vẫn còn trong change_history, có thể khôi phục)
const remove = async (id, user) => {
  const task = await findOpenTask(id);
  // Việc đã duyệt là kết quả đã chốt (nằm trong báo cáo đánh giá / file Excel đã xuất): không xóa
  if (task.approval_status === APPROVAL_STATUS.APPROVED) {
    throw httpError(409, "Công việc đã được duyệt, không xóa được nữa");
  }
  await withActor(user.id, (transaction) => task.update({ deleted_at: new Date() }, { transaction }));
  taskEvents.deleted(task, user);
};

// PATCH /api/tasks/:id/status: chỉ người phụ trách tự cập nhật việc của mình
//   DOING: bắt đầu làm | DONE: hoàn thành (chuyển sang chờ duyệt; việc của ADMIN thì xong luôn, không cần duyệt)
//   Hoàn thành có thể kèm ghi chú + tệp kết quả (kind RESULT) cho người duyệt xem
const updateStatus = async (id, status, user, { note, files = [] } = {}) => {
  const task = await findOpenTask(id);
  if (task.assignee_id !== user.id) {
    throw httpError(403, "Chỉ người phụ trách mới được cập nhật trạng thái công việc này");
  }
  if (task.approval_status === APPROVAL_STATUS.APPROVED) {
    throw httpError(409, "Công việc đã được duyệt, không đổi trạng thái được nữa");
  }
  // Chỉ đi 1 chiều: chưa bắt đầu -> bắt đầu làm -> hoàn thành (Share nextSelfStatus)
  const current = await getById(id, { user, canSeeAll: true });
  const next = nextSelfStatus(current);
  if (current.status === TASK_STATUS.LATE) {
    throw httpError(409, "Công việc đã quá hạn, cần ADMIN hoặc OPERATOR gia hạn trước khi làm tiếp");
  }
  if (current.status === TASK_STATUS.DONE) {
    throw httpError(409, "Công việc đã hoàn thành, không đổi trạng thái được nữa");
  }
  if (status !== next) {
    const message =
      next === TASK_STATUS.DOING
        ? "Công việc chưa bắt đầu, hãy chọn Bắt đầu làm trước"
        : "Công việc đang làm chỉ có thể chuyển sang Hoàn thành";
    throw httpError(409, message);
  }
  const done = status === TASK_STATUS.DONE;
  if (!done && (note || files.length)) {
    const message = "Chỉ kèm ghi chú / tệp kết quả khi hoàn thành công việc";
    throw httpError(400, message, { files: message });
  }
  // Hoàn thành lại sau khi bị trả lại: ghi chú mới thay ghi chú cũ (cũ vẫn còn trong change_history)
  const values = done
    ? { completed_at: task.completed_at ?? new Date(), manual_status: null, completion_note: note || null }
    : { completed_at: null, manual_status: status };
  await withActor(user.id, async (transaction) => {
    const locked = await lockOpenTask(id, transaction);
    if (locked.assignee_id !== user.id || locked.approval_status !== task.approval_status) {
      throw httpError(409, "Công việc vừa được người khác thay đổi, hãy tải lại trang");
    }
    await locked.update(values, { transaction });
    if (files.length) await saveFiles(id, files, TASK_FILE_KIND.RESULT, transaction);
    // Trigger chỉ cho duyệt việc đang PENDING nên phải là bước riêng, sau khi đã hoàn thành
    if (done && (await isAdmin(user.id, transaction))) {
      await locked.update({ approval_status: APPROVAL_STATUS.APPROVED }, { transaction });
    }
  });
  const saved = await getById(id, { user, canSeeAll: true });
  taskEvents.statusChanged(saved, status, user);
  return saved;
};

// POST /api/tasks/:id/extensions: gia hạn (hạn mới phải sau hạn hiện tại, việc chưa hoàn thành)
// old_due_date, extended_by, extended_at do trigger điền
const extend = async (id, { new_due_date: newDue, reason, reason_type: reasonType }, user) => {
  const task = await getById(id, { user, canSeeAll: true });
  if (task.completed_at) throw httpError(409, "Công việc đã hoàn thành, không gia hạn được");
  if (newDue <= task.due_date) {
    const message = `Hạn mới phải sau hạn hiện tại (${formatDate(task.due_date)})`;
    throw httpError(400, message, { new_due_date: message });
  }
  await withActor(user.id, async (transaction) => {
    await db.sequelize.query(
      `INSERT INTO task_extensions (task_id, new_due_date, reason, reason_type)
       VALUES (:id, :newDue, :reason, :reasonType)`,
      { replacements: { id, newDue, reason, reasonType }, transaction },
    );
    // Bỏ dấu "vừa chuyển người" để việc hiện ở giai đoạn Đã gia hạn (vẫn phải bấm bắt đầu)
    await db.Task.update(
      { manual_status: null },
      { where: { id, manual_status: TASK_STATUS.TODO }, transaction },
    );
  });
  const saved = await getById(id, { user, canSeeAll: true });
  taskEvents.extended(saved, { reason }, user);
  return saved;
};

// PATCH /api/tasks/:id/approval: duyệt / trả lại việc đã hoàn thành (cùng quyền với giao việc)
//   APPROVED: khóa việc, không sửa / đổi trạng thái được nữa
//   REJECTED: trigger mở lại việc (bỏ ngày hoàn thành), người làm hoàn thành lại thì chờ duyệt lại
// PATCH /api/tasks/:id/submission: người phụ trách sửa bài nộp khi đang đợi duyệt
//   note: ghi chú mới (undefined = giữ nguyên, "" = xóa) | removeIds: bỏ tệp kết quả (xóa mềm) | files: thêm tệp
// Khóa dòng task trong transaction để không đụng lúc admin đang duyệt
const editSubmission = async (id, user, { note, removeIds = [], files = [] }) => {
  await withActor(user.id, async (transaction) => {
    const task = await lockOpenTask(id, transaction);
    if (task.assignee_id !== user.id) {
      throw httpError(403, "Chỉ người phụ trách mới sửa được bài nộp");
    }
    if (task.approval_status !== APPROVAL_STATUS.PENDING) {
      throw httpError(409, "Công việc không còn đợi duyệt, không sửa bài nộp được nữa");
    }

    const [{ count }] = await select(
      `SELECT count(*)::int AS count FROM task_files
       WHERE task_id = :id AND kind = 'RESULT' AND deleted_at IS NULL`,
      { id },
      transaction,
    );
    if (removeIds.length) {
      const [, removed] = await db.sequelize.query(
        `UPDATE task_files SET deleted_at = now()
         WHERE task_id = :id AND kind = 'RESULT' AND deleted_at IS NULL AND id IN (:removeIds)`,
        { replacements: { id, removeIds }, transaction },
      );
      if (removed.rowCount !== removeIds.length) {
        const message = "Tệp cần bỏ không thuộc bài nộp của công việc này";
        throw httpError(400, message, { files: message });
      }
    }
    if (count - removeIds.length + files.length > TASK_FILE_RULES.MAX_FILES) {
      const message = `Bài nộp tối đa ${TASK_FILE_RULES.MAX_FILES} tệp`;
      throw httpError(400, message, { files: message });
    }
    if (note !== undefined) await task.update({ completion_note: note || null }, { transaction });
    if (files.length) await saveFiles(id, files, TASK_FILE_KIND.RESULT, transaction);
  });
  const saved = await getById(id, { user, canSeeAll: true });
  taskEvents.submissionEdited(saved, user);
  return saved;
};

// Khóa dòng task trong transaction: 2 người duyệt / trả lại cùng lúc thì người sau nhận 409
const review = async (id, { decision, note }, user) => {
  await withActor(user.id, async (transaction) => {
    const task = await lockOpenTask(id, transaction);
    if (task.assignee_id === user.id) {
      throw httpError(403, "Không thể tự duyệt công việc của chính mình");
    }
    if (task.approval_status !== APPROVAL_STATUS.PENDING) {
      throw httpError(409, "Công việc không còn ở trạng thái chờ duyệt (có thể người khác vừa duyệt / trả lại)");
    }
    await task.update({ approval_status: decision, review_note: note || null }, { transaction });
  });
  const saved = await getById(id, { user, canSeeAll: true });
  taskEvents.reviewed(saved, { decision, note }, user);
  return saved;
};

// GET /api/tasks/assignees: danh sách người có thể nhận việc (ô chọn người phụ trách)
const assignees = () =>
  db.User.findAll({
    where: { is_active: true },
    attributes: ["id", "full_name", "email"],
    order: [["full_name", "ASC"]],
  });

module.exports = {
  list,
  getById,
  getFile,
  create,
  update,
  remove,
  updateStatus,
  editSubmission,
  extend,
  review,
  assignees,
};
