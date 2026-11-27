# Christmas Mode 2027 («Ամանորյա ձևավորում»)

A seasonal visual layer for the MAGICAL website — *Where Technology Meets Christmas Magic*. It is switched on and
configured from the admin panel, without a rebuild or redeploy. When it is off, the site looks and behaves exactly
as before and downloads nothing seasonal (only a ~1 KB loader and one small JSON request).

## What visitors get

The season is an accent on top of the regular MAGICAL design, not a different site: the same typography, colours
and violet buttons stay in place, and every seasonal element is added by the layer and removed with it.

| Area | Home page | Portfolio / pricing / Pioneer Card | Order form |
|---|---|---|---|
| Seasonal hero (badge, headline, subtitle, two CTAs, countdown, constellation tree, gift button, client thank-you line). It **replaces** the regular hero while the mode is on; the regular hero is restored unchanged when it is switched off | ✓ | – | – |
| Countdown to 01.01.2027 00:00 Asia/Yerevan (server clock), then «Շնորհավոր Ամանոր և Սուրբ Ծնունդ։» | ✓ | – | – |
| Light snowfall, drawn **behind** the text (inside the hero on the home page, across the first screen elsewhere) | ✓ | ✓ (lighter) | – |
| A fine string of lights along the header's lower edge (fades out once the page scrolls) and a small champagne star by the logo | ✓ | ✓ | – |
| Footer greeting line | ✓ | – | – |
| Champagne hairline on the popular package and on Christmas promotions | ✓ | ✓ | – |
| Optional promo banner (only when configured; disappears after its end date) | ✓ | – | – |
| Music player (bottom-left; play/pause and mute always visible, volume/next/previous when expanded) | ✓ | ✓ | ✓ |

Decorative layers never take pointer events and never sit above text, buttons, navigation or forms.

Languages: Armenian (default) and English, following the site's existing language switch. All copy is editable per
language in the admin panel; interface labels (player, countdown units) are in `src/christmas/lang.js`.

## Admin panel usage

Admin → **Ամանորյա ձևավորում**.

* **Status cards** (top): live state on the site, draft state, music, countdown.
  * **Միացնել հիմա / Անջատել հիմա** — the main switch. Applies immediately to visitors (published settings).
  * **Նախադիտել** — opens `/?christmas-preview=1`: the *draft* on the real site, visible only to a signed-in admin,
    even while the mode is off.
  * **Հրապարակել** — publishes the draft.
* **Ընդհանուր** — mode: off / on (manual) / schedule (activation and optional deactivation, entered in Yerevan time).
  "Restore default settings" resets the draft (mode, schedule, tracks and images are kept).
* **Ձևավորում** — snow on/off and intensity, lights, tree, festive logo, decorative animations, countdown and its
  target date; interactive features (gift, tree lights, confetti, pointer-reactive decorations, surprises);
  background and decorative images; the partner thank-you band (on/off and the list of client websites, one
  host name per line, max 12).
* **Տեքստեր և թարգմանություններ** — every headline and message in Armenian and English (character limits shown).
* **Երաժշտություն** — music on/off, autoplay attempt, shuffle, default volume (20%), crossfade; upload, preview,
  rename, reorder, enable/disable, delete recordings; licence, attribution and source per recording.
* **Ակցիա** — promo banner: on/off, title/description/CTA text (both languages), CTA link, optional discount %,
  end date. No discount is ever shown unless it is entered here.
* **Պատկերներ** — upload backgrounds and decorative images (JPEG/PNG/WebP/AVIF; SVG is refused for security).
* **Ակտիվություն** — audit log of every change (who, when, what).

Settings, tracks and images are stored in PostgreSQL; the public site picks up a publish within ~15 seconds
(server cache), pages that are already open re-check every 2 minutes and when the tab becomes visible again, and a
scheduled switch happens on time. Switching off removes every seasonal element and stops the music on open pages too.

## Music: uploading and licensing

**No recordings are included.** The player stays hidden until at least one recording is uploaded *and* enabled.

1. Admin → Ամանորյա ձևավորում → Երաժշտություն → **Վերբեռնել ձայնագրություն** (MP3, M4A/AAC, OGG/Opus, WebM, WAV,
   FLAC; default limit 25 MB, `CHRISTMAS_MAX_AUDIO_MB`). Recommended: MP3 or M4A at 128–192 kbps, normalised loudness.
2. Fill in the Armenian/English title, performer, **licence** (required before the recording can be enabled; the
   database enforces it too), the attribution shown in the player, and the source URL.
3. Enable it and set the order. Track changes apply immediately (no publish needed).

Files are stored outside the build in `CHRISTMAS_UPLOAD_DIR` (default `data/uploads/christmas`, git-ignored) and
served at `/media/christmas/<random-name>` with HTTP Range support (needed by Safari/iOS). **Back this folder up
together with the database.**

Licensing — use only recordings you have the right to publish:

* The *composition* of Jingle Bells, Silent Night, Deck the Halls, We Wish You a Merry Christmas, O Christmas Tree,
  The First Noel and Joy to the World is in the public domain; **a specific recording usually is not**. Carol of the
  Bells (Leontovych/Wilhousky arrangement) may still be protected in some countries for the English lyrics/arrangement;
  prefer instrumental recordings with a clear licence.
* Good sources of recordings that are free to use (verify the licence on each item before uploading and copy it into
  the licence field):
  * United States Marine Band / US Navy / US Air Force bands — recordings made by US federal employees as part of
    their duties are US Government works (public domain in the US); check each page's usage notice.
  * Musopen (musopen.org) — many recordings are released into the public domain or under CC licences; check the
    licence shown on each file.
  * Wikimedia Commons — filter by "Public domain" / "CC0"; the licence and author are on each file page.
  * Commercial production-music libraries (e.g. Epidemic Sound, Artlist, PremiumBeat) — purchase a licence that
    covers website background music and keep the licence/invoice number in the licence field.
* Do **not** upload commercial releases (Spotify/YouTube/CD rips) without a written licence.

Player behaviour: autoplay is attempted when a visitor arrives; if the browser blocks it, the music starts on the
visitor's first click/tap/key press anywhere on the page. Visitors who paused or muted it are never autoplayed
again (stored in their browser). Volume, mute and expanded state are remembered; the position is kept when they
move between the home page and the Pioneer Card pages; only one tab plays at a time; Media Session controls (lock
screen, headset keys) are supported. On iOS the page cannot change volume (hardware buttons only), so the volume
slider is hidden there and crossfades are replaced by a clean cut.

## Database

Migration `server/migrations-postgres/007_christmas_mode.sql` (additive only: four new tables, no existing table
changed):

* `christmas_settings` — one row; `draft` and `published` JSON (shape and validation in `shared/christmas.js`).
* `christmas_tracks`, `christmas_assets` — uploaded files (random names on disk), licence/attribution, order.
* `christmas_audit_log` — admin actions.

```
# back up first
pg_dump -Fc -f magical-before-007.dump "$DATABASE_URL"
npm run migrate          # or let the server apply it at start (DB_AUTO_MIGRATE=true, the default)
```

The mode is **off** after the migration; nothing changes on the site until an admin switches it on.

## API

| Method & path | Auth | Purpose |
|---|---|---|
| `GET /api/christmas/config` | – | Public, read-only. `{active:false,…}` when off; otherwise only what the page needs (no schedule, licence notes or admin data). `?preview=1` returns the draft for a signed-in admin. |
| `GET /api/admin/christmas` | session | Draft, published, status, tracks, images, limits |
| `PUT /api/admin/christmas/draft` `{settings}` | session + CSRF | Validate and save the draft |
| `POST /api/admin/christmas/publish` · `/reset` · `/mode {mode:on\|off}` | session + CSRF | Publish, restore defaults (draft), main switch |
| `POST /api/admin/christmas/tracks` (raw body, `X-File-Name`) · `PATCH/DELETE /tracks/:id` · `PUT /tracks/order {ids}` | session + CSRF | Music |
| `POST /api/admin/christmas/assets?kind=background\|decoration` · `PATCH/DELETE /assets/:id` | session + CSRF | Images |
| `GET /api/admin/christmas/audit?page` | session | Audit log |
| `GET /media/christmas/<name>` | – | Uploaded media (Range requests, long-lived cache; random unguessable names) |

Uploads are validated by their content (magic bytes), not by the declared type or extension; size-limited;
rate-limited; stored under random names. All admin calls use the existing admin session, CSRF token and Origin check.

## Configuration (`.env`, all optional)

```
CHRISTMAS_UPLOAD_DIR=data/uploads/christmas   # where uploaded audio/images are stored (back it up)
CHRISTMAS_MAX_AUDIO_MB=25
CHRISTMAS_MAX_IMAGE_MB=8
```

If nginx/Caddy is in front, allow request bodies at least as large as `CHRISTMAS_MAX_AUDIO_MB`
(nginx: `client_max_body_size 30m;` for `/api/admin/christmas/`) and proxy `/media/` to Node as well.

## Code map

| File | Role |
|---|---|
| `src/christmas/boot.js` | Tiny loader in the regular bundle: asks the server, imports the layer only when active, re-checks |
| `src/christmas/index.js` | `mount(cfg)` / `unmount()` — adds and fully removes every feature |
| `src/christmas/christmas.css` | All seasonal styling, including the accents on shared components (scoped to `html.xmas` / `.xm-*`), responsive and reduced-motion rules |
| `src/christmas/hero.js`, `tree.js`, `countdown.js`, `gift.js` (greeting dialog), `confetti.js`, `snow.js`, `decor.js`, `music.js`, `lang.js` | Components |
| `src/pages/admin-christmas.js`, `src/admin-christmas.css` | Admin section |
| `server/christmas.js` | Public + admin endpoints, uploads, media route |
| `shared/christmas.js` | Settings shape, defaults, validation, schedule rule, file sniffing |
| `tests/christmas.test.js` | API tests (activation, schedule, permissions, persistence, uploads, Range, promo) |

## Accessibility and performance

* Decorative layers are `aria-hidden` and `pointer-events:none`; nothing covers navigation, buttons or forms
  (the player sits in the bottom-left corner, is collapsible and hides while the mobile menu is open).
* All controls are real buttons with Armenian/English labels; the gift dialog traps focus, closes with Esc and
  returns focus; the countdown is a `timer` whose spoken label changes at most once a minute.
* `prefers-reduced-motion`: no snow, static tree, no twinkling; confetti is skipped.
* Canvases run at ~30 fps, cap device-pixel ratio, use fewer particles on phones, pause when hidden or off-screen.
* No extra fonts: the seasonal layer uses the site's own typefaces (Outfit, Inter, Noto Sans Armenian).
