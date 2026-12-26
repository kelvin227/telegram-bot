const express = require("express");
const { Telegraf, Markup } = require("telegraf");
const fs = require("fs");
const path = require("path");
const detectSpam = require("./moderation/spamDetector.js");
const price = require("./routes/calls.js");
const extractMessageContent = require("./routes/extract.js");
const broadcastRoute = require("./routes/function.js");
require("dotenv").config();

const token = process.env.BOT_TOKEN;
const supportGroupId = process.env.SUPPORT_GROUP_ID;
const adminKey = process.env.ADMIN_KEY;
const contractAddress = process.env.JBC_CONTRACT_ADDRESS;
if (!token) throw new Error("BOT_TOKEN is required");
if (!supportGroupId) throw new Error("SUPPORT_GROUP_ID is required");
if (!adminKey) throw new Error("ADMIN_KEY is required to protect the support dashboard");

const bot = new Telegraf(token);
const storePath = process.env.SUPPORT_DB_PATH || path.join(__dirname, "data", "support.json");
const categories = ["Payments", "Campaigns", "Account", "Other"];
let store = { nextTicketId: 1024, tickets: [], messages: [] };
const groupMessageTickets = new Map();
const waitingCategory = new Set();

function loadStore() {
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  if (fs.existsSync(storePath)) {
    try { store = JSON.parse(fs.readFileSync(storePath, "utf8")); }
    catch (error) { throw new Error(`Could not read support database ${storePath}: ${error.message}`); }
  }
  store.nextTicketId ||= 1024;
  store.tickets ||= [];
  store.messages ||= [];
}
function saveStore() {
  const tempPath = `${storePath}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(store, null, 2));
  fs.renameSync(tempPath, storePath);
}
function now() { return new Date().toISOString(); }
function displayUser(user) { return [user.first_name, user.last_name].filter(Boolean).join(" ") || "Telegram user"; }
function findOpenTicket(userId) {
  return [...store.tickets].reverse().find((ticket) => ticket.userId === userId && ticket.status !== "Closed");
}
function ticketById(id) { return store.tickets.find((ticket) => ticket.id === Number(id)); }
function recordMessage(ticket, direction, user, message, extra = {}) {
  store.messages.push({ ticketId: ticket.id, direction, userId: user.id, username: user.username || null,
    name: displayUser(user), message, time: now(), ...extra });
  ticket.updatedAt = now();
  saveStore();
}
function ticketHeader(ticket, user) {
  return `🎫 Ticket #${ticket.id} · ${ticket.status}\n` +
    `👤 ${displayUser(user)}${user.username ? ` (@${user.username})` : ""}\n` +
    `🆔 ${user.id} · 🗂 ${ticket.category || "Uncategorized"}\n` +
    `Use Telegram Reply to answer this user.`;
}
function isGroup(ctx) { return ["group", "supergroup"].includes(ctx.chat.type); }
function isOutsideWorkingHours(date = new Date()) {
  const timezone = process.env.SUPPORT_TIMEZONE || "Africa/Lagos";
  const start = Number(process.env.SUPPORT_HOURS_START || 9);
  const end = Number(process.env.SUPPORT_HOURS_END || 17);
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: timezone, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  const hour = Number(values.hour);
  return values.weekday === "Sat" || values.weekday === "Sun" || hour < start || hour >= end;
}
function categoryKeyboard() {
  return Markup.inlineKeyboard([
    [Markup.button.callback("Payments", "category:Payments"), Markup.button.callback("Campaigns", "category:Campaigns")],
    [Markup.button.callback("Account", "category:Account"), Markup.button.callback("Other", "category:Other")],
  ]);
}
async function sendUserMessageToGroup(ctx, ticket, messageText) {
  const header = await ctx.telegram.sendMessage(supportGroupId, ticketHeader(ticket, ctx.from));
  groupMessageTickets.set(header.message_id, ticket.id);
  let forwarded;
  try {
    forwarded = await ctx.telegram.copyMessage(supportGroupId, ctx.chat.id, ctx.message.message_id);
    groupMessageTickets.set(forwarded.message_id, ticket.id);
  } catch (error) {
    forwarded = await ctx.telegram.sendMessage(supportGroupId, messageText || "(unsupported message)");
    groupMessageTickets.set(forwarded.message_id, ticket.id);
  }
  recordMessage(ticket, "user", ctx.from, messageText || `[${Object.keys(ctx.message).filter((key) => ["photo", "document", "voice", "video", "sticker", "audio"].includes(key)).join(", ") || "attachment"}]`,
    { telegramMessageId: ctx.message.message_id, supportMessageId: forwarded.message_id });
  return forwarded;
}

bot.start(async (ctx) => {
  if (isGroup(ctx)) return;
  waitingCategory.add(ctx.from.id);
  await ctx.reply(`Hello ${ctx.from.first_name || "there"}! Welcome to support. Choose a category to get started.`, categoryKeyboard());
});
bot.action(/^category:(.+)$/, async (ctx) => {
  const category = ctx.match[1];
  if (!categories.includes(category)) return ctx.answerCbQuery("Unknown category");
  await ctx.answerCbQuery();
  waitingCategory.delete(ctx.from.id);
  let ticket = findOpenTicket(ctx.from.id);
  if (!ticket) {
    ticket = { id: store.nextTicketId++, userId: ctx.from.id, username: ctx.from.username || null,
      name: displayUser(ctx.from), category, status: "Open", assignedTo: null,
      createdAt: now(), updatedAt: now(), firstReplyAt: null, closedAt: null };
    store.tickets.push(ticket);
    saveStore();
    await ctx.telegram.sendMessage(supportGroupId, `🆕 New support ticket #${ticket.id}\n${ticketHeader(ticket, ctx.from)}`);
  } else if (!ticket.category || ticket.category === "Uncategorized") {
    ticket.category = category;
    saveStore();
  }
  await ctx.reply(`Thanks. Your ${category} ticket is #${ticket.id}. Please describe your issue and our support team will reply as soon as they can.`);
});

bot.command("help", async (ctx) => {
  if (!isGroup(ctx)) return ctx.reply("Send me a message here and I’ll pass it to the support team.");
  await ctx.reply("Support: /close <ticket>, /assign <ticket> @username, /history @username\nGroup utilities: /price, /ca");
});
bot.command("close", async (ctx) => {
  if (!isGroup(ctx)) return;
  const ticket = ticketById((ctx.message.text.match(/\d+/) || [])[0]);
  if (!ticket) return ctx.reply("Ticket not found. Use /close <ticket number>.");
  ticket.status = "Closed"; ticket.closedAt = now(); saveStore();
  await ctx.telegram.sendMessage(ticket.userId, `Your support ticket #${ticket.id} has been closed. Send a new message if you still need help.`).catch(() => {});
  return ctx.reply(`Ticket #${ticket.id} closed.`);
});
bot.command("assign", async (ctx) => {
  if (!isGroup(ctx)) return;
  const match = ctx.message.text.match(/^\/assign(?:@\w+)?\s+(\d+)\s+@?(\w+)/i);
  const ticket = match && ticketById(match[1]);
  if (!ticket) return ctx.reply("Usage: /assign <ticket number> @username");
  ticket.assignedTo = match[2]; if (ticket.status === "Open") ticket.status = "In Progress"; saveStore();
  return ctx.reply(`Ticket #${ticket.id} assigned to @${ticket.assignedTo}.`);
});
bot.command("history", async (ctx) => {
  if (!isGroup(ctx)) return;
  const username = (ctx.message.text.match(/@([a-zA-Z0-9_]+)/) || [])[1];
  if (!username) return ctx.reply("Usage: /history @username");
  const tickets = store.tickets.filter((ticket) => ticket.username?.toLowerCase() === username.toLowerCase());
  if (!tickets.length) return ctx.reply(`No tickets found for @${username}.`);
  const summary = tickets.slice(-10).map((ticket) => `#${ticket.id} · ${ticket.status} · ${ticket.category || "Other"} · ${ticket.createdAt}`).join("\n");
  return ctx.reply(`Tickets for @${username}:\n${summary}`);
});
bot.command("price", async (ctx) => {
  if (!isGroup(ctx)) return;
  const username = ctx.from.username ? `@${ctx.from.username}` : ctx.from.first_name;
  if (process.env.PRICE_COMMAND_DISABLED !== "false") return ctx.reply(`${username}, price checks are currently deactivated for maintenance.`);
  try { return ctx.reply(`${username}, JBC is currently selling for ${await price()} per token.`); }
  catch (error) { console.error("Price lookup failed", error); return ctx.reply("Price lookup is unavailable right now."); }
});
bot.command("ca", async (ctx) => {
  if (!isGroup(ctx)) return;
  if (!contractAddress) return ctx.reply("The contract address is not configured.");
  const username = ctx.from.username ? `@${ctx.from.username}` : ctx.from.first_name;
  return ctx.reply(`${username}, the JBC contract address is: ${contractAddress}`);
});

bot.on("message", async (ctx) => {
  if (ctx.message.text?.startsWith("/")) return;
  if (isGroup(ctx)) {
    const replyTo = ctx.message.reply_to_message?.message_id;
    const ticketId = replyTo && groupMessageTickets.get(replyTo);
    if (ticketId) {
      const ticket = ticketById(ticketId);
      if (!ticket || ticket.status === "Closed") return ctx.reply("This ticket is closed. Reopen it in the dashboard before replying.");
      const messageText = extractMessageContent(ctx) || "(attachment)";
      try {
        await ctx.telegram.copyMessage(ticket.userId, ctx.chat.id, ctx.message.message_id);
        const sentAt = now();
        ticket.status = "In Progress";
        ticket.assignedTo ||= ctx.from.username || String(ctx.from.id);
        ticket.firstReplyAt ||= sentAt;
        recordMessage(ticket, "agent", ctx.from, messageText, { replyToSupportMessageId: replyTo });
        await ctx.reply(`↩️ Sent to ticket #${ticket.id}.`);
      } catch (error) {
        console.error("Could not deliver support reply", error);
        await ctx.reply("I could not deliver that reply to the user. They may have blocked the bot.");
      }
      return;
    }
    const message = extractMessageContent(ctx) || "";
    const admins = (process.env.GROUP_ADMIN_USERNAMES || "NgeneEl,NETKOY,STEFEN_THE2ND,Adelasola_David,narazee31,AleTheGreez,NicDic007,Jimmyboss47").split(",").map((item) => item.trim().toLowerCase());
    if (admins.includes((ctx.from.username || "").toLowerCase())) return;
    const detect = detectSpam(message, { userId: ctx.from.id, entities: ctx.message.entities || ctx.message.caption_entities });
    if (detect.isSpam) await ctx.telegram.deleteMessage(ctx.chat.id, ctx.message.message_id).catch(() => {});
    else if (detect.needsReview) console.log(`[spam-review] chat=${ctx.chat.id} user=${ctx.from.id} score=${detect.score}`);
    return;
  }
  let ticket = findOpenTicket(ctx.from.id);
  if (!ticket) {
    waitingCategory.add(ctx.from.id);
    return ctx.reply("Please choose a category for your support request first.", categoryKeyboard());
  }
  if (ticket.status === "Open" && ticket.category === "Uncategorized") ticket.category = "Other";
  const messageText = extractMessageContent(ctx) || "(attachment)";
  try {
    await sendUserMessageToGroup(ctx, ticket, messageText);
    if (ticket.status === "Closed") return;
    ticket.firstMessageAt ||= now();
    saveStore();
    if (!ticket.acknowledged) {
      ticket.acknowledged = true; saveStore();
      await ctx.reply(`Thanks for your message. Support will reply as soon as they can. Ticket #${ticket.id}.`);
      if (isOutsideWorkingHours()) await ctx.reply("Thanks for your message, our team will reply within 24 hours.");
    }
  } catch (error) {
    console.error("Could not forward support message", error);
    await ctx.reply("I couldn’t pass your message to support right now. Please try again shortly.");
  }
});

function authorized(req) {
  const authorization = req.get("authorization") || "";
  const supplied = authorization.startsWith("Bearer ") ? authorization.slice(7) : req.query.key || "";
  return supplied.length === adminKey.length && require("crypto").timingSafeEqual(Buffer.from(supplied), Buffer.from(adminKey));
}
const app = express();
app.use(express.json());
app.use("/api", broadcastRoute(bot));
app.get("/admin", (req, res) => {
  if (!authorized(req)) return res.status(401).send("Support dashboard requires ?key=ADMIN_KEY");
  res.sendFile(path.join(__dirname, "admin", "dashboard.html"));
});
app.post("/admin/api/tickets/:id", async (req, res) => {
  if (!authorized(req)) return res.sendStatus(401);
  const ticket = ticketById(req.params.id);
  if (!ticket) return res.sendStatus(404);
  const { status, assignedTo } = req.body || {};
  if (!["Open", "In Progress", "Closed"].includes(status)) return res.sendStatus(400);
  const justClosed = status === "Closed" && ticket.status !== "Closed";
  ticket.status = status;
  ticket.closedAt = status === "Closed" ? ticket.closedAt || now() : null;
  ticket.assignedTo = String(assignedTo || "").trim().replace(/^@/, "") || null;
  ticket.updatedAt = now();
  saveStore();
  if (justClosed) await bot.telegram.sendMessage(ticket.userId, `Your support ticket #${ticket.id} has been closed. Send a new message if you still need help.`).catch(() => {});
  res.json({ ticket });
});
app.get("/admin/api/tickets", (req, res) => {
  if (!authorized(req)) return res.sendStatus(401);
  const q = String(req.query.q || "").toLowerCase();
  const status = String(req.query.status || "");
  const tickets = store.tickets.filter((ticket) => (!status || ticket.status === status) && (!q || [ticket.id, ticket.userId, ticket.username, ticket.name].some((value) => String(value || "").toLowerCase().includes(q))));
  const replies = store.tickets.map((ticket) => ticket.firstReplyAt && (Date.parse(ticket.firstReplyAt) - Date.parse(ticket.firstMessageAt || ticket.createdAt)) / 60000).filter(Number.isFinite);
  const perAgent = {};
  for (const ticket of store.tickets) if (ticket.assignedTo) perAgent[ticket.assignedTo] = (perAgent[ticket.assignedTo] || 0) + 1;
  res.json({ tickets: tickets.map((ticket) => ({ ...ticket, messageCount: store.messages.filter((message) => message.ticketId === ticket.id).length })),
    stats: { total: store.tickets.length, averageReplyMinutes: replies.length ? Math.round(replies.reduce((sum, value) => sum + value, 0) / replies.length) : null, perAgent } });
});
app.get("/admin/api/tickets/:id", (req, res) => {
  if (!authorized(req)) return res.sendStatus(401);
  const ticket = ticketById(req.params.id);
  if (!ticket) return res.sendStatus(404);
  res.json({ ticket, messages: store.messages.filter((message) => message.ticketId === ticket.id) });
});

loadStore();
for (const message of store.messages) {
  if (message.supportMessageId) groupMessageTickets.set(message.supportMessageId, message.ticketId);
}
bot.launch().then(() => console.log("Bot started"));
const port = process.env.PORT || 3232;
const server = app.listen(port, () => console.log(`API and support dashboard listening on ${port}`));
function shutdown(signal) { bot.stop(signal); server.close(); }
process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
