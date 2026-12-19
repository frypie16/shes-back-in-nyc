/**
 * Local memory of which links belong to this browser. This is what makes the
 * returning-guest screen possible without asking anyone for a password.
 *
 * Every access is wrapped: localStorage throws in private windows and with
 * site data blocked, and the app has to work anyway.
 */

const GUEST_KEY = 'sbnyc.guestTokens';
const HOST_KEY = 'sbnyc.hostTokens';

function read(key: string): Record<string, string> {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    return parsed as Record<string, string>;
  } catch {
    return {};
  }
}

function write(key: string, value: Record<string, string>): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Nothing to do — the app degrades to asking who you are each visit.
  }
}

/** Remember the guest token issued for an invite link. */
export function rememberGuest(inviteToken: string, guestToken: string): void {
  write(GUEST_KEY, { ...read(GUEST_KEY), [inviteToken]: guestToken });
}

export function recallGuest(inviteToken: string): string | null {
  return read(GUEST_KEY)[inviteToken] ?? null;
}

export function forgetGuest(inviteToken: string): void {
  const all = read(GUEST_KEY);
  delete all[inviteToken];
  write(GUEST_KEY, all);
}

/** Every guest token this browser holds, for the screen index's links. */
export function recallGuestTokens(): string[] {
  return Object.values(read(GUEST_KEY));
}

/** Remember a trip this browser hosts, so the home screen can link back to it. */
export function rememberHostTrip(hostToken: string, title: string): void {
  write(HOST_KEY, { ...read(HOST_KEY), [hostToken]: title });
}

export function forgetHostTrip(hostToken: string): void {
  const all = read(HOST_KEY);
  delete all[hostToken];
  write(HOST_KEY, all);
}

export function recallHostTrips(): { hostToken: string; title: string }[] {
  return Object.entries(read(HOST_KEY)).map(([hostToken, title]) => ({ hostToken, title }));
}

const PASSCODE_KEY = 'sbnyc.hostPasscode';

/** the host passcode, kept so this device stays signed in. */
export function recallPasscode(): string | null {
  try {
    return localStorage.getItem(PASSCODE_KEY);
  } catch {
    return null;
  }
}

export function rememberPasscode(passcode: string): void {
  try {
    localStorage.setItem(PASSCODE_KEY, passcode);
  } catch {
    // Private window: the passcode is asked for again next visit.
  }
}

export function forgetPasscode(): void {
  try {
    localStorage.removeItem(PASSCODE_KEY);
  } catch {
    // nothing to forget
  }
}
