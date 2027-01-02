import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { start } from "./i18n";
import { still } from "./components/still";
import { pageWidth } from "./components/page-width";
import { theme } from "./components/theme";
import { watchMotion } from "./components/visible-motion";
import "./globals.css";
import "./glass.css";

watchMotion();
theme.start();
pageWidth.start();
still();
await start(); // before anything is written
const [{ default: Backdrop }, { default: Backups }, { default: SignIn }] = await Promise.all([import("./components/Backdrop"), import("./components/Backups"), import("./components/SignIn")]);
createRoot(document.getElementById("root")!).render(<StrictMode><Backdrop /><SignIn><Backups /></SignIn></StrictMode>);
