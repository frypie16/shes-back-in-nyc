import type {
  AvailabilityBody,
  CreateTripBody,
  CreateTripResult,
  GuestPayload,
  HostPayload,
  IdentifyBody,
  IdentifyResult,
  TripSummary,
} from '../../shared/types';

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiFailure(0, "can't reach the server — check your connection");
  }

  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    // fall through to the status-based message below
  }

  if (!response.ok) {
    const message =
      parsed && typeof parsed === 'object' && 'error' in parsed
        ? String((parsed as { error: unknown }).error)
        : `something went wrong (${response.status})`;
    throw new ApiFailure(response.status, message);
  }
  return parsed as T;
}

export const api = {
  createTrip: (body: CreateTripBody) => call<CreateTripResult>('POST', '/api/trips', body),

  getInvite: (inviteToken: string) =>
    call<{ trip: TripSummary }>('GET', `/api/invite/${inviteToken}`),

  identify: (inviteToken: string, body: IdentifyBody) =>
    call<IdentifyResult>('POST', `/api/invite/${inviteToken}/identify`, body),

  getGuest: (guestToken: string) => call<GuestPayload>('GET', `/api/guest/${guestToken}`),

  saveAvailability: (guestToken: string, body: AvailabilityBody) =>
    call<GuestPayload>('PUT', `/api/guest/${guestToken}/availability`, body),

  confirm: (guestToken: string) =>
    call<GuestPayload>('POST', `/api/guest/${guestToken}/confirm`, {}),

  release: (guestToken: string) =>
    call<GuestPayload>('POST', `/api/guest/${guestToken}/release`, {}),

  bid: (guestToken: string, text: string) =>
    call<GuestPayload>('POST', `/api/guest/${guestToken}/bid`, { text }),

  getHost: (hostToken: string) => call<HostPayload>('GET', `/api/host/${hostToken}`),

  hostLock: (hostToken: string, threadId: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/lock`, { threadId }),

  award: (hostToken: string, slotKey: string, guestId: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/award`, { slotKey, guestId }),

  merge: (hostToken: string, threadIds: string[]) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/merge`, { threadIds }),

  unmerge: (hostToken: string, threadId: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/unmerge`, { threadId }),
};
