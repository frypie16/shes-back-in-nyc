import type { ReactElement } from 'react';
import { usePath } from './lib/router';
import { Dead } from './components/Screen';
import { GuestEntry } from './screens/GuestEntry';
import { Availability } from './screens/Availability';
import { YourPlan } from './screens/YourPlan';
import { Contested } from './screens/Contested';
import { CheckIn } from './screens/CheckIn';
import { TripCreation } from './screens/TripCreation';
import { HostDashboard } from './screens/HostDashboard';
import { AwardSlot } from './screens/AwardSlot';
import { CalendarSync } from './screens/CalendarSync';
import { PartyMerge } from './screens/PartyMerge';
import { HostPlanDetail } from './screens/HostPlanDetail';
import { TripSettings } from './screens/TripSettings';
import { ScreenIndex } from './screens/ScreenIndex';
import { HostPlans } from './screens/HostPlans';
import { HostEvents } from './screens/HostEvents';

const TOKEN = '([a-z0-9]{8,48})';
/** A readable invite slug ("nyc-climate-week") or an older random invite token. */
const INVITE = '([a-z0-9][a-z0-9-]{1,58})';

/**
 * The route table. Guest links are /i/… before they identify and /g/… after;
 * host links are /t/…. Each token is the only credential involved, which is
 * why they are long and random.
 */
const ROUTES: { pattern: RegExp; render: (params: string[]) => ReactElement }[] = [
  { pattern: /^\/$/, render: () => <TripCreation /> },
  { pattern: /^\/screens\/?$/, render: () => <ScreenIndex /> },

  { pattern: new RegExp(`^/i/${INVITE}/?$`), render: ([t]) => <GuestEntry inviteToken={t} /> },

  {
    pattern: new RegExp(`^/g/${TOKEN}/availability/?$`),
    render: ([t]) => <Availability guestToken={t} />,
  },
  {
    pattern: new RegExp(`^/g/${TOKEN}/contested/?$`),
    render: ([t]) => <Contested guestToken={t} />,
  },
  { pattern: new RegExp(`^/g/${TOKEN}/checkin/?$`), render: ([t]) => <CheckIn guestToken={t} /> },
  { pattern: new RegExp(`^/g/${TOKEN}/plans/?$`), render: ([t]) => <HostPlans guestToken={t} /> },
  { pattern: new RegExp(`^/g/${TOKEN}/?$`), render: ([t]) => <YourPlan guestToken={t} /> },

  {
    pattern: new RegExp(`^/t/${TOKEN}/award/(\\d{4}-\\d{2}-\\d{2})/(\\d{4})/?$`),
    render: ([t, date, hhmm]) => <AwardSlot hostToken={t} date={date} hhmm={hhmm} />,
  },
  {
    pattern: new RegExp(`^/t/${TOKEN}/calendar/?$`),
    render: ([t]) => <CalendarSync hostToken={t} />,
  },
  { pattern: new RegExp(`^/t/${TOKEN}/merge/?$`), render: ([t]) => <PartyMerge hostToken={t} /> },
  { pattern: new RegExp(`^/t/${TOKEN}/events/?$`), render: ([t]) => <HostEvents hostToken={t} /> },
  {
    pattern: new RegExp(`^/t/${TOKEN}/settings/?$`),
    render: ([t]) => <TripSettings hostToken={t} />,
  },
  {
    pattern: new RegExp(`^/t/${TOKEN}/plan/([a-z0-9_]{4,40})/?$`),
    render: ([t, threadId]) => <HostPlanDetail hostToken={t} threadId={threadId} />,
  },
  { pattern: new RegExp(`^/t/${TOKEN}/?$`), render: ([t]) => <HostDashboard hostToken={t} /> },

  // The shared invite link is just the trip's name: /nyc-climate-week. This
  // goes last, and skips the first segments the app already uses.
  {
    pattern: new RegExp(
      `^/(?!(?:api|i|g|t|screens|assets|admin|login)(?:/|$))${INVITE}/?$`,
    ),
    render: ([t]) => <GuestEntry inviteToken={t} />,
  },
];

export function App() {
  const path = usePath();

  for (const route of ROUTES) {
    const match = route.pattern.exec(path);
    if (match) return route.render(match.slice(1));
  }

  return (
    <Dead
      title="nothing here"
      body="check the link you were sent, or start a trip from the home screen."
    />
  );
}
