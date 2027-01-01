import { memo, useEffect, useMemo, useState } from "react";
import { language, tr } from "@/i18n";
import type { PcView } from "@/lib/types";
import { Sign } from "./Icon";
import look from "./Pcs.module.css";
import PageNumbers from "./PageNumbers";
import Rows from "./Rows";
import styles from "./Connections.module.css";

const PER_PAGE = 10;
const keyOf = (pc: PcView) => pc.id;
const clock = new Intl.DateTimeFormat(language, { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const date = new Intl.DateTimeFormat(language, { month: "short", day: "numeric" });
const full = new Intl.DateTimeFormat(language, { year: "numeric", month: "short", day: "numeric" });

function when(value: string, now: Date) {
  const at = new Date(value);
  if (!Number.isFinite(at.getTime())) return "";
  const day = at.toDateString() === now.toDateString() ? tr("오늘")
    : at.getFullYear() !== now.getFullYear() ? full.format(at)
    : language === "ko" ? at.getMonth() + 1 + "/" + at.getDate() : date.format(at);
  const stamp = day + " " + clock.format(at);
  return language === "ko" ? `${stamp}에 끊김` : stamp;
}

export default memo(function Connections({ list, cut }: { list: PcView[]; cut?: (id: string) => React.ReactNode }) {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const next = new Date();
    const timer = setTimeout(() => setNow(new Date()), next.setHours(24, 0, 0, 0) - Date.now());
    return () => clearTimeout(timer);
  }, [now]);
  const ordered = useMemo(() => [...list.filter((p) => !p.online), ...list.filter((p) => p.online)], [list]);
  const [page, setPage] = useState(1);
  const pages = cut ? Math.max(1, Math.ceil(ordered.length / PER_PAGE)) : 1;
  if (page > pages) setPage(pages);
  const shown = pages > 1 ? ordered.slice((page - 1) * PER_PAGE, page * PER_PAGE) : ordered;
  return (
    <section className={cut ? styles.connections + " " + look.linked : styles.connections} data-manage={!!cut || undefined} data-paged={pages > 1 || undefined}>
      {cut ? <h4><Sign of="link" />연결된 일꾼</h4> : <h2>PC 연결</h2>}
      <Rows items={shown} keyOf={keyOf}>{({ id, name, online, disconnectedAt }) => (
        <li key={id}>
          <b><span data-keep>{name}</span>{!id && <span>(이 PC)</span>}</b>
          <span className={styles.state} data-online={online}>{online ? "연결됨" : "연결 끊김"}</span>
          <span className={styles.when}>{!online && disconnectedAt && when(disconnectedAt, now)}</span>
          {id && cut?.(id)}
        </li>
      )}</Rows>
      {pages > 1 && <PageNumbers page={page} pages={pages} onPage={setPage} />}
    </section>
  );
});
