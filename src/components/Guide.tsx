import { useRef, useState } from "react";
import { tr } from "@/i18n";
import type { Shape } from "@/lib/file-kind";
import { Shell } from "./Egg";
import { CLOUDS } from "@/lib/steps";
import { ALSO, TYPE_NAME } from "./kinds";
import { HELP, type Picture } from "./help-data";
import Icon, { Sign } from "./Icon";
import Popup from "./Popup";
import Steady from "./Steady";
import type { TourName } from "./Tour";
import styles from "./Backups.module.css";
import own from "./Guide.module.css";

// Eggs that show what a colour means.
const EGGS: Record<Extract<Picture, `egg-${string}`>, Shape[]> = { "egg-whole": ["whole"], "egg-split": ["split"], "egg-folder": ["folder"] };
const isEgg = (of: Picture): of is keyof typeof EGGS => of in EGGS;

function SymbolFor({ of }: { of: Picture }) {
  if (isEgg(of)) return <svg width="22" height="28" viewBox="-15 -21.5 31 39.5"><Shell of={EGGS[of]} /></svg>;
  return <Sign of={of} />;
}

// Static example using the folded card's title and status styles.
function CardPreview() {
  return (
    <div className={`${styles.job} ${own.preview}`} data-kind="folder" inert aria-hidden="true">
      <div className={`${styles.title} ${styles.line}`}>
        <span className={styles.icon}><Icon type="folder" /></span>
        <div className={styles.name}><strong data-keep>Studio 01</strong><div className={styles.soft}>{TYPE_NAME.folder}</div></div>
        <span className={`${styles.pill} ${styles.ok}`}>성공</span>
        <Sign of="down" />
      </div>
    </div>
  );
}

const compact = (text: string) => text.normalize("NFKC").toLowerCase().replace(/\s/g, "");

const services = { ...TYPE_NAME, ...CLOUDS, google: "구글 드라이브" };
const aliases: Record<string, string | undefined> = ALSO;

function Help({ onStart }: { onStart: () => void }) {
  const [topic, select] = useState(HELP[0]);
  const [query, search] = useState("");
  const field = useRef<HTMLInputElement>(null);
  const term = compact(query);
  const words = query.trim().split(/\s+/).map(compact);
  const results = term ? HELP.map(({ title, items, restore, intro, cardPreview }) => {
    const matches = (...parts: string[]) => {
      const text = compact([title, ...parts].map(tr).join(" "));
      return words.every((word) => text.includes(word));
    };
    const steps = restore?.steps.map((step) => ({
      ...step,
      groups: step.groups.map((group) => ({
        title: group.title,
        links: group.links.filter(({ key, name }) => matches(step.heading, group.title, name, key, services[key], aliases[key] ?? "")),
      })).filter((group) => group.links.length),
    })).filter((step) => step.groups.length);
    const showAll = intro && matches(intro);
    return {
      title,
      intro,
      cardPreview: cardPreview && matches(...cardPreview) ? cardPreview : undefined,
      items: showAll ? items : items.filter(([, name, meaning]) => matches(name, meaning ?? "")),
      restore: restore && matches(restore.notice, restore.procedure) ? restore : restore && steps?.length ? { ...restore, steps } : undefined,
    };
  }).filter(({ items, restore, cardPreview }) => items.length || restore || cardPreview) : [topic];

  return (
    <div className={own.guide}>
      <div className={own.search}>
        <Sign of="search" />
        <input type="search" ref={field} value={query} placeholder="도움말 찾기" aria-label="도움말 찾기" onChange={(e) => search(e.target.value)} />
        {query && <button type="button" aria-label="검색어 지우기" onClick={() => { search(""); field.current?.focus(); }}><Sign of="close" /></button>}
      </div>
      <div className={own.menu} role="group" aria-label="도움말 분류">
        {HELP.map((item) => (
          <button type="button" key={item.title} aria-pressed={!term && item === topic} onClick={(e) => {
            select(item);
            search("");
            e.currentTarget.scrollIntoView({ block: "nearest", inline: "nearest" });
          }}><Sign of={item.icon} />{item.title}</button>
        ))}
      </div>
      <div className={own.page} key={term ? query : topic.title} tabIndex={0}>
        {!results.length && <p role="status" className={own.empty}>검색 결과 없음</p>}
        {results.map(({ title, items, restore, intro, cardPreview }) => (
          <section key={title}>
            {(!restore || term) && <h3>{title}</h3>}
            {cardPreview ? <div className={own.example}>{cardPreview.map((line) => <p key={line}>{line}</p>)}<CardPreview /></div> : intro && <p className={own.intro}>{intro}</p>}
            {restore ? <div className={own.restore}>
              <div className={own.notice}><b>{restore.notice}</b><p>{restore.procedure}</p></div>
              {restore.steps.map(({ number, heading, groups }) => (
                <div key={number} className={own.step}>
                  <h4><span>{number}</span>{heading}</h4>
                  {groups.map((group) => (
                    <div key={group.title} role="group" aria-label={group.title}>
                      {group.links.map(({ key, name, href }) => (
                        <a key={key} href={href} target="_blank" rel="noopener noreferrer">{name}</a>
                      ))}
                    </div>
                  ))}
                </div>
              ))}
            </div> : !!items.length && <ul className={items.length > 6 ? own.dense : undefined}>
              {items.map(([picture, name, meaning]) => (
                <li key={name}>
                  <span className={own.icon} data-art={isEgg(picture) || undefined} aria-hidden="true"><SymbolFor of={picture} /></span>
                  <div><b>{name}</b>{meaning && <p>{meaning}</p>}</div>
                </li>
              ))}
            </ul>}
          </section>
        ))}
      </div>
      <footer><button type="button" className={styles.primary} onClick={onStart}><Sign of="run" />튜토리얼 보기</button></footer>
    </div>
  );
}

export default function Guide({ onTour }: { onTour: (names: TourName[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-tour="guide" className={`${styles.quiet} ${styles.bin}`} aria-haspopup="dialog" onClick={() => setOpen(true)}><Sign of="help" /><Steady of={["사용법", "도움말"]} now="도움말" /></button>
      {open && (
        <Popup broad title="도움말" sign="help" onClose={() => setOpen(false)}>
          <Help onStart={() => { setOpen(false); onTour(["start", "card"]); }} />
        </Popup>
      )}
    </>
  );
}
