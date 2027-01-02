import type { BoxKept, DockFacts, DrillKept, DrillWay } from "./drill-kinds";
import type { DailyKept, DailySettings } from "./daily";
import type { WeeklyKept, WeeklySettings } from "./weekly";
import type { Extra, Held } from "./held";
import type { Limits } from "./limits";
// What a test button looks at: a folder read from or written to, a file, a service, a server or web address, the Google client, a Drive folder.
export type PathUse = "folder" | "gitea" | "perforce" | "svn" | "save" | "program" | "p4d" | "svnadmin" | "file";
export type CheckUse = PathUse | "service" | "address" | "health" | "client" | "drive" | "s3" | "prefix" | "remote" | "sqlite" | "jenkins" | "container";

export type JobType = "folder" | "perforce" | "svn" | "gitea" | "forgejo" | "gitlab" | Held;

// A place on the internet that is not Google's: Amazon S3, others that work the same way, Microsoft Azure, or OneDrive and Dropbox, where one signs in.
export type S3 = {
  kind: "aws" | "naver" | "b2" | "wasabi" | "r2" | "azure" | "onedrive" | "dropbox";
  region: string; // Cloudflare: the id of the account; Azure and those with a sign-in have none
  bucket: string; // Azure: the container; empty where one signs in
  prefix: string; // folder in the bucket; may be empty
  accessKey: string; // Azure: the name of the storage account; with a sign-in: the id of the app
  secretKey?: string; // with a sign-in: the connection; kept on this PC, never sent to the page
  expired?: boolean; // with a sign-in: it is no longer accepted
};

// A place on the internet: Google Drive, or another one when s3 is set. Then clientId is empty and folder is the bucket with the folder in it.
export type Drive = {
  s3?: S3;
  clientId: string;
  clientSecret?: string; // kept on this PC, never sent to the page
  folder: string; // address of the folder
  files?: boolean; // upload a folder as it is, file by file, instead of one file; see onlyFiles in steps.ts
  split?: boolean; // upload a zip bigger than splitGb in files of that size; otherwise always as one file
  splitGb?: number;
  hasSecret?: boolean; // only in what the page gets
  refreshToken?: string; // the connection to Google; kept on this PC, never sent to the page
  scope?: string; // what the connection may do; an older, narrower one does not count
  expired?: boolean; // Google no longer accepts it
  joined?: string; // when it was connected last
  ends?: string; // when Google will end the connection by itself: an app that is still being tested gets seven days
  connection?: "none" | "ok" | "expired"; // only in what the page gets
  way?: Way; // only in what the page gets
};
// The folders around one in Google Drive and itself, the outermost first: see ways.ts. mine: they are in the drive of the account itself, and not in a shared one or given by somebody else.
export type Way = { mine?: true; names: string[]; at: string };

// A place that lies in a store all backups can use, see depots.ts. sub: the folder of this backup in it; name: what the store is called, only in what the page gets.
export type In = { id: string; sub: string; name?: string; same?: string[]; manual?: true; previous?: { sub: string; address?: string }[] };
// Such a store: a folder or a cloud that was set up once. A backup that uses it keeps the whole place itself, too.
// copy: for the copies that are made by hand, and only for those. The others are only for places. The two never mix.
export type Depot = { pending?: true; id: string; name: string; dest: string; drive?: Drive; copy?: true };
// copy: none from a PC with an older version, where one list was for both; lacks: why it cannot be chosen yet, or empty; uses: the backups that go there, or that are copied there by hand
export type CardCloud = Depot & { owner: string; key: string; position: number; link?: string; called?: string; tail?: In & { address?: string } }; // called: what this card alone calls a store for all
export type CloudView = DepotView & Pick<CardCloud, "key" | "position" | "link" | "tail">;
// forCards: a cloud for copies that a card can be linked to; none from an older version
export type DepotView = Omit<Depot, "copy"> & { forCards?: true; pc?: string; copy?: boolean; title: string; lacks: string; same?: string[]; room?: RoomView; uses: { job: string; name: string; type: JobType; copy: boolean; at: string; sub?: string }[] };

// A password for what goes to a cloud as one file, see lock.ts. id: another one with every password; passes: the one now and those before, never sent to the page; has: only in what the page gets.
export type Lock = { on: boolean; id?: string; passes?: string[]; has?: boolean };

export type JobInput = {
  type: JobType;
  name: string;
  source: string; // empty for Forgejo and GitLab
  address: string; // Perforce only
  method?: "checkpoint" | "copy" | "sync" | "zip" | "hotcopy" | "dump"; // copy: the folder as it is; sync: the same, but only one, kept equal to the original; zip: the folder in one file. Perforce also has checkpoint (and the files), Gitea dump, SVN hotcopy or dump
  gone?: "trash" | "delete" | "keep"; // sync only: what happens to what is no longer in the original
  goneDays?: number; // trash only: how long it stays; Google Drive has its own 30 days
  skip?: string[]; // plain folder only: folders to leave out, by name anywhere or by path inside the source
  program: string; // full path of p4d.exe, svnadmin.exe or the Gitea program
  dest: string; // empty when drive is set
  drive?: Drive;
  depot?: In; // of the first place
  spot?: string; // the place that it is looked at for alone, see only() in places.ts; never saved
  pre?: true; // only for this run: it is the backup before a restore, see pre.ts; never saved
  preTo?: { place: string; of: "depot" | "copy" | "own"; depot?: string }; // the place that the backup before a restore goes to, and nothing else when it is switched off; none: to those of the card. See pre-place.ts
  preTemp?: string; // where that backup is made first, when it is not where the others of the card are
  placeId?: string; // A promoted place keeps its id in past and future records.
  placeOff?: true;
  more?: { id: string; placeOff?: true; aside?: true; dest: string; drive?: Drive; depot?: In }[]; // where it goes as well; see places.ts
  // Forgejo, GitLab, and what is in held.ts.
  via?: "local" | "docker" | "ssh"; // installed on this PC, in Docker on this PC, or on another computer over SSH
  container?: string; // may be empty with ssh: installed there without Docker
  host?: string; // user@computer
  port?: number;
  keyFile?: string; // on this PC; empty: the key of the account this runs as
  remotePath?: string; // there: app.ini of Forgejo, or the folder GitLab writes its backups to
  user?: string; // of a database; empty: what the container was made with, or the usual one
  password?: string; // kept on this PC, never sent to the page
  hasPassword?: boolean; // only in what the page gets
  dbPort?: number; // empty: the usual one
  instance?: string; // MS SQL on this PC: the name of the instance
  tools?: string; // the folder with the programs of the database; empty: looked for
  extras?: Extra[]; // what goes along; see EXTRAS in held.ts
  also?: string[]; // gitea: folders outside of its own that belong to it; see alsoOf in steps.ts
  lock?: Lock;
  tempDir?: string; // where a backup is made before it goes to its place; see needsTemp in steps.ts
  // Gitea only.
  configFile?: string; // full path of app.ini
  healthUrl?: string;
  service?: string; // Windows service name; Gitea and Perforce
  chain?: { fullDays: number }; // a zip of a folder only: a backup holds only what changed, and every so many days there is a full one; see work/changed-only.md
  latest?: true; // folder only: Git and SVN copies in it are brought up to date first; see latest.ts
  prefix?: string; // start of the names of the backup files; see filename.ts for what is used when it was never set
  time?: string; // HH:MM
  retryMinutes?: number;
  wait?: true; // one that failed, or was missed while the PC was off, is not made up for: the next one is at the next set time
  weekdays?: number[]; // 0 = Sunday; when set, used instead of days
  days: number;
  keep: number;
  called?: Record<string, string>; // the names that places were given, by their ids
  stores?: Store[]; // folders that kept backups can be copied to by hand
  archive?: Record<string, Archive>; // the stores for copies, by the ids of their lines, that get one backup of every week, month or year by themselves; see archive.ts
  drillDir?: string; // saved test folder while automatic tests are off
  drillWay?: DrillWay; // how this backup is tried out, by itself or by hand; none: only unpacked, and deleted afterwards
  drill?: { days: number; skipTested?: boolean; dir: string; since?: string; time?: string; weekdays?: number[]; from?: string }; // the restore drill is on: how often, and where; see drill.ts
};

export type Job = JobInput & { id: string; drillRemoved?: boolean; enabled: boolean; scheduledFrom?: string; draft?: boolean; waitingForPlace?: true; wrong?: string[]; returned?: true }; // wrong: what was wrong in the settings when they were saved; // draft: some settings are still empty, so it cannot run; returned: it came out of a backup of the dashboard, and does nothing by itself until its folders were looked at on this PC, see self-backup.ts

// One step of a backup; src/lib/steps.ts says which ones there are for a job.
export type StepId = "look" | "latest" | "same" | "diff" | "pre" | "off" | "checkpoint" | "copy" | "zip" | "dump" | "on" | "answer" | "verify" | "put" | "fetch" | "config" | "compare" | "lock" | "drive" | "upload" | "finish" | "gone" | "old" | "size" | `to${number}`; // to0, to1…: one of several places

// How the last backup went at one of several places.
export type Saved = { ok: boolean; message: string; at: string; count?: number; same?: RunState["same"] };

// Where a running backup is. Only known while the program runs.
export type Progress = {
  step: StepId;
  began: number; // the backup
  since: number; // this step
  done?: number;
  total?: number; // unknown for some steps
  unit?: "bytes" | "files" | "repos";
  share?: number; // 0 to 1, when done of total alone does not say it
  more?: string;
  skipped?: StepId[]; // a trial: only a real backup does these
  laps?: RunState["laps"]; // how long the steps before this one took
  stopped?: StepId; // where it failed or was cancelled: a server is still switched on after that
};

export type RunState = {
  status: "running" | "ok" | "failed" | "cancelled";
  phase?: string;
  step?: StepId; // the one it is at, or where it stopped
  laps?: Partial<Record<StepId, number>>; // how long each step took in the last whole run, in ms
  message: string;
  startedAt: string;
  finishedAt?: string;
  lastSuccess?: string;
  lastSuccessStart?: string;
  noSpace?: boolean;
  short?: Record<string, 1 | 2>; // where it was told that room is getting short: see room.ts
  size?: number; // bytes, newest backup
  whole?: number; // of a card that keeps only what changed: how big the original was for it
  full?: number; // and how big the last full backup is: the next one can be one
  count?: number; // backups in Google Drive after the last successful run
  same?: { print: string; set: string }; // what the original looked like for the newest backup in Google Drive
  saved?: Record<string, Saved>; // with several places: each by its id
  round?: { at: string; done: string[] }; // several places, and not all have the last backup yet: when it began, and which ones have it
  stoppedService?: string; // switched off for a backup and not on again yet
  durationMs?: number; // last successful run
  drill?: Drilled;
  ran?: Job; // the settings of the backup that runs, when others were saved meanwhile
};

// What is usual for a card, see odd.ts. key: the settings it was learned with; since: only backups from then on count; size: as long as there are none; over: more are there than are kept, until the next backup.
// hold: a backup that was much smaller than usual, and until somebody says that it is all right nothing older is deleted.
export type Hold = { at: string; size: number; usual: number };
export type Usual = { key: string; since: string; size?: number; over?: true; hold?: Hold };

// How the last restore drill went. skipped: already tested, no backup file or insufficient space.
export type Drilled = { result: "ok" | "failed" | "skipped"; at: string; message: string; file?: string; files?: number; size?: number; durationMs: number; regular?: { at: string; result: string } | null }; // regular: this one was asked for by a person; the next regular one is counted from that one, or null: from none

// One restore drill as it is kept for good, see drill-log.ts. Its steps, in order: the ones it came to.
export type DrillStepId = "find" | "dock" | "fetch" | "room" | "unpack" | "put" | "boot" | "look" | "clear" | "drop"; // dock, put, boot, look, drop: only of one in Docker; drop: its container goes, which the records of older versions have in clear
export type DrillStep = { id: DrillStepId; at: string; ms: number; result: "ok" | "failed" | "skipped" | "stopped" | "none" }; // none: not needed this time
export type DrillRecord = {
  id: string; job: string; name: string; type: JobType; // name and type: the backup can be gone later
  result: "ok" | "failed" | "skipped" | "stopped"; // stopped: by its own backup, by a person, or with the program
  at: string; durationMs: number; message: string;
  by?: string; // asked for by a person: who
  place?: string; where?: string; dir?: string; // place: its id; where: what it was called or its folder
  file?: string; folder?: true; parts?: number; packed?: number; // folder: kept as a folder and not as a zip; packed: size of the backup
  files?: number; size?: number; most?: number; last?: string; // what was unpacked; most: the room taken at the end, before all was deleted; last: the last file unpacked, when it did not end well
  need?: number; free?: number; // in the drill folder, when it was last looked at
  how?: "docker"; maker?: string; made?: string; dock?: string; facts?: DockFacts; box?: BoxKept; // put back in Docker: which version, made: and which one made the backup when that was another, on which PC, and what was there. Without it only unpacked
  steps: DrillStep[];
};
// Before a drill right now: the kept backups there are, and the room one of them would take. exact: measured; else reckoned from the last one or from its size.
export type FileSource = { place: string; name: string };
// names: what it is called where that is not its name.
export type KeptFile = { at: string; name: string; size?: number; places: string[]; names?: Record<string, string> };
// all: every file there is, when only one was asked for; auto: the place whose turn it is for the newest one.
export type DrillReady = { scoped?: boolean; files: KeptFile[]; all?: KeptFile[]; auto?: string; file?: string; place?: string; dir: string; packed?: number; need?: number; free?: number; exact?: boolean; problem?: string };

// Kept backups on their way to a copy store, or to another place. share: of all of it. ended: how the last one went, until the program ends. away: it waits for a PC that is not connected.
// file, from: the one that goes by itself, and the place it is taken from: others can have its name.
export type Copying = { file?: string; from?: string; kind: "copy" | "move"; to: string; nth: number; of: number; share: number; waiting: boolean; away?: boolean; ended?: { good: boolean; text: string; at: string } };
// A backup file in a copy store that came from another PC, or lies in a cloud. The backup it belongs to can be on another PC, so all that is known of it is kept with it.
// root: which store, by what it is and not by its id; sub: the folder in it; address: of that folder in Google Drive; set: what the backup is marked with in a cloud; came: when it was complete there; made: when the backup was made.
export type Look = { note?: string; lock?: true }; // what somebody put on a backup file, see file-marks.ts
export type FileMark = Look & { job: string; place: string; name: string };
export type Guest = { id: string; root: string; sub: string; address?: string; set?: string; job: { id: string; name: string; type: JobType; pc: string }; name: string; folder: boolean; parts?: number; bytes: number; made?: string; came: string };
// since: from when on it is set like this; keep: how many of those that came like this stay there, all without it.
export type Archive = { every: "week" | "month" | "year"; keep?: number; since: string };
export type ArchivedFile = { name: string; made: string; at: string; mark?: string; guest?: string };
// What was kept like this in one store. to: where that was; files: those that were brought by this and are still its own; stuck: why old ones could not be deleted.
export type Archived = { last?: { every: Archive["every"]; period: string; to: string; name: string; made: string; at: string }; files: ArchivedFile[]; fail?: { at: string; why: string; tries: number }; stuck?: string };
export type ArchivedView = { name?: string; made?: string; count: number; why?: string }; // the last one, how many there are of them, and why the next one is not there
// Somewhere to copy kept backups to by hand. title: its name, or its number.
export type Store = { id: string; name: string; dest: string; depot?: In; tail?: Tail };
// The folder of the card in a store of its own; sub: as it was typed, or empty when it is called after the card.
export type Tail = Pick<In, "previous"> & { sub: string };
export type StoreView = Store & { title: string; has?: string[] }; // has: which of the kept backups are there already, by their names

// How the last trial went: every step was looked at without saving anything.
export type Trial = { ok: boolean; at: string; message: string; step?: StepId; skipped?: StepId[] }; // step: where it failed

// parts: in how many files it was sent to each place, when it was split.
// split: one compressed file in parts; dump: made by the server itself; sync: a single one that follows the original. See file-kind.ts.
export type FileKind = "zip" | "split" | "dump" | "folder" | "sync";

// One finished backup, for the log on the card.
export type Out = { n: number; size: number; blind?: number }; // size: of all of them together; blind: how many of them it does not hold, as their size is not known
export type LogEntry = { ok: boolean; maker?: string; cancelled?: boolean; at: string; message: string; step?: string; stepNo?: number; stepOf?: number; size?: number; whole?: number; durationMs: number; names?: Record<string, string>; kinds?: Record<string, FileKind>; parts?: Record<string, number>; gone?: boolean; goneAt?: string[]; backAt?: Record<string, string>; out?: Out }; // whole: of a card that keeps only what changed, how big the original was; out: the older backups that this run deleted, as there were more than are kept; maker: the version of the program it came from, see drill-pack.ts; names: what it is called at each of several places; kinds: what kind of file it is at each place, none in an older entry; gone: its files were deleted by hand; goneAt: the places where only its file there was, while it is still at another; backAt: when its file came back to a place, as moving it away was undone; at: when it began; step: where it failed, stepNo: which one that is; an older entry has only the name

// One thing that happened, for the line of recent activity: what was done on the page, and how a backup ended.
export type Act = { id: string; job: string; name: string; text: string; tone: "did" | "ok" | "failed" | "off"; by?: string; at: string }; // job: empty for the program itself; by: the member who did it, or empty when the program did it by itself. None from an older version

// Where the end of a backup is told. The secrets stay on this PC and are never sent to the page.
export type KakaoWay = { on: boolean; restKey: string; clientSecret?: string; refreshToken?: string; until?: string; expired?: boolean }; // until: when the connection runs out unless it is renewed
export type MailWay = { on: boolean; user: string; password: string; to: string; host: string }; // host: with :port when it is not 465
// url: the secret address at Slack, Discord, Teams or anywhere else that takes messages.
type HookWay = { on: boolean; url: string };
export type TelegramWay = { on: boolean; token: string; chat: string };
// key: from the file of the service account; list: the phones with the app, the newest first.
export type PhoneKey = { project: string; email: string; keyId?: string; privateKey: string };
export type DomainLink = { state: "ok" | "unsure"; why?: string };
export type Phone = { relay?: { uid: string; key: string }; ip?: true; web?: true; running?: true; mute?: true; cards?: true; id: string; name: string; token: string; at: string }; // cards: its app reads the cards page by page, see relay-cards.ts; mute: its token is dead, no message gets there until the app sends another one; ip: it comes to this PC itself, without Firebase, see relay-ip.ts; web: and was told the https address
export type PhoneOptions = { add?: boolean; drill?: boolean; stores?: boolean; plan?: boolean; unlink?: boolean; files?: boolean; show?: boolean; run?: boolean; minutes?: number };
export type PhoneWay = PhoneOptions & { on: boolean; key?: PhoneKey; file?: string; ip?: { on: boolean; url?: string; own?: string; ownOn?: boolean }; web?: { on: boolean; url: string }; port?: number; list: Phone[] }; // own: an address and port that somebody wrote down instead, with its own switch, see phone-way.ts; web: they come by this https address; port: where both of these arrive, see phone-door.ts; file: the name of the key file, unknown for one from before; url: the address of this PC that a phone is told, none for the one that leads out
export type PhoneLink = { state: "none" | "ok" | "bad" | "unknown"; why?: string }; // whether Google takes the key; unknown: it could not be asked
export type HookName = "slack" | "discord" | "teams" | "webhook";
// language: none to follow the operating system; chosen: picked by hand, also when it is the same one; os: the last one of the operating system that was found for sure.
export type NotifySettings = { language?: string; chosen?: boolean; os?: string; kakao?: KakaoWay; mail?: MailWay; telegram?: TelegramWay; phone?: PhoneWay; daily?: DailyKept; weekly?: WeeklyKept } & Partial<Record<HookName, HookWay>>;
export type NotifyView = {
  daily: DailySettings;
  weekly: WeeklySettings;
  language: string; // what the notices are written in
  os: string; // the language of the operating system
  chosen: boolean; // picked by hand, and not that of the operating system
  telegram: { on: boolean; hasToken: boolean; chat: string };
  phone: PhoneOptions & { on: boolean; hasKey: boolean; file: string; ip: { on: boolean; url: string; own: string; ownOn: boolean; out: boolean; addresses: { url: string; kind: "wire" | "air" }[] }; web: { on: boolean; url: string }; port: number; door: "open" | "closed" | "taken"; list: (Pick<Phone, "id" | "name" | "at" | "ip" | "web"> & { leaving?: boolean; pushOnly?: boolean; paired?: boolean; mute?: boolean })[] };
  kakao: { on: boolean; restKey: string; hasSecret: boolean; connection: "none" | "ok" | "expired"; redirect: string };
  mail: { on: boolean; user: string; hasPassword: boolean; to: string; host: string };
} & Record<HookName, { on: boolean; hasUrl: boolean }>;

// A removed backup, as the page gets it. Until: when it is gone for good.
export type TrashView = { pc?: string; id: string; name: string; type: JobType; at: string };

export type VersionView = { every: number; // ms until the page asks again
 
  number: number | null; // how many commits
  date: string | null;
  behind: number; // commits in the repository that are not here yet
  commits: string[]; // their titles, newest first, 5 at most
  error?: string;
  started: number; // when the program was started
  failed: string | null; // why the last update was taken back
};

export type UpdateView = { reserve: { by: string; at: string } | null; going: boolean; by?: string; blocked?: string; offline?: boolean; removing?: string[]; stopped?: string[] }; // reserve: who booked one that waits, and when; going: it is under way

// What was last seen of the folders.
export type Probe = { missing?: string; // the folder to be backed up that cannot be opened
  destOk: boolean; count: number | null };

// How much room there is. No total: without a limit.
export type Room = { total: number | null; free: number | null };
// need: about that much for the next backups, more: what is missing for it. short: 1 when it will not do for all that are to be kept, 2 when not even for the next one.
export type RoomView = Room & { pathFault?: { reason: "checking" | "drive" | "missing" | "read"; drive?: string; since: number }; known: boolean; need: number | null; more: number; short: 0 | 1 | 2; size?: number; files?: number; unsized?: true; cards?: number; disk?: string }; // size, files: of the original, once it was measured; unsized: it could not be. need and more are of all backups on that disk or in that account together: cards says of how many, disk is the same for all of them

// How much a member may do: only look; also change settings and start backups; also delete. The administrator also has the dashboard itself and the members.
export type Level = "view" | "edit" | "delete" | "admin";
export type MemberView = { id: string; name: string; level: Level; waits: boolean; at: string };
// A key lets a program such as Claude or Codex use the dashboard over MCP in the name of a member, never with more than that member may do.
export type KeyView = { id: string; name: string; level: "view" | "edit"; at: string };
export type ReachView = { open: boolean; addresses: string[] };

// Several PCs looked after from one page. id: empty for the one that is asked.
export type PcView = { ships?: boolean; id: string; name: string; system: System; online: boolean; disconnectedAt?: string; version: number | null; count: number; limits?: Limits }; // limits: none from an older version
export type PcsView = { list: PcView[]; bosses: { id: string; name: string; online: boolean }[] }; // bosses: this one is looked after from there

export type JobStatus = "draft" | "waiting" | "queued" | "running" | "ok" | "failed" | "cancelled" | "retry" | "late" | "off" | "disconnected" | "space";

export type During = Pick<Job, "type" | "method" | "drive" | "gone" | "configFile" | "latest" | "service"> & Partial<Pick<Job, "dest" | "placeId" | "placeOff" | "more" | "via" | "extras" | "called" | "lock">>;
export type Sum = { files: number; bytes: number };
// What a folder takes up, see takes.ts. again: it is being counted anew; own: what of it is only for this card; cards: how many use it, when several do; missed: not all of it could be read.
// By the records, and in files as `files` is: backups: of all backup files there, mine: those of this card at this place, ours: what the dashboard itself keeps there, others: anything else. None of the four for the temporary folder, and when that is not known.
export type Took = { state: "looks" | "none" | "unknown" | "done"; again?: true; no?: string; cards?: number; missed?: true; own?: Sum; backups?: Sum; mine?: Sum; ours?: Sum; others?: Sum } & Partial<Sum>;
export type Note = { text: string; bad?: true }; // what is worth knowing about settings that are saved and keep nothing from running
// Where a folder with backups lies next to the original: on the same disk, on another one of that PC, on another computer. unknown: it cannot be told.
export type Sits = "same" | "other" | "away" | "unknown";
export type JobView = Job & {
  sits?: Record<string, Sits>; // by the id of its line, see lying.ts; none from a PC with an older version
  notes?: Note[];
  hold?: Hold; // nothing older is deleted now, see odd.ts
  over?: true; // more backups can be there than are kept
  placeIssues?: { id: string; reason: string; since: number }[];
  cloudStores?: CloudView[];
  archived?: Record<string, ArchivedView>; // by the ids of the lines; none from a PC with an older version, where nothing is kept by itself
  locks?: true; // what goes to a cloud can have a password; not told by an older version
  preTemps?: true; // and the folder that it is made in
  prePlaces?: true; // the place of the backup before a restore can be chosen; not told by an older version
  ownTails?: true; // the folder in a store of the card alone can be chosen; not told by an older version
  pc?: string; // the id of the PC it is on; none for the one that was asked
  status: JobStatus;
  detail: string;
  calm: string | null; // the dashboard has only just come on: no backup begins before then
  next: string | null;
  lastSuccess: string | null;
  count: number | null;
  counts?: Record<string, number | null>; // the same for each place, when there are several; none from a PC with an older version
  size: number | null;
  durationMs: number | null;
  progress: Progress | null; // while it runs
  during?: During; // what its steps depend on, when other settings were saved while it runs
  trying: boolean; // what runs or waits is only a trial
  trial: Trial | null; // until the next backup or change of the settings
  stopped: StepId | null; // where the last one failed or was cancelled
  laps: RunState["laps"] | null;
  cancel: "can" | "going" | null; // can: a running backup that may be cancelled; going: it was, and is being tidied up
  saved: RunState["saved"] | null; // with several places
  drilled?: Drilled | null; // none from a PC with an older version
  drilling?: ({ share: number } & Partial<Pick<DrillRecord, "at" | "where" | "dir" | "steps" | "packed" | "how" | "maker" | "dock"> & { done: number; total: number }>) | null; // while a restore drill runs
  copying?: Copying | null; // none from a PC with an older version
  drillDocker?: true; // it can be tried out in Docker; absent on PCs without that
  drillKept?: DrillKept[]; // what its tests left on purpose; absent on PCs without that option
  drillFolder?: true; // the folder that is unpacked on the way to Docker can stay too; absent on PCs without that
  drillSkipTested?: boolean; // effective default, absent on PCs without this option
  drillNext?: number | null; // missing on PCs without timed restore tests
  drillHome?: string; // where one is held when no other folder was chosen
  rooms?: Record<string, RoomView>; // by the id of the place, and "temp"; none from a PC with an older version
  log: LogEntry[]; // newest first
};

export type System = "windows" | "mac" | "linux"; // what the PC with the dashboard runs
export type Found = { title: string; values: Partial<Record<"service" | "source" | "address" | "program" | "configFile" | "healthUrl" | "via" | "container" | "instance" | "tools" | "remotePath", string>> }; // a server that is on this PC: what to put into the fields of its settings

// The PC the program runs on. In bytes.
export type MachineView = { system: string; cpu: string; cores: number; memory: { total: number; free: number }; disks: { name: string; total: number; free: number }[]; addresses: string[]; since: string; folder: string; node: string };
