import styles from "./Look.module.css";
import type { Picture } from "./pictures";

// The picture of one step: a screen as it is, or a drawing of it.
export default function Look({ of }: { of: Picture }) {
  if ("shot" in of) return <img className={styles.shot} src={of.shot} alt="" loading="lazy" />;
  const { menu, on, title, tabs, tab, fill, tick, press, rows } = of;
  const hasMenu = menu ? 1 : 0, hasTab = tabs ? 1 : 0;
  const many = hasMenu + hasTab + (tick?.length ? 1 : 0) + (press ? 1 : 0) > 1;
  const first = hasMenu + hasTab;
  const mark = (n: number) => <i className={styles.mark}>{many ? n : ""}</i>;
  return (
    <div className={styles.screen}>
      <div className={styles.bar}><i /><i /><i /></div>
      <div className={styles.page}>
        {menu && <ul className={styles.menu}>{menu.map((name, i) => <li key={name} className={i === on ? styles.on : undefined}>{i === on && mark(1)}{name}</li>)}</ul>}
        <div className={styles.main}>
          <b>{title}</b>
          {tabs && <p className={styles.tabs}>{tabs.map((name, i) => <span key={name} className={i === tab ? styles.on : undefined}>{i === tab && mark(1 + hasMenu)}{name}</span>)}</p>}
          {fill?.map(([name, value]) => <p key={name} className={styles.fill}><small>{name}</small><span>{value}</span></p>)}
          {tick && <div className={styles.ticks}>{mark(first + 1)}{tick.map((name) => <p key={name}><i aria-hidden="true" />{name}</p>)}</div>}
          {rows?.map(([name, value, into]) => <p key={name} className={styles.row}><small>{name}</small><span data-keep>{value}</span><em>{`복사 → ${into} 칸`}</em></p>)}
          {press && <span className={styles.press}>{mark(first + (tick ? 2 : 1))}{press}</span>}
        </div>
      </div>
    </div>
  );
}
