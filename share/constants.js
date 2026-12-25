export const ACL_ACTION = Object.freeze({
  READ: "READ",
  ADD: "ADD",
  EDIT: "EDIT",
  DELETE: "DELETE",
  EXPORT: "EXPORT",
});

export const ACL_ROLE = Object.freeze({
  ADMIN: "ADMIN",
  WRITER: "WRITER",
  READER: "READER",
  OPERATOR: "OPERATOR",
  NONE: "NONE",
});

export const ACL_ROLE_ACTIONS = Object.freeze({
  [ACL_ROLE.ADMIN]: Object.freeze(Object.values(ACL_ACTION)),
  [ACL_ROLE.WRITER]: Object.freeze([ACL_ACTION.READ]),
  [ACL_ROLE.OPERATOR]: Object.freeze([
    ACL_ACTION.READ,
    ACL_ACTION.ADD,
    ACL_ACTION.EDIT,
    ACL_ACTION.EXPORT,
  ]),
  [ACL_ROLE.READER]: Object.freeze([ACL_ACTION.READ]),
  [ACL_ROLE.NONE]: Object.freeze([]),
});

export const ACL_ROLE_ORDER = Object.freeze([
  ACL_ROLE.ADMIN,
  ACL_ROLE.OPERATOR,
  ACL_ROLE.WRITER,
  ACL_ROLE.READER,
]);

export const toAclRoles = (roles) =>
  (Array.isArray(roles) ? roles : roles ? [roles] : [])
    .filter((role) => ACL_ROLE_ORDER.includes(role))
    .filter((role, i, list) => list.indexOf(role) === i)
    .sort((a, b) => ACL_ROLE_ORDER.indexOf(a) - ACL_ROLE_ORDER.indexOf(b));

export const aclActionsOf = (roles) =>
  Object.values(ACL_ACTION).filter((action) =>
    toAclRoles(roles).some((role) => ACL_ROLE_ACTIONS[role].includes(action)),
  );

/**
 * @param {import("./types").AclRole | readonly import("./types").AclRole[] | null | undefined} roles
 * @param {...import("./types").AclAction} actions
 */
export const canDo = (roles, ...actions) => {
  if (actions.length === 0) return false;
  const allowed = aclActionsOf(roles);
  return actions.every((action) => allowed.includes(action));
};

export const SUPER_ADMIN = Object.freeze({
  NAME: "Full access",
  CODE: "super_admin",
});

export const SELECT_FIELD_MODE = Object.freeze({
  ARRAY: "ARRAY",
  LIST: "LIST",
  API: "API",
});
