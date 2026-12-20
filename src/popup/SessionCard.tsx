import { useEffect, useRef, useState } from "react";
import type { Session } from "../types/session";
import {
  restoreSession,
  deleteSession,
  updateLabel,
  recaptureSession,
} from "../messaging/client";
import {
  buildExportFile,
  downloadJson,
  makeExportFilename,
} from "../services/export-import.service";
import { parseHttpUrl } from "../utils/domain";

interface Props {
  session: Session;
  tabId: number;
  currentDomain: string;
  currentOrigin: string;
  globalBusy: boolean;
  onBusyChange: (busy: boolean) => void;
  onUpdate: () => void;
  onRequestConfirm: (message: string, action: () => void) => void;
}

export function SessionCard({
  session,
  tabId,
  currentDomain,
  currentOrigin,
  globalBusy,
  onBusyChange,
  onUpdate,
  onRequestConfirm,
}: Props) {
  const [error, setError] = useState("");
  const [renaming, setRenaming] = useState(false);
  const [newLabel, setNewLabel] = useState(session.label);
  const [busy, setBusy] = useState<string | null>(null);
  const renameButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!renaming) setNewLabel(session.label);
  }, [session.label, renaming]);

  const isDisabled = busy !== null || globalBusy;
  const sessionUrl = parseHttpUrl(session.url);
  const sameOrigin = Boolean(
    currentOrigin &&
      sessionUrl?.origin === currentOrigin &&
      session.domain.toLowerCase() === currentDomain.toLowerCase(),
  );
  const showOriginDetail = Boolean(
    sessionUrl && (sessionUrl.port !== "" || sessionUrl.protocol === "http:"),
  );

  async function handleSwitch() {
    if (isDisabled || tabId === -1) return;
    setBusy("switch");
    onBusyChange(true);
    try {
      setError("");
      const response = await restoreSession(session.id, tabId);
      if (!response.success) throw new Error(response.error ?? "Switch failed");
      onUpdate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
      onUpdate();
    } finally {
      setBusy(null);
      onBusyChange(false);
    }
  }

  async function handleDelete() {
    if (isDisabled) return;
    onRequestConfirm(
      `Delete session "${session.label}"?`,
      async () => {
        setBusy("delete");
        onBusyChange(true);
        try {
          const response = await deleteSession(session.id);
          if (!response.success) throw new Error(response.error ?? "Delete failed");
          onUpdate();
        } catch (e) {
          setError(e instanceof Error ? e.message : "Operation failed");
        } finally {
          setBusy(null);
          onBusyChange(false);
        }
      },
    );
  }

  async function handleRecapture() {
    if (isDisabled || !sameOrigin) return;
    setBusy("recapture");
    onBusyChange(true);
    try {
      setError("");
      const response = await recaptureSession(session.id, tabId);
      if (!response.success) throw new Error(response.error ?? "Update failed");
      onUpdate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(null);
      onBusyChange(false);
    }
  }

  async function handleRename() {
    if (isDisabled) return;
    const trimmed = newLabel.trim();
    if (!trimmed || trimmed === session.label) {
      setRenaming(false);
      setNewLabel(session.label);
      return;
    }
    setBusy("rename");
    onBusyChange(true);
    try {
      setError("");
      const response = await updateLabel(session.id, trimmed);
      if (!response.success) throw new Error(response.error ?? "Rename failed");
      setRenaming(false);
      onUpdate();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Operation failed");
    } finally {
      setBusy(null);
      onBusyChange(false);
    }
  }

  function handleExport() {
    const data = buildExportFile([session]);
    downloadJson(data, makeExportFilename([session]));
  }

  const savedDate = new Date(session.savedAt);
  const lastUsed = session.lastUsedAt ? new Date(session.lastUsedAt) : null;
  const cookieTotal = session.cookies?.length ?? session.cookieCount;

  return (
    <article className="session-card" aria-label={session.label} aria-busy={busy !== null}>
      <div className="session-header">
        {renaming ? (
          <form className="rename-form" onSubmit={(event) => {
            event.preventDefault();
            void handleRename();
          }}>
            <input
              className="rename-input"
              aria-label="Session name"
              value={newLabel}
              onChange={(event) => setNewLabel(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && event.nativeEvent.isComposing) event.preventDefault();
                if (event.key === "Escape" && !busy) {
                  event.preventDefault();
                  setRenaming(false);
                  setNewLabel(session.label);
                  renameButton.current?.focus();
                }
              }}
              disabled={isDisabled}
              autoFocus
            />
            <button className="btn btn-primary btn-sm" type="submit"
              disabled={isDisabled || !newLabel.trim()} aria-busy={busy === "rename"}>Save</button>
            <button className="btn btn-ghost btn-sm" type="button"
              disabled={isDisabled} onClick={() => {
                setRenaming(false);
                setNewLabel(session.label);
                renameButton.current?.focus();
              }}>Cancel</button>
          </form>
        ) : (
          <>
            <span className="session-avatar" aria-hidden="true">
              {session.label.trim().slice(0, 2).toUpperCase() || "SS"}
            </span>
            <h3 className="session-label" title={session.label}>{session.label}</h3>
            <span className="cookie-count">{cookieTotal} cookies</span>
          </>
        )}
      </div>

      {error && <div className="error-text" role="alert">{error}</div>}
      <div className="session-meta">
        {showOriginDetail && sessionUrl && (
          <span title={session.url}>{sessionUrl.origin}</span>
        )}
        <span>
          Saved{" "}
          {Number.isNaN(savedDate.getTime()) ? (
            "Unknown"
          ) : (
            <time dateTime={session.savedAt} title={savedDate.toLocaleString()}>
              {savedDate.toLocaleDateString()}
            </time>
          )}
        </span>
        <span>
          Last used{" "}
          {lastUsed && !Number.isNaN(lastUsed.getTime()) ? (
            <time dateTime={session.lastUsedAt!} title={lastUsed.toLocaleString()}>
              {lastUsed.toLocaleDateString()}
            </time>
          ) : (
            "Never"
          )}
        </span>
      </div>

      <div className="session-actions">
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={handleSwitch}
          disabled={isDisabled || tabId === -1}
          aria-busy={busy === "switch"}
          title={
            sameOrigin
              ? "Switch to this session and reload the tab"
              : `Restore cookies and open ${sessionUrl?.origin ?? session.domain}`
          }
        >
          Switch
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={handleRecapture}
          disabled={isDisabled || !sameOrigin}
          aria-busy={busy === "recapture"}
          title={
            sameOrigin
              ? "Overwrite this session with the current tab's cookies"
              : `Open ${sessionUrl?.origin ?? session.domain} first to update this session`
          }
        >
          Update
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          ref={renameButton}
          onClick={() => {
            setRenaming(true);
            setNewLabel(session.label);
          }}
          disabled={isDisabled}
        >
          Rename
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          onClick={handleExport}
          disabled={isDisabled}
        >
          Export
        </button>
        <button
          type="button"
          className="btn btn-danger-ghost btn-sm"
          onClick={handleDelete}
          disabled={isDisabled}
          aria-busy={busy === "delete"}
        >
          Delete
        </button>
      </div>
    </article>
  );
}
