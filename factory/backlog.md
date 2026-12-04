# Backlog

`/tarea` takes the first unchecked item, in file order (or the one you name: `/tarea 3`, `/tarea skins`).
It knows nothing about dependencies: put each item after the ones it builds on, and don't start
an item before the one it needs is merged into `main`.

Line format: `- [ ] <short imperative title>`. Optional detail goes on indented lines below it.
When the task is merged: `- [x] <title> → task/<id>`. Done by hand: `- [x] <title> → by hand`.

## Next

### Game screens

- [x] Player join screen uses the host's skin → task/player-join-screen-uses-the-hosts-skin
    Cuando el usuario se conecta a la partida para poner su nombre el tema no encaja con el skin que el host ha seleccionado.
- [x] Host game screen opens at the top after creating the game → task/host-game-screen-opens-at-the-top-after
    Tras crear partida la pantalla del host debe de mostrar desde el inicio (ahora se queda anclada abajo y no muestra el código QR ni las fotos).
- [x] 3×9 card shows its empty cells on phones → task/3-9-card-shows-its-empty-cells-on-phones
    Los cartones si se selecciona el cartón 3x9 no aparecen las celdas vacías (quizás debamos, para los cartones, si es un móvil fijar el portrait).
- [x] Compact player header and slimmer CALL button in landscape → task/compact-player-header-and-slimmer-call
    En móvil en horizontal el cartón necesita más espacio. Subir "Jugando por Línea" (con su dibujo del premio) y "Cartón #1" al header, entre el logo y los botones "?" / "online", para ganar altura. Mantener el botón CALL a la derecha (queda bajo el pulgar derecho) pero mucho más estrecho (~56–64 px, texto en dos líneas o en vertical) para ganar ancho. Alternativa a comparar con capturas en la spec: CALL abajo en el centro.
    Note: phone landscape is the layout 3×9 cards now always use on phones; vertical space is the scarcest (real phones lose more to the browser bar than the 740×375 UX check viewport).
- [x] Player goes full screen when the phone is rotated to landscape → task/player-goes-full-screen-when-the-phone
    Cuando el jugador gire el móvil a horizontal, la pantalla de juego debe pasar automáticamente a pantalla completa (así ganamos espacio para el cartón).
    Note: browsers only allow `requestFullscreen()` after a tap, not on an orientation change, and iPhone Safari has no Fullscreen API for pages. The spec must pick a fallback (e.g. enter full screen on the first tap in landscape, an "expand" button, or a PWA manifest with `display: fullscreen`) and say what iPhone gets.

- [x] Language dropdown: arrow shows open/closed and keeps off the right edge → task/language-dropdown-arrow-shows-open
    En el dropdown de idioma la flecha no cambia de estado (abierto/cerrado) y además el desplegable se queda demasiado pegado al borde derecho.
- [x] Special event picker as a dropdown with an icon per event → task/special-event-picker-as-a-dropdown-with
    El selector de evento especial me gustaría que fuera un dropdown y que cada opción tenga un icono representativo al lado (por ejemplo en Navidad un árbol de navidad). "Ninguno" también necesita su icono o un hueco equivalente.
    Note: the icon belongs in each `site/events/<id>/event.json` (built by build_events.py), not hard-coded in host.js.
- [x] Meca Bingo logo links to the home page → task/meca-bingo-logo-links-to-the-home-page
    El logo de Meca Bingo debe llevar al home.
    Note: the logo is the `h1` in `.top` (host.html) and `.head` (play.html); the home is the landing in the current language (`/<lang>/`). The host's browser is the game server and a player leaving drops out of the game, so during a game the link must ask for confirmation first (or the spec proposes something equivalent); before a game starts it can go straight there.

### Special events (Christmas first; do before the extension tasks to be ready for December)

- [x] Special events: system, effect hooks, host picker and sync to players → task/special-events-system-effect-hooks-host
    Un "evento especial" es una capa que se pone encima de cualquier mood (p. ej. Pista de baile + Navidad): cambia el fondo (algo divertido, animado) y añade efectos relacionados con el evento (clicks, animaciones al hacer bingo o Nope…). Los colores y las fuentes siguen siendo los del mood.
    Decisions (human): UI name "Evento especial" (in all 8 languages); in code `event`. Same pattern as skins: `site/events/<id>/event.json` (names in every language, effects, suggested dates) + `layer.css` (rules start with `:event` → `html[data-event=<id>]`), a build like build_skins.py → `public/css/events.css` + the list in `public/js/events.js`, with `--check` in CI. Host picks it in setup next to "Pick your mood" ("Ninguno" + events); an event whose dates include today is suggested pre-selected and the host can turn it off. The host sends `event` to players with the skin (state and peek), applied without saving. Effect hooks in fx.js: `FX.win()`, `FX.nope()`, `FX.mark()`, `FX.moment()`; with no event they look exactly like today.
    Dependency approved: vendor canvas-confetti (ISC, self-hosted in `public/js/vendor/`, with its licence) and use it for confetti instead of the hand-made one in fx.js; honour prefers-reduced-motion. Plain CSS / Web Animations API for the rest; no GSAP or Lottie. Animated backgrounds: CSS only, `pointer-events:none`, paused when the tab is hidden, light on phones. UX check gets `EVENT=<id>` like `SKIN=`. No sounds, landing unchanged, no stats changes. This task ships no event yet (the Christmas one is the next task); a hidden test event is fine if needed to check the system.
- [x] Christmas special event → task/christmas-special-event
    Primer evento especial: Navidad. Fondo animado (nieve cayendo), decoraciones navideñas y efectos al hacer bingo (confeti de copos, árboles, estrellas), al hacer Nope (cae un trozo de carbón) y al marcar una canción (pequeño destello de nieve). Sugerido en las fechas de Navidad (1 dic – 6 ene).
    Decisions (human): illustrations from Fluent Emoji (MIT, Microsoft) as SVG, only the few files used, with the licence file next to them (like the fonts). Must work over all five moods (light and dark); check with `EVENT=navidad` and at least one light and one dark skin.

### Code

- [x] English ids for the skins → task/english-ids-for-the-skins
    Las keys de código de los temas deben estar en inglés, como el resto del código (hoy `pista`, `clasico`, `verbena`, `feria`, `mesa`).
    Decisions (human): rename every skin id to English (folders in `site/skins/`, `skins.json`, generated CSS/JS, `data-skin`, `SKIN=` in the UX check and its default, screenshots in `public/img/skins/<id>/`, docs and AGENTS.md). Visible names in each `skin.json` don't change. A skin saved in localStorage with an old id, and an old id sent by a host on an older version, must map to the new one, not fall back silently. Do it after the Christmas and full-screen tasks are merged (they use the current ids).

### Extension: player sync (each one builds on the previous)

- [x] Extension: host play/pause state matches the real player → task/extension-host-play-pause-state-matches
    Los controles de la extensión a veces no están bien sincronizados con el host (muestra que está sonando cuando en realidad está en pausa).
- [x] Extension: detect the playing playlist on YouTube Music → task/extension-detect-the-playing-playlist-on
    Con YouTube la extensión no parece funcionar (no se entera de que está corriendo la playlist de fondo).
- [x] Extension: host shows the current song after signing in to Spotify → task/extension-host-shows-the-current-song
    Tras hacer login en Spotify la playlist empieza pero la página de Host no se actualiza correctamente (no muestra que haya una canción reproduciéndose).
- [x] Extension: hide the playing song in the player tab → task/extension-hide-the-playing-song-in-the
    La extensión debe asegurar que en la tab que esté abierta no se muestra la canción que se está reproduciendo ni en el title ni en ningún sitio del reproductor (lo habíamos hecho anteriormente mostrando una capa superpuesta a la página con una foto divertida).
    Note: extension/provider.js already has cover()/uncover(), today only used while importing/starting Amazon.
- [x] Extension: START button opens the player tab and returns to the host → task/extension-start-button-opens-the-player
    El icono de play, si todavía no está abierta la pestaña, debe ser algo como START (que abra la pestaña del reproductor y vuelva a hacer foco en la página del host).

### Extension: errors the host can act on

- [x] Extension: detect when Spotify or Deezer can't play because the user isn't signed in → task/extension-detect-when-spotify-or-deezer
    Con Spotify y Deezer al no estar hecho login no permite hacer play.
- [x] Extension: clear, actionable errors on the host screen → task/extension-clear-actionable-errors-on-the
    En general debemos mejorar que el usuario sepa qué hacer para cada error con la integración entre los diferentes servicios (login, abrir playlist, conexión, problemas de conectividad...). Los errores deben ser visibles para el host y claros.

### Extension: phones and tablets

- [x] Extension works on phones and tablets → dropped (only Firefox Android / Safari iOS could load it, music players push their apps, and phones suspend the host or player tab in the background)
    Hacer que la extensión sea compatible también con tablets y móviles.
    Note: today it is desktop only (`public/extension.html` says "only for the host's computer", and `extStoreUrl` in `public/js/host.js` sends phones and tablets to the install page). Chrome for Android has no extensions. Firefox for Android does (needs `browser_specific_settings.gecko_android` in `tools/build_extension.py` and marking the add-on "compatible with Android" on AMO); Safari on iPhone/iPad does (same Xcode app as macOS, with the iOS target); Edge for Android's support must be checked. The spec must first find out, per browser, whether each music web player (Spotify, Amazon Music, Deezer, YouTube Music, Apple Music) runs in a mobile browser at all, or only redirects to its app, and limit the task to the combinations that can work. Then: manifest/build changes, the host page and `extension.html` texts (8 languages) and store links per device, the popup on a small screen, and a test plan on a real phone/tablet. Store listing and new release are for the human (`extension/manifest.json`, version, store settings).

### Game settings

- [x] Host setting: pause or not between songs → task/host-setting-pause-or-not-between-songs
    Añadir configuración de pausa o no entre canciones.

### Texts

- [x] "Open the playlist in Spotify" shows in Spanish in Dutch, and audit all translations → task/open-the-playlist-in-spotify-shows-in
    "Abrir la playlist en Spotify" en neerlandés aparece en español. Revisar bien las traducciones en todos los idiomas.
    Note: `openPlaylist` in `public/js/i18n.js` is already right in `nl`, so the cause is probably that `#plOpen` / the host's playlist link keep the text from when they were rendered and aren't refreshed on a language change (host.js:134, :402). The audit: every key present in all 8 languages, no text left in another language, and every visible string re-rendered when the language changes.

- [x] Extension texts: premium accounts and signed-in player needed → task/extension-texts-premium-accounts-and
    Actualizar la descripción para que se haga hincapié en el uso de cuentas de pago de los servicios para evitar publicidad, además de que deben estar con login hecho y todo funcionando en el reproductor del servicio para que la sincronización funcione correctamente.
    Where: extension/STORE.md, public/extension.html, the extension's _locales and the landing texts that mention the extension, in all 8 languages.

### Icons

- [x] Replace UI emojis with Lucide icons → task/replace-ui-emojis-with-lucide-icons
    Los emojis usados como iconos en la interfaz (❓, 🌐…) se ven distintos en cada dispositivo y no siguen los colores del skin. Sustituirlos por iconos de Lucide (ISC).
    Decisions (human): dependency approved. No runtime library: copy only the icons used into one SVG sprite `public/img/icons.svg` (with Lucide's licence) and draw them with `<svg><use href="/img/icons.svg#name">`, coloured with `currentColor` so they follow the skin tokens. Keep accessible labels.


### Follow-ups found while building (25 Nov)

- [x] Overlays and toasts follow a language change → task/overlays-and-toasts-follow-a-language
    Al cambiar de idioma, lo que está abierto en ese momento se queda en el idioma anterior: la ayuda "Cómo jugar" del jugador, toasts, la pantalla de ganar/perder, el momento foto, el "¡Tiempo!" del temporizador y el editor de premios.
    Note: found by the translations task (task/open-the-playlist-in-spotify-shows-in), which left short-lived overlays out of scope.
- [x] One shared dropdown component for every dropdown, in every browser → task/one-shared-dropdown-component-for-every
    Unificar el menú de idioma (`details.prefs`), el selector de evento (`details.evmenu`) y los `<select>` del host en un mismo estilo, y que la flecha abierta/cerrada y la distancia al borde funcionen también en Firefox y Safari.
    Note: the dropdowns task only fixes `<select>`s in Chrome (`appearance: base-select`); Firefox/Safari keep native selects whose arrow never flips. The event picker task built its own `.evmenu` next to `.prefs`. Do after both are merged.
- [x] Landing feature and mode lists use Lucide icons instead of emojis → task/landing-feature-and-mode-lists-use
    Las listas de características y modos de la landing siguen con emojis; usar los iconos de Lucide del sprite como en el juego.
    Note: left out of the icons task. Texts are in `site/landing.i18n.json`, the template in `site/landing.template.html`; rebuild with build_site.py.
- [x] Icon sprite and event images aren't stuck in browser caches for 30 days → not needed (static files bypass the Worker; already max-age=0)
    El Worker cachea los `.svg` 30 días (`src/worker.js:29`): si se añade un icono a `public/img/icons.svg` o se cambia una imagen de evento, los navegadores seguirán con la versión vieja. Versionar la URL (p. ej. `?v=<hash>` generado en un build) o acortar la caché para esos ficheros.
- [x] Special events polish: hidden-tab load, mark sparkle on scroll, confetti size → task/special-events-polish-hidden-tab-load
    Tres detalles del sistema de eventos: una página que carga en una pestaña oculta anima el fondo hasta el primer cambio de pestaña; el destello al marcar una celda se desplaza si se hace scroll durante su animación (0,8 s); y si un evento define colores y emojis, el confeti normal sale el doble de grande.
- [x] Python tools run on Windows without PYTHONUTF8=1 → task/python-tools-run-on-windows-without
    `ux_check.py`, `seo_check.py` y los mensajes de error de `build_events.py` fallan en la consola de Windows (cp1252) al escribir ✅/✗ o leer JSON, salvo con `PYTHONUTF8=1`. Abrir/escribir ficheros con `encoding='utf-8'` y reconfigurar stdout a UTF-8.
- [x] English names for the remaining Spanish identifiers → task/english-names-for-the-remaining-spanish
    Quedan identificadores en español en el código (p. ej. las clases `.faroles` y `.volante` de los skins). Renombrarlos a inglés según la regla de AGENTS.md, sin cambiar textos visibles.
- [x] Remove the dead cache rules from the Worker → task/remove-the-dead-cache-rules-from-the
    Eliminar el código muerto de caché en `src/worker.js`: las dos líneas de `Cache-Control` de `withHeaders()` (`.woff2/.png/.jpg/.webp/.svg` → 30 días, `.js/.css` → 1 hora) nunca se aplican.
    Note: `wrangler.jsonc` has no `run_worker_first`, so Cloudflare serves every existing file in `public/` before the Worker runs; `withHeaders()` only sees the language landings, the `/host`-style pages and 404s, none of which match those extensions. Static files already get `max-age=0, must-revalidate` (checked in production). Keep the security headers in `withHeaders()`; don't touch `wrangler.jsonc`. Found by the closed SVG-cache task.
- [x] Confirmation dialogs close with Escape and follow WCAG → task/confirmation-dialogs-close-with-escape
    Los diálogos de confirmación (`#modal` + `ask()` en host.js y su copia en play.js) deben cerrarse con Escape y seguir las recomendaciones de WCAG 2.2 (nivel AA) para diálogos modales.
    Note: today they don't close on Escape. The spec should cover, for host and player: Escape = Cancel; `role="alertdialog"` (or a native `<dialog>` with `showModal()`), `aria-modal="true"`, `aria-labelledby`/`aria-describedby` pointing at the title and text; focus moves into the dialog when it opens (the safe/Cancel button for destructive actions), Tab stays inside it, and focus goes back to the control that opened it on close; the page behind is inert; buttons ≥ 40px and visible focus outlines using the skin tokens. Prefer one shared `ask()` (e.g. in fx.js) over the two copies. Check every place that calls `ask()`.
- [x] Service chips and all other chips readable on every skin → task/service-chips-and-all-other-chips
    En el skin Feria (flamenco-fair) las tags de los servicios (Spotify, Deezer, Apple Music…) de la landing no se ven: texto blanco sobre fondo crema. Solucionarlo de forma transversal para todos los chips y todos los skins, siguiendo el patrón de los skins.
    Note: `.svc` is styled twice, inline in `site/landing.template.html:74-76` and `public/host.html:99-100`, with `background:var(--surface)` but no `color`, so it inherits the hero text colour (white on flamenco-fair's red hero). Other chip-like elements: `.pill` (app.css, already uses `--pill-text`/`--pill-border` tokens), `.chips` in host.html. Follow the skin pattern: one shared chip style in `public/css/app.css` with its own tokens (e.g. `--chip-bg`, `--chip-text`, `--chip-border`) defaulted in `:root` and overridden in `site/skins/<id>/tokens.css` only where needed; remove the duplicated inline rules; rebuild with build_skins.py/build_site.py. The UX check should assert chip text contrast (WCAG AA, ≥ 4.5:1) on the landing and host for all five skins, on the hero and on page backgrounds.
- [x] Host's join URL is a link that opens in a new tab → task/hosts-join-url-is-a-link-that-opens-in-a
    En la pantalla del host, la URL de "o entra en mecabingo.oscasais.es/play.html · 7476Y" debe ser un enlace que se abra en una pestaña nueva.
    Note: the text is `#joinUrl`, set in `startGame()` (host.js:403-404) from the same `url` the QR uses (`play.html?r=CODE`, plus `&net=local` when testing). Make it an `<a target="_blank" rel="noopener">` whose `href` is that full URL; the visible text stays as today. It must keep the skin colours (no default blue), show it's a link on hover/focus, and have a tap target ≥ 40px without changing the join card layout. Opening it from the host's browser joins the game as a player in another tab, which must work (host and player state live under different keys).

### Follow-ups found while building (26 Nov)

- [x] Tell players and host when the browser blocks the connection, and what to try → task/tell-players-and-host-when-the-browser
    Avisar a los usuarios cuando se pierde la conectividad (la conexión con el host no llega a establecerse) y de la posible solución. Caso real (26 nov): en un ordenador, host y jugador en el mismo equipo no conectaban; con otro navegador sí funcionó.
    Note: what the logs showed (task/connection-logs-in-the-console-for-host): signalling OK on both sides, `candidates: host 1, srflx 1, relay 0`, then ICE `checking` → `disconnected` after ~15 s, never `connected`, and the player retries for ever. Today the player only sees the status pill stuck on "Connecting…"/"Reconnecting…" (`play.js` `setStatus`) and the host sees nothing (`host.js` `drawBanner` only covers the room being offline). Detect it in `public/js/net.js`, where ICE is already watched (`iceconnectionstatechange`, ~l.23): a data connection whose ICE reaches `failed`, or `disconnected` without ever having been `connected`, or that isn't open after ~15 s, is a "blocked" attempt; report it with a new status (e.g. `onStatus('blocked')`), keep retrying as today. Player: after the first blocked attempt, show a clear message on the join/card screen (not only the pill) with what to try, in this order: open the game in another browser (Chrome, Edge, Firefox, Safari); turn off privacy/ad-blocking extensions or open a private window without them; turn off a VPN or the antivirus web shield; join the same Wi-Fi as the host. It goes away when the connection opens. Host: when a player's connection is blocked, a toast or a line in the existing warning banner ("A player couldn't connect: their browser or network is blocking it") without names. All texts in `public/js/i18n.js`, 8 languages. Logging stays as it is; no stats changes. The UX check can fake a blocked connection with `?net=local` (e.g. a test hook in net.js) to assert the message shows and fits on a phone. Our own TURN server (for players on different strict networks) is a separate decision for the human, not this task.
- [x] Connection logs in the console for host and players → task/connection-logs-in-the-console-for-host
    Meter logs que salgan por consola. Ahora en otra computadora no se conectan los usuarios a la partida y no hay ningún log para ver qué pasa.
    Note: `public/js/net.js` (85 lines) creates PeerJS with `{ debug: 0 }` and only reports `onStatus('open' | 'lost' | 'notfound' | 'error', type)`; the host only `console.warn`s some errors (`host.js` `startGame()`), and the player shows a status pill (`play.js` `setStatus`). Add a small logger (e.g. `NET.log`, prefix `[mb-net]`, with timestamps) on both sides: peer id and room code, PeerJS server open/disconnected/reconnect, every error type, data-connection open/close/error, ICE connection state changes (`conn.peerConnection.oniceconnectionstatechange` / `icegatheringstatechange`, and the candidate types gathered: host/srflx/relay), join/welcome/claim messages (types only), and BroadcastChannel in `?net=local`. On by default at info level, or behind `?debug=1` / a localStorage flag that also raises PeerJS `debug` to 2: the spec decides. Logs stay in the browser console only: no names, songs or player marks, nothing sent to the server or to stats (privacy rule). Also say in the spec what the logs will likely show: there is no TURN server configured (PeerJS default config, STUN only), so players on another network behind a strict NAT can fail at ICE; adding a TURN server is a separate decision for the human (cost, `site.config.json`/Worker), not this task.
- [x] UX check waits for the host scripts instead of a fixed pause → task/ux-check-waits-for-the-host-scripts
    El UX check falla a veces con `ReferenceError: Events is not defined` y pasa al repetirlo; también ha fallado en `main`.
    Note: `tools/ux/ux_check.py:151` reloads the host page and sleeps 0.6 s, then line 153 calls `Events.inDates(...)`. On a busy machine the scripts aren't loaded yet. Wait for them (e.g. `page.wait_for_function("window.Events && window.FX")`) here and in the other fixed `time.sleep` waits after a navigation. Found by the sign-in detection review (it failed 3 of 4 runs).
- [x] UX check gives the same result on any day of the year → by hand
    El UX check falla todo diciembre en cualquier rama: el evento de Navidad está "en temporada" (1 dic – 6 ene) y se aplica solo, así que 3 checks normales fallan y con `EVENT=test` sale "christmas" en vez de "test".
    Note: `Events.suggested()` (`public/js/events.js:18`) uses `new Date()`, and an in-season event wins over the saved one. In the check, pin the date (e.g. Playwright `page.clock` / an init script that fixes `Date` to a day outside every event) so that with no `EVENT=` no event is on, and `EVENT=<id>` always gets exactly that event. No change to the game itself. Found by the task/ux-check-waits-for-the-host-scripts build and review. Do first: CI on `develop` and on pull requests to `main` is red until this is fixed.
- [x] UX check: click-then-pause checks wait for the result instead → task/ux-check-click-then-pause-checks-wait
    Dos checks fallan a veces con la máquina cargada: `landing /<lang>/ (desktop): language menu closes, arrow back` y `host (desktop): open event list inside the screen, arrow turned`.
    Note: they click and then `time.sleep(0.1–0.4)` before checking (`tools/ux/ux_check.py` around lines 109–125, 219, 255–263). Wait for the state the check reads (e.g. `details[open]` gone, the arrow's transform) with `page.wait_for_function`, like the `ready()` helper does after a page load. Found by the same task.
- [x] UX check: each run writes its own report folder → task/ux-check-each-run-writes-its-own-report
    Dos UX checks arrancados a la vez se pisan: los dos borran las capturas de `ux-report/` y uno se cae.
    Note: `tools/ux/ux_check.py:21` (`OUT`) and the clean-up near line 171. Let `UX_OUT=<dir>` choose the folder (default `ux-report/`, so CI and docs don't change), and make the clean-up tolerate a file that is already gone. Update AGENTS.md § Validation (ask the human: AGENTS.md).
- [x] UX check: photo moment step waits for the photo instead → task/ux-check-photo-moment-step-waits-for-the
    Con la máquina cargada el UX check local se cae en `host.click('#moment')`: el clic se agota a los 30 s porque la foto ya se está yendo.
    Note: `tools/ux/ux_check.py` around lines 391–393: after playing a song it does `time.sleep(1.4)`, then checks `#moment` is visible and clicks it, then `time.sleep(0.9)`. Wait for `#moment` to be shown (the `settle()` helper) before the check and the screenshot, and click it while it is still up (or close it another way that doesn't depend on its fade timer); after the click, wait for it to be gone. Fails on develop 38e702b too. Found by the UX_OUT task.
- [x] UX check: quick mode for one area → task/ux-check-quick-mode-for-one-area
    Un modo rápido del UX check para las tareas: solo la parte que toca la tarea.
    Note: tasks now run the check once with the default skin; CI runs every skin on `develop` and on pull requests to `main`. Add `UX_ONLY=host|player|landing` (default: everything) that skips the other sections and their checks, and say in the report which sections ran. Then mention it in AGENTS.md § Validation and the builder role (ask the human: AGENTS.md, `.claude/`).
- [x] Extension build doesn't rewrite the download zips in a task → task/extension-build-doesnt-rewrite-the
    `python tools/build_extension.py` reescribe los `public/download/*.zip` en cada ejecución, aunque nada haya cambiado, y cada tarea tiene que restaurarlos con `git checkout -- public/download`.
    Note: `tools/build_extension.py:98-118` always writes the zips. The zips are release files (AGENTS.md: "Only the release workflow"). Option: write them only with a flag (e.g. `--zip`) that the release workflow passes, and keep `dist/` for local builds; or make the zips reproducible (fixed timestamps and file order) so an unchanged build leaves git clean. The release workflow is in `.github/`: ask the human before changing it.
- [x] Factory roles stop the dev servers they start → by hand
    El builder y el revisor dejan `npx wrangler dev` corriendo dentro del worktree, y eso bloquea `git worktree remove` en Windows (archivos de `.wrangler/state` abiertos). Ha pasado dos veces el 26 nov.
    Note: the fix is in the role instructions (`.claude/agents/builder.md`, `reviewer.md`) and maybe a helper that starts wrangler and kills its process tree on exit. `.claude/` is on the "ask the human" list: this item is that ask; do it by hand or with the human's go-ahead, not from a task.
- [x] Extension only opens player addresses it knows → task/extension-only-opens-player-addresses-it
    El mensaje `mb-open` de la extensión abre cualquier dirección que le pase la página del sitio, sin comprobar que sea de un reproductor conocido.
    Note: `extension/background.js:57` (`mb-open`), and `mb-start`/`mb-import` next to it. Only the site's pages can send these, so the risk is low, but rejecting URLs whose host isn't in the players list (`extension/players.json`) costs little. Found by the START task review. Needs a new extension release to reach users.

### Host and game rules (26 Nov)

- [x] Player's Meca Bingo logo is not a link → task/players-meca-bingo-logo-is-not-a-link
    En la pantalla de usuario (la del cartón) el logo de Meca Bingo no debería de llevar a la página inicial (evitar clicks inadecuados).
    Note: today `public/play.html:75` wraps the `h1` in `<a id="homeLink">`, and `public/js/play.js:176` asks for confirmation during a game (from task/meca-bingo-logo-links-to-the-home-page). Make it plain text on the player screen: no link, no pointer, no confirmation dialog left behind; it must look the same. The spec decides whether the join screen (before a card is shown) keeps the link. The host's logo stays as it is.
- [x] Host checks a called prize by hand → dropped (doesn't fit: the automatic check already works in both modes, since the extension or the host marks every song; a by-hand check would only help a host who marks nothing, and would lose the song log and the Nope reasons. Replaced by "Called card shown big on the host screen")
    Que vuelva la verificación manual de premios.
    Human (26 Nov): "En una versión anterior la pantalla del host tenía una sección donde el host podía verificar de forma manual si alguien que ha cantado un premio tiene el cartón correcto para poder optar al premio. En vez de hacerlo de forma automática se podía hacer también de forma manual."
    Note: today every claim is checked automatically: `MB.checkClaim()` against the songs the host marked as played (`public/js/host.js:444-456`), so it is only right if the host taps every song. That earlier section is not in this repo's history (checked back to the first commit, 3f036a1), so rebuild it from the description above. Likely shape: a game setting "who checks prizes: automatic / the host" (both available); with "the host", a call opens a section on the host screen with the player's name, card number and card with their marks, big enough to read on a TV, and the host presses Valid or Nope, which then follows today's win/nope flow (stamp, effects, winners list, the player's result). Must work in manual mode, where the host may not have tapped the songs. `STATS.track('claim', …)` sends `ok`/`reason`: any change to what it sends is for the human (privacy.html).
- [x] Host can play too in manual mode → task/host-can-play-too-in-manual-mode
    La modalidad manual también el Host puede jugar, solo que deberá de conocer todas las canciones para poder ver si la línea o el bingo cantados son correctos.
    Note: no manual prize check (dropped, see above): the host still taps each song on the host screen and the automatic check stays as it is. Knowing every song, seeing the titles there gives no advantage. Today the texts forbid it: `stepsManual` ends with "Remember: you can't play, you see the song names" and `autoUnlock` warns too (`public/js/i18n.js`, 8 languages). Change them to say the host can also play from their phone (scan the QR like everyone) if they know every song in the playlist. Check the landing texts that describe manual mode (`site/landing.i18n.json`, rebuild with build_site.py).
- [x] Called card shown big on the host screen → task/called-card-shown-big-on-the-host-screen
    Cuando alguien canta un premio, mostrar en grande en la pantalla del host su cartón con las marcas, junto al sello de Válido o Nope, para que todos lo vean proyectado en la tele.
    Note: only visual: the automatic check (`MB.checkClaim()`, `public/js/host.js:444-456`) still decides. Today a claim shows the stage (`#stage` in `public/host.html:295`, `showStage()` in host.js:587) with the player's name, a photo, a message and the stamp, for 6 s on a win and 3.5 s on a Nope. Add the claimed card with the player's marks, the cells of the called pattern highlighted and, on a Nope, the wrong cells (`r.wrong` is already in the reply) marked, readable from across the room on a TV (also 3×9 cards). It must still fit the 3.5 s/6 s rhythm (or the spec proposes a longer hold or a tap to close), work over every skin and special event, and respect prefers-reduced-motion. Do before "Present the host as the game master on the TV", which can then point at it.
- [x] Present the host as the game master on the TV → task/present-the-host-as-the-game-master-on
    Hacer hincapié en la figura del HOST y de que debería de proyectarlo en TV para que todos puedan disfrutar de las fotos y de la actividad.
    Note: today it is only mentioned in passing (landing `howLead`: "One person hosts on a laptop or TV"; `modeAutoDesc`/`modeManualDesc` talk about the sound, not the screen). Where it could go: the landing (how it works, FAQ), the host setup steps (`stepsAuto`/`stepsManual`), and a tip on the host game screen next to the full-screen button (`#fs`) to cast or connect it to the TV. Say why: everyone sees the QR, the photo moment, winners and effects. All in 8 languages; landing rebuilt with build_site.py.

### Simpler setup and landing (2 Dec)

- [x] Remove the 3×9 card: every game uses the 5×5 card → task/remove-the-3-9-card-every-game-uses-the
    Simplificar la configuración: eliminar el cartón 3×9 y su lógica, dejar siempre el cartón 5×5.
    Note: the format is `fmt` ('es' = 3×9, 'us' = 5×5) and 3×9 is today the default (`DEFAULT_CFG` in `public/js/host.js:6`). Remove: `MB.FORMATS.es`, its layout, prizes and presets in `public/js/game.js` (and their cases in `tests/patterns.test.js`); the card picker (`#fmt`, `cardPic()`) in host.html/host.js; the 3×9 drawing in `public/js/patterns-ui.js`; the 3×9 code in `public/js/play.js` (turn-the-phone prompt, landscape layout, column-only verticals); the texts (`cardEs*`, `cardType`, `verticalNote`, `drawHintEs`…) in all 8 languages; the 3×9 cases in `tools/ux/ux_check.py`. A config saved in localStorage with `fmt: 'es'` (or its prizes) must load as a valid 5×5 game, not break. Keep `freeCenter`. The landing still mentions 3×9 (`thEs`, needs table, FAQ): change it here or leave it to the landing task, the spec decides.
- [x] Host setup as a step-by-step stepper → task/host-setup-as-a-step-by-step-stepper
    Hacer que la configuración sea un stepper para simplificarla.
    Note: today the setup (`#setup` in `public/host.html:177`) is one long page of cards (playlist, mode, prizes, players, timing, messages, photos, "more" folds). The spec proposes the steps (e.g. 1 music, 2 how to play/mode, 3 prizes, 4 start), what is required vs. optional with good defaults (optional things stay in folds or a last "extras" step), Back/Next, a step indicator, and what happens when the host reloads mid-setup (the config is saved in localStorage today). Phones first (tap targets ≥ 40px, no sideways scroll), every skin, texts in 8 languages. Do after removing the 3×9 card.
- [x] Remove the free centre option: 5×5 cards never have a free centre → task/remove-the-free-centre-option-5-5-cards
    La opción de la casilla central libre no tiene mucho sentido: quitarla. Decidido por el humano: los cartones nunca tienen el centro libre (como hoy por defecto).
    Note: `freeCenter` is in `DEFAULT_CFG` (`public/js/host.js:6`, default false), the checkbox `#freeWrap`/`#freeCenter` on the Prizes step of the stepper, `MB.makeCards`/`MB.simulate` options and the free cell in `public/js/game.js`, the `free` field of `publicState()` and its drawing in `play.js` and `patterns-ui.js`, the texts `freeCenter`/`freeCenterHint` in 8 languages, the free-centre tests in `tests/patterns.test.js` and checks in `tools/ux/ux_check.py`. A saved config or game with `freeCenter: true` loads as a normal 5×5 game (`MB.normalizeCfg`). The `freeCenter` field in the `game_created` stats event: keep it (always false) or drop it, but changing what stats collect is a decision for the human; the spec says which and asks if unsure.
- [x] Photos and messages get their own setup step → task/photos-and-messages-get-their-own-setup
    Dar más importancia a las fotos y a los textos: darles un step propio en el stepper. El 1 puede incluir también lo de auto o manual, el 2 las fotos y las frases, y luego los extras (si es mejor, separar en 4).
    Note: decided with the human, still 4 steps: 1 Music and how to play (playlist, songs-vs-players check, then the auto/manual mode picker with `#extWarn`/`#stepsList`, today's step 2); 2 Photos and messages (today a fold inside step 4 "Extras and start"; shown open, not folded, with a short line saying why they matter: they show on the TV in the photo moment / between songs); 3 Prizes (unchanged); 4 Extras and start (skin, event, "more options", `#create`). Prizes stay a step of their own (required, at least one) rather than merging with the optional extras. Files: `public/host.html` (`data-step` blocks), `public/js/host.js` (gates: step 1 Next still needs a playlist and a passing check; step 3 Next needs a prize), `stepNames` in `public/js/i18n.js` (8 languages). A step saved in `S.setupStep` by the old layout may now point at different content: harmless (same count, same clamping), but the spec checks it. Update the UX check step flow, screenshots and checks. Phones first (step 1 gets longer: the mode picker must stay reachable after the song list), every skin.
- [x] Host names the game (e.g. "Eloi's birthday") and it shows on the host screen and the cards → task/host-names-the-game-e-g-eloi-s-birthday
    Al configurar, el host puede elegir un título para el bingo ("Cumpleaños de Eloi", "Baby shower de Martina"…). El título aparece en la pantalla del host y en los cartones (quizás como marca de agua o como título arriba), para que todo parezca hecho para ese evento.
    Note: optional field in setup (empty = today's look), saved in the config in localStorage, with a length limit that fits a phone header (the spec picks it, e.g. 40 characters). Sent to players with the rest of the game in `publicState()` (`public/js/host.js:427`), also in the reply to `peek` so the join screen shows it. Where: on the host game screen, big and readable on a TV (next to or under the join card / prize); on the player screen, a title above the card or a watermark behind it (the spec compares both with screenshots; a watermark must not hurt reading song names or the UX check's minimum sizes, also in landscape); maybe also the browser tab title (`<title>` in host.html/play.html), the photo moment and the win screen. It is user text: always `esc()` or `textContent`, never raw `innerHTML`, and it must never go to `STATS.track` or anywhere outside the game (privacy). Works over every skin and special event; the placeholder and label in all 8 languages. If the stepper task is merged, the field goes in its first step; otherwise next to the playlist.

- [x] Landing focuses on the game and how it is played → task/landing-focuses-on-the-game-and-how-it
    Simplificar la landing: centrarse solo en el juego y cómo funciona (la dinámica de juego) y no tanto en la configuración ni en las opciones.
    Note: today `site/landing.template.html` has mood, how, ways, modes, music (provider table), a needs table (players × songs, 3×9 vs 5×5) and FAQ. Keep the game loop up front (host puts music, everyone scans the QR, songs play, mark your card, call line/bingo, the host's screen checks it), move or cut the setup and options detail (provider tables, needs table, modes detail) into FAQ or the host page. Texts in `site/landing.i18n.json` (same keys in all 8 languages), rebuild with build_site.py, run `--check` and seo_check.py (keep titles, meta and hreflang). The items "Host can play too in manual mode" and "Present the host as the game master on the TV" also touch the landing: the spec checks whether they are merged and keeps their content. Do after removing the 3×9 card.
- [x] Language can't be changed once the game is created → task/language-can-t-be-changed-once-the-game
    El idioma, una vez creada la partida, no se puede cambiar.
    Note: today the language dropdown (`#lang` in the host's top bar, `public/host.html:173`) stays during the game, `setLang()` (`public/js/host.js:601`) re-renders everything and broadcasts the new `lang` to every player (`public/js/play.js:123`). Once the game starts, hide or disable the picker on the host (the spec decides which, with a short note why if disabled) and players keep the language the game was created in. Back in setup (new game) it can be changed again. Then the code that only exists to follow a language change during a game (retoast, redraw of stage/moment/sheet/timer, relang on players) can be simplified or kept: the spec decides.

### Follow-ups found while building (4 Dec)

- [ ] Clean up what the 3×9 card and the mid-game language change left behind
    Limpiar los restos del cartón 3×9 y del cambio de idioma en partida.
    Note: (1) `--cell-gap-bg` and `--cell-gap-border` are unused since the 3×9 card went: drop them from `public/css/app.css` `:root` and from the skins that set them (`site/skins/board-game`, `flamenco-fair`, `street-party` `tokens.css`, and `site/skins/README.md` if listed), rebuild with `build_skins.py` and run `--check`. (2) `s < 0 ? null` in `public/js/host.js` (`cardFor` ~414 and ~605) only existed for the 3×9 blank cells: every 5×5 cell has a song now (check the free centre, which was removed too). (3) The host passes 7 toast texts as functions (`toast(() => …)`) only so `FX.retoast` could re-translate them after a language change, which the host can no longer do mid-game: pass plain strings. Keep `FX.retoast` while `play.js` uses it. No visible change: the UX check must pass as before.
- [ ] Game name also on the photo moment and the win screen
    El nombre de la partida (ej. "Cumpleaños de Eloi") también en el momento foto y en la pantalla de victoria.
    Note: `S.cfg.gameName` (max 40 chars) is already sent in `publicState()` as `name` and shown on the host game screen (`#gameTitle`), above the player's card and in the tab titles. Add it, when set, to the photo moment (host and player) and the win screen (host stage and the player's own win view), small enough not to compete with the winner, readable on a TV, tokens only. Empty name = today's look. User text: `textContent` / `esc()` only, never to `STATS.track`. Check the default skin, one dark skin and one special event, phone portrait and landscape.
- [ ] Playlist links on uncommon Spotify and Apple Music hosts import
    Enlaces de playlist de Spotify o Apple Music con hosts poco habituales: el Worker los acepta pero el host los rechaza.
    Note: the Worker (`src/playlist.js`) accepts any `*spotify.com` host and Apple Music subdomains, but the host's own link check only accepts `open.spotify.com` and `music.apple.com`/`beta.music.apple.com`. Make the Worker return a normalised `url` (e.g. `https://open.spotify.com/playlist/<id>`, the canonical Apple Music URL) so the host accepts every link the Worker imported, or align both checks: the spec decides. Try it with `npx wrangler dev` and `/api/playlist`.
- [ ] Landing FAQ without repeated answers
    En la FAQ de la landing hay respuestas que se repiten: dejar cada idea en un solo sitio.
    Note: after the landing task, "Do I need the extension?" overlaps "Automatic or manual?", and "How are calls checked?" repeats step 4 of "How it works". Merge or trim them so each idea is said once, same keys in all 8 languages of `site/landing.i18n.json` (remove keys that end up unused), keep the FAQ structured data in step with the visible FAQ. Rebuild with `build_site.py`, run `--check` and `seo_check.py`.
- [ ] dev_server.py starts the Worker on Windows
    `python tools/dev_server.py start` falla en Windows con "spawn UNKNOWN" de wrangler.
    Note: a builder hit `spawn UNKNOWN` from `wrangler dev` when started through `tools/dev_server.py start` on Windows (4 Dec), and fell back to a static server. First reproduce it; likely causes: launching `npx`/`wrangler` without `shell=True` or the `.cmd` shim, or the path/env passed to the child. Fix so `start`/`status`/`stop` work on Windows and still on macOS/Linux, and never leave a server running. If it can't be reproduced, record that in build.md and mark the item done by hand.

### Host feedback (4 Dec)

- [ ] Christmas event with a livelier animated background
    Darle más vida al evento de Navidad: un fondo muy creativo y animado (estrellas fugaces, Papá Noel y los Reyes Magos volando "borrachos"…) para que tenga más impacto. Proponer ideas y formas animadas que queden chulas.
    Note: Christmas is a special event (`site/events/christmas/`: `layer.css`, `event.json`, images in `public/img/events/christmas/`), active 1 Dec – 6 Jan, a layer over any skin. Today: two snow layers, a tree, a gift and a star at the edges (`.evbg`), snowflake on mark, coal on a wrong call, confetti on a win. The spec proposes 3–4 options with how each would be done, and asks the human to pick in `## Questions`. Ideas: shooting stars crossing the sky now and then; Santa's sleigh (and the Three Kings on camels) flying across with a wobbly, tipsy path and a trail of sparkles; twinkling fairy lights along the top edge; a snow pile growing at the bottom; reindeer peeking in from a corner. Rules: CSS only (or the event hooks the system already has), images with a free licence recorded like the others, `prefers-reduced-motion` turns movement off, never over the card or song names (behind content, edges only on phones), smooth on a cheap phone (transform/opacity only), works over every skin. `build_events.py` + `--check`, `EVENT=christmas python tools/ux/ux_check.py`. December is now: do it first.
- [ ] Pausing the music also pauses the clip timer
    Si le damos a pausa y hay un temporizador activo, debe pausarse también.
    Note: the clip timer (`startTimer` area, `public/js/host.js` ~521–529, `tId`, `S.cfg.clip`) counts down on its own and ignores play/pause. When the host pauses (play/pause button, and the extension reporting `playing: false`), the countdown stops where it is; on play it resumes from the same second. The time-up behaviour (`gap`: next song or pause) is unchanged. Works with and without the extension (manual mode: the host's own pause button, if any; the spec checks). Add a UX check if the flow allows it.
- [ ] Host can turn off the clip timer for the current song
    Permitir eliminar el temporizador, para que en una canción no salte automáticamente.
    Note: during the game, a small control on the timer (`#timer`) cancels it for the current song only: no time-up toast, no automatic next/pause; the next song starts the timer again as configured (`S.cfg.clip`). Tap target ≥ 40px, label in all 8 languages, icon from the sprite. Do after "Pausing the music also pauses the clip timer" (same code).
- [ ] Fun karaoke loader while the host screen creates the game
    Al crear la partida hay un momento en que host.html tarda en cargar: poner un spinner divertido relacionado con el karaoke.
    Note: find the slow part first (creating the PeerJS room, `net.js` signalling, the QR, the playlist) and show the loader only while it waits, not a fixed delay. Karaoke theme: e.g. a microphone with bouncing notes, or a lyric line lighting up word by word, with a short rotating text ("Tuning the mic…") in all 8 languages. CSS only, tokens per skin, `prefers-reduced-motion` respected, `role="status"`/`aria-live` for screen readers. If the room fails, today's error still shows.
- [ ] Firefox recognises the installed extension
    Tengo la extensión instalada pero en Firefox la web no la reconoce.
    Note: the host knows the extension through `extension/bridge.js` (content script) posting `ready` (`public/js/host.js:96`). Likely causes, check them in order: (1) on Firefox MV3, host permissions are opt-in: the user must grant "access to this site" (`about:addons` or the toolbar puzzle), so the bridge never runs until then; if so, detect it and tell the host how to allow it (popup and the host's extension pill), all 8 languages. (2) The site is opened on a domain the bridge doesn't match (`site.config.json` `domains`; the develop preview `develop-meca-bingo.oscasais.workers.dev` is not in it): changing domains is the human's decision. (3) The installed version is older than the site expects. Reproduce with `python tools/build_extension.py` and the Firefox build in `dist/`. `extension/manifest.json`, the version and `site.config.json` are "ask the human" files: the spec lists what it would change there and asks.
