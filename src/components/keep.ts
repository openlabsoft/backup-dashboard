import { createContext } from "react";

// Saves what is in the form without closing it: a cloud is connected with what is typed now, and the program keeps the connection.
export const Keep = createContext<() => Promise<void>>(async () => {});
