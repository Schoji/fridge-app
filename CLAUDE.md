# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

@AGENTS.md

## Commands

```bash
npm run dev      # start dev server (data goes to ./data, gitignored)
npm run build    # production build (no env needed)
npm run start    # start production server after build
npx tsc --noEmit # type-check without building
```

No linter or test suite is configured.

## Architecture

Mobile-first PWA built with **Next.js 16** (Turbopack, App Router) and **Tailwind CSS v4**.
Storage is a single **SQLite** file (`node:sqlite`, built into Node 22) plus a folder of
product photos, both under `DATA_DIR`. There is **no login**: the app is reachable only
inside Piotr's tailnet, which is the access control. (Until 2026-12 it used Supabase for
auth, Postgres and Storage; that was removed.)

### Next.js 16 specifics (differs from prior versions)

- Tailwind v4 is configured via `postcss.config.mjs` only — there is no `tailwind.config.js`. Custom tokens go in `globals.css` under `@theme`.
- Dynamic route params are a Promise (`{ params }: { params: Promise<{ id: string }> }`).

### Data layer — `src/lib/db.ts`

- `DATA_DIR` (env; default `./data`, `/data` in the Docker image) holds `fridge.db` and `images/`.
- `getDb()` opens the DB lazily (WAL), creates `images/` and the schema:

```sql
CREATE TABLE products (
  id TEXT PRIMARY KEY,               -- UUID
  name TEXT NOT NULL,
  expiration_date TEXT NOT NULL,     -- YYYY-MM-DD
  image_file TEXT,                   -- file name in DATA_DIR/images, or NULL
  quantity INTEGER NOT NULL DEFAULT 1 CHECK (quantity >= 1),
  created_at TEXT NOT NULL           -- ISO timestamp
);
```

### Routes

| Route | File | Purpose |
|---|---|---|
| `/` | `src/app/page.tsx` | Product list, sorted by `expiration_date ASC`; refreshes every 5 s and on focus |
| `/add` | `src/app/add/page.tsx` | Add product form; the photo (first field) is read by Hermes to prefill name, date and quantity |
| `GET/POST /api/products` | `src/app/api/products/route.ts` | List / add (multipart: `name`, `expiration_date`, `quantity`, optional `image`) |
| `PATCH/DELETE /api/products/[id]` | `src/app/api/products/[id]/route.ts` | Update any of `name`, `expiration_date`, `quantity` (JSON) / delete row and its photo |
| `GET /api/images/[file]` | `src/app/api/images/[file]/route.ts` | Serves a stored photo (UUID names only, cached immutable) |
| `POST /api/command` | `src/app/api/command/route.ts` | Free-text command box on `/` → Hermes proposes changes (JSON `{text}` → `{reply, changes[]}`); **writes nothing** |

All pages are `'use client'`, pre-rendered as static shells, and fetch data after hydration.

### Images

`/add` compresses images client-side via `browser-image-compression` (max 0.5 MB / 1200 px);
`POST /api/products` writes the file to `DATA_DIR/images/<uuid>.<ext>`. `next/image` runs
with `images.unoptimized` — photos are already small.

### Expiry color logic

Computed from `expiration_date` in `src/app/page.tsx`:
- **Red** — past today
- **Orange** — 0–3 days from today
- **No accent** — 4+ days away

### Environment

```
DATA_DIR=                    # optional, default ./data
HERMES_API_TOKEN=            # bearer token Hermes must send to /api/fridge-status
HERMES_V1_KEY=               # key for Hermes' /v1 API (photo recognition)
HERMES_V1_URL=               # optional, default http://192.168.122.10:8642 (hermes VM, reachable from the container on construct)
HERMES_MODEL=                # optional, default claude-sonnet-5-5; "" = Hermes' own default model
HERMES_PROVIDER=             # optional, default claude-subscription-directsdk-experimental
```

### Deployment

Jenkins job `fridge-app` on construct polls GitHub every minute; a push to `main` builds the
image and replaces the container (`Jenkinsfile`). The container publishes `127.0.0.1:3000`
and `172.17.0.1:3000` (docker0 gateway; not the LAN) and bind-mounts
`/home/schoji/docker/fridge-companion/data` → `/data`. HTTPS inside the tailnet comes from a
separate Tailscale node `lodowka` (container `ts-lodowka`, `~/docker/fridge-companion/compose.yml`
on construct) that proxies `https://lodowka.tail3c95fb.ts.net` → `http://172.17.0.1:3000`.

## Hermes integration (`/api/fridge-status`)

Read-only JSON endpoint so the [Hermes Agent](https://hermes-agent.nousresearch.com)
(or a cron job) can poll fridge state and push expiry notifications over its own
channels (Telegram/Slack/etc.).

- `src/app/api/fridge-status/route.ts` — `GET` route handler. Auth via
  `Authorization: Bearer $HERMES_API_TOKEN`. Optional `?within=N` overrides the
  3-day "expiring soon" horizon.
- Day counts are anchored to `Europe/Warsaw` to match the browser-local UI.

Response shape: `{ generated_at, summary{total,expired,expiring_soon,fresh,within_days}, items[], expired[], expiring_soon[], message }`.
`items[]` is the full inventory (each `{name, expiration_date, quantity, days_left, status}`, sorted soonest-first); `expired[]`/`expiring_soon[]` are filtered views of it.
`message` is a ready-to-send Polish summary listing every product, which Hermes can forward verbatim.

```bash
curl -H "Authorization: Bearer $HERMES_API_TOKEN" https://lodowka.tail3c95fb.ts.net/api/fridge-status
```

## Photo recognition (`/api/recognize`)

The reverse direction: the app asks Hermes. Picking a photo on `/add` compresses it
and `POST`s it (multipart, field `image`) to `src/app/api/recognize/route.ts`, which
forwards it as an `image_url` data URL to Hermes' OpenAI-compatible
`POST $HERMES_V1_URL/v1/chat/completions`. Hermes runs on Piotr's subscription, so
there is no paid model API key in this app. `src/lib/hermes.ts` sends
`model: "claude-sonnet-5-5"` + `provider: "claude-subscription-directsdk-experimental"`
(Hermes honours per-request model/provider), so these calls don't burn Hermes' default
Opus; Hermes' `fallback_providers` still apply if Sonnet fails. Check what actually ran in
`~/.hermes/logs/agent.log` on the hermes VM (`platform=api_server ... model=...`).

- The form takes up to 3 photos of the same product (e.g. front + the spot with the date);
  all go to Hermes in one message (`image` field repeated) and it merges them. Only the
  first photo is stored as the thumbnail. Every add/remove re-runs recognition.
- The system prompt asks for one JSON object `{name, expiration_date, date_estimated, quantity}`;
  when no date is visible Hermes estimates a typical shelf life and sets `date_estimated: true`.
  The route validates the JSON (real calendar date, quantity 1–99) before returning it.
- Every `/v1` call creates a Hermes session; the route deletes it afterwards
  (`DELETE /api/sessions/{X-Hermes-Session-Id}`) so photos don't clutter Hermes' history.
- Typical latency ~5–6 s. The form only overwrites fields the user hasn't typed into,
  and ignores answers for a photo that has since been replaced or removed.

## Quick add from photos (`src/app/quick-add.tsx`, `src/lib/recognition-queue.ts`)

The main way to add products: the + button opens the camera directly (`capture="environment"`),
photos (max 3, same product) land in a bottom sheet, "Wyślij" / "Wyślij i następny" uploads them
**without waiting for Hermes** — the upload runs in the background and "następny" reopens the camera
right away (it must be called synchronously inside the tap). The manual `/add` form is still there
("Wpisz ręcznie").

- `POST /api/products` with only `image` fields (no `name`) saves a **pending** product
  (`name`/`expiration_date` = `""`, first photo = `image_file`, extras in `pending_images` JSON)
  and returns 202. `recognition-queue.ts` then reads the photos one product at a time
  (3 attempts, 5/10 s apart), fills name/date/quantity, sets `status='ready'` and deletes the extra
  photos. No date from Hermes → today + 7 days. `date_estimated=1` shows "≈ … · szacowana" on the card.
- Nothing readable → `status='failed'`, photos kept; the card offers "Ponów"
  (`POST /api/products/[id]/retry`).
- The queue lives in the Next.js process (state on `globalThis`, one per process). Products left
  pending by a restart are re-queued on the next `GET /api/products` (`resumePendingRecognitions`).
- Columns `status`, `date_estimated`, `pending_images` are added by `getDb()` with
  `ALTER TABLE` when missing. `/api/command` and `/api/fridge-status` only see `ready` products.
- The main page polls every 1.5 s while anything is pending (otherwise 5 s).

## Command box (`/api/command`, `src/app/command-box.tsx`)

A text field on the main page under the search ("zjadłem 2 skyry", "wywal majonez",
"ser ważny do piątku", "dodaj mleko do niedzieli", "co się kończy?"). The route sends
Hermes the numbered inventory + the command and asks for JSON
`{reply, ops:[{op:update|delete|add, nr, ...}]}`; it maps `nr` back to product ids,
validates every op (dates, quantities 1–999, quantity 0 → delete, one op per product,
no-op updates dropped) and returns `{reply, changes}` with before/after snapshots.

Nothing is written by the route. The box shows the reply and the proposed changes;
**Zastosuj** applies them one by one through the normal `PATCH`/`DELETE`/`POST`
product endpoints, then reloads the list. A question without changes shows just the
reply with an OK button.

Why the round trip: Hermes is a full agent with shell tools and the `/v1` API has no
per-request way to disable them, so Hermes only ever returns JSON and never touches
the data. Both Hermes calls go through `src/lib/hermes.ts` (`askHermes`, which also
deletes the Hermes session afterwards).
