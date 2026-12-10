#!/bin/sh
# Code retour 0 si une sauvegarde de moins de N minutes existe dans BACKUP_DIR.
# Usage : scripts/sauvegarde-recente.sh MINUTES
set -eu
. "$(dirname "$0")/_commun.sh"
find "$BACKUP_DIR" \( -name 'reporting_rh_*.dump' -o -name 'reporting_rh_*.dump.age' \) -mmin -"$1" | grep -q .
