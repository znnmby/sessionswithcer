import type { Session } from "../types/session";
import { parseHttpUrl } from "../utils/domain";

// ── Schema ──

const EXPORT_FORMAT = "session-switcher-export" as const;
const SCHEMA_VERSION = 1;

export interface ExportFile {
  format: typeof EXPORT_FORMAT;
  version: number;
  exportedAt: string;
  sessions: Session[];
}

// ── Validation ──

export interface ValidationResult {
  valid: boolean;
  errors: string[];
  data?: ExportFile;
}

const VALID_SAME_SITE: Record<string, true> = {
  unspecified: true,
  no_restriction: true,
  lax: true,
  strict: true,
};

function isValidIsoDate(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && !Number.isNaN(Date.parse(value));
}

function validateCookie(c: unknown, idx: number, sIdx: number, sessionDomain?: string): string[] {
  const errors: string[] = [];
  const prefix = `sessions[${sIdx}].cookies[${idx}]`;

  if (typeof c !== "object" || c === null || Array.isArray(c)) {
    return [`${prefix}: not an object`];
  }
  const cookie = c as Record<string, unknown>;

  if (typeof cookie.name !== "string" || cookie.name.length === 0)
    errors.push(`${prefix}.name: must be a non-empty string`);
  if (typeof cookie.value !== "string")
    errors.push(`${prefix}.value: must be a string`);
  if (typeof cookie.domain !== "string" || cookie.domain.trim().length === 0)
    errors.push(`${prefix}.domain: must be a non-empty string`);
  if (typeof cookie.path !== "string" || !cookie.path.startsWith("/"))
    errors.push(`${prefix}.path: must be a string starting with "/"`);
  if (typeof cookie.secure !== "boolean")
    errors.push(`${prefix}.secure: must be a boolean`);
  if (typeof cookie.httpOnly !== "boolean")
    errors.push(`${prefix}.httpOnly: must be a boolean`);
  if (
    typeof cookie.sameSite !== "string" ||
    !Object.hasOwn(VALID_SAME_SITE, cookie.sameSite)
  )
    errors.push(
      `${prefix}.sameSite: must be one of ${Object.keys(VALID_SAME_SITE).join(", ")}`,
    );
  if (
    cookie.expirationDate !== undefined &&
    (typeof cookie.expirationDate !== "number" || !Number.isFinite(cookie.expirationDate))
  )
    errors.push(`${prefix}.expirationDate: must be a finite number if present`);

  if (cookie.hostOnly !== undefined && typeof cookie.hostOnly !== "boolean")
    errors.push(`${prefix}.hostOnly: invalid`);
  if (cookie.storeId !== undefined && typeof cookie.storeId !== "string")
    errors.push(`${prefix}.storeId: invalid`);
  if (cookie.partitionKey !== undefined) {
    const pk = cookie.partitionKey as Record<string, unknown>;
    if (
      !pk ||
      Array.isArray(pk) ||
      typeof pk.topLevelSite !== "string" ||
      pk.topLevelSite.trim().length === 0 ||
      (pk.hasCrossSiteAncestor !== undefined && typeof pk.hasCrossSiteAncestor !== "boolean")
    ) {
      errors.push(`${prefix}.partitionKey: invalid`);
    }
  }

  if (
    sessionDomain &&
    typeof cookie.domain === "string" &&
    cookie.domain.trim().length > 0 &&
    typeof cookie.name === "string"
  ) {
    const targetHost = sessionDomain.toLowerCase();
    const cookieHost = cookie.domain.replace(/^\./, "").toLowerCase();
    const hostOnly = cookie.name.startsWith("__Host-")
      ? true
      : typeof cookie.hostOnly === "boolean"
        ? cookie.hostOnly
        : !cookie.domain.startsWith(".");
    if (!(cookieHost === targetHost || (!hostOnly && targetHost.endsWith(`.${cookieHost}`)))) {
      errors.push(`${prefix}.domain: outside session domain "${sessionDomain}"`);
    }
  }

  return errors;
}

function validateSession(s: unknown, idx: number, seenIds: Set<string>): string[] {
  const errors: string[] = [];
  const prefix = `sessions[${idx}]`;

  if (typeof s !== "object" || s === null || Array.isArray(s)) {
    return [`${prefix}: not an object`];
  }
  const session = s as Record<string, unknown>;

  if (typeof session.id !== "string" || session.id.trim().length === 0) {
    errors.push(`${prefix}.id: must be a non-empty string`);
  } else if (seenIds.has(session.id)) {
    errors.push(`${prefix}.id: duplicate session ID "${session.id}" in file`);
  } else {
    seenIds.add(session.id);
  }

  if (typeof session.label !== "string" || session.label.trim().length === 0)
    errors.push(`${prefix}.label: must be a non-empty string`);

  const hasValidDomain =
    typeof session.domain === "string" && session.domain.trim().length > 0;
  if (!hasValidDomain)
    errors.push(`${prefix}.domain: must be a non-empty string`);

  const parsedUrl = typeof session.url === "string" ? parseHttpUrl(session.url) : null;
  if (!parsedUrl) {
    errors.push(`${prefix}.url: must be a valid http(s) URL`);
  } else if (
    hasValidDomain &&
    parsedUrl.hostname.toLowerCase() !== (session.domain as string).toLowerCase()
  ) {
    errors.push(`${prefix}.url: hostname must match domain "${String(session.domain)}"`);
  }

  if (!isValidIsoDate(session.savedAt))
    errors.push(`${prefix}.savedAt: must be a valid ISO timestamp string`);
  if (session.lastUsedAt !== null && !isValidIsoDate(session.lastUsedAt))
    errors.push(`${prefix}.lastUsedAt: must be a valid ISO timestamp string or null`);
  if (
    typeof session.cookieCount !== "number" ||
    !Number.isInteger(session.cookieCount) ||
    session.cookieCount < 0
  )
    errors.push(`${prefix}.cookieCount: must be a non-negative integer`);

  if (session.storeId !== undefined && typeof session.storeId !== "string")
    errors.push(`${prefix}.storeId: invalid`);
  if (!Array.isArray(session.cookies)) {
    errors.push(`${prefix}.cookies: must be an array`);
  } else {
    if (
      typeof session.cookieCount === "number" &&
      Number.isInteger(session.cookieCount) &&
      session.cookieCount !== session.cookies.length
    ) {
      errors.push(
        `${prefix}.cookieCount: expected ${session.cookies.length}, got ${session.cookieCount}`,
      );
    }
    const domainForScope = hasValidDomain ? (session.domain as string) : undefined;
    for (let i = 0; i < session.cookies.length; i++) {
      errors.push(...validateCookie(session.cookies[i], i, idx, domainForScope));
    }
  }

  return errors;
}

export function validateExportFile(raw: unknown): ValidationResult {
  const errors: string[] = [];

  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    return { valid: false, errors: ["File content is not a JSON object"] };
  }
  const obj = raw as Record<string, unknown>;

  if (obj.format !== EXPORT_FORMAT) {
    errors.push(
      `Invalid format: expected "${EXPORT_FORMAT}", got "${String(obj.format)}"`,
    );
  }
  if (obj.version !== SCHEMA_VERSION) {
    errors.push(
      `Unsupported schema version: expected ${SCHEMA_VERSION}, got ${String(obj.version)}`,
    );
  }
  if (!isValidIsoDate(obj.exportedAt)) {
    errors.push("exportedAt: must be a valid ISO timestamp string");
  }

  if (!Array.isArray(obj.sessions)) {
    errors.push("sessions: must be an array");
    return { valid: false, errors };
  }

  if (obj.sessions.length === 0) {
    errors.push("sessions: file contains no sessions");
    return { valid: false, errors };
  }

  const seenIds = new Set<string>();
  for (let i = 0; i < obj.sessions.length; i++) {
    errors.push(...validateSession(obj.sessions[i], i, seenIds));
  }

  if (errors.length > 0) {
    return { valid: false, errors };
  }

  return { valid: true, errors: [], data: obj as unknown as ExportFile };
}

// ── Export ──

export function buildExportFile(sessions: Session[]): ExportFile {
  return {
    format: EXPORT_FORMAT,
    version: SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    sessions,
  };
}

export function downloadJson(data: ExportFile, filename: string): void {
  const json = JSON.stringify(data, null, 2);
  const blob = new Blob([json], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function makeExportFilename(sessions: Session[]): string {
  const date = new Date().toISOString().slice(0, 10);
  // Use the first domain if single-domain, otherwise generic
  const domains = new Set(sessions.map((s) => s.domain));
  const rawPrefix = domains.size === 1 ? [...domains][0] : "sessions";
  const prefix = rawPrefix.replace(/[^a-zA-Z0-9._-]/g, "_") || "sessions";
  return `${prefix}-${date}.json`;
}

// ── Import (file parsing) ──

export function parseJsonFile(file: File): Promise<unknown> {
  const { promise, resolve, reject } = Promise.withResolvers<unknown>();
  const reader = new FileReader();
  reader.onload = () => {
    try {
      resolve(JSON.parse(reader.result as string));
    } catch {
      reject(new Error("File is not valid JSON"));
    }
  };
  reader.onerror = () => reject(new Error("Failed to read file"));
  reader.readAsText(file);
  return promise;
}
