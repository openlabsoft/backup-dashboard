import type { Level } from "@/lib/types";

// Who is signed in: set before anything of the dashboard is drawn. The server checks every request again.
export const me: { name: string; level: Level; here: boolean; opens: boolean } = { name: "", level: "view", here: false, opens: false };
const ORDER: Level[] = ["view", "edit", "delete", "admin"];
export const may = (level: Level) => ORDER.indexOf(me.level) >= ORDER.indexOf(level);
