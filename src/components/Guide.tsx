import { useRef, useState } from "react";
import { tr } from "@/i18n";
import type { Shape } from "@/lib/file-kind";
import { Shell } from "./Egg";
import FileEgg from "./FileEgg";
import { CLOUDS } from "@/lib/steps";
import { ALSO, TYPE_NAME } from "./kinds";
import { HELP, type Picture } from "./help-data";
import Docked from "./Docked";
import Icon, { Sign } from "./Icon";
import Popup from "./Popup";
import Steady from "./Steady";
import type { TourName } from "./Tour";
import styles from "./Backups.module.css";
import own from "./Guide.module.css";

// Eggs that show what a colour means.
const EGGS: Record<"egg-whole" | "egg-split" | "egg-folder", Shape[]> = { "egg-whole": ["whole"], "egg-split": ["split"], "egg-folder": ["folder"] };
const isEgg = (of: Picture): of is keyof typeof EGGS => of in EGGS;

function SymbolFor({ of }: { of: Picture }) {
  // An egg as the file view draws it, large enough for its size to be read.
  if (of === "egg-inside") return <svg className={own.inside} width="46" height="58" viewBox="-14 -18 28 35.5"><FileEgg shapes={["whole"]} places={[{ id: "folder" }]} nth={0} fresh={false} size={8.5 * 1024 ** 3} /></svg>;
  if (isEgg(of)) return <svg width="22" height="28" viewBox="-15 -21.5 31 39.5"><Shell of={EGGS[of]} /></svg>;
  return <Sign of={of} />;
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
  const results = term ? HELP.map(({ title, items, restore, intro }) => {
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
    const inDocker = ({ docker: d }: NonNullable<typeof restore>) => matches(d.title, d.about, d.needs, ...d.order, d.after, ...d.kinds.flatMap(({ key, name }) => [key, name, services[key]]));
    return {
      title,
      intro,
      items: showAll ? items : items.filter(([, name, meaning]) => matches(name, meaning ?? "")),
      restore: !restore ? undefined : matches(restore.title, restore.procedure) ? restore : inDocker(restore) || steps?.length ? { ...restore, docker: inDocker(restore) ? restore.docker : undefined, steps: steps ?? [] } : undefined,
    };
  }).filter(({ items, restore }) => items.length || restore) : [topic];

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
        {results.map(({ title, items, restore, intro }) => (
          <section key={title}>
            <h3>{title}</h3>
            {intro && <p className={own.intro}>{intro}</p>}
            {restore ? <div className={own.restore}>
              {restore.docker && <section className={own.docker}>
                <h4><Icon type="docker" />{restore.docker.title}</h4>
                <p>{restore.docker.about}</p>
                <dl>
                  <div><dt>지원하는 종류</dt><dd className={own.kinds}>{restore.docker.kinds.map(({ key, name }) => <span key={key}><b>{name}</b><Docked type={key} /></span>)}</dd></div>
                  <div><dt>필요한 것</dt><dd>{restore.docker.needs}</dd></div>
                  <div><dt>순서</dt><dd><ol>{restore.docker.order.map((one) => <li key={one}>{one}</li>)}</ol></dd></div>
                  <div><dt>끝난 뒤</dt><dd>{restore.docker.after}</dd></div>
                </dl>
              </section>}
              {restore.steps.length > 0 && <h4 className={own.part}><Sign of="restore" />{restore.title}</h4>}
              {restore.steps.length > 0 && <div className={own.notice}><p>{restore.procedure}</p></div>}
              {restore.steps.map(({ number, heading, groups }) => (
                <div key={number} className={own.step}>
                  <h4><span>{number}</span>{heading}</h4>
                  <div>
                    {groups.flatMap((group) => group.links.map(({ key, name, href }) => (
                      <p key={key} className={own.address}><b>{name}:</b> <a dir="ltr" href={href} target="_blank" rel="noopener noreferrer">{href}</a>{number === 2 && <Docked type={key} />}</p>
                    )))}
                  </div>
                </div>
              ))}
            </div> : <ul className={items.length > 6 ? own.dense : undefined}>
              {items.map(([picture, name, meaning]) => (
                <li key={name}>
                  <span className={own.icon} data-art={isEgg(picture) || picture === "egg-inside" || undefined} aria-hidden="true"><SymbolFor of={picture} /></span>
                  {meaning ? <p className={own.line}><b><>{name}</>:</b> <>{meaning}</></p> : <div><b>{name}</b></div>}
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
        <Popup broad fits title="도움말" sign="help" onClose={() => setOpen(false)}>
          <Help onStart={() => { setOpen(false); onTour(["start", "card"]); }} />
        </Popup>
      )}
    </>
  );
}
