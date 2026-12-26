import Link from "next/link";
import { logout } from "./actions";
import AutoRefresh from "./refresh";

export const when = (d) => d.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: process.env.SUPPORT_TIMEZONE || "Africa/Lagos" });

const links = [["/", "Tickets"], ["/overview", "Overview"], ["/settings", "Settings"]];

export default function Shell({ current, title, children }) {
  return (
    <div className="shell">
      <nav aria-label="Main">
        <strong>LaunchGate Support</strong>
        {links.map(([href, label]) => <Link key={href} href={href} aria-current={current === href ? "page" : undefined}>{label}</Link>)}
        <form action={logout}><button>Sign out</button></form>
      </nav>
      <main><h1>{title}</h1>{children}</main>
      <AutoRefresh />
    </div>
  );
}
