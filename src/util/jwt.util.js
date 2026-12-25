const crypto = require("crypto");
const jwt = require("jsonwebtoken");

const ACCESS_SECRET = process.env.JWT_ACCESS_SECRET || "dev-access-secret";
const REFRESH_SECRET = process.env.JWT_REFRESH_SECRET || "dev-refresh-secret";

if (process.env.NODE_ENV === "production" && !process.env.JWT_ACCESS_SECRET) {
  throw new Error("Thiếu JWT_ACCESS_SECRET trong .env");
}

const sign = (payload, secret, expiresIn) =>
  jwt.sign(payload, secret, { expiresIn, jwtid: crypto.randomUUID() });

const signAccessToken = (payload) =>
  sign(payload, ACCESS_SECRET, process.env.JWT_ACCESS_EXPIRES || "15m");

const signRefreshToken = (payload) =>
  sign(payload, REFRESH_SECRET, process.env.JWT_REFRESH_EXPIRES || "7d");

const verifyAccessToken = (token) => jwt.verify(token, ACCESS_SECRET);
const verifyRefreshToken = (token) => jwt.verify(token, REFRESH_SECRET);

module.exports = {
  signAccessToken,
  signRefreshToken,
  verifyAccessToken,
  verifyRefreshToken,
};
