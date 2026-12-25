import { ACL_ROLE, toAclRoles } from "./constants.js";

export const access_rules = {
  DATA_PAGES: {
    READ: [ACL_ROLE.ADMIN, ACL_ROLE.OPERATOR, ACL_ROLE.WRITER, ACL_ROLE.READER],
    ADD: [ACL_ROLE.ADMIN, ACL_ROLE.OPERATOR],
    EDIT: [ACL_ROLE.ADMIN, ACL_ROLE.OPERATOR, ACL_ROLE.WRITER],
    DELETE: [ACL_ROLE.ADMIN],
  },
  SETTINGS_PAGES: {
    READ: [ACL_ROLE.ADMIN, ACL_ROLE.OPERATOR],
    ADD: [ACL_ROLE.ADMIN, ACL_ROLE.OPERATOR],
    EDIT: [ACL_ROLE.ADMIN, ACL_ROLE.OPERATOR],
    DELETE: [ACL_ROLE.ADMIN],
  },
};

export const isAllowed = (roles, allowedRoles) =>
  toAclRoles(roles).some((role) => allowedRoles.includes(role));

export default access_rules;
