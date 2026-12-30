import { useRef, useState } from "react";
import { TIME } from "./slide";

// A list in which something new unfolds, and what is taken out folds away before it is gone.
export function useComing<T extends { id: string }>(all: T[], onGone: (id: string) => void) {
  const [before] = useState(() => new Set(all.map((one) => one.id)));
  const [going, setGoing] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout>[]>([]);
  return {
    list: all.map((one) => ({ ...one, gone: going.includes(one.id) })),
    isNew: (id: string) => !before.has(id),
    drop: (id: string) => {
      setGoing((now) => [...now, id]);
      timer.current.push(setTimeout(() => { setGoing((now) => now.filter((one) => one !== id)); onGone(id); }, TIME * 2));
    },
  };
}
