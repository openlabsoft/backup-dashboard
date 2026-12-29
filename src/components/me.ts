import type { Level, System } from "@/lib/types";

// stay: the administrator was just chosen and wants the dashboard to start with the PC.
// Who is signed in: set before anything of the dashboard is drawn. The server checks every request again.
export const me: { name: string; level: Level; here: boolean; opens: boolean; system: System; stay?: boolean } = { name: "", level: "view", here: false, opens: false, system: "windows" };

// The names and examples of the PC that the dashboard runs on.
export const exe = (name: string) => (me.system === "windows" ? `${name}.exe` : name);
export const forPc = (windows: string, others: string) => (me.system === "windows" ? windows : others);
const ORDER: Level[] = ["view", "edit", "delete", "admin"];
export const may = (level: Level) => ORDER.indexOf(me.level) >= ORDER.indexOf(level);
