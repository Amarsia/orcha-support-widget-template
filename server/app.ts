import { existsSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono, type Context } from "hono";
import type { AgentContentInput, MessageContentInput } from "orchajs";

import { widgetConfig } from "@/config/widget";
import type { ChatAttachment } from "@/server/lib/chat";
import { applyHtmlMeta, requestOrigin } from "@/server/lib/html-meta";
import { consumeRateLimit } from "@/server/lib/rate-limit";
import { ConfigurationError, getAssistant } from "@/server/lib/server";
import {
  attachmentFromStoredFilePath,
  resolveVisitorUpload,
  saveVisitorUpload,
  UploadError,
} from "@/server/lib/uploads";
import { resolveVisitor, responseHeaders } from "@/server/lib/visitor";
import { widgetCspMiddleware } from "@/server/middleware/widget-csp";
import { embedScriptResponse } from "@/server/routes/embed";

const encoder = new TextEncoder();
const event = (value: unknown) => encoder.encode(`${JSON.stringify(value)}\n`);

type AttachmentInput = { id?: unknown };

type HistoryContentPart = {
  type?: string;
  text?: string;
  filePath?: string;
  fileUri?: string;
  mimeType?: string;
};

export const app = new Hono();

app.onError((error, c) => {
  console.error("[support-widget] Unhandled request error:", error);
  if (c.req.path.startsWith("/api/")) {
    return c.json({ error: "Internal server error." }, 500);
  }
  return c.text("Internal Server Error", 500);
});

app.get("/healthz", (c) => c.json({ ok: true }));

app.get("/embed.js", () => embedScriptResponse());

app.get("/api/config", () =>
  Response.json(widgetConfig, {
    headers: {
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "public, max-age=300",
      "X-Content-Type-Options": "nosniff",
    },
  }),
);

app.post("/api/chat", async (c) => {
  const visitor = resolveVisitor(c.req.raw);
  const rate = consumeRateLimit(visitor.id);
  if (!rate.allowed) {
    const headers = responseHeaders(visitor);
    headers.set("Retry-After", String(rate.retryAfter));
    return Response.json(
      { error: "Too many messages. Please wait a moment." },
      { status: 429, headers },
    );
  }

  let body: { message?: unknown; sessionId?: unknown; attachments?: unknown };
  try {
    body = (await c.req.json()) as typeof body;
  } catch {
    return Response.json(
      { error: "Request body must be valid JSON." },
      { status: 400, headers: responseHeaders(visitor) },
    );
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  const sessionId = typeof body.sessionId === "string" ? body.sessionId.trim() : "";
  const rawAttachments = Array.isArray(body.attachments)
    ? (body.attachments as AttachmentInput[])
    : [];

  if (message.length > 10_000) {
    return Response.json(
      { error: "Message must be at most 10,000 characters." },
      { status: 400, headers: responseHeaders(visitor) },
    );
  }
  if (rawAttachments.length > 10) {
    return Response.json(
      { error: "At most 10 attachments can be sent per message." },
      { status: 400, headers: responseHeaders(visitor) },
    );
  }
  if (!message && rawAttachments.length === 0) {
    return Response.json(
      { error: "Please enter a message or attach a file." },
      { status: 400, headers: responseHeaders(visitor) },
    );
  }

  try {
    const contentItems: MessageContentInput[] = [];
    let firstFileName = "";

    for (const item of rawAttachments) {
      const id = typeof item?.id === "string" ? item.id.trim() : "";
      if (!id) {
        return Response.json(
          { error: "Invalid attachment reference." },
          { status: 400, headers: responseHeaders(visitor) },
        );
      }
      const { meta, filePath } = await resolveVisitorUpload(visitor.id, id);
      if (!firstFileName) firstFileName = meta.name;
      contentItems.push({
        type: "file",
        filePath,
        mimeType: meta.mimeType,
      });
    }

    if (message) {
      contentItems.push({ type: "text", text: message });
    }

    const content: AgentContentInput =
      rawAttachments.length === 0 && message ? message : contentItems;

    const assistant = getAssistant();
    if (sessionId) {
      const session = await assistant.get(sessionId);
      if (session.metadata.visitorId !== visitor.id) {
        return Response.json(
          { error: "Conversation not found." },
          { status: 404, headers: responseHeaders(visitor) },
        );
      }
    }

    const sessionLabelSource = message || `Attachment: ${firstFileName}`;
    const execution = sessionId
      ? assistant.resume(sessionId, { content })
      : assistant.run({
          content,
          name:
            sessionLabelSource.length > 52
              ? `${sessionLabelSource.slice(0, 49)}…`
              : sessionLabelSource,
          metadata: { visitorId: visitor.id },
        });

    let closed = false;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        const write = (value: unknown) => {
          if (!closed) controller.enqueue(event(value));
        };
        write({ type: "session", sessionId: execution.sessionId });
        void (async () => {
          try {
            for await (const snapshot of execution.stream) write({ type: "snapshot", snapshot });
            write({ type: "result", result: await execution.result });
          } catch (error) {
            write({
              type: "error",
              error: error instanceof Error ? error.message : "Response failed.",
            });
          } finally {
            if (!closed) controller.close();
          }
        })();
      },
      cancel() {
        closed = true;
      },
    });
    const headers = responseHeaders(visitor, "application/x-ndjson; charset=utf-8");
    headers.set("Cache-Control", "no-cache, no-store, no-transform");
    headers.set("X-Accel-Buffering", "no");
    headers.set("Connection", "keep-alive");
    return new Response(stream, { headers });
  } catch (error) {
    if (error instanceof UploadError) {
      return Response.json(
        { error: error.message },
        { status: error.status, headers: responseHeaders(visitor) },
      );
    }
    return Response.json(
      {
        error:
          error instanceof ConfigurationError
            ? error.message
            : "The assistant could not be started.",
      },
      {
        status: error instanceof ConfigurationError ? 503 : 500,
        headers: responseHeaders(visitor),
      },
    );
  }
});

app.get("/api/sessions", async (c) => {
  const visitor = resolveVisitor(c.req.raw);
  try {
    const sessions = await getAssistant().list({
      page: 1,
      pageSize: 50,
      metadata: { visitorId: visitor.id },
    });
    return Response.json(sessions, { headers: responseHeaders(visitor) });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof ConfigurationError
            ? error.message
            : "Conversations could not be loaded.",
      },
      {
        status: error instanceof ConfigurationError ? 503 : 500,
        headers: responseHeaders(visitor),
      },
    );
  }
});

app.get("/api/sessions/:sessionId", async (c) => {
  const visitor = resolveVisitor(c.req.raw);
  const sessionId = c.req.param("sessionId");
  if (!/^ses_[\w-]+$/.test(sessionId)) {
    return Response.json(
      { error: "Invalid conversation ID." },
      { status: 400, headers: responseHeaders(visitor) },
    );
  }
  try {
    const assistant = getAssistant();
    const session = await assistant.get(sessionId);
    if (session.metadata.visitorId !== visitor.id) {
      return Response.json(
        { error: "Conversation not found." },
        { status: 404, headers: responseHeaders(visitor) },
      );
    }
    const history = await assistant.history(sessionId, { page: 1, pageSize: 100 });

    const items = await Promise.all(
      (history.items ?? []).map(async (item) => {
        if (item.type !== "message" || !Array.isArray(item.content)) return item;
        const attachments: ChatAttachment[] = [];
        const textParts: HistoryContentPart[] = [];

        for (const rawPart of item.content as HistoryContentPart[]) {
          if (!rawPart || typeof rawPart !== "object") continue;
          if (rawPart.type === "file" && typeof rawPart.filePath === "string") {
            attachments.push(
              await attachmentFromStoredFilePath(
                visitor.id,
                rawPart.filePath,
                typeof rawPart.mimeType === "string"
                  ? rawPart.mimeType
                  : "application/octet-stream",
              ),
            );
          } else if (
            (rawPart.type === "image" || rawPart.type === "url") &&
            typeof rawPart.fileUri === "string"
          ) {
            attachments.push({
              name: rawPart.fileUri.split("/").pop() || "Attachment",
              mimeType:
                typeof rawPart.mimeType === "string"
                  ? rawPart.mimeType
                  : "application/octet-stream",
              url: rawPart.fileUri,
            });
          } else {
            textParts.push(rawPart);
          }
        }

        return {
          ...item,
          content: textParts,
          ...(attachments.length > 0 ? { attachments } : {}),
        };
      }),
    );

    return Response.json({ ...history, items }, { headers: responseHeaders(visitor) });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof ConfigurationError ? error.message : "Conversation could not be loaded.",
      },
      {
        status: error instanceof ConfigurationError ? 503 : 404,
        headers: responseHeaders(visitor),
      },
    );
  }
});

app.post("/api/uploads", async (c) => {
  const visitor = resolveVisitor(c.req.raw);
  const rate = consumeRateLimit(visitor.id);
  if (!rate.allowed) {
    return Response.json(
      { error: "Too many uploads. Please wait a moment." },
      { status: 429, headers: responseHeaders(visitor) },
    );
  }

  let formData: FormData;
  try {
    formData = await c.req.formData();
  } catch {
    return Response.json(
      { error: "Expected multipart/form-data request." },
      { status: 400, headers: responseHeaders(visitor) },
    );
  }

  const file = formData.get("file");
  if (!(file instanceof File)) {
    return Response.json(
      { error: "No file provided." },
      { status: 400, headers: responseHeaders(visitor) },
    );
  }

  try {
    const meta = await saveVisitorUpload(visitor.id, file);
    return Response.json(
      {
        id: meta.id,
        name: meta.name,
        mimeType: meta.mimeType,
        size: meta.size,
        url: `/api/uploads/${encodeURIComponent(meta.id)}`,
      },
      { headers: responseHeaders(visitor) },
    );
  } catch (error) {
    const status = error instanceof UploadError ? error.status : 500;
    const message = error instanceof Error ? error.message : "Could not upload file.";
    return Response.json({ error: message }, { status, headers: responseHeaders(visitor) });
  }
});

app.get("/api/uploads/:fileId", async (c) => {
  const fileId = c.req.param("fileId");
  const visitor = resolveVisitor(c.req.raw);

  try {
    const { meta, filePath } = await resolveVisitorUpload(visitor.id, fileId);
    const bytes = await readFile(filePath);
    const headers = responseHeaders(visitor, meta.mimeType);
    const encodedName = encodeURIComponent(meta.name);
    headers.set("Content-Disposition", `inline; filename*=UTF-8''${encodedName}`);
    headers.set("Content-Length", String(bytes.byteLength));
    return new Response(bytes, { headers });
  } catch (error) {
    const status = error instanceof UploadError ? error.status : 404;
    const message = error instanceof Error ? error.message : "Attachment not found.";
    return Response.json({ error: message }, { status, headers: responseHeaders(visitor) });
  }
});

app.use("/widget", widgetCspMiddleware);

const clientRoot = path.resolve(process.cwd(), "dist", "client");
const indexPath = path.join(clientRoot, "index.html");

if (process.env.NODE_ENV === "production" && existsSync(indexPath)) {
  const indexHtml = readFileSync(indexPath, "utf8");
  const renderAppHtml = (c: Context) => {
    const visitor = resolveVisitor(c.req.raw);
    if (visitor.setCookie) c.header("Set-Cookie", visitor.setCookie);
    c.header("X-Orcha-Visitor-Id", visitor.token);
    c.header("Cache-Control", "no-store");
    return c.html(
      applyHtmlMeta(indexHtml, {
        title: widgetConfig.name,
        description: widgetConfig.description,
        icon: widgetConfig.icon,
        origin: requestOrigin(c.req.raw),
      }),
    );
  };
  app.use("/assets/*", async (c, next) => {
    await next();
    if (c.res.ok) c.header("Cache-Control", "public, max-age=31536000, immutable");
  });
  app.use("/*", async (c, next) => {
    await next();
    if (c.req.path.startsWith("/api/") || c.req.path.startsWith("/assets/")) return;
    if (c.res.headers.get("Content-Type")?.includes("text/html")) {
      c.header("Cache-Control", "no-store");
    } else if (c.res.ok && !c.res.headers.has("Cache-Control")) {
      c.header("Cache-Control", "public, max-age=86400");
    }
  });
  app.get("/", renderAppHtml);
  app.get("/index.html", renderAppHtml);
  app.use("/*", serveStatic({ root: "./dist/client" }));
  app.get("*", renderAppHtml);
}
