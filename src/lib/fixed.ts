// What was set once and cannot be changed in the settings: how long something may take, how many there may be, how often is looked.
// The page shows all of it under Dashboard settings > Fixed limits, see Fixed.tsx. Whatever is added here belongs there too, and so does everything the program decides by itself. Nothing here may need Node.
const S = 1000, M = 60 * S, H = 60 * M, D = 24 * H;
export const FIXED = {
  // How long a backup may take is not here: that can be changed, see limits.ts.
  // Waiting for a server to be on or off again, and for a file that another program holds.
  service: 2 * M, away: 3 * M, held: 30 * S,
  // Clouds: without progress, for a whole backup to be read, for somebody to sign in.
  stuck: 10 * M, reading: D, signIn: 10 * M, signInCode: 15 * M,
  tick: M, quiet: M, late: 90 * S, version: 5 * M, versionDev: 5 * S, versionDevFor: 30 * M, versionAgain: 3 * S,
  notifyAgain: [10 * S, M, 5 * M], pcGone: 5 * M, cutSoon: 2 * D,
  spare: 0.2, little: 0.05, disk: 30 * S, cloud: 5 * M, original: 6 * H,
  members: 50, keys: 20, password: 8, tries: 5, rest: M, stay: 30 * D,
  trash: 500, logDays: 30 * D, logFile: 10 * 1024 ** 2, logs: 200 * 1024 ** 2, records: 5 * S, ship: 30 * M, shipLeft: 2 * H, // the log in data/logs: how long, how big one file and all of them; how often the page "기록" is read anew at most
  repoDeep: 6, svnDeep: 5,
  going: 10, done: 50, lines: 200, recent: 30 * D, // icons in the lines of those that run and of those that are done, and lines of the backup history before more are asked for; how long a backup counts as recent
};
