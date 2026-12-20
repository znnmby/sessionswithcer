export interface UiSettings {
  collapsedDomains: string[];
}

const UI_SETTINGS_KEY = "uiSettings";

const DEFAULT_UI_SETTINGS: UiSettings = {
  collapsedDomains: [],
};

let pendingWrites: Promise<unknown> = Promise.resolve();
function serialize<T>(action: () => Promise<T>): Promise<T> {
  const next = pendingWrites.then(action, action);
  pendingWrites = next.catch(() => {});
  return next;
}

function normalizeSettings(raw: unknown): UiSettings {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { ...DEFAULT_UI_SETTINGS };
  }
  const record = raw as Record<string, unknown>;
  const collapsedDomains = Array.isArray(record.collapsedDomains)
    ? [
        ...new Set(
          record.collapsedDomains
            .filter((item): item is string => typeof item === "string" && item.trim().length > 0)
            .map((item) => item.trim().toLowerCase()),
        ),
      ]
    : [];
  return { collapsedDomains };
}

export async function getUiSettings(): Promise<UiSettings> {
  const result = await chrome.storage.local.get(UI_SETTINGS_KEY);
  return normalizeSettings(result[UI_SETTINGS_KEY]);
}

export async function setDomainCollapsed(
  domain: string,
  collapsed: boolean,
): Promise<UiSettings> {
  const key = domain.trim().toLowerCase();
  return serialize(async () => {
    const current = await getUiSettings();
    if (!key) return current;
    const set = new Set(current.collapsedDomains);
    if (collapsed) {
      set.add(key);
    } else {
      set.delete(key);
    }
    const updated: UiSettings = { collapsedDomains: [...set] };
    await chrome.storage.local.set({ [UI_SETTINGS_KEY]: updated });
    return updated;
  });
}
