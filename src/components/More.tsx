import { useEffect, useRef } from "react";

// At the end of a long list that only has its first part in the page: as soon as it comes into sight, there is more.
export default function More({ onMore }: { onMore: () => void }) {
  const end = useRef<HTMLElement>(null);
  const tell = useRef(onMore);
  useEffect(() => { tell.current = onMore; });
  useEffect(() => {
    const watch = new IntersectionObserver((all) => { if (all.some((one) => one.isIntersecting)) tell.current(); });
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, []);
  return <i ref={end} aria-hidden="true" style={{ flex: "none", display: "block", width: 1, height: 1 }} />;
}
