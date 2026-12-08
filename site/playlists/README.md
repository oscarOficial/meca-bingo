# Ready-to-play playlist pages ("80s music bingo"…)

One page per public playlist and language: `public/<lang>/<slug>/index.html`, e.g.
`/es/bingo-musical-anos-80/`. Each page describes the playlist, names its provider as plain text,
says how many players it is enough for, links to the playlist (new tab) and has a "Play with this
playlist" button to `/host.html?playlist=<URL-encoded link>`, which opens the host with the
playlist imported. The landing links to every playlist in its "Ready-to-play playlists" block.

`python3 tools/site/build_site.py` builds them with the landing and the occasion pages, from the
same `site/occasion.template.html` (with the landing's how-it-works steps instead of the occasion's)
and the files here. CI runs it with `--check` (it fails if a page is out of date or a folder of a
removed playlist is still there) and `tools/site/seo_check.py`.

```
site/playlists/
  playlists.json          id -> {name, provider, url, players, slugs, occasion?}, in the order the landing lists them
  <id>/playlist.json      texts, one block per language (every landing language, same keys)
```

`playlists.json` fields:

- `name`: the playlist's title as the provider shows it ("All Out 80s"), shown as plain text.
- `provider`: the service as plain text ("Spotify"). No logos: the footer already says we aren't
  related to the services.
- `url`: the public playlist link (http or https), used for the Open link and the Play button.
- `players`: how many players the page claims, one of the README "Songs and players go together"
  tiers: 4 (48 songs), 8 (50), 12 (52), 20 (55) or 30 (58). Spotify imports at most 100 songs, so
  a full Spotify list is 30. Pick the tier from the number of songs the importer gets
  (`src/playlist.js`), with some margin: editorial lists change.
- `slugs`: URL slug per language, localised, lowercase `a-z`, `0-9` and `-` only, unique per
  language and different from every occasion slug (the build checks it). The Worker
  (`src/worker.js`) reads them to serve the pages and list them in `/sitemap.xml`.
- `occasion` (optional): the id of an occasion page (`christmas`). The occasion page then links to
  this playlist and this page links back.

Keys of `playlist.json`: `linkLabel` (the landing's link and the breadcrumb), `metaTitle` (10–70
characters), `metaDesc` (70–160), `ogDesc`, `h1`, `lead`, `introTitle`, `intro` (paragraphs: what
era or style it covers, who it suits), `faq` ([question, answer] pairs, shown before the shared
ones), `finalTitle`, `finalLead`. Shared texts come from `site/landing.i18n.json`: the
`playlist…` keys (button labels, "Enough for up to {n} players", the note and the two shared FAQ
items; `{name}`, `{provider}` and `{n}` are filled in), the how-it-works steps, nav and footer.

## Rules

- **No exact song counts and no track lists.** Editorial playlists change every few weeks; the
  page says "enough for up to N players" and that the list is the provider's and can change.
- No song titles, cover art or provider logos. The playlist's name is fine as plain text.
- Real, useful text written natively in each language, no invented numbers or reviews.

## Add a playlist

1. Import it with the host (or `/api/playlist`) and note how many songs it gets; pick `players`.
2. Add a row to `playlists.json` and copy an existing `<id>/` folder to `<id>/`; write
   `playlist.json` in every language.
3. Run `python3 tools/site/build_site.py`, then `--check` and `python3 tools/site/seo_check.py`,
   and commit the sources and the new `public/<lang>/<slug>/` pages.

To change one, edit its row or texts and run the build. If a playlist shrinks below its tier, lower
`players` (or replace it). To remove one, delete its row and folder and run the build: it removes
the old pages.
