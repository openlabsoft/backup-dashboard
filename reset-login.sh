#!/bin/sh
# Forgot the administrator password of the dashboard: run this, then reload the page and choose a new one. Everything else stays.
cd "$(dirname "$0")" && mkdir -p data && : > data/reset-login && echo "Done. Reload the dashboard page and choose a new name and password."
