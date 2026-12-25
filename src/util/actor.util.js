const db = require("../../models");

// Chạy trong transaction và báo cho database biết ai đang thao tác.
// Trigger dùng app.actor_id để điền assigned_by, extended_by... và ghi change_history.
// set_config(..., true) chỉ có hiệu lực trong transaction này nên không lẫn giữa các request.
const withActor = (actorId, work) =>
  db.sequelize.transaction(async (transaction) => {
    await db.sequelize.query("SELECT set_config('app.actor_id', :actorId, true)", {
      replacements: { actorId: String(actorId) },
      transaction,
    });
    return work(transaction);
  });

module.exports = { withActor };
