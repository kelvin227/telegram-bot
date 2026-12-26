// Usage: npm run admin -- password "new password"   |   npm run admin -- import
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { db, setPassword } = require("../lib/db");

async function importJson() {
  const file = process.env.SUPPORT_DB_PATH || path.join(__dirname, "..", "data", "support.json");
  if (await db.ticket.count()) return console.log("Database already has tickets, skipping import.");
  const { tickets = [], messages = [], nextTicketId = 1024 } = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
  await db.$transaction([
    db.ticket.createMany({ data: tickets.map((t) => ({
      id: t.id, userId: String(t.userId), username: t.username, name: t.name, category: t.category || "Other",
      status: t.status, assignedTo: t.assignedTo, createdAt: t.createdAt, updatedAt: t.updatedAt,
      firstMessageAt: t.firstMessageAt, firstReplyAt: t.firstReplyAt, closedAt: t.closedAt,
    })) }),
    db.message.createMany({ data: messages.map((m) => ({
      ticketId: m.ticketId, direction: m.direction, userId: String(m.userId), username: m.username,
      name: m.name, message: m.message, time: m.time, supportMessageId: m.supportMessageId,
    })) }),
  ]);
  const next = Math.max(nextTicketId, ...tickets.map((t) => t.id + 1));
  await db.$executeRawUnsafe(`SELECT setval(pg_get_serial_sequence('"Ticket"','id'), ${Number(next)}, false)`);
  console.log(`Imported ${tickets.length} tickets. Next ticket is #${next}.`);
}

const [command, value] = process.argv.slice(2);
(command === "password" ? setPassword(value).then(() => console.log("Password set."))
  : command === "import" ? importJson()
  : Promise.reject(new Error('Use: password "..." or import')))
  .catch((error) => { console.error(error.message); process.exitCode = 1; })
  .finally(() => db.$disconnect());
