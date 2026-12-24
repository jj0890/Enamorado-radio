# Enamorado Radio: visual identity exploration

Three working prototypes on one shared fixture dataset, for review. **Nothing here is selected, merged or deployed.**

## Viewing them

```bash
PORT=5001 npm run dev
```

| URL | What |
|---|---|
| `http://localhost:5001/design` | Comparison page: concept, view, device width, player state, side by side |
| `/design/magazine` | Concept A, The Independent Magazine |
| `/design/archive` | Concept B, The Digital Archive |
| `/design/journal` | Concept C, The Independent Radio Journal |

Each concept has `/radio`, `/radio/:id` (expanded entry with a permanent URL), `/editorial` and `/article/:slug`.

Add `?player=loading`, `offline`, `unavailable`, `live` or `archive` to force a player state.

The routes exist in development. A production build includes them only when built with `VITE_DESIGN_PREVIEW=true`.

**What is real:** the station name, city, resident "jarrad", and the Vol. 1 recording with its artwork. Everything else (people, articles, recordings, album, schedule, the frozen date of 21 December 2026) is an invented fixture. Images are generated placeholders labelled `Fixture`. No concept has been judged with real photography, and that matters most for A.

The player is simulated. It plays no audio and does not touch the production audio controller.

## Screenshots

In [`screenshots/`](screenshots/), named `<concept>__<view>__<width>.jpg`: home, radio, expanded entry, editorial and article at 1440 and 390; home also at 1280, 768 and 320; player states (live, offline, loading) at 390; and one side-by-side. In full-page captures the fixed player is placed at the end of the page. In use it stays at the bottom of the screen.

## Concept A: The Independent Magazine

**Idea.** Photography leads. Asymmetrical layouts, large condensed headlines, the radio as a constant black bar.

**Type.** Instrument Sans (width axis at 78–80%, weight 700, tracking −0.045em, up to 96px) for headlines and interface. Source Serif 4 for decks (italic), body (18–21px / 1.65) and captions of substance.

**Colour** (contrast against ground)

| Role | Value | Ratio |
|---|---|---|
| Ground | `#FBFAF6` | |
| Ink | `#111111` | 18.1 |
| Muted | `#5A5A55` | 6.6 |
| Enamorado blue | `#2449A5` | 7.8 |
| Live | `#B83228` | 5.7 |

**Decisions.** The hero image bleeds off the left edge and a solid panel overlaps it, so there is no text on photographs and no gradient. The essay and the photo feature sit at different heights and widths. The archive is shown as square tiles that expand in place. The issue contents are a full-width dark band.

**Limited content.** Weakest of the three. Every item needs a good image, and three articles fill the home page only because each gets a very large slot.

**Scaling.** Editorial scales well with art direction. The archive does not: square tiles show few items per screen and would need pagination well before 100 recordings.

**Complexity.** Highest. Asymmetric placement needs attention per issue, and images need focal-point cropping and several sizes.

**Accessibility notes.** Long home page on phones (the on-air line is below the hero, although the player bar is always visible). Image-led tiles depend on good alternative text. Volume control is hidden on phones.

## Concept B: The Digital Archive

**Idea.** Warm paper, four columns separated by thin rules, a numbered chronological archive you expand in place. Text leads.

**Type.** Public Sans only, 400–800. A wordmark sized to the full page width, tight tracking on headings (−0.048 to −0.058em), uppercase section labels, tabular numerals, 62-character article measure at 17.5px / 1.6.

**Colour**

| Role | Value | Ratio |
|---|---|---|
| Paper | `#F4F0E6` | |
| Ink | `#171717` | 15.8 |
| Muted | `#5F5F59` | 5.6 |
| Enamorado blue | `#2449A5` | 7.2 |
| Live | `#B83228` | 5.2 |

**Decisions.** Home is four topic columns (on air and residents, editorial, selected listening, a persistent listening column). Recordings are one line each: number, title, presenter, date, duration. Expanding shows artwork, play, selector's note, description, tracklist, presenter, related editorial and permanent link. Playback continues while browsing.

**Limited content.** Good. It needs no photography and six recordings look like the start of a catalogue. The four columns end at uneven heights with this little material.

**Scaling.** Best. Rows stay legible at hundreds of items and year headers already group them. Search and filtering run in the browser today and would need to move to the server.

**Complexity.** Lowest. One typeface, a plain grid, almost no image handling.

**Accessibility notes.** 11–12px uppercase labels are small. On phones the navigation scrolls sideways and the last item starts off screen. The expanding rows are buttons with `aria-expanded`.

## Concept C: The Independent Radio Journal

**Idea.** A hybrid: ivory and navy, fine rules, one documentary photograph, compact live controls, text-led listings and expressive article pages.

**Type.** Instrument Sans (width 78–82%) for masthead and headlines, up to 124px on articles. Source Serif 4 for decks, notes and body (18–20px / 1.65).

**Colour**

| Role | Value | Ratio |
|---|---|---|
| Ivory | `#FAF8F2` | |
| Navy ink | `#14263D` | 14.4 |
| Muted | `#586070` | 6.0 |
| Enamorado blue | `#2449A5` | 7.7 |
| Live | `#B83228` | 5.6 |

**Decisions.** A live bar sits under the navigation and stays at the top while scrolling (bottom of the screen on phones). Home is one featured photograph beside the week and the latest recordings, then three columns. The archive uses the same expandable rows idea as B. Articles get a large headline, byline table, drop cap, pull quote and a companion recording beside the text.

**Limited content.** Good. Only the lead needs a photograph, and the three lower columns absorb thin sections.

**Scaling.** Good. Rows scale like B. The editorial index would need pagination or issue grouping.

**Complexity.** Moderate.

**Accessibility notes.** Muted text on ivory is the lightest text used (6.0). Sideways-scrolling navigation on the narrowest phones. Volume control is hidden on phones.

## Comparison

Scores are out of 10. They are an assessment of the prototypes, not the result of user testing.

| Criterion | Weight | A Magazine | B Archive | C Journal |
|---|---:|---:|---:|---:|
| Distinctive identity | 20% | 7 | 9 | 7 |
| Suitability with little content | 20% | 4 | 8 | 7 |
| Radio usability | 15% | 6 | 9 | 8 |
| Editorial quality | 15% | 9 | 5 | 8 |
| Mobile | 10% | 7 | 7 | 8 |
| Scalability | 10% | 6 | 9 | 8 |
| Implementation | 10% | 5 | 8 | 7 |
| **Weighted total** | | **6.25** | **7.90** | **7.50** |

## Recommendation

**Take B as the structure and C's article pages.**

- From **B**: the full-width wordmark, paper ground, numbered expandable archive, radio page and text-led home. It is the most recognisably its own, works with almost no content and suits a radio station first.
- From **C**: the long-form treatment (serif body, byline block, pull quote, companion recording) and the compact live bar. B's articles are its weakest part.
- From **A**: keep the overlapping-panel hero in reserve for feature stories once there is real photography.

The margin between B and C is small and within the error of this kind of scoring. If editorial is the point of the project and radio supports it, C is the better base. Its main risk is that navy on ivory with an italic serif resembles many editorial sites.

Before deciding, look at all three on a phone and put two or three real photographs and one real article into them.

## Typeface note

Neue Haas, Univers, Akzidenz and Diatype were on the list to explore but need paid licences, so the prototypes use open (OFL) faces: Instrument Sans, Public Sans and Source Serif 4, self-hosted through `@fontsource-variable/*` (development dependencies, no third-party requests). A licensed face can replace them in one CSS variable per concept.

## Checks

| Check | Result |
|---|---|
| Type check | Passes |
| Tests | 65 pass, 6 `todo` (the known authorisation gaps from the audit) |
| Production build | Passes, with the existing large-bundle warning |
| Design files in a normal build | None (code, styles or fonts) |
| Horizontal overflow | None across the views at 1440, 1280, 768, 390 and 320 |
| Colour contrast | Text colours checked by `tests/designTokens.test.ts` |
| Touch targets | Buttons, block links and inputs are at least 44px; links inside sentences are not counted |
| Playback while navigating | Continues, in all three |
| Keyboard | Skip link first, visible focus, Enter plays from an expanded entry |

**Not tested:** screen readers, Safari, Firefox, physical phones, 200% zoom, real audio, slow networks.

## What can be kept from the current app

- `providers/AudioProvider` and `lib/audioController`: the real player. The prototypes' simulated store would be replaced by it.
- `lib/mediaSource`, `server/streamProxy`: audio URL handling and the single stream path.
- `shared/stationTime`, `shared/sanitizeHtml`, `shared/articleContent`: times, safe article HTML.
- The editorial publishing service, scheduler and BlockNote editor: unaffected by the visual choice.
- `server/publicResidents`: the safe public resident fields.

**Data still needed for a real build.** The schema already has tracklists, episode numbers, reading time and image captions. A selector's note, a recording-to-article link and a permanent archive number were not found under those names and would need confirming or adding.

## Code

All under `client/src/design/`. Shared: fixtures, simulated player, archive filtering, routing, colour tokens, expanded entry, article body. Each concept has its own component and scoped stylesheet. Outside that folder the changes are the guarded route in `App.tsx`, a small plugin in `vite.config.ts` that leaves the exploration out of normal builds, three font dev-dependencies and two test files.

## Comparing with your own content

`client/src/design/my-content/README.md` lists the files to drop in: one article, one mix (with audio),
photos, a resident, a broadcast and a logo. They replace the matching placeholders in all three
concepts and are never committed. The comparison page also has **Launch week** (one feature, two
recordings, one broadcast) and **Quiet fortnight** (nothing new for three weeks, nothing scheduled).

Current direction, still provisional and not merged: B for navigation, homepage, radio and archives;
C for long-form editorial; A for photography-led features and special issues.
