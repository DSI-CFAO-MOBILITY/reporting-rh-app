#!/bin/sh
# Restaure une sauvegarde dans une base (par défaut la base de production, après confirmation).
# Usage : scripts/restauration.sh FICHIER.dump[.age] [BASE_CIBLE]
# Fichier .age : BACKUP_AGE_IDENTITE = chemin de la clé privée age (apportée le temps de la restauration).
# Droits du compte de l'API : remis à chaque démarrage de l'API, donc absents de la restauration.
# La base cible est vidée puis recréée. Arrêter l'API avant une restauration de production.
set -eu
. "$(dirname "$0")/_commun.sh"
fichier="${1:?fichier .dump ou .dump.age requis}"
cible="${2:-$DB_NAME}"
[ -s "$fichier" ] || { echo "Fichier introuvable ou vide : $fichier" >&2; exit 1; }
case "$fichier" in
  *.age) [ -r "${BACKUP_AGE_IDENTITE:-}" ] || { echo "BACKUP_AGE_IDENTITE : clé privée age introuvable" >&2; exit 1; }
         lire() { age -d -i "$BACKUP_AGE_IDENTITE" "$fichier"; }
         # Clé ou fichier faux : arrêt avant de toucher à la base.
         lire | head -c 5 | grep -q PGDMP || { echo "Déchiffrement impossible : $fichier" >&2; exit 1; } ;;
  *)     lire() { cat "$fichier"; } ;;
esac
if [ "$cible" = "$DB_NAME" ] && [ "${CONFIRMER:-}" != "oui" ]; then
  echo "Restauration sur la base de production '$cible' : relancer avec CONFIRMER=oui" >&2
  exit 2
fi
$PG_EXEC ${PG_BIN}dropdb -U "$DB_USER" --if-exists "$cible"
$PG_EXEC ${PG_BIN}createdb -U "$DB_USER" "$cible"
lire | $PG_EXEC ${PG_BIN}pg_restore -U "$DB_USER" -d "$cible" --no-owner --no-privileges --exit-on-error
echo "Restauré dans $cible"
