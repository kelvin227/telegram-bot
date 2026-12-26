import { requireAdmin } from "../../lib/session";
import { changePassword } from "../actions";
import Shell from "../shell";

export default async function Settings({ searchParams }) {
  await requireAdmin();
  const { pw } = await searchParams;
  return (
    <Shell current="/settings" title="Settings">
      <form action={changePassword} className="form">
        <h2>Change password</h2>
        <label>Current password<input type="password" name="current" required /></label>
        <label>New password, at least 10 characters<input type="password" name="next" minLength={10} required /></label>
        <button className="primary">Change password</button>
        {pw && <p role="status">{pw === "changed" ? "Password changed." : "Password not changed. Check your current password."}</p>}
      </form>
    </Shell>
  );
}
