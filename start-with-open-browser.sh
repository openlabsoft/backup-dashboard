#!/bin/sh
# Start the backup dashboard and open it in the browser. When it is running already, only the browser is opened.
BACKUP_OPEN=yes exec "$(dirname "$0")/start.sh"
