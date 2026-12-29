import type { Job } from "./types";

// Databases, containers and Jenkins: what holds the data is a program, in a container or not, here or on another computer. Nothing here may need Node.
export const DATABASES = ["oracle", "postgres", "mssql", "mongodb", "mysql", "mariadb", "redis", "sqlite", "elasticsearch", "cassandra"] as const; // the ones asked for most come first
export type Database = (typeof DATABASES)[number];
export type Held = Database | "docker" | "jenkins" | "teamcity";
export const HELD: Record<Held, string> = { oracle: "오라클", postgres: "PostgreSQL", mssql: "MS SQL", mongodb: "MongoDB", mysql: "MySQL", mariadb: "MariaDB", redis: "Redis", sqlite: "SQLite", elasticsearch: "Elasticsearch", cassandra: "Cassandra", docker: "도커 컨테이너", jenkins: "젠킨스", teamcity: "팀시티" };
// Servers that build: they have a folder of their own, and are off while it is saved.
export const isBuilder = (type: string) => type === "jenkins" || type === "teamcity";

export const isHeld = (type: string): type is Held => Object.hasOwn(HELD, type);
export const isDatabase = (type: string): type is Database => (DATABASES as readonly string[]).includes(type);

type Kind = Pick<Job, "type" | "via">;
export type Via = NonNullable<Job["via"]>;
// Where it can be, the first one being what a new backup starts with. SQLite is only a file.
export const viasOf = (type: Held): Via[] => (type === "sqlite" ? [] : type === "docker" ? ["docker", "ssh"] : isBuilder(type) ? ["local", "docker", "ssh"] : ["docker", "local", "ssh"]);
export const viaOf = ({ type, via }: Kind): Via => { const all = isHeld(type) ? viasOf(type) : (["docker", "ssh"] as Via[]); return via && all.includes(via) ? via : all[0]; };
// Whether there is a file or a folder on this PC that is read as it is.
export const fromDisk = (job: Kind) => job.type === "sqlite" || (isBuilder(job.type) && viaOf(job) === "local");
// Whether it is reached by commands, with no folder of its own on this PC.
export const isAway = (job: Kind) => job.type === "forgejo" || job.type === "gitlab" || (isHeld(job.type) && !fromDisk(job));

// Which databases ask who one is. Oracle knows the account that its program runs with.
export const asksUser = (type: string) => ["postgres", "mssql", "mongodb", "mysql", "mariadb", "redis", "elasticsearch"].includes(type);
export const USUAL_USER: Partial<Record<string, string>> = { postgres: "postgres", mssql: "sa", mysql: "root", mariadb: "root", elasticsearch: "elastic" };

// What can be chosen to go along. What is not listed always does.
export type Extra = "image" | "builds" | "workspace" | "caches" | "logs" | "artifacts";
export const EXTRAS: Partial<Record<Held, { id: Extra; name: string; about: string; big?: true }[]>> = {
  docker: [{ id: "image", name: "이미지", about: "컨테이너를 만든 이미지와 볼륨 밖에서 바뀐 파일. 빼면 볼륨 밖의 파일은 백업되지 않음", big: true }],
  teamcity: [
    { id: "logs", name: "빌드 로그", about: "빌드마다 남은 로그", big: true },
    { id: "artifacts", name: "빌드 결과물", about: "데이터 폴더의 system/artifacts에 있는 파일", big: true },
  ],
  jenkins: [
    { id: "builds", name: "빌드 기록", about: "빌드 로그와 결과물", big: true },
    { id: "workspace", name: "작업 공간", about: "빌드할 때 받은 소스와 중간 파일. 다음 빌드 때 다시 생김", big: true },
    { id: "caches", name: "로그와 캐시", about: "젠킨스 로그, 도구 캐시, 풀어 둔 프로그램. 자동으로 다시 생김", big: true },
  ],
};
export const FIRST_EXTRAS: Partial<Record<Held, Extra[]>> = { docker: ["image"], jenkins: ["builds"], teamcity: ["logs"] };

// The parts of the home of Jenkins that somebody left out. A job can itself be called builds or workspace, so the whole path is looked at.
const INSIDE = "(?:(?:jobs|branches|modules)/[^/]+/)";
const PARTS: Partial<Record<Extra, RegExp>> = {
  builds: new RegExp(`^${INSIDE}+(?:builds|htmlreports)(?:/|$)`),
  workspace: new RegExp(`^(?:${INSIDE}+)?workspace(?:@[^/]*)?(?:/|$)`),
  caches: /^(?:logs|caches|\.cache|war)(?:\/|$)/,
};
export const jenkinsLeft = (extras: Extra[] = []) => {
  const out = Object.entries(PARTS).filter(([id]) => !extras.includes(id as Extra)).map(([, wrong]) => wrong);
  return (name: string) => out.some((one) => one.test(name));
};
