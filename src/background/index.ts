import { migrateStorage } from "../storage/migrations";
import { validateExportFile, buildExportFile } from "../services/export-import.service";
import type {
  ExtensionMessage,
  ExtensionResponse,
  CapturePayload,
  RestorePayload,
  DeletePayload,
  UpdateLabelPayload,
  RecapturePayload,
  ImportSessionsPayload,
} from "../messaging/messages";
import {
  createNewSession,
  getNewSessionStatus,
  captureSession,
  restoreSession,
  recaptureSession,
  removeSavedSession,
  renameSavedSession,
  importValidatedSessions,
  cleanupNewSessionForTab,
} from "../services/session.service";
import { getAllSessions } from "../storage/session.storage";

chrome.tabs?.onRemoved?.addListener((tabId) => {
  void cleanupNewSessionForTab(tabId).catch(() => {});
});

chrome.runtime.onMessage.addListener(
  (
    message: ExtensionMessage,
    _sender: chrome.runtime.MessageSender,
    sendResponse: (response: ExtensionResponse) => void,
  ) => {
    (async () => {
      try {
        await migrateStorage();
        switch (message.type) {
          case "NEW_SESSION": {
            const { label, tabId } = message.payload as CapturePayload;
            sendResponse({ success: true, data: await createNewSession(label, tabId) });
            break;
          }
          case "GET_NEW_SESSION_STATUS": {
            const { tabId } = message.payload as { tabId: number };
            sendResponse({ success: true, data: await getNewSessionStatus(tabId) });
            break;
          }
          case "CAPTURE_SESSION": {
            const { label, tabId } = message.payload as CapturePayload;
            const session = await captureSession(label, tabId);
            sendResponse({ success: true, data: session });
            break;
          }
          case "RESTORE_SESSION": {
            const { sessionId, tabId } = message.payload as RestorePayload;
            await restoreSession(sessionId, tabId);
            sendResponse({ success: true });
            break;
          }
          case "DELETE_SESSION": {
            const { sessionId } = message.payload as DeletePayload;
            await removeSavedSession(sessionId);
            sendResponse({ success: true });
            break;
          }
          case "UPDATE_LABEL": {
            const { sessionId, newLabel } =
              message.payload as UpdateLabelPayload;
            await renameSavedSession(sessionId, newLabel);
            sendResponse({ success: true });
            break;
          }
          case "RECAPTURE_SESSION": {
            const { sessionId, tabId } = message.payload as RecapturePayload;
            const session = await recaptureSession(sessionId, tabId);
            sendResponse({ success: true, data: session });
            break;
          }
          case "GET_SESSIONS": {
            const sessions = await getAllSessions();
            sendResponse({ success: true, data: sessions });
            break;
          }
          case "IMPORT_SESSIONS": {
            const { sessions } = message.payload as ImportSessionsPayload;
            const validation = validateExportFile(buildExportFile(sessions));
            if (!validation.valid) {
              throw new Error(validation.errors[0] ?? "Invalid imported sessions.");
            }
            const result = await importValidatedSessions(sessions);
            sendResponse({ success: true, data: result });
            break;
          }
          default:
            sendResponse({
              success: false,
              error: "Unknown message type",
            });
        }
      } catch (err) {
        sendResponse({
          success: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    })();

    // Return true to indicate async sendResponse
    return true;
  },
);
