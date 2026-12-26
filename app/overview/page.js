import { db } from "../../lib/db";
import { requireAdmin } from "../../lib/session";
import Shell from "../shell";

function Table({ head, rows }) {
  return (
    <table>
      <thead><tr><th>{head}</th><th>Tickets</th></tr></thead>
      <tbody>{rows.map(([name, n]) => <tr key={name}><td>{name}</td><td>{n}</td></tr>)}</tbody>
    </table>
  );
}

export default async function Overview() {
  await requireAdmin();
  const count = (by) => db.ticket.groupBy({ by: [by], _count: true });
  const [statuses, categories, team, replied] = await Promise.all([
    count("status"), count("category"), count("assignedTo"),
    db.ticket.findMany({ where: { firstReplyAt: { not: null } }, select: { createdAt: true, firstMessageAt: true, firstReplyAt: true } }),
  ]);
  const minutes = replied.length ? Math.round(replied.reduce((s, t) => s + (t.firstReplyAt - (t.firstMessageAt || t.createdAt)), 0) / replied.length / 60000) : null;
  const total = statuses.reduce((s, r) => s + r._count, 0);

  return (
    <Shell current="/overview" title="Overview">
      <p className="summary">{total} tickets in total. Average first reply: {minutes === null ? "no replies yet" : `${minutes} minutes`}.</p>
      <Table head="Status" rows={statuses.map((r) => [r.status, r._count])} />
      <Table head="Category" rows={categories.map((r) => [r.category, r._count])} />
      <Table head="Team member" rows={team.map((r) => [r.assignedTo ? `@${r.assignedTo}` : "Unassigned", r._count])} />
    </Shell>
  );
}
