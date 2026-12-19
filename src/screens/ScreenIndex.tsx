import { recallGuestTokens, recallHostTrips } from '../lib/memory';
import { linkProps } from '../lib/router';

/**
 * An index of every screen, grouped the way the design groups them: the guest
 * flow is numbered 1–3, its two conditional screens are dashed branches, and
 * the host screens are badged rather than numbered.
 *
 * This is a way in during development, not one of the eleven screens.
 */

type Kind = { num: number } | { badge: 'host' } | { branch: string } | { aux: string };

interface Entry {
  name: string;
  kind: Kind;
  route: string;
  note: string;
  path: (token: string) => string;
  needs: 'guest' | 'host' | 'none';
}

const GUEST: Entry[] = [
  {
    name: 'Guest landing',
    kind: { num: 1 },
    route: '/i/<invite token>',
    note: 'the link you share. hero, then who are you.',
    path: (t) => `/i/${t}`,
    needs: 'none',
  },
  {
    name: 'Welcome back',
    kind: { aux: 'returning guest' },
    route: '/i/<invite token>',
    note: 'same link, opened again on a device that remembers you.',
    path: (t) => `/i/${t}`,
    needs: 'none',
  },
  {
    name: 'Availability',
    kind: { num: 2 },
    route: '/g/<guest token>/availability',
    note: 'vibe, a day or two, or an exact time.',
    path: (t) => `/g/${t}/availability`,
    needs: 'guest',
  },
  {
    name: 'Your plan',
    kind: { num: 3 },
    route: '/g/<guest token>',
    note: 'the status timeline, confirm or change, and how packed the trip is.',
    path: (t) => `/g/${t}`,
    needs: 'guest',
  },
  {
    name: 'Contested slot',
    kind: { branch: 'bidding war' },
    route: '/g/<guest token>/contested',
    note: 'only when two guests call the same exact slot.',
    path: (t) => `/g/${t}/contested`,
    needs: 'guest',
  },
  {
    name: 'Check-in',
    kind: { aux: '72h nudge' },
    route: '/g/<guest token>/checkin',
    note: 'only when a soft-hold has gone quiet for 72h.',
    path: (t) => `/g/${t}/checkin`,
    needs: 'guest',
  },
  {
    name: 'Tag along',
    kind: { branch: 'host calendar' },
    route: '/g/<guest token>/plans',
    note: "the host's own plans, from their calendar. join one instead of picking a slot.",
    path: (t) => `/g/${t}/plans`,
    needs: 'guest',
  },
];

const HOST: Entry[] = [
  {
    name: 'Trip creation',
    kind: { badge: 'host' },
    route: '/',
    note: 'name it, set the dates, get the link.',
    path: () => '/',
    needs: 'none',
  },
  {
    name: 'Host dashboard',
    kind: { badge: 'host' },
    route: '/t/<host token>',
    note: 'calendar, then everything wanting a decision.',
    path: (t) => `/t/${t}`,
    needs: 'host',
  },
  {
    name: 'Award slot',
    kind: { badge: 'host' },
    route: '/t/<host token>/award/<date>/<time>',
    note: 'ends a bidding war. reached from a contested slat.',
    path: (t) => `/t/${t}`,
    needs: 'host',
  },
  {
    name: 'Confirmed & held',
    kind: { badge: 'host' },
    route: '/t/<host token>/calendar',
    note: 'confirmed vs tentative, with an .ics export.',
    path: (t) => `/t/${t}/calendar`,
    needs: 'host',
  },
  {
    name: 'Party merge',
    kind: { badge: 'host' },
    route: '/t/<host token>/merge',
    note: 'two guests who could be one plan.',
    path: (t) => `/t/${t}/merge`,
    needs: 'host',
  },
  {
    name: 'Your calendar',
    kind: { badge: 'host' },
    route: '/t/<host token>/events',
    note: 'connect your iCal, then choose what guests see: show, busy only, or hide.',
    path: (t) => `/t/${t}/events`,
    needs: 'host',
  },
];

export function ScreenIndex() {
  const hostToken = recallHostTrips()[0]?.hostToken ?? null;
  const guestToken = recallGuestTokens()[0] ?? null;

  const rotations = [-0.6, 0.3, -0.4, 0.5, -0.7, -0.3, 0.7, 0.4, 0.6, -0.4, -0.5];

  const card = (entry: Entry, index: number) => {
    const token = entry.needs === 'host' ? hostToken : entry.needs === 'guest' ? guestToken : null;
    const href = entry.needs === 'none' ? entry.path('') : token ? entry.path(token) : null;
    return (
      <div
        className="card"
        key={entry.name}
        style={{ ['--rot' as string]: `${rotations[index % rotations.length]}deg` }}
      >
        <div className="phone">
          <div className="scr-label">
            {'num' in entry.kind ? <div className="scr-num">{entry.kind.num}</div> : null}
            {'badge' in entry.kind ? <span className="badge-host">host</span> : null}
            {'branch' in entry.kind ? (
              <span className="badge-branch">{entry.kind.branch}</span>
            ) : null}
            {'aux' in entry.kind ? <span className="badge-aux">{entry.kind.aux}</span> : null}
            <div className="scr-name">{entry.name}</div>
          </div>
          <p className="sub" style={{ marginBottom: 12 }}>
            {entry.note}
          </p>
          <code
            style={{
              display: 'block',
              font: '600 11px/1.4 ui-monospace, Menlo, monospace',
              color: 'var(--ink-ghost)',
              marginBottom: 12,
              wordBreak: 'break-all',
            }}
          >
            {entry.route}
          </code>
          {href ? (
            <a className="btn" style={{ display: 'block', textDecoration: 'none' }} {...linkProps(href)}>
              open →
            </a>
          ) : (
            <div className="empty" style={{ marginBottom: 0 }}>
              needs {entry.needs === 'host' ? 'a trip you host' : 'an invite you have opened'}
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="wrap">
      <div className="masthead">
        <div className="roundel">S</div>
        <h1 className="title">
          she's back <span>in NYC</span> — screens
        </h1>
      </div>
      <p className="subhead">
        Paper-slider art direction · MTA-inspired line colors as status signal · guest flow
        numbered, host flow badged
      </p>
      <p className="gallery-note">
        Every screen is a real route backed by the database. Create a trip from{' '}
        <a {...linkProps('/')}>the host screen</a> to fill in the host links, then open your own
        invite link to fill in the guest links.
      </p>

      <div className="grid">
        <div className="flow-title">guest flow</div>
        {GUEST.map(card)}
        <div className="flow-title">host flow</div>
        {HOST.map((entry, i) => card(entry, i + GUEST.length))}
      </div>
    </div>
  );
}
