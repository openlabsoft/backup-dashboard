// What was set once and cannot be changed in the settings: how long something may take, how many there may be, how often is looked.
// The page shows all of it under Dashboard settings > Fixed limits, see Fixed.tsx. Whatever is added here belongs there too, and so does everything the program decides by itself. Nothing here may need Node.
const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H;
export const FIXED = {
  tailLevels: 10, tailBytes: 240,
  // How long a backup may take is not here: that can be changed, see limits.ts.
  // Waiting for a server to be on or off again, and for a file that another program holds.
  service: 2 * M, away: 3 * M, held: 30 * S,
  // Clouds: without progress, for a whole backup to be read, for somebody to sign in.
  stuck: 10 * M, reading: D, signIn: 10 * M, signInCode: 15 * M,
  tick: M, quiet: M, late: 90 * S, version: 5 * M, versionDev: 5 * S, versionDevFor: 30 * M, versionAgain: 3 * S,
  relayRefresh: 5 * S, relayProgress: 3 * S, relayWatch: M,
  relayPcs: 10, relayCards: 20, relayVirtual: 10 * S,
  relayTransfers: 10, relayResult: 30 * S, relayPass: 2 * M,
  relayRead: 10 * M, relayAlive: 30 * M, relayDay: D, relayPart: 899_000, relayBatch: 9_000_000, relayWait: 3 * S, relayRetry: M, relayCommand: 4096,
  sendFile: 20 * 1024 ** 3, sendFiles: 50, mirrorFiles: 1000, mirrorList: 512 * 1024, mirrorAll: 200_000, sendWait: 10 * M, // files of a phone: how big one may be, how many are asked for at once, how many a list of a phone backup tells of and how many bytes it has, how many files one brings, how long a broken one is kept
  notifyAgain: [10 * S, M, 5 * M], pairCode: 2 * H, pcGone: 5 * M, cutSoon: 2 * D, fullSoon: 14, // fullSoon: days
  spare: 0.2, little: 0.05, disk: 30 * S, diskLeast: 3 * S, cloud: 5 * M, cloudOpen: M, original: 6 * H, originalFailed: 10 * M,
  members: 50, keys: 20, password: 8, tries: 5, rest: M, stay: 30 * D,
  virtual: 24 * H,
  trash: 500, logDays: 30 * D, logFile: 10 * 1024 ** 2, logs: 200 * 1024 ** 2, records: 5 * S, ship: 30 * M, shipLeft: 2 * H, // the log in data/logs: how long, how big one file and all of them; how often the page "기록" is read anew at most
  repoDeep: 6, svnDeep: 5,
  going: 10, done: 100, drills: 100, recent: 30 * D, // icons in the lines of those that run, of those that are done and of the regular restore tests; how long a backup counts as recent
};
