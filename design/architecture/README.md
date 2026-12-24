# Mingrove System Architecture Figures

The expanded architecture view of Mingrove (V1 and V2) as built: request path, module responsibilities, data ownership, background work and the privacy-aware restore. Mingrove has no hosted deployment (owner decision, 22 December 2026): it runs locally under Docker Compose, and the parts tagged HOSTED belong to the reference deployment, which is not provisioned. The figures are built with the DT-DPP figure pipeline (`diagram.py`, `fonts.py`, `render.py`).

The figure looks like the interface (D-42): its colours are the interface's light-theme tokens, read from `styles/globals.css` whenever it is generated, its text is set in the interface's typefaces (Instrument Sans, and Bricolage Grotesque for names and headings), and its cards, badges, chips and the dark PostgreSQL panel are drawn like the interface's components.

## Which file to use

| Use | File |
|---|---|
| Report or appendix, Word | `png/Mingrove_architecture_expanded_600dpi.png` on an A4 landscape page at 27.4 cm width (or `svg/..._expanded_outlined.svg`) |
| Report, LaTeX | `pdf/Mingrove_architecture_expanded.pdf` on a landscape page with `\includegraphics[width=\linewidth]{...}` |
| Slides | `..._expanded_slide` (no header; the slide title takes its place, close to 16:10) |
| Editing | `svg/*.svg` (live text) or `source/` (regenerates everything) |

Sizes at 100 %: 282 x 196 mm with the header, 282 x 183 mm for the slide version. On an A4 landscape page with 10 mm margins the figure fits at 97 %, and most of its text then prints between 5.8 and 7.2 pt.

- `svg/*.svg`: editable, live text in Instrument Sans and Bricolage Grotesque (subset fonts embedded for browsers). For Inkscape or Illustrator, install both from Google Fonts first. Figma already has them.
- `svg/*_outlined.svg`: text converted to outlines, so it looks identical in Word, PowerPoint or any viewer, but the text is no longer editable.
- `pdf/*.pdf`: vector, embedded TrueType fonts, page cropped exactly to the figure.
- `png/*_600dpi.png`: 600 dpi at the figure's print size.

## How to read the figure

Everything inside the dashed box runs under Docker Compose. Today that is your own computer (`docker compose up`, then http://localhost:3000): a one-shot `migrate` container applies the migrations (I-13), then the `web` and `worker` containers start beside PostgreSQL 17. In the reference deployment the same stack runs on one Linux VM behind Caddy. The boxes on the right are the external services; locally SeaweedFS provides the S3 buckets and Mailpit receives the email (inbox at http://localhost:8025). Items tagged V2 arrive in release 2.0; items tagged HOSTED exist only in the reference deployment.

1. **HTTPS.** The browser sends requests with the session cookie, plus a CSRF header on writes. Locally it talks HTTP straight to the web container on localhost; hosted, it goes through Caddy (the only trusted proxy).
2. **SQL.** Each API route passes the typed wrapper and the auth gate. The owning service then runs one READ COMMITTED transaction: locks in a fixed order (members, member pair, resources), checks, writes. The change, its privacy journal entry and any job rows commit together.
3. **Media.** Uploads are re-encoded with Sharp and stored in the private media bucket. Every read goes through the authorized media route (private, five-minute cache, ETag).
4. **Jobs.** The worker, built from the same image, claims due job rows every 2 s with `SKIP LOCKED` and records the results. External work (email, storage) runs here, never inside a transaction.
5. **Email.** Verification, password reset, factor recovery, moderation notices (D-36) and restore notices go out through SMTP: Mailpit locally, a transactional provider when hosted.
6. **Journal shipping.** Every 15 s the worker ships hash-chained NDJSON segments of the privacy journal to the journal bucket. Hosted, the bucket is write-once (object lock in compliance mode, 40 days); the local SeaweedFS bucket has no object lock, so `JOURNAL_OBJECT_LOCK=false` there (I-14).
7. **WAL archiving (hosted).** WAL-G archives WAL at least every 60 s and takes a daily base backup, kept 35 days.
8. **V2 live updates.** A committed notification raises `NOTIFY`. Each web instance holds one `LISTEN` connection and sends a server-sent event; the browser then re-reads its inbox.

The restore strip summarizes the reference runbook ([docs/operations/restore.md](../../docs/operations/restore.md)): after a point-in-time restore, the newest journal entry for every scope is replayed and every session is revoked, so a backup never brings back data a member deleted or a protection a member or moderator set.

## Where each part comes from

| Figure part | Source in the design set |
|---|---|
| Local stack (Docker Compose, SeaweedFS, Mailpit, `migrate`) | `compose.yaml`, README "Getting started", I-13, I-14 |
| Reference VM, Caddy, hosted services (tagged HOSTED) | `MINGROVE_DETAILED_DESIGN.md` §9 (container and hosting topology), D-07, D-17, `deploy/` |
| API wrapper, auth gate, 25 error codes | §2, §4 and §5, `design/api/openapi.yaml` |
| Module tiles | §2 service table |
| Transaction helper | §6 transaction contract, D-01 |
| Media | §6.3, D-16 |
| Worker jobs and periodic tasks | §6.6 (worker execution) |
| Privacy journal and restore | §6.5, D-10, D-11 |
| Statistics | §6.9, D-12 |
| V2 notifications | §6.8, D-23 |
| Table counts (29, 33 with V2) | `design/schema/v1.prisma`, `design/schema/v2.prisma`; `prisma/schema.prisma` has the 33 |
| Colours and type | the interface's tokens in `styles/globals.css` ("Tidewater", D-27, I-15) and its typefaces (D-42) |

When a decision changes, update `source/views.py` and regenerate.

## Editing and regenerating

- Small text edits: edit the live-text SVG, or edit directly on the Design canvas copy. `python render.py canvas` writes that copy (`source/_canvas/Main.dc.html`, 2 px per point) from the same source, so a regenerated figure and the canvas stay identical.
- Layout or content changes: edit `source/views.py` (all labels and coordinates are there), then run `python render.py all` from `source/`. `python render.py preview` writes quick PNGs to `source/_preview`.
- `source/layout/*.layout.json` lists every element (position, size, colours, text) in points, for reuse in other tools.

Requirements: Python 3.10+, `pip install fonttools brotli playwright pikepdf pillow`, then `python -m playwright install chromium` (or set `CHROME_PATH` to an installed Chrome), plus poppler (`pdftocairo`) for the outlined SVGs. Fonts: run `npm ci` at the repository root; `fonts.py` builds static copies of the app's own variable fonts from `node_modules/@fontsource-variable` into `source/fonts/` (or set `FONTSOURCE_DIR`). Colours: `tokens.py` reads them from `styles/globals.css`, so a change to the interface's tokens reaches the figure the next time it is generated.

Changes to the pipeline: `render.py` accepts `CHROME_PATH` and builds the two Mingrove figures; `diagram.py` draws the Mingrove mark in place of the drone glyph, sets a font family per text style, draws card shadows and uses the interface's paper colour as the background; `fonts.py` and `tokens.py` take the typefaces and colours from the app.

Credits: Instrument Sans and Bricolage Grotesque typefaces (SIL Open Font License 1.1). Icons from Lucide (ISC licence, see `source/icons/LICENSE-lucide.txt`). The Mingrove tree mark is original.
