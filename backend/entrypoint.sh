#!/bin/sh
set -e
alembic upgrade head
# listes de valeurs et administrateur (idempotent) ; ignore si ADMIN_EMAIL/ADMIN_PASSWORD absents
if [ -n "$ADMIN_EMAIL" ] && [ -n "$ADMIN_PASSWORD" ]; then python -m app.seed; fi
# L'API tourne avec un compte PostgreSQL limité ; toute autre commande garde le compte propriétaire.
if [ "$1" = gunicorn ]; then exec python -m app.demarrage "$@"; fi
exec "$@"
