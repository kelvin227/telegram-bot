require("dotenv").config();
const express = require("express");
const { Telegraf, Markup } = require("telegraf");
const { db } = require("./lib/db");
const detectSpam = require("./moderation/spamDetector.js");
const price = require("./routes/calls.js");
const extractMessageContent = require("./routes/extract.js");
const broadcastRoute = require("./routes/function.js");

const { BOT_TOKEN: token, SUPPORT_GROUP_ID: supportGroupId, JBC_CONTRACT_ADDRESS: contractAddress } = process.env;
if (!token) throw new Error("BOT_TOKEN is required");
if (!supportGroupId) throw new Error("SUPPORT_GROUP_ID is required");

const bot = new Telegraf(token);
const categories = ["Payments", "Campaigns", "Account", "Other"];
const pending = new Map(); // userId -> messages sent before a category was chosen

const isGroup = (ctx) => ["group", "supergroup"].includes(ctx.chat?.type);
const isSupportGroup = (ctx) => String(ctx.chat?.id) === String(supportGroupId);
const fullName = (u) => [u.first_name, u.last_name].filter(Boolean).join(" ") || "Telegram user";
const openTicket = (userId) => db.ticket.findFirst({ where: { userId: String(userId), status: { not: "Closed" } }, orderBy: { id: "desc" } });
const formatTicketId = (id) => String(id).padStart(10, "0");
const who = (u) => ({ userId: String(u.id), username: u.username || null, name: fullName(u) });
const categoryKeyboard = () => Markup.inlineKeyboard(categories.map((c) => Markup.button.callback(c, `category:${c}`)), { columns: 2 });

function outsideHours() {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: process.env.SUPPORT_TIMEZONE || "Africa/Lagos", weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date());
  const v = Object.fromEntries(parts.map((p) => [p.type, p.value]));
  return ["Sat", "Sun"].includes(v.weekday) || +v.hour < +(process.env.SUPPORT_HOURS_START || 9) || +v.hour >= +(process.env.SUPPORT_HOURS_END || 17);
}

async function forward(ctx, ticket, { messageId, text }) {
  const header = await ctx.telegram.sendMessage(supportGroupId,
    `🎫 Ticket #${ticket.id} · ${ticket.status}\n👤 ${ticket.name}${ticket.username ? ` (@${ticket.username})` : ""}\n🆔 ${ticket.userId} · 🗂 ${ticket.category}\nUse Telegram Reply to answer this user.`);
  const copy = await ctx.telegram.copyMessage(supportGroupId, ctx.chat.id, messageId)
    .catch(() => ctx.telegram.sendMessage(supportGroupId, text));
  await db.message.create({ data: { ticketId: ticket.id, direction: "user", ...who(ctx.from), message: text, supportMessageId: copy.message_id, headerMessageId: header.message_id } });
  if (!ticket.firstMessageAt) {
    await db.ticket.update({ where: { id: ticket.id }, data: { firstMessageAt: new Date() } });
    await ctx.reply(`Thanks for your message. Support will reply as soon as they can. Ticket #${ticket.id}.`);
    if (outsideHours()) await ctx.reply("Thanks for your message, our team will reply within 24 hours.");
  }
}

bot.start(async (ctx) => {
  if (isGroup(ctx)) return;
  await ctx.reply(`Hello ${ctx.from.first_name || "there"}! Welcome to support. Choose a category to get started.`, categoryKeyboard());
});

bot.action(/^category:(.+)$/, async (ctx) => {
  await ctx.answerCbQuery().catch(() => {}); // old button taps expire
  const category = ctx.match[1];
  if (!categories.includes(category)) return;
  let ticket = await openTicket(ctx.from.id);
  if (!ticket) {
    ticket = await db.ticket.create({ data: { ...who(ctx.from), category } });
    await ctx.reply(`Thanks. Your ${category} ticket is #${ticket.id}.`);
  }
  const waiting = pending.get(ctx.from.id) || [];
  pending.delete(ctx.from.id);
  if (!waiting.length) return ctx.reply("Please describe your issue.");
  for (const item of waiting) {
    await forward(ctx, ticket, item);
    ticket.firstMessageAt ||= new Date();
  }
});

bot.command("help", (ctx) => ctx.reply(isSupportGroup(ctx)
  ? "Support: /close <ticket>, /assign <ticket> @username, /history @username\nGroup utilities: /price, /ca"
  : "Send me a message here and I’ll pass it to the support team."));

bot.command("close", async (ctx) => {
  if (!isSupportGroup(ctx)) return;
  const id = Number(ctx.message.text.match(/\s(\d{1,9})/)?.[1] || 0);
  const ticket = await db.ticket.findUnique({ where: { id } });
  if (!ticket) return ctx.reply("Ticket not found. Use /close <ticket number>.");
  await db.ticket.update({ where: { id }, data: { status: "Closed", closedAt: new Date() } });
  await ctx.telegram.sendMessage(ticket.userId, `Your support ticket #${id} has been closed. Send a new message if you still need help.`).catch(() => {});
  return ctx.reply(`Ticket #${id} closed.`);
});

bot.command("assign", async (ctx) => {
  if (!isSupportGroup(ctx)) return;
  const [, id, name] = ctx.message.text.match(/^\/assign(?:@\w+)?\s+(\d{1,9})\s+@?(\w+)/i) || [];
  const ticket = id && await db.ticket.findUnique({ where: { id: Number(id) } });
  if (!ticket) return ctx.reply("Usage: /assign <ticket number> @username");
  await db.ticket.update({ where: { id: ticket.id }, data: { assignedTo: name, status: ticket.status === "Open" ? "In Progress" : ticket.status } });
  return ctx.reply(`Ticket #${ticket.id} assigned to @${name}.`);
});

bot.command("history", async (ctx) => {
  if (!isSupportGroup(ctx)) return;
  const username = ctx.message.text.match(/@(\w+)\s*$/)?.[1];
  if (!username) return ctx.reply("Usage: /history @username");
  const tickets = await db.ticket.findMany({ where: { username: { equals: username, mode: "insensitive" } }, orderBy: { id: "desc" }, take: 10 });
  return ctx.reply(tickets.map((t) => `#${t.id} · ${t.status} · ${t.category} · ${t.createdAt.toISOString().slice(0, 10)}`).join("\n") || `No tickets found for @${username}.`);
});

const mention = (ctx) => ctx.from.username ? `@${ctx.from.username}` : ctx.from.first_name;
bot.command("price", async (ctx) => {
  if (!isGroup(ctx)) return;
  if (process.env.PRICE_COMMAND_DISABLED !== "false") return ctx.reply(`${mention(ctx)}, price checks are currently deactivated for maintenance.`);
  try { return await ctx.reply(`${mention(ctx)}, JBC is currently selling for ${await price()} per token.`); }
  catch (error) { console.error("Price lookup failed", error); return ctx.reply("Price lookup is unavailable right now."); }
});
bot.command("ca", (ctx) => {
  if (!isGroup(ctx)) return;
  return ctx.reply(contractAddress ? `${mention(ctx)}, the JBC contract address is: ${contractAddress}` : "The contract address is not configured.");
});

bot.on("message", async (ctx) => {
  if (ctx.message.text?.startsWith("/")) return;
  const text = extractMessageContent(ctx) || "(attachment)";

  if (isGroup(ctx)) {
    const replyTo = ctx.message.reply_to_message?.message_id;
    const original = replyTo && isSupportGroup(ctx) && await db.message.findFirst({
      where: { OR: [{ supportMessageId: replyTo }, { headerMessageId: replyTo }] }, include: { ticket: true },
    });
    if (original) {
      const { ticket } = original;
      if (ticket.status === "Closed") return ctx.reply("This ticket is closed. Reopen it in the dashboard before replying.");
      try { await ctx.telegram.copyMessage(ticket.userId, ctx.chat.id, ctx.message.message_id); }
      catch (error) { console.error("Reply failed", error); return ctx.reply("I could not deliver that reply. The user may have blocked the bot."); }
      await db.message.create({ data: { ticketId: ticket.id, direction: "agent", ...who(ctx.from), message: text } });
      await db.ticket.update({ where: { id: ticket.id }, data: { status: "In Progress", assignedTo: ticket.assignedTo || ctx.from.username || String(ctx.from.id), firstReplyAt: ticket.firstReplyAt || new Date() } });
      return ctx.reply(`↩️ Sent to ticket #${ticket.id}.`);
    }
    const admins = (process.env.GROUP_ADMIN_USERNAMES || "NgeneEl,NETKOY,STEFEN_THE2ND,Adelasola_David,narazee31,AleTheGreez,NicDic007,Jimmyboss47").toLowerCase().split(",").map((a) => a.trim());
    if (admins.includes((ctx.from.username || "").toLowerCase())) return;
    const result = detectSpam(extractMessageContent(ctx) || "", { userId: ctx.from.id, entities: ctx.message.entities || ctx.message.caption_entities });
    if (result.isSpam) await ctx.deleteMessage().catch(() => {});
    else if (result.needsReview) console.log(`[spam-review] chat=${ctx.chat.id} user=${ctx.from.id} score=${result.score}`);
    return;
  }

  const item = { messageId: ctx.message.message_id, text };
  const ticket = await openTicket(ctx.from.id);
  if (!ticket) {
    pending.set(ctx.from.id, [...(pending.get(ctx.from.id) || []), item].slice(-10));
    return ctx.reply("Choose a category and I’ll send your message to support.", categoryKeyboard());
  }
  try { await forward(ctx, ticket, item); }
  catch (error) { console.error("Could not forward support message", error); await ctx.reply("I couldn’t pass your message to support. Please try again shortly."); }
});

bot.catch((error, ctx) => console.error(`Update ${ctx.update.update_id} failed`, error));

const app = express();
app.use(express.json());
app.use("/api", broadcastRoute(bot));
const port = process.env.PORT || 3232;
const server = app.listen(port, () => console.log(`Bot API listening on ${port}`));
bot.launch(() => console.log("Bot started"));
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => { bot.stop(signal); server.close(); });
