import { login } from "../actions";

export default async function Login({ searchParams }) {
  const { error } = await searchParams;
  return (
    <form action={login} className="panel box">
      <h1>LaunchGate support desk</h1>
      {error && <p role="alert">That password is wrong. Try again.</p>}
      <input type="password" name="password" placeholder="Admin password" aria-label="Admin password" required />
      <button>Sign in</button>
    </form>
  );
}
