import type { ReactNode } from 'react';
import type { TripSummary } from '../../shared/types';
import { rangeLabel } from '../../shared/dates';

/**
 * The paper card every screen lives in: full height on a phone, a rotated-free
 * cutout on the kraft background on anything wider.
 */
export function Screen({ trip, children }: { trip?: TripSummary | null; children: ReactNode }) {
  return (
    <div className="app">
      <div className="frame">
        <div className="phone">
          {trip ? (
            <div className="brandbar">
              <div className="roundel" aria-hidden="true">
                {trip.hostName.trim().charAt(0).toUpperCase() || 'S'}
              </div>
              <div className="trip">
                {trip.title} · {rangeLabel(trip.startDate, trip.endDate)}
              </div>
            </div>
          ) : null}
          {children}
        </div>
      </div>
    </div>
  );
}

export function Loading({ what = 'loading' }: { what?: string }) {
  return (
    <div className="app">
      <div className="frame">
        <div className="loading">{what}…</div>
      </div>
    </div>
  );
}

export function Alert({ children }: { children: ReactNode }) {
  return (
    <div className="alert" role="alert">
      {children}
    </div>
  );
}

export function Notice({ children }: { children: ReactNode }) {
  return <div className="notice">{children}</div>;
}

/** A dead end that still tells you what happened and what to do next. */
export function Dead({ title, body }: { title: string; body: string }) {
  return (
    <Screen>
      <div className="h1">{title}</div>
      <div className="sub">{body}</div>
    </Screen>
  );
}
