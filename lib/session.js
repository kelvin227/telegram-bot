import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { getPasswordHash } from "./db";

// Signing includes the password hash, so changing the password logs everyone out.
function sign(expires, hash) {
  if (!process.env.ADMIN_KEY) throw new Error("ADMIN_KEY is required");
  return createHmac("sha256", process.env.ADMIN_KEY).update(`${expires}:${hash}`).digest("hex");
}

export async function createSession() {
  const expires = Date.now() + 12 * 60 * 60 * 1000;
  (await cookies()).set("session", `${expires}.${sign(expires, await getPasswordHash())}`, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", expires: new Date(expires),
  });
}

export async function requireAdmin() {
  const [expires, signature = ""] = ((await cookies()).get("session")?.value || "").split(".");
  const hash = await getPasswordHash();
  if (hash && Number(expires) > Date.now()) {
    const expected = sign(expires, hash);
    if (signature.length === expected.length && timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return;
  }
  redirect("/login");
}
