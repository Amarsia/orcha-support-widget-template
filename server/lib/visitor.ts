import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";

const COOKIE_NAME = "orcha_support_visitor";
const VISITOR_HEADER = "x-orcha-visitor-id";
const MAX_AGE = 60 * 60 * 24 * 365;

const FALLBACK_KEY = randomBytes(32).toString("hex");
let warnedMissingSecret = false;

function secret(): string {
  const value = process.env.VISITOR_COOKIE_SECRET?.trim();
  if (value && value.length >= 32) {
    return value;
  }
  if (value) {
    return createHash("sha256").update(value).digest("hex");
  }
  if (process.env.NODE_ENV === "production") {
    const projectKey = process.env.AMARSIA_PROJECT_KEY?.trim();
    if (projectKey) {
      return createHmac("sha256", "orcha-support-widget-visitor-v1")
        .update(projectKey)
        .digest("hex");
    }
    if (!warnedMissingSecret) {
      warnedMissingSecret = true;
      console.warn(
        "[support-widget] Neither VISITOR_COOKIE_SECRET nor AMARSIA_PROJECT_KEY is set; using ephemeral signing key.",
      );
    }
    return FALLBACK_KEY;
  }
  return "development-only-secret-change-before-production";
}

function sign(id: string): string {
  return createHmac("sha256", secret()).update(id).digest("base64url");
}

function readCookie(header: string | null): string | undefined {
  return header
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${COOKIE_NAME}=`))
    ?.slice(COOKIE_NAME.length + 1);
}

function valid(value: string): string | undefined {
  try {
    const [id, signature] = decodeURIComponent(value.trim()).split(".");
    if (!id || !signature || !/^[0-9a-f-]{36}$/i.test(id)) return;
    const expected = Buffer.from(sign(id));
    const received = Buffer.from(signature);
    return expected.length === received.length && timingSafeEqual(expected, received) ? id : undefined;
  } catch {
    return undefined;
  }
}

function isHttpsRequest(request: Request): boolean {
  const forwardedProto = request.headers
    .get("x-forwarded-proto")
    ?.split(",")[0]
    ?.trim()
    .toLowerCase();
  if (forwardedProto) return forwardedProto === "https";
  try {
    return new URL(request.url).protocol === "https:";
  } catch {
    return process.env.NODE_ENV === "production";
  }
}

export type VisitorIdentity = {
  id: string;
  token: string;
  setCookie?: string;
};

const requestVisitors = new WeakMap<Request, VisitorIdentity>();

export function resolveVisitor(request: Request): VisitorIdentity {
  const cached = requestVisitors.get(request);
  if (cached) return cached;

  const current = readCookie(request.headers.get("cookie"));
  const cookieId = current ? valid(current) : undefined;
  if (cookieId) {
    const existing: VisitorIdentity = { id: cookieId, token: `${cookieId}.${sign(cookieId)}` };
    requestVisitors.set(request, existing);
    return existing;
  }

  const headerId = (() => {
    const raw = request.headers.get(VISITOR_HEADER);
    return raw ? valid(raw) : undefined;
  })();

  const embedded = isHttpsRequest(request)
    ? "; SameSite=None; Secure; Partitioned"
    : "; SameSite=Lax";

  if (headerId) {
    const token = `${headerId}.${sign(headerId)}`;
    const resolved: VisitorIdentity = {
      id: headerId,
      token,
      setCookie: `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${MAX_AGE}${embedded}`,
    };
    requestVisitors.set(request, resolved);
    return resolved;
  }

  const nextId = randomUUID();
  const token = `${nextId}.${sign(nextId)}`;
  const created: VisitorIdentity = {
    id: nextId,
    token,
    setCookie: `${COOKIE_NAME}=${encodeURIComponent(token)}; Path=/; HttpOnly; Max-Age=${MAX_AGE}${embedded}`,
  };
  requestVisitors.set(request, created);
  return created;
}

export function responseHeaders(
  visitorOrCookie?: VisitorIdentity | string,
  contentType?: string,
): Headers {
  const headers = new Headers({
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (contentType) headers.set("Content-Type", contentType);
  if (typeof visitorOrCookie === "string") {
    headers.set("Set-Cookie", visitorOrCookie);
  } else if (visitorOrCookie) {
    if (visitorOrCookie.setCookie) headers.set("Set-Cookie", visitorOrCookie.setCookie);
    headers.set("X-Orcha-Visitor-Id", visitorOrCookie.token);
  }
  return headers;
}
