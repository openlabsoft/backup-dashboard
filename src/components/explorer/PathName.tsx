import { useLayoutEffect, useRef, useState } from "react";

// A path on one line. With little room the folders after the disk go first, so that the disk and the last folder stay: E:\…\Project. others: the paths beside it; where one of them ends with the same folder, as many more stay as tell them apart.
export default function PathName({ path, others }: { path: string; others: string[] }) {
  const ref = useRef<HTMLElement>(null), disk = /^([A-Za-z]:\\|\/)?/.exec(path)![0], steps = path.slice(disk.length).split(/(?=[\\/])/), ends = (n: number) => steps.slice(-n).join("");
  const short = (n: number) => (n >= steps.length ? path : `${disk}…${ends(n)}`), same = others.filter((one) => one !== path && one.startsWith(disk));
  let few = 1;
  while (few < steps.length && same.some((one) => one.endsWith(ends(few)))) few++;
  const all = Array.from({ length: steps.length - few + 1 }, (_, i) => short(steps.length - i));
  // At last without the disk, where no other disk has such a folder.
  if (few < steps.length && !others.some((one) => one !== path && one.endsWith(ends(few)))) all.push(`…${ends(few)}`);
  const key = all.join("\n"), [shown, setShown] = useState(0);
  useLayoutEffect(() => {
    const at = ref.current!, pen = document.createElement("canvas").getContext("2d");
    const fit = () => {
      if (!pen) return;
      const { font, letterSpacing } = getComputedStyle(at), ways = key.split("\n"), gap = parseFloat(letterSpacing) || 0;
      pen.font = font;
      const good = ways.findIndex((one) => pen.measureText(one).width + gap * one.length <= at.clientWidth);
      setShown(good < 0 ? ways.length - 1 : good);
    };
    const watch = new ResizeObserver(fit);
    fit();
    watch.observe(at);
    void document.fonts.ready.then(fit);
    return () => watch.disconnect();
  }, [key]);
  return <b ref={ref} data-keep dir="ltr" title={path}>{all[Math.min(shown, all.length - 1)]}</b>;
}
