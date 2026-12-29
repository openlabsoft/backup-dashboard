import { DATABASES, HELD } from "@/lib/held";
import type { Job, JobType } from "@/lib/types";

// What can be backed up, in groups, in the order of the window to add one.
export const TYPE_NAME: Record<JobType, string> = { folder: "일반 폴더", gitea: "Gitea", perforce: "퍼포스", forgejo: "Forgejo", gitlab: "GitLab", svn: "SVN", ...HELD };
export const GROUPS: { name: string; types: JobType[] }[] = [
  { name: "폴더", types: ["folder"] },
  { name: "레포지토리", types: ["gitea", "perforce", "forgejo", "gitlab", "svn"] },
  { name: "데이터베이스", types: [...DATABASES] },
  { name: "빌드 서버", types: ["jenkins", "teamcity"] },
  { name: "도커", types: ["docker"] },
];
// Other ways to write a name, for the search.
export const ALSO: Partial<Record<JobType, string>> = { folder: "folder", gitea: "깃티", perforce: "perforce p4 helix", forgejo: "포르게호", gitlab: "깃랩", svn: "subversion 서브버전", oracle: "oracle", postgres: "포스트그레스 postgres", mssql: "sql server 엠에스에스큐엘", mongodb: "몽고디비 몽고db", mysql: "마이에스큐엘", mariadb: "마리아디비 마리아db", redis: "레디스", sqlite: "에스큐엘라이트", elasticsearch: "엘라스틱서치", cassandra: "카산드라", jenkins: "jenkins", teamcity: "teamcity", docker: "docker" };

// A backup without a name goes by its kind.
export const nameOf = (job: Pick<Job, "name" | "type">) => job.name || TYPE_NAME[job.type];
