/**
 * Email: who hears about what, and the one function that actually sends.
 *
 * Every message is a short note with one button that opens the right screen,
 * written in the same voice as the app. Nobody is emailed about something they
 * just did themselves: the host's actions email the guest, a guest's actions
 * email the host (and, in a bidding war, the other guests on that slot).
 *
 * Sending never blocks or breaks a request. Messages go out through
 * waitUntil after the response is sent, and a failed send is logged and
 * dropped — the app is still the source of truth, email is a nudge.
 */
import type { GuestRow, ThreadRow, TripRow } from './views';
import { type Env, slotLabel } from './util';

// ---------------------------------------------------------------------------
// Sending
// ---------------------------------------------------------------------------

export interface Mail {
  to: string;
  subject: string;
  heading: string;
  lines: string[];
  cta?: { label: string; url: string };
  /** Guests get a one-click way out; the host turns email off in settings. */
  unsubscribeUrl?: string;
}

const DEFAULT_FROM = "She's Back in NYC <onboarding@resend.dev>";

export const mailConfigured = (env: Env): boolean => !!(env.EMAIL || env.RESEND_API_KEY);

export async function sendMail(env: Env, mail: Mail): Promise<void> {
  const from = env.MAIL_FROM || DEFAULT_FROM;
  const html = renderHtml(mail);
  const text = renderText(mail);
  try {
    if (env.EMAIL) {
      await env.EMAIL.send({ to: mail.to, from, subject: mail.subject, html, text });
      return;
    }
    if (env.RESEND_API_KEY) {
      const headers: Record<string, string> = {};
      if (mail.unsubscribeUrl) {
        headers['List-Unsubscribe'] = `<${mail.unsubscribeUrl}>`;
        headers['List-Unsubscribe-Post'] = 'List-Unsubscribe=One-Click';
      }
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${env.RESEND_API_KEY}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ from, to: [mail.to], subject: mail.subject, html, text, headers }),
      });
      if (!response.ok) {
        console.error(`mail: resend ${response.status}`, await response.text());
      }
      return;
    }
    console.log(`mail (not configured, not sent): to=${mail.to} subject="${mail.subject}"`);
  } catch (err) {
    console.error('mail: send failed', err);
  }
}

const escape = (s: string) =>
  s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function renderHtml(mail: Mail): string {
  const paragraphs = mail.lines
    .map((l) => `<p style="margin:0 0 12px;font-size:16px;line-height:1.5">${escape(l)}</p>`)
    .join('');
  const button = mail.cta
    ? `<p style="margin:20px 0"><a href="${escape(mail.cta.url)}" style="display:inline-block;background:#1a1a1a;color:#fff7e8;text-decoration:none;padding:12px 20px;border-radius:999px;font-weight:600">${escape(mail.cta.label)}</a></p>`
    : '';
  const footer = mail.unsubscribeUrl
    ? `<p style="margin:24px 0 0;font-size:12px;color:#8a7f70">you're getting this because you put your email into a trip link. <a href="${escape(mail.unsubscribeUrl)}" style="color:#8a7f70">stop these emails</a></p>`
    : `<p style="margin:24px 0 0;font-size:12px;color:#8a7f70">to stop these, clear your email in trip settings.</p>`;
  return `<!doctype html><html><body style="margin:0;background:#fff7e8;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;color:#1a1a1a">
<div style="max-width:480px;margin:0 auto;padding:28px 20px">
<div style="font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#d9531e;margin-bottom:8px">she's back in nyc</div>
<h1 style="font-size:24px;line-height:1.2;margin:0 0 16px">${escape(mail.heading)}</h1>
${paragraphs}${button}${footer}
</div></body></html>`;
}

function renderText(mail: Mail): string {
  return [
    mail.heading,
    '',
    ...mail.lines,
    ...(mail.cta ? ['', `${mail.cta.label}: ${mail.cta.url}`] : []),
    ...(mail.unsubscribeUrl ? ['', `stop these emails: ${mail.unsubscribeUrl}`] : []),
  ].join('\n');
}

// ---------------------------------------------------------------------------
// Who hears about what
// ---------------------------------------------------------------------------

const slotOf = (t: Pick<ThreadRow, 'slot_date' | 'slot_time'>) =>
  t.slot_date ? slotLabel(t.slot_date, t.slot_time) : 'that slot';

/**
 * One per request (or per cron run). Collects sends and hands them to
 * waitUntil so the response is not held up by the email provider.
 */
export class Notifier {
  constructor(
    private readonly env: Env,
    private readonly origin: string,
    private readonly defer: (p: Promise<unknown>) => void,
  ) {}

  private send(mail: Mail | null) {
    // With no address to link to, an email would only carry broken buttons.
    if (mail && this.origin) this.defer(sendMail(this.env, mail));
  }

  private toHost(trip: TripRow, mail: Omit<Mail, 'to'>) {
    if (trip.host_email) this.send({ ...mail, to: trip.host_email });
  }

  private toGuest(guest: GuestRow, mail: Omit<Mail, 'to' | 'unsubscribeUrl'>) {
    if (guest.email_opt_out) return;
    this.send({
      ...mail,
      to: guest.email,
      unsubscribeUrl: `${this.origin}/api/guest/${guest.token}/unsubscribe`,
    });
  }

  private hostLink = (trip: TripRow, path = '') => `${this.origin}/t/${trip.host_token}${path}`;
  private guestLink = (guest: GuestRow, path = '') => `${this.origin}/g/${guest.token}${path}`;

  // --- guest did something → host hears ------------------------------------

  guestJoined(trip: TripRow, guest: GuestRow) {
    this.toGuest(guest, {
      subject: `your link for ${trip.title}`,
      heading: `hi ${guest.name}, you're on the list`,
      lines: [
        `this is your own link for ${trip.title}. keep it — it's how you get back to your plan, and where you'll see when ${trip.host_name} locks something in.`,
      ],
      cta: { label: 'open my plan', url: this.guestLink(guest) },
    });
    this.toHost(trip, {
      subject: `${guest.name} opened your link`,
      heading: `${guest.name} is in`,
      lines: [`they haven't put in any times yet — you'll hear when they do.`],
      cta: { label: 'open the dashboard', url: this.hostLink(trip) },
    });
  }

  availabilityIn(trip: TripRow, guest: GuestRow, thread: ThreadRow, rivals: GuestRow[]) {
    const planUrl = this.hostLink(trip, `/plan/${thread.id}`);
    const note = thread.plan_note ? [`their note: "${thread.plan_note}"`] : [];

    if (rivals.length > 0 && thread.slot_date && thread.slot_time) {
      const slot = slotOf(thread);
      const hhmm = thread.slot_time.replace(':', '');
      this.toHost(trip, {
        subject: `bidding war: ${slot}`,
        heading: `${guest.name} wants ${slot} too`,
        lines: [
          `${[guest.name, ...rivals.map((r) => r.name)].join(' and ')} are after the same slot. let the counter-offers roll in, then pick a winner.`,
          ...note,
        ],
        cta: {
          label: 'see the offers',
          url: this.hostLink(trip, `/award/${thread.slot_date}/${hhmm}`),
        },
      });
      for (const rival of rivals) {
        this.toGuest(rival, {
          subject: `someone else wants ${slot}`,
          heading: `${slot} is contested`,
          lines: [
            `another friend of ${trip.host_name} just asked for the same slot as you. it's a counter-offer situation now — the more absurd, the better. ${trip.host_name} makes the final call.`,
          ],
          cta: { label: 'make a counter-offer', url: this.guestLink(rival, '/contested') },
        });
      }
      return;
    }

    if (thread.state === 'soft_held') {
      this.toHost(trip, {
        subject: `${guest.name} grabbed ${slotOf(thread)} — lock it in?`,
        heading: `${guest.name} is holding ${slotOf(thread)}`,
        lines: [
          `it's soft-held for now. lock it in on your side when you're sure — it auto-releases 24 hours before if nobody does.`,
          ...note,
        ],
        cta: { label: 'review and lock in', url: planUrl },
      });
      return;
    }

    if (thread.fidelity === 1) {
      const days = thread.candidate_dates.split(',').filter(Boolean);
      this.toHost(trip, {
        subject: `${guest.name} can do ${days.length} ${days.length === 1 ? 'day' : 'days'} — pick one`,
        heading: `${guest.name} put in some days`,
        lines: [
          `${days.map((d) => slotLabel(d, null)).join(', ')}. pick the day that works and they'll add a time.`,
          ...note,
        ],
        cta: { label: 'pick a day', url: planUrl },
      });
      return;
    }

    this.toHost(trip, {
      subject: `${guest.name} is around sometime`,
      heading: `${guest.name} is in for something`,
      lines: [`no day yet, just a "sometime that week". nothing to do until they narrow it down.`, ...note],
      cta: { label: 'open the dashboard', url: this.hostLink(trip) },
    });
  }

  guestLockedIn(trip: TripRow, guest: GuestRow, thread: ThreadRow, nowConfirmed: boolean) {
    const slot = slotOf(thread);
    if (nowConfirmed) {
      this.itsOn(trip, guest, thread, 'guest');
      return;
    }
    this.toHost(trip, {
      subject: `${guest.name} locked in ${slot} — your turn`,
      heading: `${guest.name} is sure about ${slot}`,
      lines: [`they've locked it in on their side. lock it in on yours and it's confirmed.`],
      cta: { label: 'lock it in', url: this.hostLink(trip, `/plan/${thread.id}`) },
    });
  }

  guestLetGo(trip: TripRow, guest: GuestRow, before: ThreadRow) {
    if (before.state === 'floated' && !before.slot_date) return;
    this.toHost(trip, {
      subject: `${guest.name} let ${slotOf(before)} go`,
      heading: `${slotOf(before)} is free again`,
      lines: [`${guest.name} released it. their plan is back to "sometime" so they can pick again.`],
      cta: { label: 'open the dashboard', url: this.hostLink(trip) },
    });
  }

  newBid(trip: TripRow, bidder: GuestRow, thread: ThreadRow, others: GuestRow[], text: string) {
    const slot = slotOf(thread);
    for (const other of others) {
      this.toGuest(other, {
        subject: `new counter-offer for ${slot}`,
        heading: `${bidder.name} raised the stakes`,
        lines: [`"${text}"`, `your move — ${trip.host_name} is watching.`],
        cta: { label: 'counter it', url: this.guestLink(other, '/contested') },
      });
    }
  }

  // --- host did something → guest hears ------------------------------------

  hostLockedIn(trip: TripRow, guest: GuestRow, thread: ThreadRow, nowConfirmed: boolean) {
    if (nowConfirmed) {
      this.itsOn(trip, guest, thread, 'host');
      return;
    }
    const slot = slotOf(thread);
    this.toGuest(guest, {
      subject: `${trip.host_name} is holding ${slot} for you`,
      heading: `${slot} is yours if you want it`,
      lines: [
        `${trip.host_name} locked it in on their side. lock it in on yours and it's confirmed — otherwise it lets go 24 hours before.`,
      ],
      cta: { label: 'lock it in', url: this.guestLink(guest) },
    });
  }

  hostPickedDay(trip: TripRow, guest: GuestRow, date: string) {
    const day = slotLabel(date, null);
    this.toGuest(guest, {
      subject: `${trip.host_name} picked ${day} — what time?`,
      heading: `${day} it is`,
      lines: [`${trip.host_name} picked ${day} from the days you offered. add a time and you're nearly there.`],
      cta: { label: 'add a time', url: this.guestLink(guest, '/availability') },
    });
  }

  hostLetGo(trip: TripRow, guest: GuestRow, before: ThreadRow) {
    if (before.state === 'floated' && !before.slot_date) return;
    this.toGuest(guest, {
      subject: `${slotOf(before)} didn't work out`,
      heading: `let's find another time`,
      lines: [
        `${trip.host_name} couldn't make ${slotOf(before)} work. your plan is open again — pick something else and it goes straight back on the list.`,
      ],
      cta: { label: 'pick another time', url: this.guestLink(guest, '/availability') },
    });
  }

  slotAwarded(trip: TripRow, winner: GuestRow, losers: GuestRow[], slotKey: string) {
    const [date, time] = slotKey.split('|');
    const slot = slotLabel(date, time || null);
    this.toGuest(winner, {
      subject: `you won ${slot}`,
      heading: `the counter-offer worked`,
      lines: [`${trip.host_name} gave you ${slot}. lock it in to make it official.`],
      cta: { label: 'lock it in', url: this.guestLink(winner) },
    });
    for (const loser of losers) {
      this.toGuest(loser, {
        subject: `outbid for ${slot}`,
        heading: `${slot} went to someone else`,
        lines: [`a valiant effort. pick another time — ${trip.host_name} still wants to see you.`],
        cta: { label: 'pick another time', url: this.guestLink(loser, '/availability') },
      });
    }
  }

  merged(trip: TripRow, members: GuestRow[], newcomerIds: Set<string>) {
    for (const g of members.filter((m) => newcomerIds.has(m.id))) {
      const others = members.filter((m) => m.id !== g.id).map((m) => m.name);
      this.toGuest(g, {
        subject: `you're in a group plan`,
        heading: `seeing ${trip.host_name} together`,
        lines: [`${trip.host_name} put you in one plan with ${others.join(', ')}.`],
        cta: { label: 'open my plan', url: this.guestLink(g) },
      });
    }
  }

  /** Both sides locked in. Tell both, whoever went second. */
  private itsOn(trip: TripRow, guest: GuestRow, thread: ThreadRow, lastBy: 'host' | 'guest') {
    const slot = slotOf(thread);
    const plan = thread.plan_note ? [`the plan: ${thread.plan_note}`] : [];
    this.toGuest(guest, {
      subject: `it's on: ${slot} with ${trip.host_name}`,
      heading: `it's on`,
      lines: [
        lastBy === 'host'
          ? `${trip.host_name} locked in ${slot}. you're confirmed.`
          : `${slot} is confirmed.`,
        ...plan,
      ],
      cta: { label: 'see the plan', url: this.guestLink(guest) },
    });
    this.toHost(trip, {
      subject: `it's on: ${guest.name}, ${slot}`,
      heading: `${guest.name} is confirmed`,
      lines: [`${slot}. both of you locked it in.`, ...plan],
      cta: { label: 'open the dashboard', url: this.hostLink(trip) },
    });
  }

  // --- the hourly job --------------------------------------------------------

  /** 72h check-in on a soft hold: whoever has not locked in yet hears. */
  holdCheckIn(trip: TripRow, guest: GuestRow, thread: ThreadRow) {
    const slot = slotOf(thread);
    if (!thread.guest_locked_at) {
      this.toGuest(guest, {
        subject: `still on for ${slot}?`,
        heading: `quick check-in`,
        lines: [
          `${slot} is still held for you, but nobody's locked it in. lock it in if you're sure, or let it go so ${trip.host_name} can offer it to someone else.`,
        ],
        cta: { label: 'lock it in or let it go', url: this.guestLink(guest, '/checkin') },
      });
    }
    if (!thread.host_locked_at) {
      this.toHost(trip, {
        subject: `still holding ${slot} for ${guest.name}`,
        heading: `${guest.name}'s hold needs a decision`,
        lines: [`it auto-releases 24 hours before the slot if you don't lock it in.`],
        cta: { label: 'review the plan', url: this.hostLink(trip, `/plan/${thread.id}`) },
      });
    }
  }

  /** The host picked a day a while ago and the guest never added a time. */
  needsTimeReminder(trip: TripRow, guest: GuestRow, thread: ThreadRow) {
    const day = slotOf(thread);
    this.toGuest(guest, {
      subject: `what time on ${day}?`,
      heading: `${day} still needs a time`,
      lines: [`${trip.host_name} is waiting on you — add a time and it can be locked in.`],
      cta: { label: 'add a time', url: this.guestLink(guest, '/availability') },
    });
  }

  holdExpired(trip: TripRow, guest: GuestRow, thread: ThreadRow) {
    const slot = slotOf(thread);
    this.toGuest(guest, {
      subject: `${slot} was released`,
      heading: `the hold on ${slot} lapsed`,
      lines: [
        `nobody locked it in before the 24-hour cutoff, so it was released. if you still want to meet, pick another time.`,
      ],
      cta: { label: 'pick another time', url: this.guestLink(guest, '/availability') },
    });
    this.toHost(trip, {
      subject: `${guest.name}'s hold on ${slot} lapsed`,
      heading: `${slot} is free again`,
      lines: [`it was never locked in on both sides, so it was released automatically.`],
      cta: { label: 'open the dashboard', url: this.hostLink(trip) },
    });
  }

  /** Morning summary of everything waiting on the host. Skipped when empty. */
  hostDigest(trip: TripRow, todo: string[]) {
    if (todo.length === 0) return;
    this.toHost(trip, {
      subject: `${todo.length} ${todo.length === 1 ? 'thing needs' : 'things need'} you — ${trip.title}`,
      heading: `this morning's to-dos`,
      lines: todo,
      cta: { label: 'open the dashboard', url: this.hostLink(trip) },
    });
  }
}
