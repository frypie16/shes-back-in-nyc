import type { Fidelity } from '../../shared/types';

const TABS: { value: Fidelity; label: string }[] = [
  { value: 0, label: 'just a vibe' },
  { value: 1, label: 'a day or two' },
  { value: 2, label: 'exact time' },
];

/**
 * How precise a guest wants to be. The black panel slides between options
 * rather than fading — the paper-slider motion the whole design is built on.
 */
export function FidelityTabs({
  value,
  onChange,
}: {
  value: Fidelity;
  onChange: (next: Fidelity) => void;
}) {
  return (
    <div className="tabs2" role="tablist" aria-label="how precise are you being">
      <div
        className="tab-slider"
        style={{ left: `${(value * 100) / 3}%`, width: '33.3%' }}
        aria-hidden="true"
      />
      {TABS.map((tab) => (
        <button
          type="button"
          role="tab"
          aria-selected={value === tab.value}
          key={tab.value}
          className={`tab2${value === tab.value ? ' on' : ''}`}
          style={{ border: 0, background: 'transparent' }}
          onClick={() => onChange(tab.value)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}
