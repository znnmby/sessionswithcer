import type { Session } from "../types/session";
import { DomainGroup } from "./DomainGroup";

interface Props {
  grouped: Record<string, Session[]>;
  tabId: number;
  currentDomain: string;
  currentOrigin: string;
  globalBusy: boolean;
  isDomainCollapsed: (domain: string) => boolean;
  onToggleDomainCollapse: (domain: string) => void;
  onBusyChange: (busy: boolean) => void;
  onUpdate: () => void;
  onRequestConfirm: (message: string, action: () => void) => void;
}

function isRelatedDomain(a: string, b: string): boolean {
  if (!a || !b) return false;
  const hostA = a.toLowerCase();
  const hostB = b.toLowerCase();
  if (hostA === hostB || hostA.endsWith(`.${hostB}`) || hostB.endsWith(`.${hostA}`)) {
    return true;
  }
  const partsA = hostA.split(".");
  const partsB = hostB.split(".");
  if (partsA.length >= 2 && partsB.length >= 2) {
    return partsA.slice(-2).join(".") === partsB.slice(-2).join(".");
  }
  return false;
}

export function SessionList({
  grouped,
  tabId,
  currentDomain,
  currentOrigin,
  globalBusy,
  isDomainCollapsed,
  onToggleDomainCollapse,
  onBusyChange,
  onUpdate,
  onRequestConfirm,
}: Props) {
  const activeHost = currentDomain.toLowerCase();
  const domains = Object.keys(grouped).sort((a, b) => {
    const rank = (d: string) => {
      const host = d.toLowerCase();
      if (activeHost && host === activeHost) return 0;
      if (activeHost && isRelatedDomain(host, activeHost)) return 1;
      return 2;
    };
    const diff = rank(a) - rank(b);
    return diff !== 0 ? diff : a.localeCompare(b);
  });

  if (domains.length === 0) {
    return (
      <div className="empty-state">
        <div className="empty-mark" aria-hidden="true">SS</div>
        <h3>A place for every account</h3>
        <p>Save your first session above, or import an existing collection.</p>
      </div>
    );
  }

  return (
    <div className="session-list">
      {domains.map((domain) => (
        <DomainGroup
          key={domain}
          domain={domain}
          isCurrentDomain={Boolean(activeHost && domain.toLowerCase() === activeHost)}
          collapsed={isDomainCollapsed(domain)}
          onToggleCollapse={onToggleDomainCollapse}
          sessions={grouped[domain]}
          tabId={tabId}
          currentDomain={currentDomain}
          currentOrigin={currentOrigin}
          globalBusy={globalBusy}
          onBusyChange={onBusyChange}
          onUpdate={onUpdate}
          onRequestConfirm={onRequestConfirm}
        />
      ))}
    </div>
  );
}
