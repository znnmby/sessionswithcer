/**
 * Extract the domain from a URL string.
 * Returns the hostname (e.g. "github.com").
 */
export function extractDomain(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return "";
  }
}

/**
 * Safely parse an HTTP(S) URL, returning null if invalid or non-HTTP(S).
 */
export function parseHttpUrl(url: string): URL | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * Ensure a cookie path always begins with "/".
 */
export function normalizeCookiePath(path: string): string {
  return path.startsWith("/") ? path : `/${path}`;
}

/**
 * Build a cookie URL from a SavedCookie's properties.
 * Used for chrome.cookies.set() and chrome.cookies.remove().
 * When targetHost falls under a non-hostOnly cookie's domain, targetHost is used
 * so queries do not collide with host-only cookies on the parent domain.
 */
export function buildCookieUrl(
  cookie: {
    secure: boolean;
    domain: string;
    path: string;
    hostOnly?: boolean;
  },
  targetHost?: string,
): string {
  const scheme = cookie.secure ? "https" : "http";
  const cookieHost = cookie.domain.replace(/^\./, "").toLowerCase();
  const hostOnly = cookie.hostOnly ?? !cookie.domain.startsWith(".");
  const normalizedTarget = targetHost?.toLowerCase();
  const useTarget =
    !hostOnly &&
    Boolean(normalizedTarget) &&
    (normalizedTarget === cookieHost || normalizedTarget!.endsWith(`.${cookieHost}`));
  const host = useTarget ? normalizedTarget! : cookieHost;
  return `${scheme}://${host}${normalizeCookiePath(cookie.path)}`;
}
