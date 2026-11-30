import type { MiddlewareHandler } from "hono";

import { resolveVisitor } from "@/server/lib/visitor";

function allowedFrameAncestors(): string {
  const configured = process.env.WIDGET_ALLOWED_ORIGINS?.trim();
  if (!configured) return "*";
  const origins = configured.split(",").flatMap((value) => {
    try {
      const url = new URL(value.trim());
      return url.protocol === "https:" ||
        (url.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(url.hostname))
        ? [url.origin]
        : [];
    } catch {
      return [];
    }
  });
  return origins.length ? origins.join(" ") : "'none'";
}

export const widgetCspMiddleware: MiddlewareHandler = async (c, next) => {
  await next();
  const visitor = resolveVisitor(c.req.raw);
  if (visitor.setCookie) {
    c.header("Set-Cookie", visitor.setCookie);
  }
  c.header(
    "Content-Security-Policy",
    `default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; connect-src 'self'; font-src 'self'; frame-ancestors ${allowedFrameAncestors()}; base-uri 'none'; form-action 'self'`,
  );
  c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  c.header("X-Content-Type-Options", "nosniff");
};
