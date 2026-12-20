import type { Session, NewSessionStatus } from "../types/session";
import {
  getCookiesForDomain,
  removeCookies,
  setCookies,
  cookieIdentity,
  isCookieExpired,
} from "./cookie.service";
import {
  saveSession,
  getSession,
  updateSession,
  deleteSession,
  getAllSessions,
  bulkImportSessions,
} from "../storage/session.storage";
import { generateId } from "../utils/id";
import { parseHttpUrl } from "../utils/domain";

let busy = false;
async function exclusive<T>(action: () => Promise<T>): Promise<T> {
  if (busy) throw new Error("Another session operation is running. Please wait.");
  busy = true;
  try {
    return await action();
  } finally {
    busy = false;
  }
}

async function getTabStoreId(tabId: number): Promise<string> {
  const store = (await chrome.cookies.getAllCookieStores()).find((s) => s.tabIds.includes(tabId));
  if (!store) throw new Error("Cannot determine this tab's cookie store.");
  return store.id;
}

async function getTabPartitionKey(tabId: number): Promise<chrome.cookies.CookiePartitionKey | undefined> {
  if (!chrome.cookies.getPartitionKey) return undefined;
  try {
    return (await chrome.cookies.getPartitionKey({ tabId, frameId: 0 })).partitionKey;
  } catch {
    return undefined;
  }
}

async function context(tabId: number) {
  const tab = await chrome.tabs.get(tabId);
  const url = parseHttpUrl(tab.url ?? "");
  if (!url) throw new Error("Open an HTTP(S) website first.");
  const storeId = await getTabStoreId(tabId);
  const partitionKey = await getTabPartitionKey(tabId);
  return { url, domain: url.hostname, storeId, partitionKey };
}

type Context = Awaited<ReturnType<typeof context>>;

async function snapshot(c: Context, label: string): Promise<Session> {
  const cookies = await getCookiesForDomain(c.domain, c.storeId, c.partitionKey);
  return {
    id: generateId(),
    label,
    domain: c.domain,
    url: c.url.href,
    storeId: c.storeId,
    cookies,
    cookieCount: cookies.length,
    savedAt: new Date().toISOString(),
    lastUsedAt: null,
  };
}

export async function captureSession(label: string, tabId: number): Promise<Session> {
  return exclusive(async () => {
    const trimmed = typeof label === "string" ? label.trim() : "";
    if (!trimmed) throw new Error("Session label cannot be empty.");
    const session = await snapshot(await context(tabId), trimmed);
    await saveSession(session);
    await chrome.storage.local.remove(newSessionKey(tabId));
    return session;
  });
}

export async function recaptureSession(sessionId: string, tabId: number): Promise<Session> {
  return exclusive(async () => {
    const c = await context(tabId);
    const saved = await getSession(sessionId);
    const savedUrl = saved ? parseHttpUrl(saved.url) : null;
    if (
      !saved ||
      saved.domain.toLowerCase() !== c.domain.toLowerCase() ||
      savedUrl?.origin !== c.url.origin
    ) {
      throw new Error("Select a session matching the current website and origin.");
    }
    if (saved.storeId && saved.storeId !== c.storeId) {
      throw new Error("Saved session belongs to another cookie store.");
    }
    const fresh = await snapshot(c, saved.label);
    const updated = { ...fresh, id: saved.id, lastUsedAt: saved.lastUsedAt };
    await updateSession(sessionId, updated);
    return updated;
  });
}

export async function restoreSession(sessionId: string, tabId: number): Promise<void> {
  return exclusive(async () => {
    const tab = await chrome.tabs.get(tabId);
    const storeId = await getTabStoreId(tabId);
    const target = await getSession(sessionId);
    if (!target) throw new Error("Saved session was not found.");

    const targetUrl = parseHttpUrl(target.url);
    if (!targetUrl || targetUrl.hostname.toLowerCase() !== target.domain.toLowerCase()) {
      throw new Error("Saved session has an invalid website URL.");
    }
    if (target.storeId && target.storeId !== storeId) {
      throw new Error("Saved session belongs to another cookie store.");
    }

    const targetHost = target.domain.toLowerCase();
    for (const cookie of target.cookies) {
      const host = cookie.domain.replace(/^\./, "").toLowerCase();
      const hostOnly = cookie.name.startsWith("__Host-")
        ? true
        : (cookie.hostOnly ?? !cookie.domain.startsWith("."));
      if (!(host === targetHost || (!hostOnly && targetHost.endsWith(`.${host}`)))) {
        throw new Error("Saved cookie is outside the target website scope.");
      }
      if (cookie.storeId && cookie.storeId !== storeId) {
        throw new Error("Cookie store mismatch.");
      }
    }

    const nowSeconds = Date.now() / 1000;
    const activeCookies = target.cookies.filter((cookie) => !isCookieExpired(cookie, nowSeconds));
    if (target.cookies.length > 0 && activeCookies.length === 0) {
      throw new Error("Saved cookie has expired. Choose a newer session or sign in again.");
    }

    const currentUrl = parseHttpUrl(tab.url ?? "");
    const sameOrigin = currentUrl?.origin === targetUrl.origin;
    const tabPartitionKey = sameOrigin ? await getTabPartitionKey(tabId) : undefined;

    if (sameOrigin) {
      for (const cookie of activeCookies) {
        if (
          cookie.partitionKey &&
          (cookie.partitionKey.topLevelSite !== tabPartitionKey?.topLevelSite ||
            (cookie.partitionKey.hasCrossSiteAncestor ?? false) !==
              (tabPartitionKey?.hasCrossSiteAncestor ?? false))
        ) {
          throw new Error("Partitioned cookie context differs or is unsupported by this browser.");
        }
      }
    }

    const extraPartitions = target.cookies
      .map((cookie) => cookie.partitionKey)
      .filter((pk): pk is chrome.cookies.CookiePartitionKey => Boolean(pk));
    const previous = await getCookiesForDomain(
      targetHost,
      storeId,
      tabPartitionKey,
      extraPartitions,
    );

    await swapDomainCookies({
      tabId,
      targetDomain: targetHost,
      storeId,
      expectedOrigin: sameOrigin ? targetUrl.origin : undefined,
      navigateUrl: sameOrigin ? undefined : target.url,
      partitionKey: tabPartitionKey,
      extraPartitions,
      previous,
      target: activeCookies,
      onApplied: async () => {
        await updateSession(sessionId, { lastUsedAt: new Date().toISOString() });
        await chrome.storage.local.remove(newSessionKey(tabId));
      },
    });
  });
}

export async function removeSavedSession(sessionId: string): Promise<void> {
  return exclusive(async () => {
    await deleteSession(sessionId);
    const allStorage = await chrome.storage.local.get(null);
    const staleKeys = Object.entries(allStorage)
      .filter(
        ([key, val]) =>
          key.startsWith("newSession:") &&
          typeof val === "object" &&
          val !== null &&
          (val as NewSessionStatus).sessionId === sessionId,
      )
      .map(([key]) => key);
    if (staleKeys.length > 0) {
      await chrome.storage.local.remove(staleKeys);
    }
  });
}

export async function renameSavedSession(sessionId: string, newLabel: string): Promise<void> {
  return exclusive(async () => {
    const trimmed = typeof newLabel === "string" ? newLabel.trim() : "";
    if (!trimmed) throw new Error("Session label cannot be empty.");
    await updateSession(sessionId, { label: trimmed });
    const allStorage = await chrome.storage.local.get(null);
    const updates: Record<string, NewSessionStatus> = {};
    for (const [key, val] of Object.entries(allStorage)) {
      if (
        key.startsWith("newSession:") &&
        typeof val === "object" &&
        val !== null &&
        (val as NewSessionStatus).sessionId === sessionId
      ) {
        updates[key] = { ...(val as NewSessionStatus), savedLabel: trimmed };
      }
    }
    if (Object.keys(updates).length > 0) {
      await chrome.storage.local.set(updates);
    }
  });
}

export async function importValidatedSessions(
  sessions: Session[],
): Promise<{ imported: number; skipped: number }> {
  return exclusive(async () => bulkImportSessions(sessions));
}

export async function cleanupNewSessionForTab(tabId: number): Promise<void> {
  await chrome.storage.local.remove(newSessionKey(tabId));
}

interface SwapOptions {
  tabId: number;
  targetDomain: string;
  storeId: string;
  expectedOrigin?: string;
  navigateUrl?: string;
  partitionKey?: chrome.cookies.CookiePartitionKey;
  extraPartitions?: chrome.cookies.CookiePartitionKey[];
  previous: Session["cookies"];
  target: Session["cookies"];
  onApplied: () => Promise<void>;
}

// Shared by Switch and New. Failed cookie mutations restore the previous cookie state.
async function swapDomainCookies(opts: SwapOptions): Promise<void> {
  const latestTab = await chrome.tabs.get(opts.tabId);
  const latestStoreId = await getTabStoreId(opts.tabId);
  if (latestStoreId !== opts.storeId) {
    throw new Error("Cookie store changed before cookies could be switched.");
  }
  if (opts.expectedOrigin) {
    const latestUrl = parseHttpUrl(latestTab.url ?? "");
    if (latestUrl?.origin !== opts.expectedOrigin) {
      throw new Error("Website changed before cookies could be switched.");
    }
  }

  try {
    await removeCookies(opts.previous, opts.targetDomain);
    await setCookies(opts.target, opts.storeId);
  } catch {
    try {
      const currentCookies = await getCookiesForDomain(
        opts.targetDomain,
        opts.storeId,
        opts.partitionKey,
        opts.extraPartitions,
      );
      await removeCookies(currentCookies, opts.targetDomain).catch(() => {});
      const restorable = opts.previous.filter((cookie) => !isCookieExpired(cookie));
      await setCookies(restorable, opts.storeId);
    } catch {
      throw new Error(
        "Switch failed; previous cookies could not be fully restored. Choose the saved session to retry.",
      );
    }
    throw new Error("Switch failed. Previous cookies restored.");
  }

  if (opts.navigateUrl && chrome.tabs.update) {
    await chrome.tabs.update(opts.tabId, { url: opts.navigateUrl });
  } else {
    await chrome.tabs.reload(opts.tabId);
  }
  await opts.onApplied();
}

const newSessionKey = (tabId: number) => `newSession:${tabId}`;

export async function getNewSessionStatus(tabId: number): Promise<NewSessionStatus | null> {
  let c: Context;
  try {
    c = await context(tabId);
  } catch {
    return null;
  }
  const key = newSessionKey(tabId);
  const value = (await chrome.storage.local.get(key))[key] as NewSessionStatus | undefined;
  if (!value) return null;
  const stillExists = await getSession(value.sessionId);
  if (!stillExists) {
    await chrome.storage.local.remove(key);
    return null;
  }
  return value.origin === c.url.origin && value.storeId === c.storeId ? value : null;
}

export async function createNewSession(label: string, tabId: number): Promise<NewSessionStatus> {
  return exclusive(async () => {
    if (typeof label !== "string") throw new Error("Invalid session label.");
    const c = await context(tabId);
    const pending = await getNewSessionStatus(tabId);
    if (pending) {
      throw new Error(
        "New session already started. Sign in and Save, or Switch to a saved account first.",
      );
    }
    const previous = await snapshot(
      c,
      label.trim() || `${c.domain} — ${new Date().toLocaleString()}`,
    );
    if (!previous.cookies.length) {
      throw new Error("No site cookies to preserve. Sign in to the new account, then use Save.");
    }
    // Reuse an identical saved account only when no new label was requested.
    const signature = (cookies: Session["cookies"]) =>
      JSON.stringify(
        cookies
          .map((cookie) =>
            JSON.stringify([
              cookieIdentity(cookie),
              cookie.value,
              cookie.expirationDate,
              cookie.hostOnly,
              cookie.secure,
              cookie.httpOnly,
              cookie.sameSite,
            ]),
          )
          .sort(),
      );
    const existing = !label.trim()
      ? (await getAllSessions()).find(
          (session) =>
            session.domain.toLowerCase() === c.domain.toLowerCase() &&
            parseHttpUrl(session.url)?.origin === c.url.origin &&
            (!session.storeId || session.storeId === c.storeId) &&
            signature(session.cookies) === signature(previous.cookies),
        )
      : undefined;
    const saved = existing ?? previous;
    // Never clear browser cookies until the current account snapshot is persisted.
    if (!existing) await saveSession(saved);
    const key = newSessionKey(tabId);
    const status: NewSessionStatus = {
      sessionId: saved.id,
      savedLabel: saved.label,
      origin: c.url.origin,
      storeId: c.storeId,
      ready: false,
    };
    await chrome.storage.local.set({ [key]: status });
    try {
      await swapDomainCookies({
        tabId,
        targetDomain: c.domain,
        storeId: c.storeId,
        expectedOrigin: c.url.origin,
        partitionKey: c.partitionKey,
        previous: previous.cookies,
        target: [],
        onApplied: async () => {
          status.ready = true;
          await chrome.storage.local.set({ [key]: status });
        },
      });
      return status;
    } catch (error) {
      await chrome.storage.local.remove(key);
      throw error;
    }
  });
}
