import { tr } from "@/i18n";
import type { Drive, JobView } from "@/lib/types";
import { useWay } from "./folder-names";
import PathCopy from "./PathCopy";

// A folder in Google Drive by the names on the way to it, and by its address while they are not known or it cannot be reached. What is copied is the address.
export default function DrivePath({ drive, ...its }: Omit<Parameters<typeof PathCopy>[0], "at"> & { drive: Drive }) {
  return <PathCopy {...its} at={drive.folder} drive={drive} text={useDrivePath(its.job, drive)} />;
}
export function DriveName({ job, drive }: { job: JobView; drive: Drive }) { return useDrivePath(job, drive); } // only to be read
function useDrivePath(job: JobView, drive: Drive) {
  const way = useWay(job.id, drive.folder, drive);
  return way && job.status !== "disconnected" && drive.connection === "ok" ? [...(way.mine ? [tr("내 드라이브")] : []), ...way.names].join(" / ") : drive.folder;
}
