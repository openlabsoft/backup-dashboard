# Backup Dashboard

**English** | [한국어](README.ko.md)

## Backup automation and management software

Backs up Perforce, SVN, Gitea, Forgejo, GitLab and ordinary folders to a disk, a shared folder or nine clouds. It is a **web application that runs on Node.js**: you open it in the browser.

- **Pick a time** and backups run by themselves. You see what was backed up and when, what comes next, and how far the current one is.
- **Professional support for repository servers.** Each one is backed up the way it needs.
- **Git and SVN folders** can be updated first and then backed up.
- **Easy to set up.** It finds your servers, fills in the fields and tells you right away whether they are right.
- **Tells you when something goes wrong**, by e-mail or messenger.
- **Free**, at home and at work. Open source under the MIT license.

![The dashboard with example backups](docs/dashboard.png)

## Supported features

### Backup sources

- Any ordinary folder
- Git and SVN folders (can be updated first)
- Perforce (Helix Core)
- SVN (Subversion, VisualSVN Server)
- Gitea
- Forgejo
- GitLab

### Backup destinations

- Disk in the PC, external disk
- Shared folder
- Google Drive
- OneDrive
- Dropbox
- Amazon S3
- Microsoft Azure (Blob Storage)
- NAVER Cloud (Object Storage)
- Backblaze B2
- Wasabi
- Cloudflare R2

### Backup file formats

- Dump (made by the server's own backup tool)
- ZIP archive
- Plain folder copy

### Notifications

- E-mail
- Slack
- Discord
- Telegram
- Microsoft Teams
- Webhook
- KakaoTalk

### Operating systems

- Windows
- macOS
- Linux

### Languages

- English
- Korean
- 62 more languages (main texts only)

## Installation

**A web application that runs on Node.js.** Install [Node.js and Git](#required) first.

**1. Get it**

```sh
git clone https://github.com/openlabsoft/backup-dashboard
```

**2. Start it**

Run it in the `backup-dashboard` folder.

| | File |
|---|---|
| **Windows** | `start.cmd` |
| **macOS** | `start.command` |
| **Linux** | `start.sh` |

To back up a Perforce, Gitea or SVN server, run it as administrator.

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
