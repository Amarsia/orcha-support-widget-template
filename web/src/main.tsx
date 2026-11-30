import "@fontsource-variable/inter";
import "./styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { widgetConfig } from "@/config/widget";
import { App } from "./App";

document.title = widgetConfig.name;
const descMeta = document.querySelector('meta[name="description"]');
if (descMeta) descMeta.setAttribute("content", widgetConfig.description);
const iconLink = document.querySelector('link[rel="icon"]');
if (iconLink) iconLink.setAttribute("href", widgetConfig.icon);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
