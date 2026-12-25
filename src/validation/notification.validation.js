const { z } = require("zod");
const { parse, idParamSchema, queryBoolean } = require("./validate");
const { NOTIFICATION_PAGE_SIZE } = require("../../share/notifications.js");

const listQuerySchema = z.object({
  before: z.coerce.number().int().positive().optional().catch(undefined),
  limit: z.coerce.number().int().min(1).max(50).catch(NOTIFICATION_PAGE_SIZE).default(NOTIFICATION_PAGE_SIZE),
  unread_only: queryBoolean.optional(),
});

const id = (params) => parse(idParamSchema, params).id;
const listQuery = (query) => parse(listQuerySchema, query); // before, limit, unread_only

module.exports = { id, listQuery };
