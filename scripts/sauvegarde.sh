#!/bin/sh
# Sauvegarde logique (pg_dump format custom) horodatée, avec rotation.
# Usage : scripts/sauvegarde.sh   (cron conseillé : 0 2 * * *)
# BACKUP_AGE_RECIPIENT (clé publique age1…) : la sauvegarde est chiffrée à la volée et n'existe
# jamais en clair sur le disque ; la clé privée reste hors du serveur (voir docs/RUNBOOK.md).
# BACKUP_COPIE : commande de copie hors site, lancée avec le fichier en $1,
# ex. 'rsync -a "$1" sauvegarde@nas:/rh/'. Un échec de copie fait échouer le script (alerte cron).
set -eu
. "$(dirname "$0")/_commun.sh"
umask 077
mkdir -p "$BACKUP_DIR"
fichier="$BACKUP_DIR/reporting_rh_$(date +%Y%m%d_%H%M%S).dump"
if [ -n "${BACKUP_AGE_RECIPIENT:-}" ]; then
  fichier="$fichier.age"
  # Le statut de pg_dump est gardé à part : sans pipefail, celui d'age seul compterait.
  { $PG_EXEC ${PG_BIN}pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc || echo $? > "$fichier.err"; } \
    | age -r "$BACKUP_AGE_RECIPIENT" -o "$fichier.tmp"
  if [ -e "$fichier.err" ]; then
    echo "pg_dump en échec (code $(cat "$fichier.err"))" >&2; rm -f "$fichier.err" "$fichier.tmp"; exit 1
  fi
else
  echo "Attention : sauvegarde non chiffrée (BACKUP_AGE_RECIPIENT vide)" >&2
  $PG_EXEC ${PG_BIN}pg_dump -U "$DB_USER" -d "$DB_NAME" -Fc > "$fichier.tmp"
fi
[ -s "$fichier.tmp" ] || { echo "Sauvegarde vide" >&2; rm -f "$fichier.tmp"; exit 1; }
mv "$fichier.tmp" "$fichier"
find "$BACKUP_DIR" \( -name 'reporting_rh_*.dump' -o -name 'reporting_rh_*.dump.age' \) \
  -mtime +"$RETENTION_JOURS" -delete
if [ -n "${BACKUP_COPIE:-}" ]; then
  sh -c "$BACKUP_COPIE" copie "$fichier" || { echo "Copie hors site en échec : $fichier" >&2; exit 1; }
fi
echo "$fichier"
