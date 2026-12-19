import type { Relationship } from '../shared/types';
import { isDate } from '../shared/dates';

export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  /**
   * Email. Set one of these and emails start going out; set neither and the
   * app works exactly as before, logging what it would have sent.
   *   RESEND_API_KEY — a secret from resend.com (free: 100 emails a day)
   *   EMAIL          — a Cloudflare Email Service send_email binding
   */
  RESEND_API_KEY?: string;
  EMAIL?: { send(message: Record<string, unknown>): Promise<unknown> };
  /** The sender, e.g. "She's Back in NYC <hello@yourdomain.com>". */
  MAIL_FROM?: string;
  /** The app's public address, for links in emails sent by the hourly job. */
  APP_URL?: string;
  /**
   * Optional secret, set in the Cloudflare dashboard. With it set, the home
   * page can list every trip in the database for whoever knows it.
   */
  HOST_PASSCODE?: string;
}

// Date helpers and the trip timing rules live in shared/ so the frontend uses
// the same implementation; re-exported here so worker code has one import.
export {
  BID_WINDOW_HOURS,
  EXPIRY_HOURS_BEFORE_SLOT,
  PLAN_HOURS,
  SOFT_HOLD_NUDGE_HOURS,
  TRIP_TZ,
  addDays,
  busyLevelFor,
  dayOfMonth,
  eachDate,
  hoursBetween,
  isDate,
  isKnownTimeZone,
  isTime,
  mergeSpans,
  slotInstant,
  slotKeyOf,
  slotLabel,
  socialDayCoverage,
  spansOverlap,
  toMinutes,
  toTime,
  tripWallClock,
  weekdayIndex,
  weekdayName,
  zonedInstant,
} from '../shared/dates';
export type { Span } from '../shared/dates';

export function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      // Capability URLs must never be cached by a shared cache.
      'cache-control': 'no-store',
    },
  });
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export const badRequest = (m: string) => new HttpError(400, m);
export const notFound = (m = 'not found') => new HttpError(404, m);

export function newId(prefix: string): string {
  return `${prefix}_${crypto.randomUUID().replace(/-/g, '').slice(0, 20)}`;
}

/**
 * 128 bits of randomness in a URL-safe, unambiguous alphabet (no 0/O/1/l).
 * These tokens are the only thing protecting a trip, so they are generated
 * with the CSPRNG and never derived from user input.
 */
export function newToken(): string {
  const alphabet = '23456789abcdefghijkmnpqrstuvwxyz';
  const bytes = crypto.getRandomValues(new Uint8Array(26));
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export function nowIso(): string {
  return new Date().toISOString();
}

// ---------------------------------------------------------------------------
// Input validation. Everything that reaches the database passes through here.
// ---------------------------------------------------------------------------

export const RELATIONSHIPS: Relationship[] = ['family', 'friend', 'work'];

export function str(value: unknown, field: string, max: number, required = true): string {
  if (value == null || value === '') {
    if (required) throw badRequest(`${field} is required`);
    return '';
  }
  if (typeof value !== 'string') throw badRequest(`${field} must be text`);
  const trimmed = value.trim();
  if (required && !trimmed) throw badRequest(`${field} is required`);
  if (trimmed.length > max) throw badRequest(`${field} must be ${max} characters or fewer`);
  return trimmed;
}

export function optStr(value: unknown, field: string, max: number): string | null {
  const s = str(value, field, max, false);
  return s === '' ? null : s;
}

export function dateField(value: unknown, field: string): string {
  if (!isDate(value)) throw badRequest(`${field} must be a yyyy-mm-dd date`);
  return value;
}

export function relationshipField(value: unknown): Relationship {
  if (typeof value !== 'string' || !RELATIONSHIPS.includes(value as Relationship)) {
    throw badRequest('relationship must be family, friend, or work');
  }
  return value as Relationship;
}

export function fidelityField(value: unknown): 0 | 1 | 2 {
  if (value !== 0 && value !== 1 && value !== 2) throw badRequest('fidelity must be 0, 1, or 2');
  return value;
}

export function normalizeEmail(value: unknown): string {
  const email = str(value, 'email', 200).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('that email looks off');
  return email;
}

/** An email that may be left blank; blank comes back as null. */
export function optEmail(value: unknown): string | null {
  if (value == null || (typeof value === 'string' && value.trim() === '')) return null;
  return normalizeEmail(value);
}

/** Bodies are tiny; refuse anything that isn't, before parsing it. */
export async function readJson(
  request: Request,
  maxBytes = 8_192,
): Promise<Record<string, unknown>> {
  const length = Number(request.headers.get('content-length') ?? '0');
  if (length > maxBytes) throw badRequest('body too large');
  let parsed: unknown;
  try {
    parsed = await request.json();
  } catch {
    throw badRequest('expected JSON');
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw badRequest('expected a JSON object');
  }
  return parsed as Record<string, unknown>;
}

/** First path segments the app already uses, so a trip can never take them. */
export const RESERVED_SLUGS = new Set(['api', 'i', 'g', 't', 'screens', 'assets', 'admin', 'login']);

/** "NYC — Climate Week hackathon" → "nyc-climate-week-hackathon". */
export function slugify(title: string): string {
  const base = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
    .replace(/-+$/, '');
  return base.length >= 2 ? base : 'trip';
}
