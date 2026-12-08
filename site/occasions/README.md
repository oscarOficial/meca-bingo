# Occasion pages ("Christmas music bingo"…)

One page per occasion and language, for search engines and for people looking for a game for that
party: `public/<lang>/<slug>/index.html`, e.g. `/es/bingo-musical-navidad/`. The landing links to
every occasion in its "Ideas for your party" block.

Ready-to-play playlist pages (`/es/bingo-musical-anos-80/`…) are a sibling set built from the same
template: `site/playlists/README.md`. A playlist with `"occasion": "<id>"` is linked from that
occasion's page, and links back to it.

`python3 tools/site/build_site.py` builds them with the landing pages, from
`site/occasion.template.html` and the files here. CI runs it with `--check` (it fails if a page
is out of date or a folder of a removed occasion is still there) and `tools/site/seo_check.py`.

```
site/occasions/
  occasions.json          id -> URL slug per language, in the order the landing lists them
  <id>/occasion.json      texts, one block per language (every landing language, same keys)
```

The id is English (`christmas`). Slugs are visible text, so they are localised: lowercase ASCII,
`a-z`, `0-9` and `-` only (`bingo-musical-navidad`), and different from every playlist slug. The
Worker (`src/worker.js`) reads `occasions.json` to serve the pages and list them in `/sitemap.xml`.

Keys of `occasion.json`: `linkLabel` (the landing's link), `metaTitle` (10–70 characters),
`metaDesc` (70–160), `ogDesc`, `h1`, `lead`, `introTitle`, `intro` (paragraphs), `howTitle`,
`howLead`, `s1t`…`s4p` (four steps), `ideasTitle`, `ideas` ([title, text] pairs), `faq`
([question, answer] pairs), `cta` (the button to `/host.html`), `finalTitle`, `finalLead`. Nav and
footer texts come from `site/landing.i18n.json`.

## Add an occasion

1. Add a row to `occasions.json`: `"birthday": {"en": "birthday-music-bingo", "es": "…", …}`.
2. Copy `christmas/` to `<id>/` and write `occasion.json` in every language: real, useful text
   written natively in each language, no invented numbers or reviews.
3. Run `python3 tools/site/build_site.py`, then `--check` and `python3 tools/site/seo_check.py`,
   and commit the sources and the new `public/<lang>/<slug>/` pages.

To remove one, delete its row and folder and run the build: it removes the old pages.
