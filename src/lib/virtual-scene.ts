// What can be asked for in developer mode. For the page and for the program, which looks at it again.
export const CARDS = 5; // on each PC, when nothing else was chosen
export const TROUBLES = [["full", "용량 부족"], ["cloud", "클라우드 끊김"], ["old", "옛날 버전"], ["late", "오래된 백업"], ["away", "PC 연결 끊김"], ["fails", "계속 실패"], ["folder", "폴더 없음"], ["due", "일정 밀림"], ["wrong", "잘못된 설정"], ["changed", "달라진 파일"], ["test", "백업 테스트 실패"], ["drill", "복원 테스트 실패"]] as const;
export type Trouble = (typeof TROUBLES)[number][0];
// Lists that PCs, cards, backups and files do not fill, by where they stand on the page, and how many there can be in each.
const FILLED = [["trash", "휴지통"], ["members", "회원"], ["asks", "수락을 기다리는 사람"], ["bosses", "연결된 본부"], ["keys", "MCP 키"], ["queue", "백업 대기 줄"]] as const;
const RECORDS = [["move", "위치 변경"], ["copy", "복사"], ["pc", "PC 연결"], ["job", "백업 추가와 삭제"], ["settings", "대시보드 설정"], ["binned", "휴지통"], ["version", "버전업"]] as const;
export type ListId = (typeof FILLED | typeof RECORDS)[number][0];
export const LISTS: [string, readonly (readonly [ListId, string])[]][] = [["목록", FILLED], ["기록", RECORDS]];
export const MANY = [0, 10, 100, 1000];
export type Lists = Partial<Record<ListId, number>>;
// All of them with as many, and how many that are: undefined when they are not the same.
const ALL = LISTS.flatMap(([, its]) => its.map(([id]) => id));
export const listsOfEach = (many: number): Lists => Object.fromEntries(ALL.map((id) => [id, many]));
export const eachOf = (lists: Lists = {}) => { const many = lists[ALL[0]] ?? 0; return ALL.every((id) => (lists[id] ?? 0) === many) ? many : undefined; };
export type Scene = { lists?: Lists; pcs: number; cards: number; runs: number; files: number; drills: boolean; troubles: Trouble[] };
// How big all of it would be if it was stored, by what each kind of thing takes on a disk. Whatever else can be asked for adds a line here: everything goes by the sum of them.
const KB = 1000, GB = 1e9;
const RECORD = 250, TAKES_EACH: Partial<Record<ListId, number>> = { trash: KB, members: 250, asks: 250, bosses: 250, keys: 200, queue: 0 }; // each of the other lists; a line of the activity when nothing is said
const TAKES: ((scene: Scene) => number)[] = [
  ({ pcs, cards }) => pcs * cards * KB, // a card
  ({ pcs, cards, runs }) => pcs * cards * runs * 185, // a line of its log
  ({ pcs, cards, runs, files }) => pcs * cards * Math.min(files, runs) * 200, // a backup file
  ({ lists = {} }) => Object.entries(lists).reduce((sum, [id, many]) => sum + many * (TAKES_EACH[id as ListId] ?? RECORD), 0),
];
export const MOST_BYTES = 10 * GB;
export const bytesOf = (scene: Scene) => TAKES.reduce((sum, of) => sum + of(scene), 0);
// One that is too big is never told as if it was not: up is always rounded up.
export function sizeText(bytes: number, up = false) {
  const units = ["KB", "MB", "GB", "TB"];
  let n = bytes / KB, i = 0;
  while (n >= 999.5 && i < units.length - 1) { n /= 1000; i++; }
  return `${up ? Math.ceil(n) : Math.max(1, Math.round(n))}${units[i]}`;
}
export function tooBig(scene: Scene): string {
  const bytes = bytesOf(scene);
  return bytes > MOST_BYTES ? `약 ${sizeText(bytes, true)}, ${sizeText(MOST_BYTES)}까지` : "";
}
