import type { S3 } from "@/lib/types";
import { tellsAccount, UNKNOWN, useAccounts } from "./accounts";
import styles from "./CloudAccount.module.css";

type Props = { pc?: string; of: string; className?: string };
function Mail({ pc = "", of, className = "" }: Props) {
  const mail = useAccounts([pc])(pc, of), known = !!mail && mail !== UNKNOWN;
  return <span className={`${styles.account} ${className}`} data-account data-keep={known || undefined} dir="auto" title={known ? mail : undefined}>{mail || "\u00a0"}</span>;
}
// Beside the kind of a store: whose account it is. Nothing for a folder, and for a cloud that is opened with a key, or its bucket where no path tells that. of: which store, see accounts.ts.
export default function CloudAccount({ drive, bucket, ...its }: Props & { drive?: { s3?: Pick<S3, "kind"> & Partial<Pick<S3, "bucket">> }; bucket?: true }) {
  if (tellsAccount(drive)) return <Mail {...its} />;
  const name = bucket && drive?.s3?.bucket;
  return name ? <span className={styles.account} data-account data-keep title={name}>{name}</span> : null;
}
