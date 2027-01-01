import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { start } from "./i18n";
import { theme } from "./components/theme";
import { watchMotion } from "./components/visible-motion";
import "./globals.css";
import "./glass.css";

// The backup file explorer: a page of its own beside the dashboard, with the same way in.
watchMotion();
theme.start();
await start(); // before anything is written
const [{ default: Backdrop }, { default: Explorer }, { default: SignIn }] = await Promise.all([import("./components/Backdrop"), import("./components/explorer/Explorer"), import("./components/SignIn")]);
createRoot(document.getElementById("root")!).render(<StrictMode><Backdrop /><SignIn><Explorer /></SignIn></StrictMode>);
