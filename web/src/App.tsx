import { ChevronDown, ChevronUp, Code2 } from "lucide-react";
import { useState } from "react";

import { widgetConfig } from "@/config/widget";
import { EmbedSnippet } from "./components/embed-snippet";
import { SupportWidget, WidgetLogo } from "./components/support-widget";

function resolveParentOrigin(search: string): string | undefined {
  const params = new URLSearchParams(search);
  const selected = params.get("parentOrigin");
  if (!selected) return;
  try {
    const url = new URL(selected);
    return url.protocol === "https:" ||
      (url.protocol === "http:" && /^(localhost|127\.0\.0\.1)$/.test(url.hostname))
      ? url.origin
      : undefined;
  } catch {
    return;
  }
}

function jsEmbedSnippet(origin: string): string {
  const src = origin ? `${origin}/embed.js` : "/embed.js";
  const baseLine = origin ? `\n    baseUrl: "${origin}",` : "";
  return `<script src="${src}" data-auto-init="false"></script>
<script>
  window.OrchaSupport.init({${baseLine}
    position: "bottom-right",
    width: 400,
    height: 600,
    theme: "${widgetConfig.theme}"
  });
</script>`;
}

function iframeEmbedSnippet(origin: string): string {
  const src = origin ? `${origin}/widget` : "/widget";
  return `<iframe
  src="${src}"
  width="400"
  height="600"
  style="border:0; max-width:100%; min-height:420px; border-radius:16px;"
  allow="clipboard-read; clipboard-write"
  title="${widgetConfig.name}"
></iframe>`;
}

export function App() {
  const [embedOpen, setEmbedOpen] = useState(false);
  const pathname = typeof window !== "undefined" ? window.location.pathname : "/";

  if (pathname === "/widget") {
    const parentOrigin = resolveParentOrigin(window.location.search);
    return (
      <div className="h-dvh min-h-0 w-full min-w-0">
        <SupportWidget config={widgetConfig} parentOrigin={parentOrigin} />
      </div>
    );
  }

  const origin = typeof window !== "undefined" ? window.location.origin : "";

  return (
    <main className="flex min-h-dvh flex-col bg-[#f6f6f6] lg:flex-row">
      <section className="order-1 flex min-h-0 flex-1 items-center justify-center p-2.5 pb-20 sm:p-6 sm:pb-20 lg:order-2 lg:p-10">
        <div className="h-[calc(100dvh-96px)] min-h-[440px] w-full max-w-[420px] overflow-hidden rounded-2xl bg-white shadow-[0_8px_40px_rgba(0,0,0,0.12)] sm:h-[min(680px,calc(100dvh-120px))] lg:h-[min(680px,calc(100dvh-64px))] lg:min-h-[480px] lg:max-w-[400px]">
          <SupportWidget config={widgetConfig} />
        </div>
      </section>

      {embedOpen ? (
        <button
          type="button"
          aria-label="Close embed code"
          onClick={() => setEmbedOpen(false)}
          className="fixed inset-0 z-20 bg-black/30 backdrop-blur-[1px] lg:hidden"
        />
      ) : null}

      <aside
        className={
          embedOpen
            ? "fixed inset-x-0 bottom-0 z-30 flex max-h-[82dvh] w-full min-w-0 flex-col overflow-y-auto rounded-t-2xl border-t border-neutral-200 bg-white px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))] shadow-[0_-12px_40px_rgba(0,0,0,0.16)] sm:px-6 lg:static lg:inset-auto lg:z-auto lg:order-1 lg:max-h-none lg:w-[440px] lg:shrink-0 lg:justify-between lg:overflow-visible lg:rounded-none lg:border-t-0 lg:border-r lg:px-8 lg:py-10 lg:shadow-none"
            : "fixed inset-x-0 bottom-0 z-30 flex w-full min-w-0 flex-col border-t border-neutral-200/80 bg-white px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6 lg:static lg:inset-auto lg:z-auto lg:order-1 lg:w-[440px] lg:shrink-0 lg:justify-between lg:border-t-0 lg:border-r lg:px-8 lg:py-10"
        }
      >
        <div className="min-w-0">
          <div className="hidden items-center gap-3 lg:flex">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-white shadow-sm ring-1 ring-black/8">
              <WidgetLogo src={widgetConfig.icon} alt={widgetConfig.name} className="h-full w-full object-cover" />
            </div>
            <div className="min-w-0">
              <h1 className="truncate text-[17px] font-semibold tracking-tight text-neutral-900">
                {widgetConfig.name}
              </h1>
              <p className="truncate text-[12.5px] text-neutral-500">{widgetConfig.description}</p>
            </div>
          </div>

          {embedOpen ? (
            <div className="mb-3 border-b border-neutral-100 pb-4 lg:hidden">
              <EmbedSnippet
                jsCode={jsEmbedSnippet(origin)}
                iframeCode={iframeEmbedSnippet(origin)}
                accent={widgetConfig.accent}
              />
              <p className="mt-4 text-[12px] text-neutral-400">
                Customize name, icon, accent, and prompts in{" "}
                <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px] text-neutral-600">
                  config/widget.ts
                </code>
                .
              </p>
            </div>
          ) : null}

          <div className="hidden lg:mt-8 lg:block lg:border-t lg:border-neutral-100 lg:pt-7">
            <EmbedSnippet
              jsCode={jsEmbedSnippet(origin)}
              iframeCode={iframeEmbedSnippet(origin)}
              accent={widgetConfig.accent}
            />
          </div>

          <button
            type="button"
            onClick={() => setEmbedOpen((open) => !open)}
            aria-expanded={embedOpen}
            className="flex w-full items-center justify-between gap-3 py-0.5 text-left lg:hidden"
          >
            <div className="flex min-w-0 items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-neutral-100 text-neutral-600">
                <Code2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <div className="text-[13.5px] font-semibold text-neutral-900">Embed code</div>
                <div className="truncate text-[12px] text-neutral-500">
                  Add this widget to your site
                </div>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-neutral-200 px-2.5 py-1 text-[12px] font-medium text-neutral-600">
              {embedOpen ? (
                <>
                  Hide <ChevronDown className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  Expand <ChevronUp className="h-3.5 w-3.5" />
                </>
              )}
            </span>
          </button>
        </div>

        <p className="hidden text-[12px] text-neutral-400 lg:mt-8 lg:block">
          Customize name, icon, accent, and prompts in{" "}
          <code className="rounded bg-neutral-100 px-1.5 py-0.5 font-mono text-[11px] text-neutral-600">
            config/widget.ts
          </code>
          .
        </p>
      </aside>
    </main>
  );
}
