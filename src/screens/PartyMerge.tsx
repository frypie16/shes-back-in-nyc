import { useState } from 'react';
import { api } from '../lib/api';
import { STATE_COLOR, STATE_LABEL } from '../lib/lines';
import { linkProps, navigate } from '../lib/router';
import { useResource } from '../lib/useResource';
import { Alert, Dead, Loading, Screen } from '../components/Screen';

/**
 * Two or more guests who could be one plan. This is a different problem from a
 * contested slot: nobody is fighting, they just both want to see the host and
 * would be happy together.
 */
export function PartyMerge({ hostToken }: { hostToken: string }) {
  const host = useResource(() => api.getHost(hostToken), `host:${hostToken}`);
  const [selected, setSelected] = useState<Set<string> | null>(null);

  if (host.loading) return <Loading what="loading the threads" />;
  if (!host.data) {
    return <Dead title="this host link doesn't work" body={host.error ?? 'check the link.'} />;
  }

  const { threads, mergeRequests } = host.data;
  const request = mergeRequests[0] ?? null;

  // Default selection is whatever the pending merge request asks for.
  const picked = selected ?? new Set(request ? request.threadIds : []);
  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  const parties = new Map<string, string[]>();
  for (const row of threads) {
    if (!row.partyId) continue;
    parties.set(row.partyId, [...(parties.get(row.partyId) ?? []), row.guestName]);
  }

  return (
    <Screen>
      <div className="scr-label">
        <span className="badge-host">host</span>
        <div className="scr-name">Party merge</div>
      </div>

      <a className="link-note" {...linkProps(`/t/${hostToken}`)}>
        ↩ opened from Host dashboard
        {request ? ` · ${request.fromGuestName} + ${request.toGuestName}` : ''}
      </a>

      <h1 className="h1">all threads</h1>

      {host.error ? <Alert>{host.error}</Alert> : null}

      {threads.length === 0 ? (
        <div className="empty">no threads yet — share the invite link first.</div>
      ) : null}

      {threads.map((row) => {
        const on = picked.has(row.threadId);
        return (
          <button
            type="button"
            key={row.threadId}
            className="slat tappable"
            style={{
              borderColor: on ? 'var(--ink)' : STATE_COLOR[row.state],
              background: on ? 'var(--selected)' : '#fff',
            }}
            aria-pressed={on}
            onClick={() => toggle(row.threadId)}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className={`check${on ? ' on' : ''}`} aria-hidden="true">
                {on ? '✓' : ''}
              </span>
              <span>
                {row.guestName} — {STATE_LABEL[row.state]}
                {row.partyId ? ' · in a party' : ''}
              </span>
            </span>
            <span className="dot" style={{ background: STATE_COLOR[row.state] }} />
          </button>
        );
      })}

      <div
        className="mergebar"
        style={
          picked.size > 0
            ? { transform: 'translateY(0)', opacity: 1 }
            : { transform: 'translateY(12px)', opacity: 0.4 }
        }
      >
        <span>
          {picked.size} selected
          {request ? ` — ${request.label}` : ''}
        </span>
      </div>

      <button
        type="button"
        className="btn"
        style={{ marginTop: 10 }}
        disabled={picked.size < 2}
        onClick={async () => {
          await host.run(() => api.merge(hostToken, [...picked]));
          setSelected(new Set());
        }}
      >
        merge selected into party thread →
      </button>

      {parties.size > 0 ? (
        <>
          <div className="divider" />
          <div className="tag">parties so far</div>
          {[...parties.entries()].map(([partyId, names]) => (
            <div className="slat" key={partyId} style={{ borderColor: 'var(--line-blue)' }}>
              <span>{names.join(' + ')}</span>
              <span className="dot" style={{ background: 'var(--line-blue)' }} />
            </div>
          ))}
        </>
      ) : null}

      <button type="button" className="btn ghost" onClick={() => navigate(`/t/${hostToken}`)}>
        back to the dashboard
      </button>
    </Screen>
  );
}
