# Plan wdrożenia — Guitar Neck na Virterion

## 1. Cel dokumentu

Opisuje architekturę, konfigurację i procedury uruchomienia backendu Guitar Neck na pojedynczym VPS Virterion z użyciem Docker Compose.

**Aktualizacja 2026-11-30:** Zmiana z Hetzner → Virterion, frontend również na VPS, brak n8n.

---

## 2. Architektura docelowa

```
Internet:443
   │
   ▼
┌──────────────────────────────────────────┐
│  Virterion VPS                           │
│  185.204.53.197                          │
│  Debian 13 (Trixie)                      │
│  28 GB NVMe, ~26 GB free                 │
│                                          │
│  ┌──────────────────────────────────────┐│
│  │  Caddy (reverse proxy + TLS)        ││
│  │  guitar-app.amadler.pl              ││
│  │                                     ││
│  │  /*        → /var/www/guitar-app/   ││
│  │             (Angular SPA, static)   ││
│  │  /api/*    → backend:3001           ││
│  │  /api/ws*  → backend:3001 (future)  ││
│  └─────────────┬────────────────────────┘│
│                │                         │
│  ┌─────────────┴────────────────────────┐│
│  │  Docker bridge network (guitarneck)  ││
│  │                                      ││
│  │  ┌──────────┐  ┌──────────────────┐  ││
│  │  │ backend  │  │ postgres:16      │  ││
│  │  │ :3001    │  │ :5432            │  ││
│  │  │ Express  │  │ - app data       │  ││
│  │  │ Agent AI │  │ - LangGraph cp   │  ││
│  │  └──────────┘  │ - session store  │  ││
│  │                └──────────────────┘  ││
│  └──────────────────────────────────────┘│
│                                          │
│  Volumes:                                │
│  - pgdata (PostgreSQL)                   │
│  - caddy_data (certyfikaty Let's Encrypt)│
│  - caddy_config (konfiguracja Caddy)     │
│  - /home/deploy/guitarneck/backups/      │
└──────────────────────────────────────────┘
```

### Zalety tej architektury

- **Brak CORS w produkcji** — frontend i API na tej samej domenie (`guitar-app.amadler.pl`), CORS potrzebny tylko w dev
- **Prostszy deployment** — jeden VPS, jeden stack Docker
- **Elastyczność** — subdomena `guitar-app.amadler.pl` zostawia miejsce na inne projekty (np. `blog.amadler.pl`, `status.amadler.pl`)

---

## 3. Stan serwera

| Parametr | Wartość |
|----------|---------|
| Provider | Virterion |
| IP | `185.204.53.197` |
| Hostname | `vps47451.virterion.net` |
| OS | Debian 13 (Trixie), kernel 6.12.107 |
| Dysk | 28.2 GB NVMe (1.22 GB used, ~26 GB free) |
| Docker | ❓ Do sprawdzenia (sprawdź: `docker --version`) |
| Domeny | `amadler.pl` kupiona |

---

## 4. Lista zadań

### Faza 0: Sprawdzenie stanu serwera

- [ ] Zaloguj się przez SSH/Virterion Console
- [ ] Sprawdź czy Docker jest zainstalowany: `docker --version`
- [ ] Sprawdź czy git jest zainstalowany: `git --version`
- [ ] Jeśli brak Dockera — instalacja (Faza 1)

### Faza 1: Konfiguracja serwera (jeśli nie zrobione)

- [ ] Instalacja Docker + Docker Compose:
  ```bash
  curl -fsSL https://get.docker.com -o get-docker.sh
  sh get-docker.sh
  usermod -aG docker $USER
  systemctl enable docker
  ```
- [ ] Instalacja git: `apt install git -y`
- [ ] Konfiguracja UFW (firewall):
  ```bash
  ufw default deny incoming
  ufw default allow outgoing
  ufw allow ssh                # port 22
  ufw allow http               # port 80  (dla ACME HTTP challenge)
  ufw allow https              # port 443
  ufw enable
  ```
- [ ] Rotacja logów Docker (`/etc/docker/daemon.json`):
  ```json
  {
    "log-driver": "json-file",
    "log-opts": {
      "max-size": "10m",
      "max-file": "3"
    }
  }
  ```
  Po zmianie: `systemctl restart docker`

### Faza 2: Przygotowanie plików konfiguracyjnych (w tym repozytorium)

- [ ] Stworzyć `docker-compose.prod.yml` — produkcyjny stack (postgres + backend + caddy, bez n8n, bez Mailpit)
- [ ] Stworzyć `Caddyfile.prod` — routing dla `guitar-app.amadler.pl` (SPA + API proxy + TLS)
- [ ] Dodać `ENV NODE_ENV=production` do [`Dockerfile`](Dockerfile) (runtime stage)
- [ ] Dodać `LESSON_INTERACTION_DENSITY=balanced` do [`.env.example`](.env.example)
- [ ] Stworzyć `.dockerignore` — wykluczyć `node_modules`, `.env`, `*.spec.ts`, `plans/`, `docs/`
- [ ] Stworzyć `scripts/backup.sh` — backup bazy PostgreSQL (pg_dump)
- [ ] Stworzyć `scripts/restore.sh` — przywracanie z backupu

### Faza 3: DNS

- [ ] Dodać rekord A: `guitar-app.amadler.pl` → `185.204.53.197`
- [ ] Poczekać na propagację DNS (sprawdź: `dig guitar-app.amadler.pl`)

### Faza 4: Deploy na serwer

- [ ] Sklonować repozytorium na VPS:
  ```bash
  mkdir -p /home/deploy/guitarneck
  cd /home/deploy/guitarneck
  git clone <repo-url> git/guitar-neck-agent
  ```
- [ ] Stworzyć `.env` z sekretami:
  ```bash
  cd /home/deploy/guitarneck
  nano .env
  # Wypełnić: OPENROUTER_API_KEY, SESSION_SECRET,
  # USER_CREDENTIALS_ENCRYPTION_KEY, SMTP_*, APP_URL, CORS_ORIGIN
  ```
- [ ] Skopiować `docker-compose.prod.yml` jako `docker-compose.yml`
- [ ] Skopiować `Caddyfile.prod` jako `Caddyfile`
- [ ] Zbudować i uruchomić stack:
  ```bash
  cd /home/deploy/guitarneck
  docker compose up -d
  ```
- [ ] Wykonać migrację bazy:
  ```bash
  docker compose run --rm migrate
  ```
- [ ] Zbudować Angular SPA i skopiować do katalogu statycznego Caddy'ego
  (szczegóły zależne od struktury repo frontendowego)

### Faza 5: Frontend (Angular) na tym samym VPS

Frontend Angular będzie serwowany jako statyczne pliki przez Caddy.

**Opcja A — build na VPS:**
- [ ] Sklonować `guitar-neck-ui` na VPS
- [ ] Zainstalować zależności: `npm ci`
- [ ] Zbudować: `npm run build` (produkcja)
- [ ] Skopiować `dist/` do katalogu Caddy'ego

**Opcja B — build lokalnie + upload:**
- [ ] Zbudować Angular lokalnie: `npm run build`
- [ ] Upload plików na VPS (scp / rsync)
- [ ] Umieścić w katalogu statycznym Caddy'ego

### Faza 6: Backupy

- [ ] Skopiować `scripts/backup.sh` na VPS do `/home/deploy/guitarneck/scripts/`
- [ ] Ustawić cron (codziennie o 3:00):
  ```bash
  0 3 * * * /home/deploy/guitarneck/scripts/backup.sh
  ```
- [ ] Virterion robi snapshots VPS — to dodatkowa warstwa bezpieczeństwa

### Faza 7: Weryfikacja

- [ ] Sprawdzić health endpoint: `curl https://guitar-app.amadler.pl/api/health`
  → Oczekiwane: `{"status":"ok","db":"connected"}`
- [ ] Sprawdzić czy frontend się ładuje: `curl https://guitar-app.amadler.pl/`
- [ ] Sprawdzić logi: `docker compose logs -f`

---

## 5. Plik .env (sekrety)

```bash
# --- PostgreSQL ---
POSTGRES_USER=guitarneck
POSTGRES_PASSWORD=<wygeneruj: openssl rand -base64 32>
POSTGRES_DB=guitarneck

# --- Backend ---
PORT=3001
NODE_ENV=production
CORS_ORIGIN=https://guitar-app.amadler.pl
SESSION_SECRET=<wygeneruj: openssl rand -hex 32>
USER_CREDENTIALS_ENCRYPTION_KEY=<wygeneruj: openssl rand -hex 32>
DATABASE_URL=postgres://${POSTGRES_USER}:${POSTGRES_PASSWORD}@postgres:5432/${POSTGRES_DB}
LESSON_INTERACTION_DENSITY=balanced

# --- LangGraph / AI ---
OPENROUTER_API_KEY=<twój-klucz-openrouter>
OPENROUTER_MODEL=deepseek/deepseek-v4-flash

# --- SMTP (password reset emails) ---
SMTP_HOST=<smtp-host>
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=<smtp-user>
SMTP_PASS=<smtp-pass>
SMTP_FROM=noreply@amadler.pl
APP_URL=https://guitar-app.amadler.pl
```

> **`.env` NIGDY w git!** `.gitignore` już to blokuje. Trzymaj kopię w menedżerze haseł (Bitwarden).

---

## 6. Architektura Caddy'ego

```
guitar-app.amadler.pl {
    # Angular SPA — pliki statyczne
    root * /var/www/guitar-app
    file_server

    # API proxy
    reverse_proxy /api/* backend:3001

    # TLS od Let's Encrypt (automatycznie)
    tls admin@amadler.pl

    # Standardowe header-y
    header /api/* {
        Access-Control-Allow-Origin "https://guitar-app.amadler.pl"
        Access-Control-Allow-Credentials "true"
        Access-Control-Allow-Methods "GET, POST, PUT, DELETE, OPTIONS"
        Access-Control-Allow-Headers "Content-Type, Cookie"
    }

    # SPA fallback — wszystkie ścieżki poza /api/ idą do index.html
    @not_api {
        not path /api/*
    }
    rewrite @not_api /index.html
}
```

---

## 7. Różnice względem starego planu (Hetzner)

| Obszar | Stary plan (Hetzner) | Nowy plan (Virterion) |
|--------|---------------------|----------------------|
| Provider | Hetzner CX21 (€5.50/mc) | Virterion (opłacone) |
| Serwer | Do utworzenia | Już istnieje |
| Domeny | api.gitarneck.pl, n8n.gitarneck.pl | guitar-app.amadler.pl |
| Frontend | Cloudflare Workers | Ten sam VPS (Caddy static) |
| n8n | Tak, osobna usługa | Nie — osobny projekt |
| Backupy | Własne skrypty + offsite | Snapshots Virterion + własny pg_dump |
| CORS | Konieczny (cross-origin) | Niepotrzebny w prod (same origin) |

---

## 8. Pliki do stworzenia w repozytorium

| Plik | Opis |
|------|------|
| [`docker-compose.prod.yml`](docker-compose.prod.yml) | Stack produkcyjny: postgres + backend + caddy + migrate |
| [`Caddyfile.prod`](Caddyfile.prod) | Routing dla guitar-app.amadler.pl z SPA + API |
| [`.dockerignore`](.dockerignore) | Wykluczenia dla build contextu |
| [`scripts/backup.sh`](scripts/backup.sh) | Backup bazy PostgreSQL |
| [`scripts/restore.sh`](scripts/restore.sh) | Przywracanie bazy z backupu |

---

## 9. Szacowany czas

| Faza | Czas |
|------|------|
| Faza 0: Sprawdzenie serwera | 5 min |
| Faza 1: Konfiguracja serwera | 20 min |
| Faza 2: Przygotowanie plików w repo | 1-2h |
| Faza 3: DNS | 5 min + propagacja |
| Faza 4: Deploy stacka | 30 min |
| Faza 5: Frontend Angular | 30-60 min |
| Faza 6: Backupy | 15 min |
| Faza 7: Weryfikacja | 15 min |
| **Razem** | **~3-4h** |

---

## 10. Procedura aktualizacji backendu

```bash
cd /home/deploy/guitarneck/git/guitar-neck-agent
git pull origin main
docker compose build backend
docker compose up -d --no-deps backend
docker compose logs -f backend
```

## 11. Procedura rollbacku

```bash
cd /home/deploy/guitarneck/git/guitar-neck-agent
git revert HEAD  # lub git checkout <poprzedni-commit>
docker compose build backend
docker compose up -d --no-deps backend