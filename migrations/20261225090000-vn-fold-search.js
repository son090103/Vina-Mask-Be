"use strict";

// Tìm kiếm không dấu: vn_fold() đưa chữ về thường, bỏ dấu tiếng Việt (đ → d)
const GROUPS = {
  a: "àáảãạăằắẳẵặâầấẩẫậ",
  e: "èéẻẽẹêềếểễệ",
  i: "ìíỉĩị",
  o: "òóỏõọôồốổỗộơờớởỡợ",
  u: "ùúủũụưừứửữự",
  y: "ỳýỷỹỵ",
  d: "đ",
};
const FROM = Object.values(GROUPS).join("");
const TO = Object.entries(GROUPS)
  .map(([plain, marked]) => plain.repeat([...marked].length))
  .join("");

/** @type {import('sequelize-cli').Migration} */
module.exports = {
  async up(queryInterface) {
    await queryInterface.sequelize.query(`
CREATE OR REPLACE FUNCTION vn_fold(value TEXT) RETURNS TEXT
LANGUAGE sql IMMUTABLE STRICT PARALLEL SAFE
AS $$ SELECT translate(lower(normalize(value, NFC)), '${FROM}', '${TO}') $$;
`);
  },

  async down(queryInterface) {
    await queryInterface.sequelize.query("DROP FUNCTION IF EXISTS vn_fold(TEXT)");
  },
};
