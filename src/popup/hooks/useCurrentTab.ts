import { useState, useEffect } from "react";
import { parseHttpUrl } from "../../utils/domain";

export function useCurrentTab() {
  const [tab, setTab] = useState<chrome.tabs.Tab | null>(null);
  const [domain, setDomain] = useState("");
  const [origin, setOrigin] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    let activeTabId: number | undefined;

    function applyTab(nextTab: chrome.tabs.Tab | null) {
      if (!active) return;
      activeTabId = nextTab?.id;
      setTab(nextTab);
      setLoading(false);
      const parsed = nextTab?.url ? parseHttpUrl(nextTab.url) : null;
      setDomain(parsed ? parsed.hostname : "");
      setOrigin(parsed ? parsed.origin : "");
    }

    function queryActiveTab() {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        applyTab(tabs[0] ?? null);
      });
    }

    function handleUpdated(
      tabId: number,
      changeInfo: chrome.tabs.OnUpdatedInfo,
      updatedTab: chrome.tabs.Tab,
    ) {
      if (tabId === activeTabId && (changeInfo.url || changeInfo.status === "complete")) {
        applyTab(updatedTab);
      }
    }

    function handleActivated() {
      queryActiveTab();
    }

    queryActiveTab();
    chrome.tabs.onUpdated?.addListener(handleUpdated);
    chrome.tabs.onActivated?.addListener(handleActivated);

    return () => {
      active = false;
      chrome.tabs.onUpdated?.removeListener(handleUpdated);
      chrome.tabs.onActivated?.removeListener(handleActivated);
    };
  }, []);

  return { tab, domain, origin, loading };
}
