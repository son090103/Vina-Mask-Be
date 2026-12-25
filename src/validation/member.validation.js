const { z } = require("zod");
const {
  parse,
  idParamSchema,
  queryBoolean,
  listQuerySchema,
  fieldsSchema,
} = require("./validate");
const { FIELDS_USER } = require("../../share/fields_user.js");
const { ACL_ROLE } = require("../../share/constants.js");

const createSchema = fieldsSchema(FIELDS_USER, "create");
const updateSchema = fieldsSchema(FIELDS_USER, "update");

const listQuerySchemaMember = listQuerySchema.extend({
  acl_role: z
    .enum(Object.values(ACL_ROLE), { error: "Quyền không hợp lệ" })
    .optional(),
  is_active: queryBoolean.optional(),
});

const id = (params) => parse(idParamSchema, params).id;
const listQuery = (query) => parse(listQuerySchemaMember, query); // keyword, acl_role, is_active, page, limit, sort
const create = (body) => parse(createSchema, body);
const update = (body) => parse(updateSchema, body);

module.exports = { id, listQuery, create, update };
