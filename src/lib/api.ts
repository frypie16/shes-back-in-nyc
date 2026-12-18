import type {
  AvailabilityBody,
  BusyBlock,
  EventVisibility,
  CreateTripBody,
  CreateTripResult,
  GuestPayload,
  HostPayload,
  IdentifyBody,
  IdentifyResult,
  TripSummary,
  UpdateTripBody,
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

  /** Tag along to one of the host's own events. */
  joinEvent: (guestToken: string, eventId: string) =>
    call<GuestPayload>('POST', `/api/guest/${guestToken}/join`, { eventId }),

  getHost: (hostToken: string) => call<HostPayload>('GET', `/api/host/${hostToken}`),

  updateTrip: (hostToken: string, body: UpdateTripBody) =>
    call<HostPayload>('PUT', `/api/host/${hostToken}/trip`, body),

  hostLock: (hostToken: string, threadId: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/lock`, { threadId }),

  /** Settle which day a vague plan lands on, then ask the guest for a time. */
  pickDay: (hostToken: string, threadId: string, date: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/pick-day`, { threadId, date }),

  hostReleasePlan: (hostToken: string, threadId: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/release`, { threadId }),

  addBusyBlock: (hostToken: string, block: BusyBlock) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/busy-blocks`, block),

  deleteBusyBlock: (hostToken: string, blockId: string) =>
    call<HostPayload>('DELETE', `/api/host/${hostToken}/busy-blocks/${blockId}`),

  deleteGuest: (hostToken: string, guestId: string) =>
    call<HostPayload>('DELETE', `/api/host/${hostToken}/guests/${guestId}`),

  resetGuests: (hostToken: string, confirm: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/reset-guests`, { confirm }),

  award: (hostToken: string, slotKey: string, guestId: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/award`, { slotKey, guestId }),

  /** Connect a published calendar link; an empty url disconnects. */
  setCalendarLink: (hostToken: string, url: string, defaultVisibility?: EventVisibility) =>
    call<HostPayload>('PUT', `/api/host/${hostToken}/calendar`, { url, defaultVisibility }),

  syncCalendar: (hostToken: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/calendar/sync`, {}),

  importCalendarFile: (hostToken: string, ics: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/calendar/file`, { ics }),

  setEventVisibility: (hostToken: string, uid: string, visibility: EventVisibility) =>
    call<HostPayload>('PUT', `/api/host/${hostToken}/calendar/visibility`, { uid, visibility }),

  setDefaultVisibility: (
    hostToken: string,
    defaultVisibility: EventVisibility,
    resetChoices = false,
  ) =>
    call<HostPayload>('PUT', `/api/host/${hostToken}/calendar/default`, {
      defaultVisibility,
      resetChoices,
    }),

  merge: (hostToken: string, threadIds: string[]) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/merge`, { threadIds }),

  unmerge: (hostToken: string, threadId: string) =>
    call<HostPayload>('POST', `/api/host/${hostToken}/unmerge`, { threadId }),
};
