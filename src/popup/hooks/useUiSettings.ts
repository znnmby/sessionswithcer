import { useCallback, useEffect, useRef, useState } from "react";
import {
  getUiSettings,
  setDomainCollapsed,
  type UiSettings,
} from "../../storage/settings.storage";

export function useUiSettings() {
  const [settings, setSettings] = useState<UiSettings>({ collapsedDomains: [] });
  const [loaded, setLoaded] = useState(false);
  const collapsedRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    getUiSettings()
      .then((initial) => {
        if (active) {
          collapsedRef.current = new Set(initial.collapsedDomains);
          setSettings(initial);
          setLoaded(true);
        }
      })
      .catch(() => {
        if (active) setLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const isDomainCollapsed = useCallback(
    (domain: string) => settings.collapsedDomains.includes(domain.trim().toLowerCase()),
    [settings.collapsedDomains],
  );

  const toggleDomainCollapsed = useCallback((domain: string) => {
    const key = domain.trim().toLowerCase();
    if (!key) return;
    const nextCollapsed = !collapsedRef.current.has(key);
    if (nextCollapsed) {
      collapsedRef.current.add(key);
    } else {
      collapsedRef.current.delete(key);
    }
    setSettings({ collapsedDomains: [...collapsedRef.current] });
    void setDomainCollapsed(key, nextCollapsed).catch(() => {});
  }, []);

  return {
    settings,
    settingsLoaded: loaded,
    isDomainCollapsed,
    toggleDomainCollapsed,
  };
}
