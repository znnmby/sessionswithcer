import { useState } from "react";
import { useSessions } from "./hooks/useSessions";
import { useCurrentTab } from "./hooks/useCurrentTab";
import { useUiSettings } from "./hooks/useUiSettings";
import { SaveButton } from "./SaveButton";
import { SessionList } from "./SessionList";
import { ImportExportBar } from "./ImportExportBar";
import { ImportPreview } from "./ImportPreview";
import { ConfirmDialog, useConfirm } from "./ConfirmDialog";
import type { Session } from "../types/session";

export function App() {
  const { tab, domain, origin, loading: tabLoading } = useCurrentTab();
  const { sessions, grouped, loading, error, refresh } = useSessions();
  const { settingsLoaded, isDomainCollapsed, toggleDomainCollapsed } = useUiSettings();
  const { isOpen, message, requestConfirm, confirm, cancel } = useConfirm();
  const [importPreview, setImportPreview] = useState<Session[]>([]);
  const [importOpen, setImportOpen] = useState(false);
  const [globalBusy, setGlobalBusy] = useState(false);

  const tabId = tab?.id ?? -1;
  const isValidTab = tabId !== -1 && domain.length > 0;

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand-mark" aria-hidden="true"><span /><span /></div>
        <div>
          <h1 className="app-title">Session Switcher</h1>
          <p className="app-subtitle">Your accounts, one workspace.</p>
        </div>
        <span className="local-badge">Local only</span>
      </header>

      {tabLoading ? (
        <div className="loading" role="status">
          <span className="spinner" aria-hidden="true" /> Finding your website…
        </div>
      ) : (
        <>
          {isValidTab ? (
            <SaveButton
              revision={sessions}
              tabId={tabId}
              domain={domain}
              origin={origin}
              globalBusy={globalBusy}
              onBusyChange={setGlobalBusy}
              onSaved={refresh}
            />
          ) : (
            <section className="save-section save-section-inactive" aria-label="Current website">
              <div className="save-domain save-domain-only">
                <span className="status-dot status-dot-muted" aria-hidden="true" />
                <span className="eyebrow">
                  Open an HTTP(S) website to save a new session, or click Switch below to open a saved account.
                </span>
              </div>
            </section>
          )}

          <section className="sessions-region" aria-label="Saved sessions" aria-busy={loading}>
            <div className="sessions-toolbar">
              <div>
                <h2 className="section-title">Your sessions</h2>
                <p className="section-meta" role="status">
                  {loading ? "Updating sessions…" : `${sessions.length} saved ${sessions.length === 1 ? "session" : "sessions"}`}
                </p>
              </div>
              <ImportExportBar
                sessions={sessions}
                disabled={globalBusy}
                onImportReady={(incoming) => {
                  setImportPreview(incoming);
                  setImportOpen(true);
                }}
              />
            </div>
            {error && <div className="error-text" role="alert">{error}</div>}
            {(loading && sessions.length === 0) || !settingsLoaded ? (
              <div className="loading" role="status">
                <span className="spinner" aria-hidden="true" /> Loading your sessions…
              </div>
            ) : (
              <SessionList
                grouped={grouped}
                tabId={tabId}
                currentDomain={domain}
                currentOrigin={origin}
                globalBusy={globalBusy}
                isDomainCollapsed={isDomainCollapsed}
                onToggleDomainCollapse={toggleDomainCollapsed}
                onBusyChange={setGlobalBusy}
                onUpdate={refresh}
                onRequestConfirm={requestConfirm}
              />
            )}
          </section>
        </>
      )}

      <footer className="app-footer">Stored on this device. Cookie sessions are not encrypted.</footer>

      <ConfirmDialog
        open={isOpen}
        message={message}
        onConfirm={confirm}
        onCancel={cancel}
      />
      <ImportPreview
        open={importOpen}
        sessions={importPreview}
        onClose={() => setImportOpen(false)}
        onImported={refresh}
      />
    </div>
  );
}
