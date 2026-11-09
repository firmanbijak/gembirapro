import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// OWASP scrypt fallback: N=2^17, r=8, p=1 (~128 MiB). Bound work on the 2 GB VPS.
let working = false;
const waiters: (() => void)[] = [];
export class PasswordCapacityError extends Error {}
async function derive(password: string, salt: Buffer): Promise<Buffer> {
  if (working) {
    if (waiters.length >= 4) throw new PasswordCapacityError("Authentication busy");
    await new Promise<void>((resolve) => waiters.push(resolve));
  } else working = true;
  try {
    return await new Promise<Buffer>((resolve, reject) => scrypt(password, salt, 64,
      { N: 131072, r: 8, p: 1, maxmem: 160 * 1024 * 1024 }, (error, result) => error ? reject(error) : resolve(result)));
  } finally { const next = waiters.shift(); if (next) next(); else working = false; }
}
export function validPasswordInput(password: unknown): password is string {
  return typeof password === "string" && Buffer.byteLength(password) >= 1 && Buffer.byteLength(password) <= 1024;
}
export async function hashPassword(password: string): Promise<string> {
  if (!validPasswordInput(password)) throw new Error("Invalid password input");
  const salt = randomBytes(16); const result = await derive(password, salt);
  return `scrypt$131072$8$1$${salt.toString("hex")}$${result.toString("hex")}`;
}
// A fixed valid dummy verifier ensures unknown/disabled accounts still perform the KDF.
const dummy = `scrypt$131072$8$1$${"00".repeat(16)}$${"00".repeat(64)}`;
export async function verifyPassword(password: string, encoded: string | null): Promise<boolean> {
  if (!validPasswordInput(password)) return false;
  const valid = encoded !== null && /^scrypt\$131072\$8\$1\$[0-9a-f]{32}\$[0-9a-f]{128}$/.test(encoded);
  const parts = (valid ? encoded : dummy)!.split("$");
  const result = await derive(password, Buffer.from(parts[4], "hex"));
  return timingSafeEqual(result, Buffer.from(parts[5], "hex")) && valid;
}
