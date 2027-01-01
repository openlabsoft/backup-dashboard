import styles from "./StoreRole.module.css";

// The label that tells the two kinds of stores apart, the same everywhere: green for a backup store, blue for a permanent one. shared: one that all backups can use; big: in a title.
type Its = { copy?: boolean; shared?: boolean; big?: boolean; children?: string };
export default function StoreRole({ copy, shared, big, children }: Its) {
  return <span className={styles.role} data-role={copy ? "permanent" : "backup"} data-big={big || undefined}>{children ?? (copy ? shared ? "공용 영구 저장소" : "영구 저장소" : shared ? "공용 백업 저장소" : "백업 저장소")}</span>;
}