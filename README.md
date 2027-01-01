# Meca Bingo 🎵

**Live site: https://mecabingo.es** · Contact: info@mecabingo.oscasais.es (also served at https://mecabingo.oscasais.es and https://meca-bingo.oscasais.workers.dev) · [Host a game](https://mecabingo.es/host.html) · [Extension](https://mecabingo.es/extension.html) · [Privacy](https://mecabingo.es/privacy.html)

Music bingo for friends. The host turns a **public playlist** into unique bingo cards; every
player joins from their phone with a code or QR, marks the songs they recognise and calls
LINE / 2 LINES / BINGO. The host's screen checks every call automatically.

## How it works

- **No database.** The host's browser *is* the game server. Phones connect to it directly
  (WebRTC through [PeerJS](https://peerjs.com)); the public PeerJS service only introduces
  browsers to each other, no game data goes through it.
- **Fallback connection.** When a phone can't reach the host directly (different networks, strict
  NAT, WebRTC blocked), the game asks its player to join the host's Wi-Fi; if they ask for help
  instead, that phone plays through our Worker: `src/rooms.js`, one Durable Object per game code
  that only passes messages on over WebSocket and stores nothing. The host keeps one idle socket to
  it open. On the Workers Free plan it can't cost anything: past the daily allowance it stops
  working until the next day (00:00 UTC), and the direct connection goes on as usual.
- **Static site + one small Worker** on Cloudflare:
  - `public/index.html` – landing page (host or join)
  - `public/host.html` – set up and run a game
  - `public/play.html` – player's card
  - `public/cards.html` – paper cards of a playlist, to print or save as PDF from the browser (no game is created)
  - `src/playlist.js` – reads a public playlist (no login) and returns its songs
  - `src/lyrics.js` – the lyrics of the song playing, from [LRCLIB](https://lrclib.net), for the host's lyrics panel
  - `public/js/backup.js` – the prepared game as a file: what it carries and what is accepted when it is loaded
  - `public/js/handoff.js` – takes a saved game chosen on the landing page to the host page, inside the browser
  - `public/js/karaoke-*.js` – karaoke: matching songs with videos, preparing them in the setup, and the video panel of the game
  - `public/js/remote-host.js`, `public/js/remote-play.js` – the remote on a player's phone: the host's side, which decides who has it, and the player's

## What the host can customise

| Setting | Options |
|---|---|
| Playlist | Link to a public playlist, or paste `Song - Artist` lines |
| Card | 5×5 (25 songs, like 75-ball bingo); prizes are shapes (gallery or drawn) |
| Lines | Any row, column or diagonal, or horizontal only |
| Prizes | Line, 2 lines, Bingo (full card) – any combination, in that order |
| Song length | Whole song, 30 / 45 / 60 / 90 s (timer reminds the host) |
| Players | Up to 30 |
| Lyrics | A button on the game screen opens the lyrics of the song playing, big enough for a TV (it gives the song away, so it stays closed until the host opens it). In time with the music, line by line, with the extension and a web player; otherwise the whole lyrics |
| Remote | In automatic mode, one player at a time can run the music, the lyrics and the karaoke of the host's screen from their phone, without ever seeing the title. The host gives it by tapping a player and can take it back; players pass it to each other or ask for it. If the extension stops answering, the songs are marked by hand from the phone. A manual game has no remote |
| Extra songs | In step 1 of the setup, songs the playlist lacks can be added by hand (title, artist and an optional YouTube karaoke link) and taken out again |
| Karaoke | Optional. A button next to the lyrics stops the music and shows the karaoke video of the song playing, from YouTube. The host copies the songs, turns them into a YouTube playlist (public or unlisted, first 100 videos) with TuneMyMusic and pastes its link; the game matches songs and videos |
| Save the game | In step 1 of the setup, the prepared game (songs, karaoke, prizes, messages, photos and skin) can be saved to a file and loaded later, here or on another computer. On a phone, manual mode can be hosted right there; automatic mode (which needs the extension) can only be prepared and saved |
| Photos & messages | Any number of photos (kept only in the host's browser) and three lists of messages |
| Language | English, Spanish, French, German, Italian, Dutch (also for Flemish), Polish, Slovak. App texts in `js/i18n.js`, landing texts in `site/landing.i18n.json` |
| Look ("Pick your mood") | Four skins: Dance floor (default), Street party, Flamenco fair, Board game. The host's skin is sent to every player. One folder per skin in `site/skins/` (how to add, change, hide or remove one: `site/skins/README.md`); `python3 tools/site/build_skins.py` builds them, `python3 tools/site/screenshots.py` remakes their screenshots (one set per language; `--lang xx` for some) |
| Special event | An optional seasonal layer over any mood: an animated background and effects for marking, valid and wrong calls and the photo moment. Suggested on its dates, chosen by the host under "Pick your mood" and sent to every player. One folder per event in `site/events/` (`site/events/README.md`), built by `python3 tools/site/build_events.py`. Ships with Christmas (snow, a twinkling tree and a present, a night sky with shooting stars and a peeking reindeer and snowman; suggested 1 Dec – 6 Jan) |

Songs and players go together (from simulations: first-line ties ≤ 20 %, full-card ties ≤ 25 %):

| Players | Songs |
|---|---|
| up to 4 | 48 |
| up to 8 | 50 |
| up to 12 | 52 |
| up to 20 | 55 |
| up to 30 | 58 |

If the playlist is too short for the chosen number of players, the game cannot start; the host
can add songs or lower the number of players with one click.

## Playlist providers

All imports read **public** playlists without logging in, best effort:

| Provider | How | Status |
|---|---|---|
| Deezer | Public API | should be solid |
| Spotify | Public embed page | first 100 songs |
| Apple Music | Structured data in the public page | to verify |
| YouTube / YouTube Music | Public playlist page | to verify |
| Amazon Music | No public API; tries the page | likely needs the browser extension |

If a provider fails you can always paste the song list.

## Deploy on Cloudflare (Workers, free, unlimited static traffic)

The project is a Cloudflare **Worker with static assets**: `public/` holds the app and
`src/worker.js` adds the `/api/playlist` importer. Config is in `wrangler.jsonc`.

1. Cloudflare dashboard → **Workers & Pages → Create → Import a repository** → this repo.
2. Deploy command: `npx wrangler deploy` (the default). No build command needed.
3. Every push to `main` publishes automatically at https://meca-bingo.oscasais.workers.dev
4. Custom domain: **Settings → Domains & Routes → Add → Custom domain** → `mecabingo.es` (and `mecabingo.oscasais.es`, kept as a second domain). Each zone must use Cloudflare DNS (free plan is enough).

## Local testing

```bash
npx wrangler dev          # app + playlist API on http://localhost:8787
# host:   http://localhost:8787/host.html?net=local
# player: http://localhost:8787/play.html?r=CODE&net=local   (other tabs, same browser)
```
`?net=local` swaps WebRTC for a BroadcastChannel so everything runs in one browser.
`?net=relay` on the player's URL (not the host's) skips the direct connection and plays through the
fallback, to try it without a blocked network; with `&debug=1` the last screen says why it failed.

`public/js/net.js` is the only connection code the host and player screens talk to. The routes
underneath have the same shape: `net-direct.js` (PeerJS), `net-relay.js` (our server) and
`net-local.js` (testing). The host has direct and relay open at once; a player uses one at a time.

Connection problems show up in the browser console (host and players) as `[mb-net]` lines:
signalling server, errors, ICE states and the candidate types found. A `still waiting for
signalling server` warning means the PeerJS server can't be reached from that network.
`?debug=1` on the host URL adds PeerJS's own logging and the type of each message received, and
is passed to the players through the join link and QR.


## Meca Bingo Sync (browser extension, optional)

One code base in `extension/` for Chrome/Edge, Firefox and Safari. It marks the song that is
playing and adds play / pause / next to the host screen with the Spotify, Amazon Music, Deezer,
YouTube Music and Apple Music web players (list in `extension/players.json`). With Amazon Music
(no public API) it also imports the playlist and starts the round in shuffle. The import opens Amazon Music in a window of its own
(`public/js/playlists.js`): Amazon only draws the songs on screen, so in a hidden tab a long list would stop after a few. During a game the player tab is
covered and its title hidden, so the song isn't given away. It also tells the host page where in the song the music is,
so the lyrics panel follows the music.

- Build: `python3 tools/build_extension.py` (`--bump patch|minor|major` to raise the version)
- Test with fake players: `python3 tools/ext/players_e2e.py`
- CI + releases (GitHub Release and store uploads): `.github/workflows/extension.yml`
- How to release, store secrets: `extension/RELEASING.md`; store texts: `extension/STORE.md`
- Install page `/extension.html`, privacy policy `/privacy.html`

To add a music player: add it to `extension/players.json`, build, test, release a `minor` version.

## UX check (runs in CI)

`tools/ux/ux_check.py` plays a small game in a headless browser (host + player), takes screenshots
of every screen on phone (portrait, small, landscape), tablet and desktop, and checks the layout:
no sideways scroll, song names fit their cell and stay ≥ 9px, buttons ≥ 40px, the call button never
covers the card, the photo moment appears. The GitHub Action `UX check` runs it with the default
skin on each push to `develop`, with every skin on each pull request to `main` (or by hand: Actions →
UX check → Run workflow), and attaches the screenshots + `report.md` to the run (artifacts `ux-report-<skin>`).

```bash
pip install playwright && python -m playwright install chromium
python3 tools/ux/ux_check.py
```

## Domains

All domains live in **`site.config.json`**:

- `canonical`: the main address (used by Google, the sitemap and share previews).
- `domains`: every address the site is served on. The extension works on all of them.
- `redirectToCanonical`: `true` sends visitors of the other domains to the canonical one.

Usage stats (`/api/event`) only count games played on the `canonical` domain; the other domains and the
develop preview are not counted.

- `statsHost`: the only address that serves the usage stats page (`/stats.html`, kept in `src/stats-page.html`).
  It is the develop preview, which has no database, so it reads the numbers from the canonical domain's
  `/api/stats` (with your `STATS_KEY`). Every other domain answers 404 for the page.

To add or change a domain:
1. Edit `site.config.json`.
2. Cloudflare → Worker → Settings → Domains & Routes → Add → Custom domain (the zone must use Cloudflare DNS).
3. Release a new extension version (Actions → Extension → Run workflow → `minor`), only needed if the domain list changed.
4. Commit and push (or Retry build).

## Landing page and languages (SEO)

The landing is plain HTML per language at `/en/` and `/es/`, built from:

- `site/landing.template.html`: layout (elements with `data-t="key"` get the text)
- `site/landing.i18n.json`: all texts, including the page title and description per language
- `public/css/site.css`: its look, shared with the playlist and occasion pages. Skins do not change it: they
  dress the game, and here only swap the screenshots

After editing either file run `python3 tools/site/build_site.py` and commit the generated
`public/<lang>/index.html` (CI fails if you forget). `python3 tools/site/seo_check.py` checks
titles, descriptions, canonical, hreflang, images and structured data.

The share image (`og:image`) is one per language, `public/img/og/<lang>.jpg` (1200×630: the
landing's bingo card with the logo, `heroTitle`, a row of songs and `lineOne`, styled by
`public/css/site.css`). After changing those texts, the logo or the look of the landing, run
`python3 tools/site/og_images.py` (Playwright and
Pillow, like `screenshots.py`; add a language code to make only that one) and commit the images. The build
fails if a language has no image.

`/` sends visitors to their browser's language (`/es/` or `/en/`). Each page has its own
canonical address, `hreflang` links to the other languages, Open Graph tags and structured data
(WebApplication, FAQ, HowTo). The sitemap lists both languages with their alternates.

To add a language: add a block to `site/landing.i18n.json` (same keys), make its share image
(`python3 tools/site/og_images.py <lang>`), run the build, and the
Worker, sitemap and language links pick it up. The game itself (host and player screens) gets
its texts from `public/js/i18n.js`.

