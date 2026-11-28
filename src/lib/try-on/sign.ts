import { createHmac, timingSafeEqual } from "crypto";

export function tryOnSecret() {
  return process.env.AUTH_SECRET || "";
}

export function signTryOn(id: string, exp: number, secret: string) {
  const payload = `${id}.${exp}`;
  const sig = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function readTryOnToken(token: string, secret: string, nowMs: number) {
  const parts = token.split(".");
  if (parts.length !== 3 || !secret) return null;
  const [id, expRaw, sig] = parts;
  const exp = Number(expRaw);
  if (!id || !Number.isFinite(exp) || exp * 1000 < nowMs) return null;
  const expected = createHmac("sha256", secret).update(`${id}.${expRaw}`).digest("base64url");
  const actual = Buffer.from(sig);
  const wanted = Buffer.from(expected);
  if (actual.length !== wanted.length || !timingSafeEqual(actual, wanted)) return null;
  return { id, exp };
}
