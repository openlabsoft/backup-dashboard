# Backup Dashboard

**English** | [한국어](README.ko.md)

## That boring thing you never want to do. The one that nags at you when you don't.

**Backup automation is back.** Backups run by themselves, and you see it all at a glance.

- **Pick a time** and backups run by themselves. You see what was backed up and when, what comes next, and how far the current one is.
- **Repository servers and ordinary folders.** Each server is backed up the way it needs, with professional support.
- **Git and SVN folders** can be updated first and then backed up.
- **Easy to set up.** It finds your servers, fills in the fields and tells you right away whether they are right.
- **Tells you when something goes wrong**, by e-mail or messenger.
- **Free**, at home and at work. Open source under the MIT license.

![The dashboard with example backups](docs/dashboard.png)

## What is supported

| | |
|---|---|
| **Data** | Any ordinary folder, Perforce, SVN, Gitea, Forgejo, GitLab |
| **Places to save to** | Disk, external disk, shared folder, Google Drive, OneDrive, Dropbox, Amazon S3, Microsoft Azure, NAVER Cloud, Backblaze B2, Wasabi, Cloudflare R2 |
| **Backup files** | Dump, zipped folder, folder as it is |
| **Notices** | E-mail, Slack, Discord, Telegram, Microsoft Teams, webhook, KakaoTalk |
| **Systems** | Windows, macOS, Linux |
| **Languages** | 64 (English and Korean in full, the main texts in the others) |

## Installation

You need [Node.js and Git](#required).

**1. Get it**

```sh
git clone https://github.com/openlabsoft/backup-dashboard
```

**2. Start it**

In the new `backup-dashboard` folder, run just this. It installs the rest by itself and starts.

| | Run | To back up a Perforce, Gitea or SVN server |
|---|---|---|
| **Windows** | Double-click `start.cmd` | Right-click it and choose **Run as administrator** |
| **macOS** | `./start.sh`, or double-click `start.command` | `sudo ./start.sh` |
| **Linux** | `./start.sh` | `sudo ./start.sh` |

Then open http://localhost:3011 on the same PC.

### Required

| | Node.js (24 or newer) | Git |
|---|---|---|
| **Windows** | [Download](https://nodejs.org/en/download) | [Download](https://git-scm.com/download/win) |
| **macOS** | [Download](https://nodejs.org/en/download) | [Download](https://git-scm.com/download/mac) |
| **Linux** | [Download](https://nodejs.org/en/download) | [Download](https://git-scm.com/download/linux) |

## Claude and Codex (MCP)

1. Press **Connect MCP** in the dashboard, then **Make a key**.
2. Run the command it shows once.
3. Say what you want: "Set up a backup of Perforce." "Start the backup."

They can do the installation too:

> Install https://github.com/openlabsoft/backup-dashboard on this PC and start it. Read AGENTS.md first.

## More

[Manual](docs/manual.md) · [MIT license](LICENSE) · [Report a problem](https://github.com/openlabsoft/backup-dashboard/issues)

---

<sub>**Beta version.** Do a test run first and restore one backup yourself. The marks come from [Simple Icons](https://simpleicons.org); the trademarks belong to their owners.</sub>
