# For Claude and Codex

This is the backup dashboard. Some people have you install it, set it up or change it. `README.md` says what it does, `docs/manual.md` and `docs/manual.ko.md` have the details. Talk to people plainly, in their own language.

## Rules

- Only the top tab bar may switch dashboard tabs. Show details and actions in place, even when a button could name the destination.
- Never ask for passwords, tokens or client secrets, and never enter them. People type them into the page themselves.
- The `data` folder holds settings, secrets and logs. Do not show, commit or delete what is in it.
- Ask before you delete backups or original folders, or stop a server or service.
- Only backups this program made may be deleted. Never report a backup as successful that could not be restored.
- Several PCs (`src/lib/pcs.ts`): a managed PC takes orders only about backups (`MAY`), with the level of the member who gives them. Members, keys, notices and sign-in stay on their own PC.
- Do not open a way around signing in and permissions (`src/server/main.ts`, `src/lib/login.ts`). A new address needs its level in `needs`; without one it is for the administrator only. MCP (`src/server/mcp.controller.ts`) can set up and change backups, but never gets secrets, members or deleting, and takes programs and services only from what `find_servers` found on the PC. For another computer over SSH it takes the address, the place of the key file (never the key) and the folder of the server from the person, and a container only if it is there. What developer mode shows lives in the memory of the server alone (`src/lib/virtual`, one world for each administrator). `src/server/virtual.ts` looks at every request before the real addresses do: one with a virtual id is answered there and never goes on to a setting, a disk, a cloud, a notice or another PC, and nothing virtual is told to other people, PCs, reports or the other tools of MCP. The tools of MCP for it (`src/server/virtual-mcp.ts`) work only while it is switched on, which MCP itself cannot do, only with a key of the administrator, and every answer says that it is virtual.

## Install and start

- Runs on Windows, macOS and Linux. Git and Node.js 24 or newer are needed; the start files install what is missing (`install.ps1`, `install.sh`). `start.bat` (Windows) or `./start.sh` (macOS, Linux) installs, builds and starts, and keeps running: start it in the background. `start-with-open-browser` does the same and opens the page in the browser. The port is in `settings.json`.
- Backups that stop and start a service, which is every repository server (Perforce, Gitea, SVN), need administrator rights: `sudo ./start.sh`, or on Windows a start as administrator. The person decides that.
- On the first visit, on the PC itself, the person chooses the name and password of the administrator.
- After adding a backup, use **Test run** first. It does not stop a server.

## Changing the code

- The page is in `src/components` (React), the server in `src/server` (NestJS), the backups in `src/lib`. `dist` is built; do not edit it.
- What differs between Windows, macOS and Linux goes through `src/lib/platform.ts`.
- To push a version: one commit, then `npm run push -- <the tests of what was changed>`. It takes the newest number, checks types once, builds, runs those tests and pushes. When somebody else was faster it does all that again only if both changed the same files or files that use each other, and otherwise only checks types.
- Try out only what was changed: a real Docker only when something about Docker was changed, and pictures only of screens that look different. For a word or a colour, neither. For code that deletes, overwrites or restores, leave out no test.
- For a trial run set `BACKUP_DATA_DIR` to an empty folder and `PORT` to another number, so that real settings and backups are left alone.
- Never use a middle dot as a separator in visible or accessible text, notifications, mail, Help or translations. Use spacing for values, commas for lists and parentheses for extra context. Preserve required spelling.
- Make each screen clear at a glance. If anything needs explaining, improve its name and appearance without adding text.
- Keep every button clickable at full contrast, even during requests. Prevent duplicate actions and briefly explain blocked clicks in the shared speech bubble above the button.
- Which of the two kinds a store is always stands on the same label, `src/components/StoreRole.tsx`: green for a backup store, blue for a permanent one, white text (`--store-backup` and `--store-permanent` in `src/globals.css`). The phone app uses the same colours. Leave names given by people, sentences and buttons as plain text.
- A file in another store is another file, also of the same backup and with the same name: show and count each as an egg of its own and never put several into one. What tells files apart is the PC, the store and the path (`fileId` in `src/lib/file-eggs.ts`), never the name or the date alone.
- Show only names, values, statuses and buttons. Improve labels and layout instead of adding instructions, parenthetical explanations or repeated text. Keep errors and failure reasons brief. Reserve guidance for cloud key setup, restore procedures and Help. Review every new string before pushing and remove anything unnecessary.
- Texts on the page are written in Korean in the code and looked up in `src/i18n/<language>.json` by that Korean text. After adding or changing one, `node scripts/i18n.mjs en` lists what is missing. Fill in English at least.
- When the way to use it changes, change `docs/manual.md` and `docs/manual.ko.md` too. The README stays short, in English only, with facts instead of instructions.
- A new version is one commit. Its title is `Version <last number + 1>: <what was done, short, in English>`, with the details under it in English, and nothing personal in either. The program reads the number from the title (`src/lib/version.ts`).

## Before a public version

1. `npm run check` and `npm run build` pass.
2. All tests: `node --test "scripts/*.test.mjs"`. Only those that failed in the last public version too may fail.
3. `docs/manual.md` and `docs/manual.ko.md` are up to date.
4. Restore tests in a real Docker with made-up backups, and pictures of the screens that changed since then: Korean and English, wide and narrow.
5. Nothing personal in files, pictures or commits.
