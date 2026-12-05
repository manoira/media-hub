# Utvecklings- och deploy-flöde (Media Hub)

Guide för daglig utveckling i den här workspace och publicering till HostUp.

**Prod:** https://media.emmyzettergren.se · **GitHub:** `manoira/media-hub` · **Levande sajt:** HostUp VPS via `v2-local-foundation`

Publicering: push till `v2-local-foundation` kör `.github/workflows/hostup.yml` (se `deploy/hostup/publish.sh`). DNS A för `media.emmyzettergren.se` pekar på `136.148.212.54`. Neon är historiskt — använd inte Neon-grenar eller `neon.tech` i lokal/runtime-konfig.

---

## Engångs-setup (den här workspace)

1. `corepack pnpm install`
2. Skapa `artifacts/api-server/.env` (se `.env.example`):
   - `TMDB_API_KEY`
   - `DATABASE_URL` — **dev-databas** (lokal Postgres eller separat HostUp/dev-DB), aldrig prod
   - `PORT=5000`
3. Valfritt: `corepack pnpm config set verify-deps-before-run false` (Windows)

**Portar:** frontend **5174**, API **5000** (se `replit.md`).

---

## Lokal utveckling (två terminaler)

**Terminal 1 — API:**
```powershell
cd artifacts/api-server
corepack pnpm --filter @workspace/api-server run build
node --enable-source-maps --env-file=.env dist/index.mjs
```

**Terminal 2 — Frontend:**
```powershell
$env:PORT="5174"; $env:BASE_PATH="/"
corepack pnpm --filter @workspace/media-tracker run dev
```

Öppna http://localhost:5174 — `/api` proxas till port 5000.

| Funktion | Kräver DB lokalt? |
| -------- | ----------------- |
| Browse, Search, detaljsidor | Nej (bara TMDB) |
| My List, Stats, progress | Ja |

---

## Checklista innan push

| Du ändrat… | Gör också… |
| ---------- | ---------- |
| Bara UI (`artifacts/media-tracker/`) | Testa lokalt |
| API (`artifacts/api-server/`) | Bygg om API, testa `/api/watchlist` |
| OpenAPI (`lib/api-spec/openapi.yaml`) | `corepack pnpm --filter @workspace/api-spec run codegen` |
| DB-schema (`lib/db/src/schema/`) | `push` mot **dev-DB**; planera **prod-migrering** före HostUp-publicering |
| Genererade filer (`lib/api-client-react`, `lib/api-zod`) | Committa tillsammans med OpenAPI-ändringen |

Kör vid behov: `corepack pnpm run typecheck`

---

## Push till produktion (HostUp)

Standardflöde:

```text
Utveckla → testa lokalt → merge/push till v2-local-foundation → HostUp Actions publicerar
```

Efter deploy:

1. https://media.emmyzettergren.se/api/healthz → `{"status":"ok"}`
2. https://media.emmyzettergren.se/api/watchlist → **200** (inte 500)
3. My List visar titlar

---

## Databasschema och prod (viktigt)

Prod kraschar om koden förväntar sig kolumner/tabeller som inte finns i HostUp-Postgres.

**Innan deploy av schema-ändringar**, kör medvetet mot prod (DATABASE_URL från VPS — skriv aldrig ut lösenord):

```powershell
$env:DATABASE_URL="<prod url from VPS secrets>"
node lib/db/run-prod-migration.mjs
# eller: corepack pnpm --filter @workspace/db run push-force
```

**Regel:** lokal dev = dev-DB. Prod-DB = bara medveten migrering. Neon-värdar (`neon.tech`) vägras av migreringsskriptet.

Vad som återstår på `v2-local-foundation` står i `docs/V2-REMAINING.md`. Migrationerna 006–009 ska inte köras mot produktion förrän det är avsiktligt.

---

## Push-alternativ (välj med agenten)

Skriv **`push`** eller **`/push`** i Cursor. Agenten analyserar diffen och frågar hur du vill gå vidare.

---

## Felsökning prod

| Symptom | Trolig orsak |
| ------- | ------------- |
| My List tom, `/api/watchlist` → 500 | Schema/code mismatch — kolla HostUp/container-loggar |
| Browse funkar, My List inte | DB-route kraschar; TMDB OK |
| Deploy lyckas men gammal UI | Hard refresh / cache |

**Loggar:** GitHub Actions `hostup.yml` + VPS `docker logs mediahub-v2-tmdb`

---

## Relaterade filer

- `.github/workflows/hostup.yml` — HostUp publish
- `deploy/hostup/publish.sh` — VPS publish script
- `docs/VERCEL.md` — historisk Vercel-anteckning (ej primär prod)
- `docs/CLOUDFLARE.md` — Cloudflare/My Lists-experiment (Neon-avsnitt = historik)
- `replit.md` — kommandon, portar, backup (`data/watchlist.json`)
- `.cursor/rules/push-workflow.mdc` — agent-regel för push
