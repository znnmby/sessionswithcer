import { useId } from "react";
import type { Session } from "../types/session";
import { SessionCard } from "./SessionCard";

interface Props {
  domain: string;
  isCurrentDomain: boolean;
  collapsed: boolean;
  onToggleCollapse: (domain: string) => void;
  sessions: Session[];
  tabId: number;
  currentDomain: string;
  currentOrigin: string;
  globalBusy: boolean;
  onBusyChange: (busy: boolean) => void;
  onUpdate: () => void;
  onRequestConfirm: (message: string, action: () => void) => void;
}

export function DomainGroup({
  domain,
  isCurrentDomain,
  collapsed,
  onToggleCollapse,
  sessions,
  tabId,
  currentDomain,
  currentOrigin,
  globalBusy,
  onBusyChange,
  onUpdate,
  onRequestConfirm,
}: Props) {
  const contentId = useId();

  return (
    <div className="domain-group">
      <button
        type="button"
        className="domain-header"
        onClick={() => onToggleCollapse(domain)}
        aria-expanded={!collapsed}
        aria-controls={contentId}
      >
        <span className="domain-chevron" aria-hidden="true" />
        <span className="domain-name" title={domain}>{domain}</span>
        {isCurrentDomain && <span className="domain-current-badge">Current</span>}
        <span className="domain-count">
          {sessions.length} session{sessions.length !== 1 ? "s" : ""}
        </span>
      </button>

      <div className="domain-collapse" data-collapsed={collapsed} inert={collapsed} id={contentId}>
        <div className="domain-sessions">
          {sessions.map((session) => (
            <SessionCard
              key={session.id}
              session={session}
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
      </div>
    </div>
  );
}
