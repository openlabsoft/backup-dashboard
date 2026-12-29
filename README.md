# Backup Dashboard

**English** | [한국어](README.ko.md)

## That boring thing you never want to do. The one that nags at you when you don't.

**Backup automation is back.** Backups run by themselves, and you see it all at a glance.

Pick a time, and the dashboard takes it from there. Drop by now and then to watch: what was backed up and when, what comes next, and how far the current one is.

**Backs up the data of repository servers, and ordinary folders.** Documents, photos, projects: any folder works as it is. Repository servers get professional support: for Perforce, SVN, Gitea, Forgejo and GitLab it also knows how each server wants to be backed up.

**Updates Git and SVN folders before it backs them up.** It notices when there are some in your folder. Choose it once, and every backup fetches the latest version first. Work you have not pushed or committed yet is left alone.

**Runs on Windows, macOS and Linux**, and saves to a disk, a shared folder or [nine clouds](#where-should-it-all-go), from Google Drive to Amazon S3. If something goes wrong, it tells you.

**Setting it up is easy.** Perforce, Gitea and SVN on this PC are found and filled in for you, folders are picked from a list, and every field tells you right away whether it is right.

**Free, at home and at work.** Open source under the MIT license.

**Speaks 64 languages.** It starts in the language of your browser.

![The dashboard with example backups](docs/dashboard.png)

## What is supported

**Data it backs up**

- Any ordinary folder (Git and SVN folders can be updated first)
- Perforce (Helix Core)
- SVN (Subversion, VisualSVN Server)
- Gitea
- Forgejo
- GitLab

**Places it saves to**

- A disk in the PC, an external disk, a shared folder
- Google Drive
- OneDrive
- Dropbox
- Amazon S3
- Microsoft Azure (Blob Storage)
- NAVER Cloud (Object Storage)
- Backblaze B2
- Wasabi
- Cloudflare R2

**Systems it runs on:** Windows, macOS, Linux

More in [What can it back up?](#what-can-it-back-up) and [Where should it all go?](#where-should-it-all-go)

## Just tell Claude or Codex

Connect once, then say what you want: **"Set up a backup of Perforce."** **"Start the backup."** **"Back up this folder to E: every night."** It finds the server, fills in the settings, checks them, and you are done.

**Let it do the installing.** Paste this into Claude Code or Codex on the PC:

> Install https://github.com/openlabsoft/backup-dashboard on this PC and start it. Read AGENTS.md first.

**Connect it to the dashboard.**

1. Press **Connect MCP** under the title of the dashboard.
2. Press **Make a key**. It can do everything below from the start; there is nothing to set.
3. Copy the command for your program and run it once in a terminal. For Claude it looks like this:
   ```sh
   claude mcp add --transport http backup-dashboard http://localhost:3011/api/mcp --header "Authorization: Bearer YOUR_KEY"
   ```

Then say it like this:

| What you want | Say |
|---|---|
| Set up Perforce | "Set up a backup of Perforce to E:\Backup." |
| Set up Gitea | "Set up a backup of Gitea, every night at 2, keep ten." |
| Set up a folder | "Back up D:\Work to E:\Backup every day." |
| Change something | "Keep ten backups of my documents instead of three." |
| See how things stand | "Did all backups go well yesterday?" |
| See what comes next | "Which backups run next, and when?" |
| Find out what went wrong | "Did any backup fail? Tell me why." |
| Read the log | "Show me the last five backups of my documents with size and time." |
| Try it without saving | "Do a test run of the Gitea backup." |
| Back up | "Back up my documents now." |
| Stop | "Cancel the backup that is running." |
| Automatic backups | "Switch off automatic backups for Gitea." |
| Get a report | "Check every backup and sum up what I should look at." |

Treat the key like a password. Deleting, members, passwords and connecting a cloud stay with the page. Once one backup is connected to a cloud, new ones can use the same: "Save it to the same Google Drive as Gitea."

## Install and start it yourself

There is no .exe. You get the source and Node.js runs it, so you can read what the program does. It is the same on every system: install Node.js and Git, download, start.

### Windows

1. Install the **LTS** version of [Node.js](https://nodejs.org) (24 or newer) and [Git](https://git-scm.com/download/win). Keep pressing **Next**.
2. Open a new **Command Prompt** and download the program. `C:\Tools` is only an example.
   ```bat
   mkdir C:\Tools
   cd /d C:\Tools
   git clone https://github.com/openlabsoft/backup-dashboard
   ```
3. Double-click `start.cmd` in the new folder. A window named `Backup dashboard` opens minimized in the taskbar; closing it stops the program.

For Perforce, Gitea or SVN, right-click `start.cmd` and choose **Run as administrator**: their services have to be stopped and started.

### macOS

1. Install the **LTS** version of [Node.js](https://nodejs.org) (24 or newer). Git comes with `xcode-select --install`.
2. Open **Terminal**, download and start:
   ```sh
   git clone https://github.com/openlabsoft/backup-dashboard
   cd backup-dashboard
   ./start.sh
   ```

Later a double-click on `start.command` does the same. If macOS does not let it read a folder, allow Terminal under **System Settings > Privacy & Security > Full Disk Access**. For Perforce, Gitea or SVN start it with `sudo ./start.sh`.

### Linux

1. Install Git and [Node.js](https://nodejs.org/en/download) 24 or newer. The version of your distribution can be older: check with `node -v`.
2. Download and start:
   ```sh
   git clone https://github.com/openlabsoft/backup-dashboard
   cd backup-dashboard
   ./start.sh
   ```

A server without a desktop is fine: open the page from another PC, at the address of the server. For Perforce, Gitea or SVN, and to read the files of other accounts, start it with `sudo ./start.sh`. Services are stopped and started through systemd.

### Then, on every system

1. The first start downloads and builds what it needs and takes a few minutes.
2. Open http://localhost:3011 **on the same PC** and choose the name and password of the administrator. On a server without a desktop, run `ssh -L 3011:localhost:3011 you@server` on your own PC and open the same address there.
3. Press **+ Add backup** and choose what to back up. Perforce, Gitea and SVN on this PC are found and filled in by themselves; folders are picked with **Browse**. **Test** next to a field tells you whether it is right, and **Test run** tries the whole backup without stopping a server.
4. Leave **Start with the PC** ticked: without it there are no automatic backups after the PC was switched off and on. Windows asks for permission once.

## Does this sound like you?

- You back up your folders **by hand** and sometimes forget.
- You want a copy **outside the building**, in the cloud you already use.
- You want to know **right away when a backup fails**, on your phone or in the team chat.
- You are **not sure that your backup could really be restored**.
- You **run your own Perforce, SVN, Gitea, Forgejo or GitLab**, at home, in a small team or in a company.
- You work with **big game or art files** and do not want the server off for hours.

## What can it back up?

Any folder. And for repository servers it goes further: copying the folder of a running server often gives a backup that cannot be restored, because the database and the files no longer match. So it backs up each one the way it needs.

| What | What it does for you |
|---|---|
| **Any folder** | Packs it into one .zip file, or copies it as it is and next time only what changed. Git and SVN copies in it can be updated first |
| **Perforce** | Copies most files while the server is on, stops it only for the checkpoint and what changed since, starts it again and checks the checkpoint for damage |
| **SVN** | Uses `svnadmin` to copy or dump every repository, with the server stopped meanwhile |
| **Gitea** | Runs `gitea dump` with the service stopped, starts it again and waits until it answers |
| **Forgejo** | Stops Forgejo in Docker or over SSH, brings its `forgejo dump` here and starts it again |
| **GitLab** | Stops the parts that people use, runs `gitlab-backup`, starts them again and adds the settings and secrets, without which it cannot be restored |

Each card also tells you, step by step, how to restore it.

## Where should it all go?

Choose the place for each backup by itself.

| Place | What you need |
|---|---|
| **Disk or shared folder** | A path such as `E:\Backup`, `\\server\backup` or `/mnt/backup` |
| **Google Drive** | An OAuth client of your own and the address of a folder |
| **Amazon S3** | A bucket and an access key |
| **Microsoft Azure** | A container in a storage account (Blob Storage) and the account key |
| **OneDrive** | An app you register once at Microsoft, then a sign-in with a code |
| **Dropbox** | An app you make once at Dropbox, then a sign-in with a code |
| **NAVER Cloud** | A bucket in Object Storage and an API key |
| **Backblaze B2** | A bucket and an application key |
| **Wasabi** | A bucket and an access key |
| **Cloudflare R2** | A bucket and an R2 API token |

- Uploads run while the PC is locked or nobody is signed in. What is broken off goes on with the next backup.
- Every file is checked as it arrives, and again when all are there. Only then does the backup count, and only then is the oldest one deleted.
- When a folder is uploaded as it is, only changed files are sent.
- **Test** next to the bucket really puts a small file there and takes it away again.
- Backblaze B2 hides deleted files instead of removing them. Set **Lifecycle Settings** of the bucket to "Keep only the last version of the file", or the old backups keep costing money.

## What it does

- **Shows every step.** Boxes and arrows show what a backup does, where it is now and where it stopped. Click a box to read more.
- **Test run.** Checks folders, free space, services, server answers and the connection to the cloud without stopping a server or saving anything.
- **Easy settings.** Finds the servers on this PC and fills in the fields. Folders, buckets and regions are chosen from lists, and every field has a test.
- **Git and SVN folders.** Found inside the folder you back up, and brought up to date first if you like.
- **Schedule.** Every few days or on chosen weekdays, with retries after a failure. Missed backups are caught up.
- **Keeps as many as you want.** Only backups this program made are ever deleted.
- **Nine clouds.** Google Drive, Amazon S3, Microsoft Azure, OneDrive, Dropbox, NAVER Cloud, Backblaze B2, Wasabi and Cloudflare R2, without a drive letter. Buckets, regions and Google Drive folders are chosen from a list, and every place has a link that shows how to set it up.
- **Eggs.** One for each backup that is kept. Press one to see when it was made, where it is and how big it is.
- **Notices** by e-mail, Slack, Discord, Telegram, Microsoft Teams, any webhook or KakaoTalk.
- **MCP** for Claude, Codex and other programs: they set up, start and check backups for you.
- **Members.** People sign up, and the administrator decides: look only, change settings, or also delete.
- **Backup queue.** The next seven days with a backup in one line at the top, and everything of the next 30 days in a list. A failed backup turns red there and on its card until it works again.
- **Compact view.** One line for each backup.
- **Guide.** **How to use** at the top of the page explains the first steps and every setting, with a short tour if you want one.
- **Update button** for new versions.
- **Themes**, and Tori, a small gardener who tells you how the backups are doing.

## What is backed up

You choose how many to keep and what the backup files look like, with the same names for every kind: a **dump** made by the server's own tool, a **zipped folder**, or the **folder as it is**.

| Kind | Dump | Zipped folder | Folder as it is |
|---|---|---|---|
| Folder | | yes | yes |
| Perforce | checkpoint, recommended | yes | yes |
| SVN | `svnadmin dump`, recommended | | yes |
| Gitea | `gitea dump`, recommended | yes | yes |
| Forgejo | `forgejo dump` | | |
| GitLab | `gitlab-backup` with settings and secrets | | |

- **Every server stops for part of the backup**, because a backup made while somebody pushes can be broken without anybody noticing. It is started again by itself, also when the backup fails or is cancelled. SVN needs the name of its service for that; leave it empty only when there is no server, just the folder.
- **When a backup failed or was missed** because the PC was off, it is tried again until it works, or waits for the next time: you choose.
- **You name the backup files**, and the date is put behind: `perforce-20261228-103000`. A second backup of the same kind gets `perforce-02`, so no two are ever mixed up.
- **Copy and .zip of Gitea** work only with SQLite and when everything is inside the Gitea folder. Otherwise use the dump.
- Forgejo and GitLab can run on this PC or on another one. SSH signs in with a key only. That account must be able to use `sudo` without a password.

## Languages

Choose one of 64 in **Dashboard settings > Language**. English and Korean are complete. The other 62 have the texts you always see, such as buttons, states, menus and signing in; the rest is shown in English for now. Corrections are welcome: each language is one file in `src/i18n`.

The language of the notices is chosen separately in **Dashboard settings > Notices**.

## Good to know

- **The program has to be running for backups to happen.** Switch on **Dashboard settings > Autostart** to start it with the PC, before anyone signs in, and restart the PC once.
- On Windows it then runs as the system account. It may not reach shared folders of other PCs or drives such as `G:`, and since it cannot open a folder window, the page offers to copy the address instead.
- For one minute after a start no backup begins, so that servers and the network are ready.
- **Other PCs and phones** can open the page at the address shown in **Dashboard settings > Sign in**. Nobody sees anything before signing in. Allow the port in the firewall of the PC.
- The page uses http without encryption. **Use it only in your own network and do not open the port to the internet.**
- Whoever may change settings can back up any folder of this PC and choose programs to run. Give that only to people you trust.
- Forgot the administrator password? Run `reset-login.cmd` (`./reset-login.sh` on macOS and Linux) in the program folder and reload the page. Everything else stays.
- **On macOS and Linux** the owner and the rights of files are kept when the dashboard runs with `sudo` and the disk supports it. A .zip file and an upload to a cloud hold the files without their owner and without symbolic links.
- The port is in `settings.json`. Restart after changing it.

## Update: one button

When a new version is out, the version at the top right turns into an **Update** button that shivers, and the activity says so too. Press it: the program fetches the new version, builds it and starts again in about a minute. Your settings and backups stay. If the new version does not build, it goes back to the one before. Nothing is updated by itself.

This works through Git, so install with `git clone` as above. A folder downloaded as a ZIP file runs too, but has no update button.

### If you forked it

The button takes new versions from the repository you cloned, so with a fork that is your fork. It never merges: it only moves forward.

1. Press **Sync fork** on the GitHub page of your fork. If your changes touch the same lines, GitHub asks you to resolve them there.
2. Press **Update** in the dashboard.

If you changed files on the PC itself, commit and push them to your fork first. When the PC and the repository have gone different ways, the button stops and changes nothing; merge them with Git yourself.

## Restore: the whole point of a backup

You get a **guide for every backup**. Press **How to restore** on its card and follow the steps for that server. With Claude or Codex restoring is very convenient: show them the guide and let them help you through it.

Rename the old folder instead of deleting it, and use the same version of the server as for the backup.

## Your data

Settings, logs and connections are in the `data` folder and never leave the PC. Google, Kakao and mail secrets, cloud keys, webhook addresses and tokens are stored there **without encryption**, so protect that folder. Passwords of members are stored as hashes. Git ignores `data`.

To move to another PC, copy `backups.json` and `history` from it.

## For developers

React and Vite in `src/components`, NestJS in `src/server`, the backups themselves in `src/lib`. `npm run dev` shows changes to the page at once, using the running program. `npm run check` and `npm run build` have to pass. See [AGENTS.md](AGENTS.md) for the rules.

## License

[MIT](LICENSE). The Galmuri font in `src/fonts` is under the SIL Open Font License.

---

<sub>**Beta version.** macOS and the clouds other than Google Drive have only just been added. As with every backup program, do a test run first and restore one backup, so that you know how it goes. Ideas and questions are welcome: press Report a problem at the top of the dashboard or open an [issue](https://github.com/openlabsoft/backup-dashboard/issues). The marks of the storage services come from [Simple Icons](https://simpleicons.org); the trademarks belong to their owners.</sub>
