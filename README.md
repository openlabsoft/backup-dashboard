# Backup Dashboard (Node.js web application)

## Backup automation and management software

**Designed to manage backups for a single PC or hundreds of PCs.**

## Full-course service: from backup to restore

**A backup file is only the start. This dashboard also shows whether the backup really comes back.**

![1 Back up, 2 Restore test, 3 Look inside, 4 Restore, 5 Regular checks](docs/full-course.svg)

| Backup of | Restore test in Docker | Look inside | Restore in the dashboard | Regular checks |
| --- | --- | --- | --- | --- |
| **Gitea** (SQLite) | Runs as a real server | In the browser | Yes | Yes |
| **Perforce** (Helix Core) | Runs as a real server | In P4V | Yes | Yes |
| **Folders, SVN** | Unpacked, every file checked | Its files, by command | Yes (no SVN dumps) | Yes |
| **Databases and all other kinds** | Unpacked, every file checked | Its files, by command | Step-by-step guide | Yes |

- **Your data stays safe:** tests run apart from the original, and a restore keeps the old folder next to the new one
- **Regular checks:** the newest backup is tested every few days or on chosen weekdays, and a failed test is told by e-mail or messenger
- **Docker is optional:** without it, a backup is unpacked into a test folder and checked there
- **Not for synced backups:** a folder that is only kept in sync has no backup file to test or restore

## Supported features

- **Backup dashboards of several PCs managed on one page:** remote settings, remote start, connection with one copied text
- **Automatic backup:** day and time schedule, automatic retry after failure
- **Status:** backup schedule, backup progress, backup history, size and free space of each storage location
- **Disk management:** size of the backups on each disk and cloud account, removal of chosen old backups
- **Statistics:** charts of the backups made, success and failure, size, duration
- **Copy stores:** folders for an extra copy of chosen backup files
- **Automatic archive:** one good backup of every week, month or year copied to permanent storage, all kept or only the latest
- **Server data backup:** official backup method of each server and database, automatic stop and restart of the server where needed
- **Verification:** ZIP files and dumps are read to the end after they were made, uploads are compared with the original
- **Several storage locations:** one backup to folders and clouds at the same time
- **Backup files:** number to keep, automatic removal of old backups, download in the browser
- **Backup file explorer:** backup files of several PCs and clouds on one page, move, copy and download, drag and drop, search, undo
- **Restore guide:** steps and commands for each kind of backup
- **Git and SVN folders:** support for automatic updates to the latest version before backup
- **Setup:** automatic server detection, settings test, test run without saving, picture guides for cloud keys
- **Members:** sign-in with four permission levels
- **Notifications:** e-mail and messenger alerts for backup success and failure, a failed restore test, low storage space, a disconnected PC, and a cloud connection that ends or was cut
- **Weekly summary:** successes, failures, cards that failed and free space of the past week in one message, by e-mail or messenger
- **Developer mode:** virtual PCs, backup cards, disks and restore tests for trying out the dashboard, with simulated success, failure and problems, without touching real files, for administrators only

## Required software (installed automatically at the first start when missing)

- **Node.js 24 or later:** [Windows](https://nodejs.org/en/download), [macOS](https://nodejs.org/en/download), [Linux](https://nodejs.org/en/download)
- **Git:** [Windows](https://git-scm.com/download/win), [macOS](https://git-scm.com/download/mac), [Linux](https://git-scm.com/download/linux)

## Executable file

**Start**

- **Windows:** `start.bat`
- **macOS:** `start.command`
- **Linux:** `start.sh`

**Stop**

- **Windows:** `stop.bat`
- **macOS:** `stop.command`
- **Linux:** `stop.sh`

**Start and open the web browser**

- **Windows:** `start-with-open-browser.bat`
- **macOS:** `start-with-open-browser.command`
- **Linux:** `start-with-open-browser.sh`

## Web address

http://localhost:3011

**Android app:** [Backup Dashboard for Android](https://github.com/openlabsoft/backup-dashboard-android), receives the notifications of the dashboard on a phone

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
- Databases: Oracle Database, PostgreSQL, Microsoft SQL Server, MongoDB, MySQL, MariaDB, Redis, SQLite, Elasticsearch, Apache Cassandra
- TeamCity (settings, projects, database, plugins; build logs and artifacts optional)
- Jenkins (settings, jobs, plugins; build records, workspaces, logs and caches optional)
- Docker containers (volumes and settings; image optional)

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

- Dump or snapshot (official backup method of the server or database)
- ZIP file
- Uncompressed folder copy

### Docker support

- Forgejo server in a Docker container
- GitLab server in a Docker container
- Databases, Jenkins and TeamCity in a Docker container
- Docker on Windows: Docker Desktop, or Docker inside of WSL (over SSH when the dashboard runs with the system account)
- Any container with its volumes: only that container, and others that write to the same volumes, are stopped during the backup, automatic restart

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
- Japanese
- Chinese (Simplified, Traditional)
- 59 other languages (texts that are new and not translated so far are in English)

## Claude and Codex connection (MCP)

- **Connect MCP** > **Claude** or **Codex** > **Copy MCP connection command** — a Claude Code command or Codex configuration with a private key for access. See [MCP setup](docs/manual.md#mcp).
- **Example requests:** "Set up a Perforce backup", "Start the backup"

## License

[MIT License](LICENSE)
