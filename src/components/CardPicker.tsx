import { PAGE } from "@/lib/pages";
import type { JobType, PcView } from "@/lib/types";
import { OURS } from "@/lib/virtual-id";
import { explain } from "./explain";
import Icon from "./Icon";
import { nameOf, TYPE_NAME } from "./kinds";
import { pcNameOf } from "./me";
import { askAll, type Crowd } from "./virtual-line";
import { Fragment, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { tr } from "@/i18n";
import PageNumbers from "./PageNumbers";
import styles from "./CardPicker.module.css";

// icon, more: what stands before and after the name of one that is no card.
export type Choice = { id: string; name: string; type?: JobType; pc?: string; pcName?: string; icon?: React.ReactNode; more?: React.ReactNode; group?: string }; // group: what stands above the first one of several
// crowd: the virtual cards that can be chosen as well. Only those that are looked at are here.
type Props = { crowd?: Crowd; quiet?: boolean; cards: Choice[]; value: string; empty?: string; className?: string; onPick: (id: string, choice?: Choice) => void };

const PER_PAGE = 15;
const byPc = (cards: Choice[]) => Map.groupBy(cards, (card) => card.pcName ? card.pc ?? "" : "");

type Named = { cards: { id: string; name: string; type: JobType; pc?: string }[] };
// The names of the virtual cards from the how manyth on to another one.
function useFar(crowd: Crowd | undefined, from: number, to: number): Map<number, Choice> {
  const of = crowd ? `${crowd.hide} ${crowd.many}` : "", [known, setKnown] = useState<{ of: string; all: Map<number, Choice> }>({ of, all: new Map() }), all = known.of === of ? known.all : EMPTY;
  const wants = crowd && to > from ? [...new Set([from, Math.min(to, crowd.many) - 1].map((n) => Math.floor(n / PAGE) * PAGE))].filter((at) => !all.has(at)).join() : "";
  useEffect(() => {
    if (!crowd || !wants) return;
    let left = false;
    for (const at of wants.split(",").map(Number)) void askAll<Named>(`/api/cards/names?at=${at}`, crowd).then(({ cards }) => {
      if (!left) setKnown((had) => ({ of, all: new Map([...(had.of === of ? had.all : []), ...cards.map((one, i): [number, Choice] => [at + i, { id: one.id, name: nameOf(one as Parameters<typeof nameOf>[0]), type: one.type, pc: one.pc, pcName: pcNameOf(one.pc) }])]) }));
    }, () => {});
    return () => { left = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only which ones they are
  }, [of, wants]);
  return all;
}
const EMPTY = new Map<number, Choice>();

// What kind of backup it is. One without a name of its own is called after its kind already.
const kindOf = ({ name, type }: Choice) => type && TYPE_NAME[type] !== name ? TYPE_NAME[type] : "";
const Kind = ({ of }: { of?: Choice }) => of?.icon ? of.icon : of?.type ? <i className={styles.icon} data-kind={of.type} aria-hidden="true"><Icon type={of.type} /></i> : null;

// Keeps an open list under its field, or above it where there is more room, until what it returns is called.
export function keepUnder(field: HTMLElement, box: HTMLElement, least: number) {
  const position = () => {
    const r = field.getBoundingClientRect(), above = r.top, below = innerHeight - r.bottom;
    const viewport = document.documentElement.offsetWidth, edge = field.closest("section")?.getBoundingClientRect().right ?? viewport;
    const width = Math.min(Math.max(r.width, least), viewport - 16), last = (edge - width > 8 ? Math.min(edge, viewport) : viewport) - width - 8; // a wide one does not stick out of its box
    const left = getComputedStyle(field).direction === "rtl" ? r.right - width : r.left;
    box.style.width = `${width}px`;
    box.style.left = `${Math.max(8, Math.min(left, last))}px`;
    box.style.maxHeight = `${Math.max(0, Math.max(above, below) - 12)}px`;
    box.style.top = `${below >= box.offsetHeight + 12 || below >= above ? r.bottom + 4 : r.top - box.offsetHeight - 4}px`;
  };
  position();
  addEventListener("resize", position);
  addEventListener("scroll", position, true);
  return () => { removeEventListener("resize", position); removeEventListener("scroll", position, true); };
}

// The list that opens: the native one cannot show the kinds.
// no: why it does not open; least: how wide the list is at least, in px.
// top: what stands above the list and chooses what is in it; filter: another word for each of these choices; most: how many there are without one; none: what is said when nothing is left.
type Above = { top?: React.ReactNode; filter?: string; most?: number; none?: string; onOpen?: () => void };
export function Paged({ top, filter, most = 0, none, onOpen, crowd, cards: choices, value, empty, title, quiet, no, least = 280, onPick, label }: Props & { title: string; label: string; no?: string | false; least?: number } & Above) {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null), menu = useRef<HTMLDivElement>(null), list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [cursor, setCursor] = useState<number | null>(null), typed = useRef({ text: "", at: 0 });
  const [last, setLast] = useState<{ id: string; at: number }>(); // the virtual one that was chosen
  const own = useMemo(() => open ? (choices.some((item) => item.pcName) ? [...byPc(choices).values()].flat() : choices) : [], [choices, open]), many = open ? own.length + (crowd?.many ?? 0) : 0;
  const [listed, setListed] = useState(filter);
  if (listed !== filter) { setListed(filter); setCursor(open ? (filter?.trim() ? 0 : null) : null); }
  const first = empty === undefined ? 0 : -1;
  const active = Math.max(first, Math.min(cursor ?? (last?.id === value ? last.at : own.findIndex((card) => card.id === value)), many - 1));
  const page = Math.floor(Math.max(0, active) / PER_PAGE) + 1;
  const start = (page - 1) * PER_PAGE, far = useFar(open ? crowd : undefined, Math.max(0, start - own.length), start + PER_PAGE - own.length);
  const cardAt = (index: number): Choice | undefined => own[index] ?? far.get(index - own.length), shown = Array.from({ length: Math.max(0, Math.min(PER_PAGE, many - start)) }, (_, i) => cardAt(start + i));

  useLayoutEffect(() => open ? keepUnder(trigger.current!, menu.current!, least) : undefined, [open, least, many]);

  useLayoutEffect(() => {
    if (open) list.current!.scrollTop = 0;
  }, [open, page]);
  useLayoutEffect(() => {
    if (!open || active < 0 || !many) return;
    const box = list.current!, item = box.querySelector<HTMLElement>("[data-active]")!;
    const row = item.getBoundingClientRect(), area = box.getBoundingClientRect();
    if (row.bottom > area.bottom) box.scrollTop += row.bottom - area.bottom;
    else if (row.top < area.top) box.scrollTop += row.top - area.top;
  }, [open, active, many]);

  const choose = (index: number) => {
    const card = cardAt(index);
    if (index >= 0 && !card) return; // not here yet
    if (card) setLast({ id: card.id, at: index });
    menu.current!.hidePopover();
    trigger.current!.focus({ preventScroll: true });
    onPick(card?.id ?? "", card);
  };
  function key(e: React.KeyboardEvent) {
    const down = e.key === "ArrowDown", up = e.key === "ArrowUp";
    const inside = e.target instanceof Element && e.target !== trigger.current; // in what stands above the list, or in the page numbers
    if (inside && !(down || up || e.key === "Escape" || e.key === "Enter" && e.target instanceof HTMLInputElement)) return;
    if (e.key === "Tab" && open && top) return;
    if (e.key === "Enter" && inside) { if (many) choose(Math.max(0, active)); e.preventDefault(); return; }
    if (e.key === "Tab" && open) { menu.current!.hidePopover(); return; }
    if (!open) {
      if (!down && !up) return;
      if (no) { explain(trigger.current!, no); e.preventDefault(); return; }
      menu.current!.showPopover();
    } else if (down || up) setCursor(Math.max(first, Math.min(many - 1, active + (down ? 1 : -1))));
    else if (e.key === "Home") setCursor(first);
    else if (e.key === "End") setCursor(many - 1);
    else if (e.key === "Escape") {
      menu.current!.hidePopover();
      trigger.current!.focus({ preventScroll: true });
    } else if (top && e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.altKey && !e.metaKey) { menu.current!.querySelector("input")?.focus(); return; } // it is typed there
    else if (e.key.length === 1 && !e.ctrlKey && !e.altKey && !e.metaKey && (e.key !== " " || e.timeStamp - typed.current.at < 700)) { // the first letters of a name
      const text = (e.timeStamp - typed.current.at < 700 ? typed.current.text : "") + e.key.toLowerCase(), from = text.length > 1 ? active : active + 1;
      typed.current = { text, at: e.timeStamp };
      const found = own.map((_, i) => (Math.max(0, from) + i) % own.length).find((i) => own[i].name.toLowerCase().startsWith(text));
      if (found !== undefined) setCursor(found);
    } else if ((e.key === "Enter" || e.key === " ") && e.target === trigger.current) choose(active);
    else return;
    e.preventDefault();
    e.stopPropagation();
  }
  const option = (index: number, name: string, card = index < 0 ? undefined : cardAt(index), kind = card ? kindOf(card) : "") => (
    <span id={`${id}-${index}`} role="option" aria-label={card?.more ? undefined : [name, tr(kind), card?.pcName && `[${card.pcName}]`].filter(Boolean).join(" ")} aria-selected={index < 0 ? !value : value === card?.id} data-more={card?.more ? "" : undefined} data-active={active === index || undefined}
      data-index={index}><Kind of={card} /><bdi>{name}</bdi>{kind && <small>{kind}</small>}{card?.more}</span>
  );
  return <>
    <span id={`${id}-value`} hidden>{title}</span>
    <button type="button" className={styles.trigger} ref={trigger} role="combobox" aria-label={label} title={quiet ? undefined : title}
      popoverTarget={no ? undefined : id} onClick={no ? (e) => explain(e.currentTarget, no) : undefined} aria-describedby={`${id}-value`} aria-controls={`${id}-list`} aria-expanded={open} aria-activedescendant={open ? `${id}-${active}` : undefined} onKeyDown={key} />
    <div id={id} ref={menu} popover="auto" className={styles.menu} onKeyDown={key} onMouseDown={(e) => { if (!(e.target instanceof HTMLInputElement)) e.preventDefault(); }}
      onBlur={(e) => { const to = e.relatedTarget; if (top && to && to !== trigger.current && !e.currentTarget.contains(to)) e.currentTarget.hidePopover(); }}
      onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
      onToggle={(e) => {
        const opening = e.newState === "open";
        if (opening) { setCursor(null); onOpen?.(); }
        setOpen(opening);
      }}>
      {open && <>
        {top}
        <div id={`${id}-list`} role="listbox" aria-label={label} className={styles.options} onClick={(e) => {
          const item = (e.target as Element).closest<HTMLElement>("[data-index]");
          if (item) choose(Number(item.dataset.index));
        }}>
          {empty !== undefined && option(-1, empty)}
          <div ref={list} className={styles.rows} data-paged={Math.max(many, most) > PER_PAGE || undefined}>
            {!many && none && <p className={styles.none} role="status">{none}</p>}
            {shown.map((card, i) => (
              <Fragment key={card?.id ?? i}>
                {card?.pcName && (!i || card.pc !== shown[i - 1]?.pc) && <strong>{card.pcName}</strong>}
                {card?.group && (!i || card.group !== shown[i - 1]?.group) && <strong data-group>{card.group}</strong>}
                {option(start + i, card?.name ?? "\u00a0")}
              </Fragment>
            ))}
          </div>
        </div>
        <PageNumbers page={page} pages={Math.ceil(many / PER_PAGE)} onPage={(n) => setCursor((n - 1) * PER_PAGE)} />
      </>}
    </div>
  </>;
}

// The native field still draws the selected PC. A paged menu replaces only its open list.
export function PcPicker({ list, value, onPick, className }: { list: PcView[]; value: string | null; onPick: (pc: string | null) => void; className: string }) {
  const choices = useMemo(() => list.map(({ id, name }) => ({ id: `pc:${id}`, name: id ? name : `${name} (이 PC)` })), [list]);
  const current = value === null ? "" : `pc:${value}`;
  const choose = (id: string) => onPick(id ? id.slice(3) : null);
  if (choices.length <= PER_PAGE) return (
    <select className={className} aria-label="PC" value={current} onChange={(e) => choose(e.target.value)}>
      <option value="">전체 PC</option>
      {choices.map((one) => <option key={one.id} value={one.id}>{one.name}</option>)}
    </select>
  );
  const title = choices.find((pc) => pc.id === current)?.name ?? "전체 PC";
  return (
    <span className={styles.pcField} data-pc-picker>
      <select className={className} inert aria-hidden="true" tabIndex={-1}><option>{title}</option></select>
      <Paged label="PC" cards={choices} title={title} quiet value={current} empty="전체 PC" onPick={choose} />
    </span>
  );
}

export default function CardPicker({ crowd, quiet, cards: given, value, empty, className = "", onPick: tell }: Props) {
  const [picked, setPicked] = useState<Choice>(); // its name is not known otherwise when it is a virtual one
  const onPick: Props["onPick"] = (id, choice) => { setPicked(choice); tell(id, choice); };
  const paged = given.length + (crowd?.many ?? 0) > PER_PAGE, few = useFar(paged ? undefined : crowd, 0, PER_PAGE);
  const own = crowd ? given.filter(({ id }) => !id.startsWith(OURS)) : given, cards = [...own, ...(paged ? [] : few.values())];
  const current = given.find((card) => card.id === value) ?? cards.find((card) => card.id === value) ?? (picked?.id === value ? picked : undefined);
  const name = current?.name ?? empty ?? "", kind = current ? kindOf(current) : "";
  const pc = current?.pcName;
  const title = [name, tr(kind), pc && `[${pc}]`].filter(Boolean).join(" ");
  return (
    <span className={`${styles.field} ${className}`} data-grouped={!!crowd || cards.some((c) => c.pcName) || undefined}>
      <span className={styles.caption} aria-hidden="true">
        <Kind of={current} />
        <bdi>{name}</bdi>
        {kind && <small>{kind}</small>}
        {pc && <span className={styles.pc}><bdi>{`[${pc}]`}</bdi></span>}
      </span>
      <Paged label="백업 카드" crowd={paged ? crowd : undefined} cards={cards} title={title} quiet={quiet} value={value} empty={empty} onPick={onPick} />
    </span>
  );
}
