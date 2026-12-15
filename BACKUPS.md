# Database backups

`.github/workflows/db-backup.yml` saves an **encrypted** copy of the database
every day at 2:00 AM IST (Actions → "Daily database backup" → a run →
Artifacts). Copies are kept 90 days.

Secrets (Settings → Secrets and variables → Actions):
- `BACKUP_DATABASE_URL` – a **read-only** database login (cannot change data).
- `BACKUP_PASSWORD` – the encryption password. Keep a copy somewhere safe
  outside this computer: without it the backups cannot be opened.

Open a backup (only when needed):

    openssl enc -d -aes-256-cbc -pbkdf2 -iter 600000 -pass pass:'<password>' \
      -in sk-chicken-YYYY-MM-DD.dump.enc -out db.dump
    pg_restore --no-owner -d "<EMPTY target database url>" db.dump
