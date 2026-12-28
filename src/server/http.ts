import { normalizeIndianPhone, parseIstDateKey } from "@/domain";
import { StoreError } from "./store/errors";

/** Run a store call and turn the result or a StoreError into a JSON response. */
export async function handle(fn: () => unknown): Promise<Response> {
  try {
    return Response.json(await fn(), { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    if (err instanceof StoreError || err instanceof BadRequest) {
      return Response.json({ error: err.message }, { status: err.status });
    }
    console.error(err);
    return Response.json({ error: "Something went wrong" }, { status: 500 });
  }
}

export class BadRequest extends Error {
  readonly status = 400;
}

const MAX_BODY_BYTES = 16_000;

export async function readBody(request: Request, maxBytes = MAX_BODY_BYTES): Promise<Record<string, unknown>> {
  const text = await request.text();
  if (text.length > maxBytes) throw new BadRequest("Request too large");
  let value: unknown;
  try {
    value = text ? JSON.parse(text) : {};
  } catch {
    throw new BadRequest("Body must be JSON");
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new BadRequest("Body must be a JSON object");
  return value as Record<string, unknown>;
}

export function str(body: Record<string, unknown>, key: string, max = 200): string {
  const v = body[key];
  if (typeof v !== "string" || v.length === 0 || v.length > max) throw new BadRequest(`${key} is required`);
  return v;
}

export function optStr(body: Record<string, unknown>, key: string, max = 500): string | undefined {
  const v = body[key];
  if (v === undefined || v === null || v === "") return undefined;
  if (typeof v !== "string" || v.length > max) throw new BadRequest(`${key} must be text up to ${max} characters`);
  return v;
}

export function num(body: Record<string, unknown>, key: string): number {
  const v = body[key];
  if (typeof v !== "number" || !Number.isFinite(v)) throw new BadRequest(`${key} must be a number`);
  return v;
}

export function oneOf<T extends string>(body: Record<string, unknown>, key: string, allowed: readonly T[]): T {
  const v = body[key];
  if (typeof v !== "string" || !allowed.includes(v as T)) throw new BadRequest(`${key} must be one of ${allowed.join(", ")}`);
  return v as T;
}

export function bool(body: Record<string, unknown>, key: string): boolean {
  const v = body[key];
  if (v === undefined) return false;
  if (typeof v !== "boolean") throw new BadRequest(`${key} must be true or false`);
  return v;
}

export function int(body: Record<string, unknown>, key: string, min: number, max: number): number {
  const v = body[key];
  if (typeof v !== "number" || !Number.isInteger(v) || v < min || v > max) throw new BadRequest(`${key} must be a whole number from ${min} to ${max}`);
  return v;
}

/** A calendar day sent as YYYY-MM-DD, as IST midnight. */
export function optDay(body: Record<string, unknown>, key: string): number | undefined {
  const v = optStr(body, key, 10);
  if (v === undefined) return undefined;
  const day = parseIstDateKey(v);
  if (day === null) throw new BadRequest(`${key} must be a date like 2027-01-05`);
  return day;
}

/** The reason staff write for a correction. Every correction needs one. */
export function reason(body: Record<string, unknown>): string {
  const v = optStr(body, "reason", 200)?.trim();
  if (!v) throw new BadRequest("Write a reason");
  return v;
}

export function phone(body: Record<string, unknown>, key = "phone"): string {
  const raw = str(body, key, 20);
  const p = normalizeIndianPhone(raw);
  if (!p) throw new BadRequest("Enter a valid 10-digit Indian mobile number");
  return p;
}

/** Trim and collapse whitespace in a person's name; 2-60 characters. */
export function personName(body: Record<string, unknown>, key = "name"): string {
  const v = str(body, key, 80).trim().replace(/\s+/g, " ");
  if (v.length < 2 || v.length > 60) throw new BadRequest("Enter your name (2-60 characters)");
  return v;
}

/** Reject cross-site form posts to cookie-authenticated endpoints (belt and braces with SameSite=Lax). */
export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    if (new URL(origin).host !== host) throw new BadRequest("Cross-site request blocked");
  } catch (e) {
    if (e instanceof BadRequest) throw e;
    throw new BadRequest("Bad origin");
  }
}
