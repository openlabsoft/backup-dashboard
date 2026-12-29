# Backup Dashboard (Node.js web application)

## Backup automation and management software

## Supported features

- **Automatic backup:** day and time schedule, automatic retry after failure
- **Status:** backup history, backup schedule, backup progress
- **Server data backup:** official backup method of each server and database
- **Git and SVN folders:** support for automatic updates to the latest version before backup
- **Setup:** automatic server detection, settings test
- **Several PCs:** the backups of all PCs on one page, status board, remote settings and start
- **Notifications:** e-mail and messenger alerts for backup success and failure, and for a cloud connection that ends or was cut

## Required software (installed automatically at the first start when missing)

- **Node.js 24 or later:** [Windows](https://nodejs.org/en/download) · [macOS](https://nodejs.org/en/download) · [Linux](https://nodejs.org/en/download)
- **Git:** [Windows](https://git-scm.com/download/win) · [macOS](https://git-scm.com/download/mac) · [Linux](https://git-scm.com/download/linux)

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
- 62 other languages (partial translation)

## Claude and Codex connection (MCP)

- **Connection:** **Connect MCP** in the dashboard > **Copy the connection command** > paste it in a terminal
- **Example requests:** "Set up a Perforce backup", "Start the backup"

## License

[MIT License](LICENSE)
