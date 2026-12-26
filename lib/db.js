const { PrismaClient } = require("@prisma/client");
const { randomBytes, scryptSync, timingSafeEqual } = require("crypto");

const db = globalThis.prisma || (globalThis.prisma = new PrismaClient());

async function setPassword(password) {
  if (!password || password.length < 10) throw new Error("Use at least 10 characters");
  const salt = randomBytes(16).toString("hex");
  const value = `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
  await db.setting.upsert({ where: { key: "password" }, create: { key: "password", value }, update: { value } });
}

async function getPasswordHash() {
  return (await db.setting.findUnique({ where: { key: "password" } }))?.value;
}

function matches(password, stored) {
  const [salt, hash] = String(stored || "").split(":");
  if (!hash) return false;
  return timingSafeEqual(scryptSync(password, salt, 64), Buffer.from(hash, "hex"));
}

module.exports = { db, setPassword, getPasswordHash, matches };
