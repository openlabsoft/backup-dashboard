# Backup Dashboard Help

[Back](../README.md)

**Help** lets you browse categories or search names and meanings. **Show me around** starts the guided tour.

## Start

| Operating system | Start | Start with administrator privileges |
|---|---|---|
| **Windows** | `start.bat` | `start.bat` > right-click > **Run as administrator** |
| **macOS** | `start.command` or `./start.sh` | `sudo ./start.sh` |
| **Linux** | `./start.sh` | `sudo ./start.sh` |

- **Start and open the web browser:** `start-with-open-browser` instead of `start`. Only the browser is opened when the program is already running
- **Administrator privileges:** required for Perforce, Gitea and SVN server data, and for files of other accounts
- **Node.js and Git:** installed automatically when missing. Windows asks for permission once. On macOS and Linux Node.js goes into the `.node` folder of the program; Git may ask for the password
- **First start:** installation and build, a few minutes
- **Web address:** http://localhost:3011
- **First visit:** administrator name and password, only on the same PC
- **Server without a desktop, first visit:** `ssh -L 3011:localhost:3011 user@server`, then http://localhost:3011 on the other PC
- **macOS folder access:** **System Settings > Privacy & Security > Full Disk Access** > Terminal
- **Port:** `settings.json`, effective after a restart

## Backup methods

| Data | Method |
|---|---|
| **Folder** | One ZIP file, or an uncompressed copy. After the first copy, only changed files are copied |
| **Perforce** | Most files are copied while the server is on. The server is stopped for the checkpoint and the last changes. The checkpoint is verified |
| **SVN** | `svnadmin` dump or copy of every repository. The server is stopped |
| **Gitea** | `gitea dump`. The server is stopped |
| **Forgejo** | `forgejo dump` over Docker or SSH. The server is stopped |
| **GitLab** | `gitlab-backup` with settings and secrets, over Docker or SSH. The parts used by people are stopped |
| **Oracle** | Data Pump (`expdp`) of every open database, read again with `impdp`. The server stays on |
| **PostgreSQL** | `pg_dumpall`. The server stays on |
| **MS SQL** | `BACKUP DATABASE` for every database, checked with `RESTORE VERIFYONLY`. The server stays on |
| **MongoDB** | `mongodump`. A replica set stays on as it is; for a single server writing waits during the dump (needs `mongosh`) |
| **MySQL, MariaDB** | `mysqldump` or `mariadb-dump` of everything. The server stays on; writing waits only when there are tables without transactions (MyISAM) |
| **Redis** | RDB file with `redis-cli`. The server stays on. `redis.conf` is not part of it |
| **SQLite** | Backup function of SQLite for one file, or for all in a folder, each checked with `integrity_check` |
| **Elasticsearch** | Snapshot into the folder of `path.repo`, which has to be set in `elasticsearch.yml`. The server stays on |
| **Cassandra** | `nodetool snapshot` of one server. The server stays on. One backup for each server of a cluster |
| **Jenkins** | Home folder. Settings, jobs, plugins and secrets always; build records, workspaces, logs and caches by choice. Jenkins is stopped, and builds that run are cut off |
| **TeamCity** | `maintainDB` with settings, projects, database and plugins; build logs and what builds made by choice. TeamCity is stopped, build agents stay on |
| **Docker** | Every volume of one container, its settings, `restore.txt` with the commands to bring it back (`restore.cmd` for Windows), and by choice the image. This container is stopped, with others that write to the same volumes. The commands restore into a container, volumes and folders with new names and leave the original data alone |

- **Server restart:** automatic after the backup, also after a failure or cancellation
- **SVN service name:** required for stopping the server. Empty only for a repository folder without a server
- **SSH:** key authentication only. Linux and macOS: account with passwordless `sudo`. Windows: administrator account, OpenSSH Server

## Backup file formats

| Data | Dump | ZIP file | Uncompressed copy |
|---|---|---|---|
| Folder | | yes | yes |
| Perforce | checkpoint (recommended) | yes | yes |
| SVN | `svnadmin dump` (recommended) | | yes |
| Gitea | `gitea dump` (recommended) | yes | yes |
| Forgejo | `forgejo dump` | | |
| GitLab | `gitlab-backup` | | |
| Databases | tool of each database | | |
| Jenkins, Docker | | yes | |
| TeamCity | `maintainDB` | | |

- **Databases, Jenkins, TeamCity and Docker:** on this PC, in Docker on this PC, or on another Windows, macOS or Linux computer over SSH. SQLite only on this PC
- **Account of a database:** for a container the one it was made with is used when the fields are empty. A password stays on this PC
- **Not supported:** containers with `--rm`, containers of Docker Swarm, Cassandra installed on Windows, the lite image of Oracle without `expdp`

- **Gitea ZIP file and uncompressed copy:** only with SQLite. Folders outside of the Gitea folder (repositories, database, LFS) can be added, as many as there are; those in `app.ini` are offered. Each then has its own folder in the backup, with `원래 위치.txt` telling where it belongs
- **File name:** name and date, for example `perforce-20261228-103000`
- **Several places:** up to 10 folders and clouds for one backup, more in **Dashboard settings > Limits**. A server is stopped once and the backup is made once, then saved to each. The number to keep counts for each place. When one place fails, the others still get theirs, and only that one is tried again
- **Upload speed limit:** how fast this PC sends to clouds, in **Dashboard settings > Upload speed**. Off at first. Up to 6 time ranges, 1 to 1000 MB/s. Everything that is sent at the same time shares the speed, and what is under way follows the clock. It covers Google Drive, OneDrive, Dropbox and every bucket, but not folders synced by a cloud app on the PC, downloads or copies between PCs. The time spent waiting does not count for the longest time of a backup
- **Number of backups:** adjustable maximum. The oldest backup is replaced or deleted. Only backups made by this program are deleted

## Storage folders and copies

- **Temporary folder:** ZIP files and dumps are always made there, then copied to the storage location, compared, and removed from the temporary folder. Left empty: `data/temp` of the program
- **Changing location:** a store of its own (folder or cloud) or a shared store, from the line of the storage location on the backup card. Existing backup files can be moved or copied between folders only; with a cloud they stay where they are
  - **Move:** existing backup files are copied to the new location, compared, and deleted at the old one
  - **Copy:** existing backup files are copied and stay at the old location too
  - **Do not move:** only the location changes. Existing files stay where they are, the next backup goes to the new one
- **Name of a location:** changed by a press on it. Left empty: the original name
- **Name of a copy store:** changed by a press on it, in the settings and on the open card. Also that of a shared one: only this card calls it so
- **Folder of the card in a copy store:** called after the backup, or as you type it, for shared stores and for folders of this card alone (not for its own clouds). With files there you choose on saving whether they move along or stay. The card shows them either way
- **Folding the backup settings:** each numbered part, place and copy store folds with its title line or the arrow on the right, and then shows its present values. The browser remembers what is folded. New backups and parts with blanks or errors are open
- **Own store, Shared store:** the first place of a new backup is its own. **Change to a shared store** and **Change to an own store** in the title line of a place switch it. What was typed for either one stays, and nothing changes until it is saved
- **Not the top of a drive:** `E:\`, `\\PC\Share` or `/` on Linux cannot be a store, only a folder in it. A store that is there already goes on working, and its settings ask to change it to a folder. A place right at the top of a drive (`E:\Backups`) cannot be made a shared store
- **Saving the settings:** they are saved also when something is not right. The form then stays open, the button says **Saved**, and a yellow box tells what to look at. Without problems the form folds away. Required fields that are blank, and the boxes around them, have a yellow border. A folder that is not there yet has **Will be made** beside its name and is made when the settings are saved. Only a copy store that overlaps the source, a place or the temporary folder of the same backup is refused, in red
- **Shared stores tab:** a folder or a cloud is set up once and chosen in every backup on the same PC. **Backup stores** and **Copy stores** are two separate lists: the first only for the places of a backup, the second only for its copy stores. One that a backup card uses cannot be deleted. Each backup gets a folder with its name in the store. The arrow on the right folds a store, and a press on its name changes the name. A place of one backup is added with **Make this a shared backup store** or **Make this a shared copy store** and a name. Only the administrator can add, change or delete
- **Copying and moving backup files**  In Backup files, choose a copy store on another PC or in the cloud. Transfers between PCs go through the main PC. You can check progress or cancel. Interrupted transfers resume when the connection returns. A move removes the original only after the received checksum matches.
- **The copy icon beside a date** shows the PCs and stores holding a copy on hover or tap. For offline PCs, it shows the last result seen on this page.
- **Copy stores:** folders for an extra copy of chosen backup files, added in the settings of the backup card under **Permanent storage**: **Add own storage** for a store of this card alone, **Add shared storage** to choose a registered shared folder or cloud. The list shows the kind and the account. One that is not set up or connected tells why and cannot be chosen. The button **All files** on the card offers **Copy** and **Move** for selected files. Copies go into a folder named after the backup. **Only stores on my card** is ticked at first and lists only the copy stores of this card. Without it all are listed. A copy on another PC or in a cloud that is there no more is brought again, and one that was changed since is compared with the original. Cleaning up copy stores leaves a card alone when the newest file to keep differs from its original. For both actions, files that are already there default to **Skip**. The browser remembers that selection. **Overwrite** requires delete permission and proof that the copy belongs to the same backup card. A new copy is staged and verified before replacement. A name conflict with different contents leaves both files intact and processing continues. Move requires confirmation and removes one original only after verifying its copy. For a file that is already there only the original is deleted, and the result says so. Nothing is copied automatically unless **Keep automatically** is on, and copies made by hand are never deleted automatically. Not for synced backups
- **Keep automatically:** for each copy store by itself, off at first. Choose **Every week** (from Monday), **Every month** or **Every year**: the first good backup of that time is copied there, or the next good one when the PC was off. One that was already made in the week, month or year it is switched on in is copied first. **Keep all** is the default. With **Latest only** older ones are deleted, but only those that were copied by this: files that were copied or moved by hand, or changed since, are neither counted nor deleted. After a failure it is tried again from 30 minutes on, less often each time, and after the next backup. The store's line on the open card tells the last one, how many there are, and why one failed. Another file with the same name is never overwritten. A backup that is much smaller than usual is kept only after somebody says that it is all right
- **Required room:** beside the bar as "free space needed for backups". The size of the last backup and 20%, for as many backups as are kept. Backups on the same disk or cloud account are added up, without those whose automatic backup is off
- **Safety score:** the shield next to the name of the PC on a backup card. **Safe**: there are backup files on another PC or in a cloud too. **Fair**: only on another disk of the same PC. **At risk**: only on the disk of the original, or there are none. **Unknown**: it cannot be told which disk it is. It goes by the backup files that are there now, not by the settings. Files that were changed and those that failed a restore test do not count. C: and D: on one disk count as the same disk. Click it to see where the backups are and what is missing
- **Backed up 12 min. ago:** next to the safety score, how long ago the last backup that succeeded was. Failed backups do not count. Point at it or click it for the exact date and time. **No backup worked yet** when there is none
- **Cloud backup password:** in the settings of a backup, under **Backup stores**. Off at first. Once on, the zip files of new backups are locked before they go up to a cloud (`name.zip.age`); what is there already stays as it is. A folder on a disk gets its zip without a password. Not for backups that go up as a folder, nor for synced ones
  - **If the password is forgotten, nobody can open the backups.** Write it down somewhere else than on this PC too. It is never shown again
  - 8 to 128 English letters, digits and symbols. It is saved only when both entries match
  - A changed password is for new backups. Earlier ones open only with the password of that time. The dashboard remembers the earlier passwords and opens all of them
  - Downloads, looking inside a zip and the restore test need no typing in this dashboard. Without the dashboard, get age from https://github.com/FiloSottile/age/releases, run `age -d -o backup.zip backup.zip.age` and type the password. Join the parts of a split file (`.zip.age.001` and so on) first
  - A copy in a permanent store is as its original: one made from a cloud keeps its password, one made from a folder on a disk goes to a permanent cloud **without a password**, also when it is kept by itself
  - While a backup goes up, the temporary folder needs room for one more file of that size
- **What a folder takes up:** to the right of the path of the working folder, the places and the permanent storages in an opened card: the size and the number of files of the whole folder with its subfolders. When a place or a permanent storage also holds files that are no backup files, both numbers are shown, such as "12 files in all, 9 backup files", and a click shows the sizes apart: backup files of this card, those of other cards or storages, the file the dashboard uses, and other files. What is a backup file is told by the backup records, not by the name. Click it to see how many cards use the folder and, for the working folder, the share of this card. It says "Counting" until it is known, and "Size unknown" for a cloud that is not connected
- **Copying a path:** click a path in an opened card. The bubble tells of which PC or cloud (with its account) it is. For a cloud the address of the folder is copied. With the right button, **Show in file explorer** opens that folder in the backup file explorer in a new window

## Schedule

- **Interval:** days of the week, or every few days
- **After a failed or missed backup:** retry, or wait for the next scheduled time
- **After a start of the program:** no backup for one minute
- **Automatic start with the PC:** **Dashboard settings > Autostart**. Automatic backups need the running program

## Git and SVN folders

- **Default:** backup without an update
- **Option:** automatic update to the latest version before the backup
- **Unchanged:** folders with uncommitted or unpushed work, or without access to the server. They are backed up as they are, with a note in the log

## Backup storage locations

| Location | Required |
|---|---|
| **Disk, shared folder** | Path, for example `E:\Backup`, `\\server\backup` or `/mnt/backup` |
| **Google Drive** | Folder of the Google Drive desktop app, available only while signed in to the PC |
| **Google Drive API** | OAuth client and Google Drive save URL |
| **OneDrive** | App ID and sign-in with a code |
| **Dropbox** | App key and sign-in with a code |
| **Amazon S3** | Bucket and access key |
| **Microsoft Azure** | Blob Storage container and account key |
| **NAVER Cloud** | Object Storage bucket and API key |
| **Backblaze B2** | Bucket and application key |
| **Wasabi** | Bucket and access key |
| **Cloudflare R2** | Bucket and R2 API token |

- **Upload while the PC is locked or signed out:** supported
- **Settings:** can be changed and saved at any time. A backup that waits for its turn uses them at once. One that runs goes on with those it began with, and they count from the next one on. Deleting the card and moving a location wait until the backup is done
- **Failed or cancelled backup:** what it had made so far is deleted at once at its location, in the folder for work in progress, in copy stores and in the cloud, or at the next start when the program was closed. The log keeps the failure and its reason. Locations that succeeded keep their files. When the only backup there was being brought up to date, what is left of it stays and the next backup goes on with it. Not for sync
- **Verification:** every file, before the oldest backup is deleted
- **Much smaller than usual:** the backup is made as always, but automatic deletion stops. That is when it is less than half of the middle size of the last 5 good backups, or of as many as there are. A difference under 1 MB only counts when next to nothing is left. Other settings for the source, the form or the folders left out begin a new comparison. The card shows both sizes and the free space, and a notice is sent. Until **This is fine** is clicked there can be more backups than the maximum count; the next backup after that deletes again. A synchronized folder keeps the files deleted from the source meanwhile. The Android app shows it on the card too, and can confirm it when managing files from the phone is on.
- **Backblaze B2:** deleted files stay hidden and are charged, except with the bucket setting **Lifecycle Settings > Keep only the last version of the file**

## Tabs

- **NEW:** on a tab with something new since it was last looked at. Gone once the tab is opened. Kept for each browser, and never for what you did yourself
  - **Backups:** a backup added by somebody else or on another PC
  - **Restore test:** a test that just ended
- **DISK FULL:** on the disks tab as long as any place is running out of space. Pointing at it shows which disk of which PC, and how much is left
- **N** and **FULL** on a narrow screen
- **Backups:** the backup cards. **Fold cards**, beside **Filter**, makes each one line, **Unfold cards** all of it again; it is remembered by the browser. **Filter** (off at first; at the end of the line of the PCs, or of the tabs with one PC, both only as pictures when room is short) shows a line for them, and switched off it shows all again: search by name, kind and PC. Choice of all, failed, backing up, set up needed and automatic off, each with its number
- **Backup files** shows and counts files and folders from the latest storage inventory for the selected PCs. It skips failed runs without files, empty cards, offline PCs and locations with scan errors. A failed restore test is marked on the file.
- In **Backup files**, turn on **Filter** to search by file name, backup name or date. With multiple PCs you can also filter by storage location and period. Turn it off to clear the filters.
- **Show summary** is on by default. Turn it off to hide the overall summary without changing the view or filters.
- **By disk** lists registered **Backup stores** and **Copy stores** on the selected PCs. Each store shows the filtered file count and one timeline per card. Rows fold independently across stores. As in the card view, users with delete permission can confirm deletion of the last successful backup for a card with one destination. Store bubbles omit whole-backup deletion and download for copies and cards with multiple destinations. Empty stores show zero and unverified ones show Unavailable. Private destinations and trashed cards are excluded. Each store can be folded, or all of a group at its title, and stays that way the next time. **Open** in the title line shows the folder or the cloud (a folder only on the screen of its own PC), and **Copy path** or **Copy link** copies the address.
- **Copy stores** are at the bottom of the view by disk. The totals above count them once.
- **Egg colours** stand for three kinds of file: yellow is a **single zip**, blue a **split zip** (name.zip.001 and so on), green a **folder**. The mark in an egg shows where it is. When the kind differs between locations, the egg has half of each colour.
- **Egg markings** show size inside and extra locations as a plus sign and count. The bottom right shows the order (1 is newest), the bottom left the age (5m, 3h, 3d, 1w, 2mo, 1y, nothing when the date is unknown), the middle right the restore test result (✓ passed, × failed). A blue box at the top right marks an egg that is in a permanent store. A lock at the middle left marks an egg that can be neither moved nor copied now (backup running, synced backup or no permission). On a backup card also when that card has no other permanent store to send it to. The reason shows when the mouse is over the egg. NEW marks the latest backup if it is less than 24 hours old.
- **Egg menu:** right-click an egg for the same actions as the buttons in its bubble, on the backup cards, in the window with the files of a card and in the **Backup files** tab. For Google Drive, OneDrive, Dropbox and AWS, **Copy URL** copies the address that opens that file in a browser. When several are chosen and one of them is right-clicked, all of them can be moved or copied to a permanent store at once; the rest is for one at a time. The file menu of the explorer has the restore test and moving and copying to a permanent store too
- **Bubble of an egg:** a file in a backup store and one in a permanent store are separate files, so each has a box of its own: a folder or which cloud, and the folder path or the connected account (of a cloud that is connected with a key, the name of its bucket). An egg in the line of a store shows only that file, and small below it when the same backup is also in another store. The account is told by the PC that the file belongs to. When it does not tell, **Account unknown** shows.
- **Copy to copy store** and **Move to copy store** are in the bubble of an egg and in the view by file. In all four views an egg can also be dragged onto a copy store with the mouse. In the views by card and by PC the lines of the copy stores on the card take it as well, also empty ones. So can the eggs beside **All files** on an open backup card and those on a folded one. Dropped on a folded card or on the title of an open one, it asks for one of the copy stores of that card. So do the title lines of the cards in **By backup card** and **By PC**. A file in a backup store that no backup record tells of shows **Date unknown** and cannot be copied or moved. On another card only shared copy stores take it: the file goes into the folder of its own card there and never counts as a backup of the other card. In the window with all files of a card they go to the boxes of its copy stores there or to the bottom of the window. A ticked egg takes all ticked files along, any other goes alone. Every file is an egg of its own there: the same backup in another store is another egg with the same number. While it is dragged, the store it was taken from says **Here now** and any other copy store with that backup **Already there, drop to overwrite** (dimmed and only **Already there** without delete permission). The name of its file stands over it, and over every other egg in sight whose file has the same name. That says nothing about their contents. A box drawn with the mouse from an empty place marks all eggs it touches. **Ctrl** (**Cmd** on a Mac) adds or takes away the pressed egg alone, and **Shift** marks all up to it in the same line of a store. Press an empty place or **Esc** to clear them. Dragging one of the marked eggs takes all of them along. The eggs in the store lines of an open backup card are marked the same way, in one card at a time. **Skip** or **Overwrite** is asked once for all files that are there already (when all are, only **Overwrite** sends them), and files that cannot go are left out with the reason. They go one after another, and one that fails keeps its original. Closing the window of the dashboard leaves out those that have not started yet. Several eggs cannot be marked with a finger. Dropped on the store it was taken from it goes back, with **Same store**, and nothing is changed. Dropped where it is already there nothing is overwritten yet: the size and the date of both files are shown side by side, with **Cancel**, **Overwrite and move** and **Overwrite and copy**. That replaces a file with other contents too and requires delete permission. The new file is written in full under another name and compared with the original first. When that fails or breaks off, the file that was there stays. Nothing is overwritten when that file changed meanwhile or when both stores are really the same folder. Backup stores are dimmed and take no egg. The copy stores of its card show at the bottom of the window meanwhile. In the tab with the backup files **Choose permanent storage** beside them leads to all others. Nothing starts before the store is chosen and confirmed. In the window for that, the **Stores on my backup card** come first and the **Other stores** below. A move compares the copy with the original to the last byte and deletes the original only when they are the same. A shared copy store that the card does not use yet is linked to it. Backup stores, clouds and stores of other PCs cannot take a file.
- **Manage files** keeps only the newest files of each card and deletes the rest. **Backup stores** and **Copy stores** have a line each, and neither touches the files of the other. When a card uses several stores, each is counted by itself. Only the files that are listed on the page now are included, so the number and the size change with the selected PCs and the filters. What is folded away or further down the page counts as listed. Press **Delete**, then **OK**. Nothing is deleted when the backups have changed in between. Sync backups and cards that cannot be verified are left out. A failure can leave a cleanup partly done.
- Turn on **View** for **Collapse all** and **Expand all**. Both buttons stay enabled. They fold all cards of the tab. Hiding the controls keeps each row as it is.
- Under **View mode**, **By backup card** (the default) shows the count and size of all files of a card in its title line, and below that a line for each store: backup stores first, then the permanent ones. At the start of the line are the name of the store, the kind of drive, whether it is a backup store or a permanent one, and the count and size. A name that is cut is shown in full when pressed. Each line has only the files in that store, and the bubble deletes or copies only that one file. A backup in several stores has the same number in each line. A store without files shows only its name and 0. **By file** lists details and actions for each file, newest first, and each can be folded. The buttons are those of the bubble. Press **File path** to copy it, or right-click it for a menu. The files in the **Backup stores** are above and those in the **Copy stores** below, each with a count and pages of their own. With a filter the count is of what was found. **Eggs only** under **View** shows just the eggs next to each other, and stays chosen the next time. **By PC** groups the timelines by computer. All rows start expanded. The title line of each card, or the arrow at its end, folds the card: then only its name, count and size are shown. Select an egg to open its backup details in a bubble. Select it again, click outside or press Esc to close it. Only **By file** shows detailed cards. Switching views keeps your PC selection and filters.
- **Title line of a PC:** with several PCs. Numbers of successful, failed and running backups, and the next backup. Each PC can be folded
- Only the top tab bar changes tabs. Adding a backup from another tab shows the new card name in place.
- Select **Restore test** on a backup file, or in the bubble of an egg, to run a test in a window on the same tab.
- **Backup schedule:** Select an entry to see details in a bubble. Upcoming backups show the destination, time of the last successful backup and its size.
- **Monthly plan:** a calendar of done, failed and planned backups, with the expected number for each week, month and year. A view of the whole year
- **Restore test:** **Test now** for any backup and a chosen backup file, also when its regular tests are off. Their settings and next date stay as they are. Needs the right to change settings
- **Before a test:** size of the backup file, room needed, free room and test folder. The room needed is the unpacked size and 20%. No start without enough free room in the test folder. For a ZIP file in a cloud it is only estimated: the test starts, and is skipped when the room runs short
- **During a test:** five steps (find, download, check of the room, unpack and check, delete the test files) with percent and time left. It can be stopped. While a backup or another test runs it waits, and can be cancelled
- **No test:** synced backups, backups with blanks in their settings, backups without a backup file
- **Test with several locations:** one location at a time, first the one that was not checked for the longest
- **Regular tests:** for each backup the last 8 results, the date each location was last checked, the interval and the next test. Switched on and off in the settings of the backup
- **Delete test records** removes all matching completed entries for the selected PCs, card and result, including entries beyond the current page. Tests still running or completed after the confirmation opened are kept. Offline PCs and PCs without deletion support keep their entries. The result lists each affected PC and the reason. The log tab keeps its records.
- **Test records:** totals, counts by result and latest dates for the selected PCs and backup card. The ring shows passed tests out of all tests. The result filter applies only to the newest-first list below. A press on a line shows every step with its time and result, the room used, the location, who started it, and the reason for a failure
- **How long test records are kept:** no time limit. They stay when the backup is deleted
- **Tests of other PCs:** records and **Test now** on the managing PC. Both PCs need a version with this function
- **Disks:** room taken by the backups, by other things, and free, for each disk and cloud account. A forecast of when a disk is full, from its free room as written down each day, over the last 30 days. It needs 7 days first, and says so when a disk is not filling up. Once a disk or cloud with backups is likely to be full within 14 days, the notices that are on tell it, a single time until it had more than 28 days again. A disk that runs low says so across the top of its box, with how much more is needed
- **Manage** beside a file count applies only to files listed on that disk or cloud account. Edit the number of years or backups to keep. Each card counts its newest backups separately at each destination and copy store. Press the rest of the button to review the count and size, then **Confirm** to delete. The bubble closes and the progress is shown at the top of the page. **Cancel** stops after the file being deleted.
- **Backup files on the disks:** the arrow beside the file count folds the card list for that disk or cloud account. The list starts open and remembers its last state. Each card has its own arrow to show file names, dates, sizes and states, including copies.
- **Disks** checkbox: manage backups and copies separately for all cards on the selected PCs. Edit the underlined number to keep the last few years or a number of recent backups per card at each store. The age rule can delete even the newest backup. Press the rest of the button to see the file count and size, then **Confirm** to delete. Synced and running backups and cards that cannot be checked are left out, and a backup that differs from what was backed up is not deleted. Cannot be undone. Needs the right to delete
- **State of a file:** OK, newest, differs from what was backed up, not known, result of the restore test. Checked when the list is unfolded, and again after 6 hours
- **Deleting one file:** a button on every file. For a backup at several locations: **Only here** or **Everywhere**. Copies in copy stores stay either way. Cannot be undone. Needs the right to delete. The newest backup can be deleted as well
- **Files that cannot be deleted one by one:** backups that differ or cannot be checked, synced backups, files of backup cards in the trash.
- The first and last labels on each chart match the date range above it. Select the range marked ↩ to return to the latest period. The yellow dot beside the card selector lists cards with only recent history available.
- **Statistics:** charts of the number of backups (success and failure), size, size of old files deleted for exceeding the maximum count (with their number), and average duration by day, week, month and year, reasons for failures. Cancelled backups are not counted. Sync totals include only increases since the previous successful measurement, including a measurement of zero
- **History:** what was done, for administrators only. Nine topics to tick: backups, restore tests, changed locations, copies, PCs, backups added and deleted, dashboard settings, trash, updates. Choice of PC, backup card and day, failed only, and a search. Select a row to expand its details inline. Select it again to collapse it, or select another row to switch. When all selected PCs are offline, the record count shows Unavailable
- **Delete records:** Deletion includes every record on every connected PC, regardless of the PC selector, search or filters. Retention settings still follow the PC selector. Keep the last 1–10 years (default 1), keep the newest N records (default 1,000), or clear all. Records at the year boundary stay. The newest N are counted across PCs together, ordered by time descending, then PC ID and record ID ascending.
- The upper left shows the remaining record count across connected PCs. Delete shows the number to remove only during confirmation in that row. The dialog stays open. The count updates in place. The footer shows skipped offline PCs only after deletion, or a failure reason. Only the most recent row shows the number deleted, next to Delete. If nothing qualifies, that row shows zero deleted without confirmation or a request. All target PCs need the update. A changed list or older server stops verification. A connection failure during execution may leave different results on individual PCs.
- Removed entries cannot be restored in History. The separate activity log records the removal. Backups and restore tests in progress appear as new records after completion.
- Backup and restore test records disappear only from History. Counts on other screens stay the same.
- **Changed settings in the history:** value before, value after, and who changed it. For passwords and keys only that they were changed
- **History retention:** Unlimited by default. Setting a period of 1–100 years clears expired records when saved and once a day thereafter. Permanently deleting a backup from the trash removes its backup records.
- **Empty the trash** immediately deletes all cards in the trash and their backup records without confirmation. Deleting one card still requires confirmation. Saved backup files remain in place.
- **History of other PCs:** shown on the managing PC. Both PCs need a version with this function
- **Themes:** 14, in **Dashboard settings > Theme**

## Backup File Explorer

A page of its own for looking at backup files and moving them, like the explorer of Windows. It opens in a new window. Stores with the same folder have a line each, which shows only the backup files of that store. By way of the drive the folder shows all of them.

- **Where it opens from:** the button **File explorer** at the top, **Show in file explorer** in the bubble of an egg (with that file selected), the word **Folder** or the name of the cloud in the store lines of an open backup card, **Open file explorer** in the window with the backup files, and the name of a store in the tab **Backup files**
- **The list on the left:** an unfolded PC shows its drives first, and below them its stores together under **Storage**, which folds too. The clouds of all PCs are together at the end under **Clouds**. The folder that is open has a full line; it follows and unfolds as you move at the right, and when folded away the nearest line above has it
- **What it shows:** the whole PC with the permission to edit, only the stores with the permission to view. Outside the stores, and for what is not a backup file, viewing only at first. Whether something is a backup file is told by the backup records, not by its name
- **Clouds:** a cloud opens at the top folder of its account, as a drive does. Unfolded it shows the folders that are connected as stores first, and then the others. Folders and files outside the stores can only be looked at. The same account of the same service has one line, even when several PCs are connected with it, and names those PCs. It is read through a PC that is on, and through another one when that goes off. Accounts that are not known are never put together. Google Drive also shows **Shared with me** and, where there are any, **Shared drives**. AWS and the like begin at the connected bucket, and Dropbox at the app folder when its app is limited to that. With the permission to view, only the stores are shown. At most 10,000 items of one folder are shown
- **Outside the stores:** a new folder can be made, a folder can be set as a store, and backup files can be moved and copied into a folder on the same PC
- **Backup files moved out of the stores:** they disappear from their backup card and are not part of restoring, the maximum count or automatic deletion. Before that, the cards that would have no backup left in a store are named. As long as it is the very file that the dashboard put there, it can be brought back into permanent storage
- **Edit folders outside stores:** with this check at the top any file and folder outside the stores can be moved, copied, renamed and deleted too. Only an administrator can turn it on, and it is off again when the page is opened anew. What is deleted goes to the Windows Recycle Bin; where there is none, it says **Cannot be undone** first. System and program folders, the top of a drive, the folder of the dashboard, the sources of backup cards, temporary folders and links stay blocked. Into a store still only backup files go
- **Address bar:** click the empty place in it to type or paste a path, and open it with Enter. The path of a file opens its folder with the file selected. In a cloud, write the names of the folders from the account or the store down, with `/` between them. Right-click copies the path, or the URL in a cloud
- **Widths:** drag the line beside the folder list, beside the details, between the two panes or beside the folder list in each of them. Double-click it for the first width. The arrow keys move it as well once it has the focus. In the title line of a file list (name, date, size and so on) drag the line between two columns, or double-click it to fit the column to what is in it. The browser remembers the widths
- **Views:** right-click an empty place or use the button above. The eight views of the Windows explorer, **Extra large icons** (X), **Large icons** (R), **Medium icons** (M), **Small icons** (N), **List** (L), **Details** (D, the default), **Tiles** (S) and **Content** (T), can also be chosen with the key in brackets while the menu is open. Below them are **Eggs** (also the backup files in the folders below, by backup card), **Two panes** (two folders side by side, with buttons between them to copy and move). **Folders in both panes** at the top then shows the folder list in each pane: a folder pressed there opens in that pane only. Where a pane is narrow its list stands above the files
- **Search:** by name in the open folder. With **Subfolders** also in the folders below
- **Moving:** drag and drop, cut and paste, copy and paste. Into permanent storage, or into a folder outside the stores. A folder goes as a whole when there are only backup files in it; otherwise it says why not
- **Undo:** Ctrl+Z or the right-click menu takes back the last move, rename or new folder, up to 20 of them one after another, until the page is closed or opened anew. A file that was changed meanwhile, one whose old place has another file of that name now, and a new folder that is not empty stay, and it says why. Copying, deleting, overwriting and moving to a cloud or another PC cannot be undone, and neither can what was done before that. What was done outside the stores needs **Edit folders outside stores** turned on, but not for backup files that were moved there
- **It asks first:** files that are already there are skipped or overwritten, as chosen. Before a folder that a backup card uses is moved or renamed, that card is named; afterwards the card still finds its files
- **Not possible:** moving or deleting a cloud folder as a whole (its files can be), renaming an empty folder, deleting an empty folder in a cloud, dragging with a finger
- **Deleting empty folders:** a folder without files and folders can be deleted, also outside the stores. Not with a hidden file in it, and one that holds empty folders only after those. A folder that is a backup store stays one, and the next backup makes it again. Not possible for the original of a backup card, the working folder, the folder of a shared permanent storage and system folders
- **Right-click menu:** every place in the explorer has a menu of its own instead of that of the browser. Folders in the list at the left and disks: open, open in a new window or in two panes, expand and collapse, copy the path, pin. Empty places: view, sort by, refresh. Fields that you type in keep the menu of the browser, so that you can paste
- **Copy path, Copy URL:** right-click a folder or a file. On a PC this copies the path, in a cloud the address that opens it in a browser. The folders in the list at the left have it too. Sharing stays as it is, so it opens only for an account that may see it. Backblaze B2, Cloudflare R2, Wasabi, Naver Cloud and Azure have none
- **This browser's PC:** at the bottom of the list on the left, **Open folder** lets you choose a folder of the PC that your browser runs on, even when that PC has no dashboard. It can only be looked at, only what you chose is shown, and no name or content of a file is sent to the dashboard. The browser remembers the folder; after it was closed press **Open again** and allow it. The **X** takes it off the list and leaves the folder as it is. This needs Chrome or Edge on a computer and an `https` or `localhost` address.
- **Download:** right-click a backup file to save it with the browser you are using (administrators only). Files in a cloud and on another PC work too, and a backup that is a folder arrives as a zip file. Several chosen files come one after the other; keep the explorer open until the last one has begun. Allow it when the browser asks whether the page may download several files. Not for ordinary folders and files that are no backups
- **Take one file out of a zip:** double-click a backup zip, or choose **Look inside** in its menu, and it opens like a folder. Only the list at the end of the zip is read; nothing is unpacked. Choose files or folders, press **Extract** at the top and choose a folder. This is for administrators, with **Edit folders outside stores** turned on at the top. When a file with the same name is there, it asks whether to skip or overwrite it. Nothing is extracted into stores, the original folders of backup cards or system folders, and only into folders of the PC that has the zip (or that is connected with the cloud). The zip itself is never changed. Zips in a cloud and split zips (.zip.001) work too; 7z, rar and files with a password do not.
- **Shortcuts:** Ctrl+X, Ctrl+C, Ctrl+Shift+C, Ctrl+V, Ctrl+Z, Ctrl+A, F2, F5, Delete, Alt+Enter
- **Comparing two backups:** right-click a backup file and choose **Compare with the previous backup**, or select two and choose **Compare the two backups**. It shows which files were added, changed and removed, and by how much; nothing is changed. Of a zip only the list at its end is read. Backups that are plain folders are compared by size and date, those in a cloud by size only. Databases, 7z and rar cannot be compared

## Notifications

- **Events:** backup success and failure, backup much smaller than usual, failed restore test, daily report, weekly summary
- **Settings:** **Dashboard settings > Notices**, with a separate language setting. At first the notices are in the language of the operating system of the PC the program runs on, or in English when there is no translation for it
- **Daily report:** a summary of the day before, once a day. Off at first, time 08:00. When the dashboard was off at that time, it is sent 2 minutes after the start on the same day
- **Settings of the daily report:** time, where it is sent (every notice that is set up, also one that is off for single backups), what is in it, skipping quiet days. Number of successes and failures and the room left are always in it. KakaoTalk takes 200 letters: the most important comes first. With several PCs the managing PC sends one report for all
- **Weekly summary:** once a week, for the 7 days before: number of successes and failures, the cards that failed, and the room left on disks and clouds. Off at first, Monday 09:00. Day, time and where it is sent can be chosen, and **Send now** sends one at once. When the dashboard was off at that time, it is sent once, 2 minutes after the start; of several weeks that were missed only the last. With several PCs the managing PC sends one summary for all

## MCP

**Connect MCP** → **Claude** or **Codex** → **Copy MCP connection command**. Paste the copied text into the Claude Code or Codex app. For manual setup, omit the first line. Run the Claude command in a terminal or add the Codex section to `config.toml`.

The preview and clipboard include the API key. The dashboard logs the key name only. Chat and terminal histories may retain the key.

| Request | Example |
|---|---|
| New backup | "Back up D:\Work to E:\Backup every day." |
| Server on another computer | "Back up the PostgreSQL container on root@192.168.0.10 to E:\Backup. The SSH key is D:\Keys\id_ed25519." Databases, Jenkins, TeamCity, Docker |
| Change of settings | "Keep ten backups of my documents instead of three." |
| Status | "Did all backups go well yesterday?" |
| Schedule | "Which backups run next, and when?" |
| Reason for a failure | "Did any backup fail? Tell me why." |
| Test run | "Do a test run of the Gitea backup." |
| Result of the test run | "How did the test run of the Gitea backup go?" Kept until the next real backup or change of settings |
| Start, cancel | "Back up my documents now." "Cancel the backup that is running." |

- **Only in the dashboard:** deletion, members, passwords, cloud connections
- **Key:** as confidential as a password

## Members

- **First visit:** administrator
- **Sign-up:** approval by the administrator
- **Levels:** view, change settings, delete. A member who can change settings can back up every folder of the PC and choose programs to run
- **Stop:** **Dashboard settings > Start and stop**, or `stop.bat` (Windows), `stop.command` (macOS), `./stop.sh` (Linux). Not while a backup runs
- **Back up all now:** a button in the backup schedule. All backup cards of all PCs, one after the other on each PC
- **Recent backups:** a button at the top, with the number of backup cards backed up in the last 30 days. All backup cards together: the days at the side, the backups of the chosen day beside them, cancelled ones folded into one line. With a choice of one card
- **Developer mode:** **Dashboard settings > Developer**, for administrators only. A small window makes virtual PCs, backup cards, disks and restore tests for trying out the page. Nothing real is touched, and they are only in the memory of the server, for the administrator who made them. They are gone when all of them are deleted, developer mode is switched off or the dashboard starts again
- **Make a situation:** 1 to 1000 virtual PCs with 1 to 1000 backup cards each, by choice with 30 runs to 100 years of them and 3 to 10000 backup files for each card, and with problems: low room, cloud disconnected, old version, old backups. It replaces the virtual ones there are. With too much at once nothing is made, and a bubble says why
- **Virtual disks and restore tests:** backup files can be looked at and deleted in **Disks**, and tests started and stopped in **Restore test**, without any real file
- **Developer mode over MCP:** situations, virtual backups and restore tests, results and removal, with a key of an administrator that may change settings. Only while developer mode is on. What is made is shown on the pages of that administrator
- **Forgotten administrator password:** `reset-login.bat` (Windows), `./reset-login.sh` (macOS, Linux). Settings and backups are kept
- **Access from other devices:** address in **Dashboard settings > Sign in**, open firewall port
- **Open this PC's dashboard:** a button on the backup card of a backup of another PC. Opens the dashboard of that PC in a new tab, when it can be opened from other devices and its firewall lets the port through
- **Clouds:** every kind can be connected for another PC from the managing PC. The connection is kept on that PC only. Google needs the page opened at `http://localhost` on the managing PC
- **Encryption:** none (http). For a private network only, not for the internet

## Update

- **New version:** shaking **Update** button at the top right
- **Duration:** about one minute. Settings and backups are kept
- **While something runs:** a dot on the button. A press books the update, another press calls that off. It begins by itself when backups, backup tests, restore tests, copies and deletions have ended, also with no page open. Nothing is cut off. Backups and restore tests that wait go on after the update. Who booked it is in the history
- **Failed build:** automatic return to the previous version
- **Requirement:** installation with `git clone`. No update button for a downloaded ZIP file
- **Fork:** updates come from the fork. Order: **Sync fork** on GitHub, then **Update** in the dashboard
- **Changed files on the PC:** no automatic merge. The update stops without changes

## Restore

- **Restore test:** optional, switched off at first, in the settings of each backup. Choose an interval in days or weekdays and a local start time. A missed test runs once after the PC starts or a busy backup or test finishes. **Skip files already tested** is on by default for each backup. Turn it off to test the latest file on every scheduled turn, even after it passed. A missing backup is skipped. Failed or interrupted files are tried again at the next scheduled turn. **Test now** also runs on files that already passed. The default is every seven days at 04:00. The schedule upgrade switches off existing automatic tests once, keeping the test folder and history. The newest backup is unpacked into a folder, checked and deleted again. Nothing is restored to the original. While it runs it can need about five times the size of the backup as free space; without that it is skipped. A backup in a cloud is downloaded completely. Only one test runs at a time. Not for synced backups. A single test at once and the records are in the tab **Restore test**
- **Instructions for every backup:** **How to restore** on the backup card
- **Recommended:** same server version as at the time of the backup, old folder renamed instead of deleted
- **ZIP files and clouds:** without file owners and symbolic links. Disk copies on macOS and Linux keep them with `sudo`

## Data

- **Location:** `data` folder on the PC, excluded from Git
- **Passwords of members:** stored as hashes
- **Cloud keys, tokens, mail passwords:** stored without encryption
- **Log:** `data/logs`, one file per day, continued in another file after 10 MB. Files older than 30 days are deleted automatically, and the oldest ones when all together exceed 200 MB. Starts and ends of the program, every step of a backup, errors, connections between PCs, sign-in failures. Passwords, keys, tokens and mail addresses are masked
- **Move to another PC:** **Dashboard settings > Backup, restore**, for administrators, in the dashboard of that PC itself
  - **Backup file:** cards, shared stores, notice settings and backup records in one file. Passwords and cloud connections only when locked with a file password of at least 8 characters, which cannot be recovered
  - **Save every day:** once a day into a chosen folder, the newest 10 kept, always without passwords. Best on another disk or in a folder synced to a cloud
  - **Restore:** shows new and changed cards and folders that do not fit this PC first. Cards only on this PC stay. The settings from before are kept in `data/before-restore`, the newest 5
  - **Restored cards:** no backups and no automatic deletion until **Check and turn on**. The dashboard on the old PC has to be off, since two PCs can delete each other's backups in the same storage
  - **Not included:** members and sign-in, PC connections, phone connections, trash, and the backups themselves

## Known limits

- **Automatic start on Windows:** runs as the system account, possibly without access to shared folders and drives such as `G:`
- **Files in use:** possible failure of a folder backup
- **Languages:** 64 languages. Texts that are new and not translated so far are in English

## Development

- **Page:** React and Vite, `src/components`
- **Server:** NestJS, `src/server`
- **Backups:** `src/lib`
- **Commands:** `npm run dev`, `npm run check`, `npm run build`
- **Rules:** [AGENTS.md](../AGENTS.md)

## PC connections

- **Install on another PC:** **Install dashboard** at the top of the screen shows where to get the program, the file that starts it on each operating system, and how to connect it. The address and the file names can be copied
- **Connect:** **PC connections > Copy connection text** on the managing PC, pasted into **PC connections** on the other PC. The same text works for any number of PCs. One PC can be managed from several
- **Direction:** the managed PC connects to the managing PC and connects again by itself. Only the managing PC has to be reachable: **Opening from other devices** on, port open in its firewall. **PC connections** shows whether it is open and has a button to open it (Windows, on that PC itself)
- **Tabs:** backups, backup files, shared stores, PC connections, monthly plan, restore test, disks, statistics, history (administrators only). With several PCs, select one PC or show all checked PCs. The history has its own choice of PC
- **Rights:** a member of the managing PC can do as much with the backups of the other PCs as with those here. Members, notices and sign-in of the other PCs cannot be changed
- **Both roles:** a PC can manage others and be managed at the same time
- **PC away:** a notification from the managing PC after 5 minutes without connection, and one when it is back
- **Managing PC off:** the other PCs go on with their backups
- **Google Drive:** connecting the account only on the PC itself
- **Open this PC's dashboard:** a button on the backup card of a backup of another PC. Opens the dashboard of that PC in a new tab, when it can be opened from other devices and its firewall lets the port through
- **Clouds:** every kind can be connected for another PC from the managing PC. The connection is kept on that PC only. Google needs the page opened at `http://localhost` on the managing PC
- **Encryption:** everything between the PCs is encrypted (TLS), with the key in the connection text. The key itself is never sent
- **Connection text:** no time limit. Whoever has it can add a PC to the page
