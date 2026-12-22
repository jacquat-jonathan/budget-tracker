#!/bin/bash
# An encrypted backup of the hosted database (docs/deployment.md, "Backups").
#
#   npm run db:backup                      # into ~/budget-backups
#   npm run db:backup -- /Volumes/Disk     # into another folder
#   npm run db:backup -- --decrypt FILE    # prints the SQL of a backup
#   npm run db:backup -- --local           # the local stack, to rehearse a restore
#
# The dump goes from pg_dump through openssl to the file: it is never on disk unencrypted. It
# holds email addresses and password hashes. Needs Docker, and the repository linked to the
# project (`npx supabase link`) with the CLI signed in to an account that can write to its
# database: the CLI then makes a short-lived login role, so no database password is needed (it
# uses SUPABASE_DB_PASSWORD when that is set).
#
# One secret, BACKUP_PASSPHRASE, from the environment or else the macOS keychain item
# budget-tracker-backup (never an argument). Keep a copy in a password manager: without it the
# backups cannot be read.
set -euo pipefail
umask 077

die() { echo "backup: $1" >&2; exit 1; }
# secret NAME ITEM: exports NAME from the keychain when the environment does not have it.
secret() {
  if [ -z "${!1:-}" ]; then
    local value
    value=$(security find-generic-password -s "$2" -w 2>/dev/null) ||
      die "$1 is not set and the keychain has no \"$2\". Add it: security add-generic-password -a \"\$USER\" -s $2 -w"
    export "$1=$value"
  fi
}
cipher() { openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -salt -pass env:BACKUP_PASSPHRASE "$@"; }

if [ "${1:-}" = --decrypt ]; then
  [ -f "${2:-}" ] || die "give the backup file to decrypt"
  secret BACKUP_PASSPHRASE budget-tracker-backup
  cipher -d -in "$2" | gunzip
  exit
fi

target=(--remote)
if [ "${1:-}" = --local ]; then target=(); shift; fi
folder=${1:-$HOME/budget-backups}
cd "$(dirname "$0")/../.."
secret BACKUP_PASSPHRASE budget-tracker-backup
mkdir -p "$folder"

file=$folder/budget-$(date +%Y-%m-%d-%H%M%S).sql.gz.enc
trap 'rm -f "$file.part"' EXIT
# private.period_keyed_tables is filled by the migrations: restored on top of them it collides.
npx supabase db dump ${target[@]+"${target[@]}"} --data-only --use-copy --schema auth,public,private \
  --exclude private.period_keyed_tables | gzip | cipher -out "$file.part"

# Read it back: it must decrypt, and hold the tables that matter with their closing lines.
tables=$(cipher -d -in "$file.part" | gunzip | awk '
  /^COPY "?(public|auth)"?\."?(users|budgets|periods|transactions)"? / { open = 1; found++ }
  /^\\\.$/ { if (open) closed++; open = 0 }
  END { print (found == closed) ? found + 0 : 0 }')
[ "$tables" -eq 4 ] || die "the dump is incomplete: accounts, budgets, periods and transactions are not all in it"
mv "$file.part" "$file"
echo "Backup written and read back: $file ($(du -h "$file" | cut -f1 | tr -d ' '))"
