import { createContext } from "react";
import type { FileSource, JobView } from "@/lib/types";

// Saves what is in the form without closing it: a cloud is connected with what is typed now, and the program keeps the connection.
export const Keep = createContext<() => Promise<void>>(async () => {});
// The backup whose settings are open, as it is now and not as it was when they were opened.
export const Live = createContext<JobView | undefined>(undefined);
// Opens the window that tests one backup file. at: of which backup.
export const Drill = createContext<((job: JobView, at: string, source?: FileSource) => void) | undefined>(undefined);
