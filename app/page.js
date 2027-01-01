import Link from "next/link";
import { db } from "../lib/db";
import { requireAdmin } from "../lib/session";
import { updateTicket, sendReply } from "./actions";
import Shell, { when } from "./shell";

const statuses = ["Open", "In Progress", "Closed"];
const categories = ["Payments", "Campaigns", "Account", "Other"];
const SIZE = 25;
const Tag = ({ status }) => <span className={`tag ${status.replace(" ", "")}`}>{status}</span>;

export default async function Tickets({ searchParams }) {
  await requireAdmin();
  const { q = "", status = "", category = "", owner = "", page = "1", ticket, failed } = await searchParams;
  const current = Math.max(1, Number(page) || 1);
  const number = /^#?\d{1,9}$/.test(q) ? Number(q.replace("#", "")) : null;
  const text = { contains: q.replace(/^@/, ""), mode: "insensitive" };
  const where = {
    ...(status && { status }), ...(category && { category }), ...(owner === "none" && { assignedTo: null }),
    ...(q && { OR: [{ username: text }, { name: text }, { userId: q }, ...(number ? [{ id: number }] : [])] }),
  };
  const tickets = await db.ticket.findMany({ where, orderBy: { updatedAt: "desc" }, skip: (current - 1) * SIZE, take: SIZE });
  const found = await db.ticket.count({ where });
  const open = ticket ? await db.ticket.findUnique({ where: { id: Number(ticket) || 0 }, include: { messages: { orderBy: { time: "asc" } } } }) : null;
  const filters = { q, status, category, owner, page: String(current) };
  const to = (change) => ({ pathname: "/", query: { ...filters, ...change } });

  return (
    <Shell current="/" title="Tickets">
      <div className="tabs">
        {["", ...statuses].map((s, idx) => <Link key={s ? s : `all-${idx}`} href={to({ status: s, page: "1" })} aria-current={status === s ? "true" : undefined}>{s || "All"}</Link>)}
      </div>
      <form className="bar">
        <input type="hidden" name="status" value={status} />
        <input key={q} name="q" defaultValue={q} placeholder="Ticket number, name or user ID" aria-label="Search" />
        <select key={category} name="category" defaultValue={category} aria-label="Category">
          <option key="all-categories" value="">All categories</option>{categories.map((c, idx) => <option key={c || `cat-${idx}`} value={c}>{c}</option>)}
        </select>
        <select key={owner} name="owner" defaultValue={owner} aria-label="Assignment">
          <option key="anyone" value="">Anyone</option><option key="unassigned" value="none">Unassigned</option>
        </select>
        <button>Apply filters</button>
        <Link href="/">Clear</Link>
      </form>
      <div className="inbox">
        <section>
          {tickets.map((t) => (
            <Link key={t.id} className="row" href={to({ ticket: String(t.id) })} aria-current={open?.id === t.id ? "true" : undefined}>
              <span><b>{t.name}</b><Tag status={t.status} /></span>
              <small>#{t.id}, {t.category}, {when(t.updatedAt)}</small>
            </Link>
          ))}
          {!tickets.length && <p className="empty">No tickets match these filters.</p>}
          <div className="pager">
            {current > 1 && <Link href={to({ page: String(current - 1) })}>Previous</Link>}
            <small>{found} tickets, page {current} of {Math.max(1, Math.ceil(found / SIZE))}</small>
            {current * SIZE < found && <Link href={to({ page: String(current + 1) })}>Next</Link>}
          </div>
        </section>
        <section>
          {!open ? <p className="empty">Select a ticket to read and reply.</p> : (
            <div key={open.id}>
              <header>
                <h2>#{open.id} {open.name}</h2>
                <small>{open.username ? `@${open.username}, ` : ""}user ID {open.userId}</small>
              </header>
              <form key={`${open.status}${open.category}${open.assignedTo}`} action={updateTicket} className="bar">
                <input type="hidden" name="id" value={open.id} />
                <select name="status" defaultValue={open.status} aria-label="Status">{statuses.map((s, idx) => <option key={s || `status-${idx}`} value={s}>{s}</option>)}</select>
                <select name="category" defaultValue={open.category} aria-label="Category">{categories.map((c, idx) => <option key={c || `cat-${idx}`} value={c}>{c}</option>)}</select>
                <input name="assignedTo" defaultValue={open.assignedTo || ""} placeholder="Assign to username" aria-label="Assigned to" />
                <button>Save changes</button>
              </form>
              <div className="thread">
                {open.messages.map((m) => (
                  <div key={m.id} className={`msg ${m.direction}`}>{m.message}<small>{m.username ? `@${m.username}` : m.name}, {when(m.time)}</small></div>
                ))}
              </div>
              {failed && <p className="empty" role="alert">The reply wasn’t delivered. The user may have blocked the bot.</p>}
              {open.status === "Closed" ? <p className="empty">Reopen this ticket to reply.</p> : (
                <form key={open.messages.length} action={sendReply} className="bar">
                  <input type="hidden" name="id" value={open.id} />
                  <textarea name="message" rows={3} maxLength={4000} placeholder="Write a reply to the user" aria-label="Reply" required />
                  <button className="primary">Send reply</button>
                </form>
              )}
            </div>
          )}
        </section>
      </div>
    </Shell>
  );
}
