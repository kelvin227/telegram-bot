"use server";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { revalidatePath } from "next/cache";
import { db, setPassword, getPasswordHash, matches } from "../lib/db";
import { createSession, requireAdmin } from "../lib/session";

export async function login(form) {
  if (!matches(String(form.get("password")), await getPasswordHash())) {
    await new Promise((r) => setTimeout(r, 1500));
    redirect("/login?error=1");
  }
  await createSession();
  redirect("/");
}

export async function logout() {
  (await cookies()).delete("session");
  redirect("/login");
}

export async function changePassword(form) {
  await requireAdmin();
  const next = String(form.get("next"));
  if (!matches(String(form.get("current")), await getPasswordHash()) || next.length < 10) redirect("/settings?pw=failed");
  await setPassword(next);
  await createSession();
  redirect("/settings?pw=changed");
}

export async function sendReply(form) {
  await requireAdmin();
  const id = Number(form.get("id"));
  const message = String(form.get("message") || "").trim().slice(0, 4000);
  const ticket = await db.ticket.findUniqueOrThrow({ where: { id } });
  if (!message || ticket.status === "Closed") return;
  const res = await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/sendMessage`, {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: ticket.userId, text: message }),
  });
  if (!res.ok) redirect(`/?ticket=${id}&failed=1`);
  await db.message.create({ data: { ticketId: id, direction: "agent", userId: "dashboard", name: "Dashboard admin", message } });
  await db.ticket.update({ where: { id }, data: { status: "In Progress", firstReplyAt: ticket.firstReplyAt || new Date() } });
  redirect(`/?ticket=${id}`);
}

export async function updateTicket(form) {
  await requireAdmin();
  const id = Number(form.get("id"));
  const status = String(form.get("status"));
  if (!["Open", "In Progress", "Closed"].includes(status)) return;
  const before = await db.ticket.findUniqueOrThrow({ where: { id } });
  await db.ticket.update({ where: { id }, data: {
    status,
    category: ["Payments", "Campaigns", "Account", "Other"].includes(form.get("category")) ? form.get("category") : before.category,
    closedAt: status === "Closed" ? before.closedAt || new Date() : null,
    assignedTo: String(form.get("assignedTo") || "").trim().replace(/^@/, "") || null,
  } });
  if (status === "Closed" && before.status !== "Closed") {
    await fetch(`https://api.telegram.org/bot${process.env.BOT_TOKEN}/sendMessage`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: before.userId, text: `Your support ticket #${id} has been closed. Send a new message if you still need help.` }),
    }).catch(() => {});
  }
  revalidatePath("/");
}
