# Backup Dashboard (Node.js web application)

## Backup automation and management software

## Supported features

- **Automatic backup:** day and time schedule, automatic retry after failure
- **Status:** backup history, backup schedule, backup progress
- **Server data backup:** official backup method of each server
- **Git and SVN folders:** support for automatic updates to the latest version before backup
- **Setup:** automatic server detection, settings test
- **Notifications:** e-mail and messenger alerts for backup success and failure

## Required software

- **Node.js 24 or later:** [Windows](https://nodejs.org/en/download) · [macOS](https://nodejs.org/en/download) · [Linux](https://nodejs.org/en/download)
- **Git:** [Windows](https://git-scm.com/download/win) · [macOS](https://git-scm.com/download/mac) · [Linux](https://git-scm.com/download/linux)

![Backup Dashboard](docs/dashboard.png)

## Supported data and services

### Data to back up

- Any ordinary folder
- Git and SVN folders (support for automatic updates to the latest version before backup)
- Perforce server data (Helix Core)
- SVN server data (Subversion, VisualSVN Server)
- Gitea server data
- Forgejo server data
- GitLab server data

### Backup storage locations

- Internal disk, external disk
- Shared folder
- Google Drive
- Google Drive API
- OneDrive
- Dropbox
- Amazon S3
- Microsoft Azure (Blob Storage)
- NAVER Cloud (Object Storage)
- Backblaze B2
- Wasabi
- Cloudflare R2

### Backup file formats

- Dump (official backup method of the server)
- ZIP file
- Uncompressed folder copy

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
- 62 other languages (partial translation)

## Installation

### Download

```sh
git clone https://github.com/openlabsoft/backup-dashboard
```

### Executable file

**Start**

- **Windows:** `start.bat`
- **macOS:** `start.command`
- **Linux:** `start.sh`

**Start and open the web browser**

- **Windows:** `start-with-open-browser.bat`
- **macOS:** `start-with-open-browser.command`
- **Linux:** `start-with-open-browser.sh`

Perforce, Gitea and SVN server data backup: administrator privileges required

### Web address

http://localhost:3011

## Claude and Codex connection (MCP)

- **Connection:** **Connect MCP** in the dashboard > **Make a key** > run the displayed command in a terminal
- **Example requests:** "Set up a Perforce backup", "Start the backup"
- **Example installation request:** "Install https://github.com/openlabsoft/backup-dashboard on this PC and start it, as described in AGENTS.md."

## More information

- [Detailed manual](docs/manual.md)
- [Report an issue](https://github.com/openlabsoft/backup-dashboard/issues)

## License

[MIT License](LICENSE)

---

<sub>**Beta version.** Test backup and restore recommended before use. Service logos: [Simple Icons](https://simpleicons.org). Trademarks belong to their respective owners.</sub>
