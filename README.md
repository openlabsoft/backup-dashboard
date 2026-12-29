# Backup Dashboard

**English** | [한국어](README.ko.md)

## Backup automation and management software

**Node.js web application**

- **Automatic backups:** scheduled by day and time
- **Status:** backup history, next backups, progress
- **Server backups:** official backup method of each server
- **Git and SVN folders:** updated to the latest version, then backed up
- **Setup:** automatic server detection, settings test
- **Notifications:** e-mail and messenger alerts when a backup fails
- **Price:** free for personal and business use (MIT License)

![Backup Dashboard](docs/dashboard.png)

## Supported features

### Backup sources

- Any ordinary folder
- Git and SVN folders (updated, then backed up)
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

- Dump (official server backup)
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
- 62 other languages (partly translated)

## Installation

### Download

```sh
git clone https://github.com/openlabsoft/backup-dashboard
```

### Executable file

- **Windows:** `start.cmd`
- **macOS:** `start.command`
- **Linux:** `start.sh`

Perforce, Gitea and SVN server backups: administrator privileges required

### Web address

http://localhost:3011

### Required software

- **Node.js 24 or later:** [Windows](https://nodejs.org/en/download) · [macOS](https://nodejs.org/en/download) · [Linux](https://nodejs.org/en/download)
- **Git:** [Windows](https://git-scm.com/download/win) · [macOS](https://git-scm.com/download/mac) · [Linux](https://git-scm.com/download/linux)

## Claude and Codex connection (MCP)

- **Connection:** **Connect MCP** in the dashboard > **Make a key** > run the displayed command in a terminal
- **Example requests:** "Set up a Perforce backup", "Start the backup"
- **Example installation request:** "Install https://github.com/openlabsoft/backup-dashboard on this PC and start it. Read AGENTS.md first."

## More information

- [Detailed manual](docs/manual.md)
- [Report an issue](https://github.com/openlabsoft/backup-dashboard/issues)
- [MIT License](LICENSE)

---

<sub>**Beta version.** Test backup and restore recommended before use. Service logos: [Simple Icons](https://simpleicons.org). Trademarks belong to their respective owners.</sub>
