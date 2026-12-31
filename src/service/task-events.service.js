// Sau mỗi thay đổi công việc (đã lưu xong): đẩy "task:changed" để các màn hình đang mở tự làm mới,
// và tạo thông báo cho người liên quan. Lỗi ở đây chỉ ghi log, không làm hỏng thao tác chính.
const db = require("../../models");
const socket = require("../socket/socket");
const notification = require("./notification.service");
const { SOCKET_EVENT, TASK_CHANGE, NOTIFICATION_TYPE: TYPE } = require("../../share/notifications.js");
const { FIELDS_TASK, TASK_STATUS, APPROVAL_STATUS } = require("../../share/fields_task.js");

const formatDate = (iso) => (iso ? String(iso).slice(0, 10).split("-").reverse().join("/") : "");
const quote = (title) => `«${title}»`;

const actorName = async (actor) => {
  const user = await db.User.findByPk(actor.id, { attributes: ["full_name"] });
  return user?.full_name || actor.email || "Ai đó";
};

// Chỉ gửi id + loại thay đổi: client tự gọi lại api (api lọc theo quyền xem), không lộ dữ liệu qua socket
const broadcast = (task, action, actor, extraUserIds = []) =>
  socket.toTaskWatchers([task.assignee_id, ...extraUserIds], SOCKET_EVENT.TASK_CHANGED, {
    id: task.id,
    action,
    actor_id: actor?.id ?? null,
  });

const run = (label, work) =>
  work().catch((err) => console.error(`[task-events] ${label}:`, err.message));

// Người quản lý (ADMIN, OPERATOR) + người giao việc
const watchers = async (task) => [...(await notification.managerIds()), task.assigned_by];

const created = (task, actor) =>
  run("created", async () => {
    broadcast(task, TASK_CHANGE.CREATED, actor);
    await notification.send([task.assignee_id], {
      type: TYPE.TASK_ASSIGNED,
      actorId: actor.id,
      taskId: task.id,
      title: `${await actorName(actor)} giao cho bạn việc ${quote(task.title)}`,
      body: `Hạn hoàn thành ${formatDate(task.due_date)}`,
    });
  });

const FIELD_LABEL = Object.fromEntries(FIELDS_TASK.map((f) => [f.name, f.label]));

// before: dòng task trước khi sửa (model), body: các ô đã gửi lên
const updated = (before, task, body, actor) =>
  run("updated", async () => {
    const changed = Object.keys(body).filter((k) => String(before[k] ?? "") !== String(body[k] ?? ""));
    if (!changed.length) return;
    const oldAssignee = before.assignee_id;
    const reassigned = task.assignee_id !== oldAssignee;
    broadcast(task, TASK_CHANGE.UPDATED, actor, reassigned ? [oldAssignee] : []);
    const name = await actorName(actor);
    // Chuyển việc: người giao lại và người nhận đều có thông báo, kể cả khi 1 trong 2 người tự bấm chuyển
    if (reassigned) {
      const from = await db.User.findByPk(oldAssignee, { attributes: ["full_name"] });
      const by = (userId) => (userId === actor.id ? "Bạn" : name);
      const transfer = { type: TYPE.TASK_REASSIGNED, actorId: actor.id, taskId: task.id, includeActor: true };
      await notification.send([task.assignee_id], {
        ...transfer,
        title: `${by(task.assignee_id)} đã chuyển việc ${quote(task.title)} của ${from?.full_name ?? "người khác"} cho bạn`,
        body: `Hạn hoàn thành ${formatDate(task.due_date)}`,
      });
      await notification.send([oldAssignee], {
        ...transfer,
        title: `${by(oldAssignee)} đã chuyển việc ${quote(task.title)} của bạn cho ${task.assignee_name}`,
      });
      return;
    }
    await notification.send([task.assignee_id], {
      type: TYPE.TASK_UPDATED,
      actorId: actor.id,
      taskId: task.id,
      title: `${name} đã sửa việc ${quote(task.title)}`,
      body: `Đã đổi: ${changed.map((k) => FIELD_LABEL[k] ?? k).join(", ")}`,
    });
  });

const deleted = (task, actor) =>
  run("deleted", async () => {
    broadcast(task, TASK_CHANGE.DELETED, actor);
    await notification.send([task.assignee_id], {
      type: TYPE.TASK_DELETED,
      actorId: actor.id,
      taskId: task.id,
      title: `${await actorName(actor)} đã xóa việc ${quote(task.title)}`,
    });
  });

// Người phụ trách đổi trạng thái: bắt đầu làm / hoàn thành (chờ duyệt; việc của ADMIN thì xong luôn)
const statusChanged = (task, status, actor) =>
  run("status", async () => {
    broadcast(task, TASK_CHANGE.STATUS, actor);
    const name = await actorName(actor);
    const done = status === TASK_STATUS.DONE;
    if (done && task.approval_status === APPROVAL_STATUS.APPROVED) {
      await notification.send([task.assigned_by], {
        type: TYPE.TASK_APPROVED,
        actorId: actor.id,
        taskId: task.id,
        title: `${name} đã hoàn thành ${quote(task.title)}`,
        body: task.completion_note,
      });
      return;
    }
    await notification.send(await watchers(task), {
      type: done ? TYPE.TASK_SUBMITTED : TYPE.TASK_STARTED,
      actorId: actor.id,
      taskId: task.id,
      title: done
        ? `${name} đã hoàn thành ${quote(task.title)} – đang đợi duyệt`
        : `${name} đã bắt đầu làm ${quote(task.title)}`,
      body: done ? task.completion_note : `Hạn hoàn thành ${formatDate(task.due_date)}`,
    });
  });

const submissionEdited = (task, actor) =>
  run("submission", async () => {
    broadcast(task, TASK_CHANGE.SUBMISSION, actor);
    await notification.send(await watchers(task), {
      type: TYPE.TASK_SUBMISSION_EDITED,
      actorId: actor.id,
      taskId: task.id,
      title: `${await actorName(actor)} đã sửa bài nộp ${quote(task.title)}`,
      body: task.completion_note,
    });
  });

const extended = (task, { reason }, actor) =>
  run("extended", async () => {
    broadcast(task, TASK_CHANGE.EXTENDED, actor);
    await notification.send([task.assignee_id], {
      type: TYPE.TASK_EXTENDED,
      actorId: actor.id,
      taskId: task.id,
      title: `${await actorName(actor)} đã gia hạn việc ${quote(task.title)} đến ${formatDate(task.due_date)}`,
      body: reason ? `Lý do: ${reason}` : null,
    });
  });

const reviewed = (task, { decision, note }, actor) =>
  run("reviewed", async () => {
    broadcast(task, TASK_CHANGE.REVIEWED, actor);
    const approved = decision === APPROVAL_STATUS.APPROVED;
    const name = await actorName(actor);
    await notification.send([task.assignee_id], {
      type: approved ? TYPE.TASK_APPROVED : TYPE.TASK_REJECTED,
      actorId: actor.id,
      taskId: task.id,
      title: approved
        ? `${name} đã duyệt việc ${quote(task.title)}`
        : `${name} đã trả lại việc ${quote(task.title)} – cần làm lại`,
      body: note ? `Nhận xét: ${note}` : null,
    });
  });

// Job quá hạn (src/jobs/task-overdue.job.js): không có người thao tác
const overdue = (task) =>
  run("overdue", async () => {
    broadcast(task, TASK_CHANGE.OVERDUE, null);
    const due = `10:00 ${formatDate(task.due_date)}`;
    await notification.send([task.assignee_id], {
      type: TYPE.TASK_OVERDUE,
      taskId: task.id,
      title: `Việc ${quote(task.title)} của bạn đã quá hạn (hạn ${due})`,
      body: "Hãy hoàn thành hoặc báo người giao việc để được gia hạn",
    });
    const others = (await watchers(task)).filter((id) => id !== task.assignee_id);
    await notification.send(others, {
      type: TYPE.TASK_OVERDUE,
      taskId: task.id,
      title: `Việc ${quote(task.title)} của ${task.assignee_name} đã quá hạn (hạn ${due})`,
    });
  });

module.exports = { overdue, created, updated, deleted, statusChanged, submissionEdited, extended, reviewed };
