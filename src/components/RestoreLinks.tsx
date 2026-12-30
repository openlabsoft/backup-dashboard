import { useId, useState } from "react";
import type { Job, JobType, S3 } from "@/lib/types";
import { placesOf } from "@/lib/places";
import Arrow from "./Arrow";
import styles from "./RestoreLinks.module.css";

type Topic = "google" | S3["kind"] | Exclude<JobType, "folder">;

const docs: Record<Topic, [string, string]> = {
  google: ["Google Drive", "https://support.google.com/drive/answer/2423534?hl=ko"],
  onedrive: ["OneDrive", "https://support.microsoft.com/en-us/onedrive/download-files-and-folders-from-onedrive-or-sharepoint"],
  dropbox: ["Dropbox", "https://help.dropbox.com/sync/download-entire-folders"],
  aws: ["Amazon S3", "https://docs.aws.amazon.com/AmazonS3/latest/userguide/download-objects.html"],
  naver: ["NAVER Cloud", "https://guide.ncloud-docs.com/docs/objectstorage-use-file"],
  b2: ["Backblaze B2", "https://www.backblaze.com/docs/en/cloud-storage-upload-and-manage-files"],
  wasabi: ["Wasabi", "https://docs.wasabi.com/docs/more-options-for-folders-and-files"],
  r2: ["Cloudflare R2", "https://developers.cloudflare.com/r2/objects/download-objects/"],
  azure: ["Azure Blob Storage", "https://learn.microsoft.com/en-us/azure/storage/blobs/storage-quickstart-blobs-portal"],
  gitea: ["Gitea", "https://docs.gitea.com/administration/backup-and-restore/"],
  perforce: ["Perforce", "https://help.perforce.com/helix-core/server-apps/p4sag/current/Content/P4SAG/backup.recovery.database_corruption.html"],
  svn: ["Apache Subversion", "https://subversion.apache.org/docs/cli/latest/svnadmin/svnadmin-load.html"],
  forgejo: ["Forgejo", "https://forgejo.org/docs/latest/admin/setup/backup/"],
  gitlab: ["GitLab", "https://docs.gitlab.com/administration/backup_restore/restore_gitlab/"],
  oracle: ["Oracle", "https://docs.oracle.com/en/database/oracle/oracle-database/19/sutil/datapump-import-utility.html"],
  postgres: ["PostgreSQL", "https://www.postgresql.org/docs/current/backup-dump.html"],
  mssql: ["SQL Server", "https://learn.microsoft.com/en-us/sql/relational-databases/backup-restore/restore-a-database-backup-using-ssms"],
  mongodb: ["MongoDB", "https://www.mongodb.com/docs/database-tools/mongorestore/"],
  mysql: ["MySQL", "https://dev.mysql.com/doc/refman/8.4/en/reloading-sql-format-dumps.html"],
  mariadb: ["MariaDB", "https://mariadb.com/docs/server/mariadb-quickstart-guides/mariadb-restore-guide"],
  redis: ["Redis", "https://redis.io/tutorials/guides/import/"],
  sqlite: ["SQLite", "https://www.sqlite.org/cli.html"],
  elasticsearch: ["Elasticsearch", "https://www.elastic.co/docs/deploy-manage/tools/snapshot-and-restore/restore-snapshot"],
  cassandra: ["Cassandra", "https://cassandra.apache.org/doc/latest/cassandra/managing/operating/bulk_loading.html"],
  jenkins: ["Jenkins", "https://www.jenkins.io/doc/book/system-administration/backing-up/"],
  teamcity: ["TeamCity", "https://www.jetbrains.com/help/teamcity/restoring-teamcity-data-from-backup.html"],
  docker: ["Docker", "https://docs.docker.com/engine/storage/volumes/#back-up-restore-or-migrate-data-volumes"],
};

const groups: { title: string; topics: Topic[] }[] = [
  { title: "웹 저장소에서 파일 받기", topics: ["google", "onedrive", "dropbox", "aws", "naver", "b2", "wasabi", "r2", "azure"] },
  { title: "저장소 서버 복원", topics: ["gitea", "perforce", "svn", "forgejo", "gitlab"] },
  { title: "데이터베이스 복원", topics: ["oracle", "postgres", "mssql", "mongodb", "mysql", "mariadb", "redis", "sqlite", "elasticsearch", "cassandra"] },
  { title: "빌드 서버 복원", topics: ["jenkins", "teamcity"] },
  { title: "도커", topics: ["docker"] },
];

// Help shows the same links together, without selecting a particular backup.
export const restoreGuides = groups.map(({ title, topics }) => ({
  title, links: topics.map((key) => ({ key, name: docs[key][0], href: docs[key][1] })),
}));

function Group({ title, topics, active }: typeof groups[number] & { active: Set<Topic> }) {
  const id = useId();
  const [open, setOpen] = useState(() => topics.some((key) => active.has(key)));
  return (
    <div className={styles.group}>
      <button type="button" aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}>
        {title}<Arrow open={open} />
      </button>
      <div className={styles.panel} id={id} inert={!open}>
        <div>
          <div className={styles.links}>
            {topics.map((key) => {
              const [name, href] = docs[key];
              return <a key={key} data-match={active.has(key) || undefined} href={href} target="_blank" rel="noopener noreferrer">{name}</a>;
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

export default function RestoreLinks({ job }: { job: Job }) {
  const active = new Set<Topic>();
  if (job.type !== "folder") active.add(job.type);
  for (const { drive } of placesOf(job)) if (drive) active.add(drive.s3?.kind ?? "google");
  return (
    <div className={styles.docs}>
      {groups.map((group) => <Group key={group.title} {...group} active={active} />)}
    </div>
  );
}
