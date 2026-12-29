import { AsyncLocalStorage } from "node:async_hooks";

// Who asked for what is going on right now: the member whose request it is, also for a backup that was started by it and runs long after. Empty: nobody, the program did it by itself.
const store = new AsyncLocalStorage<string>();
export const as = <T>(name: string, work: () => T): T => store.run(name, work);
export const actor = () => store.getStore() ?? "";
