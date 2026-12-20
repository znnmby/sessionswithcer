import type { SavedCookie } from "../types/cookie";
import { buildCookieUrl, normalizeCookiePath } from "../utils/domain";

export function isCookieExpired(c: SavedCookie, nowSeconds = Date.now() / 1000): boolean {
  return c.expirationDate !== undefined && c.expirationDate <= nowSeconds;
}

export function cookieIdentity(c: SavedCookie): string {
  const hostOnly = c.hostOnly ?? !c.domain.startsWith(".");
  const cleanHost = c.domain.replace(/^\./, "").toLowerCase();
  const normalizedDomain = hostOnly ? cleanHost : `.${cleanHost}`;
  return JSON.stringify([
    c.name,
    normalizedDomain,
    normalizeCookiePath(c.path),
    c.storeId,
    c.partitionKey?.topLevelSite,
    c.partitionKey?.hasCrossSiteAncestor ?? false,
  ]);
}

function cookieLookupDomain(domain: string): string | undefined {
  const host = domain.toLowerCase();
  if (!host || host.includes(":")) return undefined;
  if (/^\d+(\.\d+){3}$/.test(host)) return host;
  const parts = host.split(".");
  return parts.length <= 2 ? host : parts.slice(-2).join(".");
}

export async function getCookiesForDomain(
  domain: string,
  storeId?: string,
  partitionKey?: chrome.cookies.CookiePartitionKey,
  extraPartitionKeys: chrome.cookies.CookiePartitionKey[] = [],
): Promise<SavedCookie[]> {
  // Include parent-domain cookies and sibling paths, while narrowing the browser query scope.
  const targetHost = domain.toLowerCase();
  const lookupDomain = cookieLookupDomain(targetHost);
  const baseQuery: chrome.cookies.GetAllDetails = {
    ...(storeId ? { storeId } : {}),
    ...(lookupDomain ? { domain: lookupDomain } : {}),
  };

  const seenPartitions = new Set<string>();
  const queries: Promise<chrome.cookies.Cookie[]>[] = [chrome.cookies.getAll(baseQuery)];
  for (const pk of [partitionKey, ...extraPartitionKeys]) {
    if (!pk) continue;
    const key = JSON.stringify([pk.topLevelSite ?? "", pk.hasCrossSiteAncestor ?? false]);
    if (seenPartitions.has(key)) continue;
    seenPartitions.add(key);
    queries.push(chrome.cookies.getAll({ ...baseQuery, partitionKey: pk }));
  }

  const all = (await Promise.all(queries)).flat();
  return [
    ...new Map(
      all
        .filter((c) => {
          const host = c.domain.replace(/^\./, "").toLowerCase();
          return c.hostOnly
            ? host === targetHost
            : targetHost === host || targetHost.endsWith(`.${host}`);
        })
        .map((c) => [cookieIdentity(c), c]),
    ).values(),
  ];
}

export async function removeCookies(
  cookies: SavedCookie[],
  targetDomain?: string,
): Promise<void> {
  // API deletion is URL based. Resolve collisions against the full pending set,
  // avoiding parent host-only cookies when removing parent-domain cookies from a subdomain.
  const pending = [...cookies].sort((a, b) => b.path.length - a.path.length);
  while (pending.length) {
    const wanted = pending[0];
    const query: chrome.cookies.CookieDetails = {
      url: buildCookieUrl(wanted, targetDomain),
      name: wanted.name,
      storeId: wanted.storeId,
      ...(wanted.partitionKey ? { partitionKey: wanted.partitionKey } : {}),
    };
    let selected = await chrome.cookies.get(query);
    if (
      selected &&
      pending.findIndex((c) => cookieIdentity(c) === cookieIdentity(selected!)) < 0 &&
      !(wanted.hostOnly ?? !wanted.domain.startsWith(".")) &&
      selected.hostOnly
    ) {
      const subHost = `__sw.${wanted.domain.replace(/^\./, "").toLowerCase()}`;
      query.url = buildCookieUrl(wanted, subHost);
      selected = await chrome.cookies.get(query);
    }
    if (!selected) {
      pending.shift();
      continue;
    }
    const idx = pending.findIndex((c) => cookieIdentity(c) === cookieIdentity(selected!));
    if (idx < 0) {
      throw new Error("Cookie removal is ambiguous; no further cookies were removed.");
    }
    if (!(await chrome.cookies.remove(query))) {
      throw new Error("Cookie removal failed.");
    }
    const verifyDomain = selected.domain.replace(/^\./, "");
    const remaining = await chrome.cookies.getAll({
      name: selected.name,
      ...(verifyDomain && !verifyDomain.includes(":") ? { domain: verifyDomain } : {}),
      storeId: selected.storeId,
      ...(selected.partitionKey ? { partitionKey: selected.partitionKey } : {}),
    });
    if (remaining.some((x) => cookieIdentity(x) === cookieIdentity(selected!))) {
      throw new Error("Cookie removal could not be confirmed.");
    }
    pending.splice(idx, 1);
  }
}

export async function clearCookiesForDomain(domain: string, storeId?: string): Promise<void> {
  await removeCookies(await getCookiesForDomain(domain, storeId), domain);
}

export async function setCookies(cookies: SavedCookie[], storeId?: string): Promise<void> {
  const nowSeconds = Date.now() / 1000;
  const activeCookies = cookies.filter((c) => !isCookieExpired(c, nowSeconds));
  if (cookies.length > 0 && activeCookies.length === 0) {
    throw new Error(
      "Saved authentication cookie has expired. Sign in again or choose a newer snapshot.",
    );
  }
  const maxChromeExpiration = nowSeconds + 400 * 86400;

  await Promise.all(
    activeCookies.map(async (c) => {
      const isHostPrefix = c.name.startsWith("__Host-");
      const hostOnly = isHostPrefix ? true : (c.hostOnly ?? !c.domain.startsWith("."));
      const path = isHostPrefix ? "/" : normalizeCookiePath(c.path);
      const secure = isHostPrefix || c.name.startsWith("__Secure-") ? true : c.secure;
      const cleanHost = c.domain.replace(/^\./, "").toLowerCase();
      const domainAttr = hostOnly
        ? undefined
        : c.domain.startsWith(".")
          ? `.${cleanHost}`
          : cleanHost;

      const result = await chrome.cookies.set({
        url: buildCookieUrl({ ...c, path, secure, hostOnly }),
        name: c.name,
        value: c.value,
        ...(domainAttr ? { domain: domainAttr } : {}),
        path,
        secure,
        httpOnly: c.httpOnly,
        sameSite: c.sameSite,
        storeId: storeId ?? c.storeId,
        ...(c.expirationDate === undefined ? {} : { expirationDate: c.expirationDate }),
        ...(c.partitionKey ? { partitionKey: c.partitionKey } : {}),
      });

      const expirationMatches =
        c.expirationDate === undefined
          ? result?.expirationDate === undefined
          : result?.expirationDate !== undefined &&
            (Math.abs(result.expirationDate - c.expirationDate) <= 2 ||
              (c.expirationDate > maxChromeExpiration &&
                Math.abs(result.expirationDate - maxChromeExpiration) <= 300));

      if (
        !result ||
        result.value !== c.value ||
        result.path !== path ||
        result.hostOnly !== hostOnly ||
        result.secure !== secure ||
        result.httpOnly !== c.httpOnly ||
        result.sameSite !== c.sameSite ||
        result.storeId !== (storeId ?? c.storeId ?? result.storeId) ||
        result.domain.replace(/^\./, "").toLowerCase() !== cleanHost ||
        result.partitionKey?.topLevelSite !== c.partitionKey?.topLevelSite ||
        (result.partitionKey?.hasCrossSiteAncestor ?? false) !==
          (c.partitionKey?.hasCrossSiteAncestor ?? false) ||
        !expirationMatches
      ) {
        throw new Error("Cookie restoration could not be confirmed.");
      }
    }),
  );
}
