# Art provenance

All painted art is original, made with OpenAI image generation through the Codex plugin (`codex:codex-rescue`) on
2026-10-28/29. The pawns are our own Blender renders (`tools/map/tokens.py`). Raw PNGs in this folder are git-ignored;
the packed WebP files in `assets/` are what ships (`art.json` → `shared/test-harness/art-pack.mjs`).

Every prompt began with the same constraints:
- an original illustration for an open-source trivia board game set in Hot Springs, Arkansas
- no text, letters, numbers or signage words
- no logos or trademarks
- no real or recognisable people
- do not imitate any living artist

## The board (v3, 2026-10-29): a painted 2D map with the real landmarks layered on it

The board is built in layers by `tools/map/illustrate.mjs` (Canvas2D in the harness's Chromium):
1. **Guide** (`art-src/board2d/guide.png`, `--guide`): a colour-coded plan of the real valley drawn from public data
   (USGS relief, OSM land cover and buildings, NHD water, TIGER roads), with the route, its spaces and an empty lawn plot
   for every landmark. It is the composition, never shipped.
2. **Base painting** (`art-src/board2d/base.png`): the image model repaints the guide in the style of the three
   reference maps in the workspace's `reference/benchmarks/board-games/maps/` (attached as style images). Prompt, in short: *repaint image 1 as a finished
   hand-painted illustrated board-game map in exactly the style of the references: ink-and-watercolour on warm aged
   parchment, every tree individually inked, dense forests on the hills, blue lakes with white wave strokes, layered
   distant blue-green ridges and a pale sky; follow image 1's composition exactly; the cream band becomes a cream dirt
   path with empty oval clearings; the plots stay open lawn; the red-brown blocks become small hand-drawn town
   buildings; no text, people, animals, boats or game pieces.* The model drifts by about 30 px, so
   `--register base` warps the painting back onto the guide (an affine fit plus a smooth field of local offsets,
   matching the route to the painted path and the lakes to the painted water): mean error 6.9 px → 1.4 px.
3. **On top, drawn from data:** the route path and the stone seat under every space, the landmark paintings at their
   true places (back to front, with cast and contact shadows and a sepia edge), the title scroll, the compass rose and a
   sheet of old paper. The night board is the same picture graded to dusk with lit windows, lamps and the tower beacon.

### Landmarks, painted from photographs of the real buildings

Each landmark was painted with its reference photos attached as input images, from a feature checklist written from
the sourced research (`art-src/landmarks.json`; `research/visual-style-guide.md`, `research/bathhouse-row-layout.md`),
then checked against the photos and regenerated (up to three times) where a feature was missing or wrong. Photo
credits and licences are in `art-src/photo-refs/sources.json`; the photos (the workspace's `reference/photos/`) are consulted only, never shipped.

| Landmark | Photo sources | Notes |
|---|---|---|
| Superior, Hale, Maurice, Fordyce, Ozark, Buckstaff (Bathhouse Row) | Library of Congress: HABS AR-28 (1984) and Carol M. Highsmith (2020), no known restrictions | Front-on, from above, a little taller than life. Hale has ten upper arched windows (the real front has twelve). |
| Quapaw | HABS AR-28 colour (1984); Highsmith (2020) | Adds two small roof blocks the photos do not show. |
| Lamar | HABS AR-28; NPS photo | |
| Administration Building | HABS AR-28 | Painted from its main (Reserve Avenue) front. |
| Arlington Hotel | Highsmith (2020); NPS photo | Tower caps follow the photos (shallow), not the research note's "pyramidal". |
| Southern Club | Highsmith (2020) | Today's front: dark structural glass below, six round-arched windows above. |
| Army and Navy Hospital | NPS photo | |
| Hot Springs Mountain Tower | NPS photos (two partial views combined) | The real 1983 steel tower, not a castle. |
| Medical Arts Building, Malco Theatre, Mountainaire Hotel, Anthony Chapel, Oaklawn grandstand (today) | Wikimedia Commons, CC BY / CC BY-SA (no public-domain photo exists) | Consult-only references for original paintings; credited in `sources.json`. Mountainaire as in its 1940s postcards; Oaklawn as before the post-2019 expansion. |
| Happy Hollow (c. 1900), ballpark (c. 1912) | Detroit Publishing and Bain collections, LOC, no known restrictions | Composed from several period photos; the ballpark's full grandstand is reconstructed. |
| Blakely Mountain Dam | US Army Corps of Engineers brochure photo (LOC map collection, US government work) | |
| The Ohio Club | — | Not painted: no photo of its whole front exists under an allowed licence. |

### Figures that move on the board (`doodle-*`)

The racehorse (round Oaklawn's oval), a sailboat and a bass-fishing boat (on the lakes) and a c. 1900 Hot Springs
streetcar (on Central Avenue; from the Detroit Publishing photos in `reference/photos/streetcar/`, colours interpreted
from monochrome). Each was painted on white with the board map and the horse as style references.

## Card and passport art (v2, 2026-10-28)

### Style pilots (approved, then used as references)

| File | Prompt summary |
|---|---|
| `pilot-row.png` → `land-row` | **Style:** gouache-and-ink travel poster, warm late-afternoon light from the left; cream, terracotta, sage, deep teal and brass palette. **Subject:** Bathhouse Row across Central Avenue, magnolias and a brick walk, Hot Springs Mountain and its tower behind. The Quapaw (tile dome, copper cupola), the Fordyce (cream brick, red hipped roof, stained-glass canopy) and the Ozark (twin three-tier towers). |
| `pilot-stamp-row.png` → `stamp-row` | A single cobalt rubber-stamp passport impression on white: scalloped circle, an engraving-style domed bathhouse with steam wisps, uneven ink. |

### Batches (each used the pilot as its style reference)

| Asset | Subject |
|---|---|
| `land-central` | The Arlington Hotel (1924): twin towers with red-tile pyramid caps, at the fork of Central Avenue |
| `land-bridge` | Bridge Street, a one-block brick street with storefronts, parade bunting and a marching drum |
| `land-oaklawn` | Spring thoroughbred race, cream and green grandstand, plain-coloured silks |
| `land-lakes` | Lake Ouachita among pine ridges, a sailboat, the dam far off |
| `land-ballfields` | Early-1900s spring-training ballfield, wooden grandstand, flannel uniforms with no lettering |
| `land-hollow` | Happy Hollow around 1900: photo shack, bellows camera, painted cut-outs, a cold spring |
| `land-park` | A 1950s motor court at dusk: neon arrow sign with no words, a pool, two-tone cars |
| `land-tower` | The 216-ft Hot Springs Mountain Tower above the valley at golden hour |
| `stamp-*` (7) | One ink colour per district; each a different shape (perforated, oval, octagon, double ring, diamond, shield, rounded square) |

## Checks done on every image
- **Text:** checked at full size for stray lettering and logos. None found; the neon signs carry only arrows and starbursts, and marquees are blank.
- **People:** only small, generic figures with no faces.
- **Captions:** the card paintings are captioned "Illustration · <district>" in the game, so they are never mistaken for photographs.

## Decision 133 · Batch 1 historical corrections (2026-12-12)

Seven original illustrations were updated with the OpenAI image generation tool (preserving the existing AI image tools credit, local captions, board geography, and decoded dimensions) and independently approved in two visual reviews (`history-review-1.md`, `history-review-2.md`) before integration. Photo references stay outside shipped assets; full credits and rights statements remain in `art-src/photo-refs/sources.json`.

| Asset | Basis & photo references | Verified SHA-256 (bytes) |
|---|---|---|
| `land-park.webp` | `research/town-content.md` & `research/visual-style-guide.md`; midcentury motor court, flowering trees, pine ridge (replaces palms/misplaced skyline) | `eb6398ccbfb3e4e1c939c7a408be30644b4d0186a4a75b57bc6632610e933af6` (177,410) |
| `stamp-central.webp` | Arlington Hotel facade informed by Carol M. Highsmith LOC `2020741798` | `4b04b89ee50f68c749299e1d46adf458b0383ac2109e9bf9ddca94869ef20549` (39,898) |
| `stamp-hollow.webp` | Cold spring (`hs-0157`), bellows camera & rustic cabin informed by Detroit Publishing LOC `2016808460` (replaces Alpine peak & steam) | `b35f7365ce1f7283c95b9196dc41206af703286ed89fb58a841e24ede818c63c` (44,608) |
| `land-oaklawn.webp` | Low grandstand, cupola & wooded backdrop informed by Detroit Publishing 1906 LOC `89711002`; fictional riders/silks | `d827ed274ffedfd07169ca7579bf6b93975154e05a665d3336c9bc121e3db230` (124,238) |
| `land-ballfields.webp` | `research/baseball-spring-training.md` & Bain March 1912 LOC `2014690287`; timber stands & wooded valley, fictional players | `175e0efc891505bcae5d9c9abc5154369734e0c644c75e6363158090117ef51b` (142,534) |
| `land-bridge.webp` | `research/town-content.md` & `research/culture-events-food.md`; single short brick block bounded by cross streets, crowd facing parade band | `60ce726d3947b03b1365994339d026b2f7b37ff025589f3bf472a3aa303d7666` (163,234) |
| `doodle-streetcar.webp` | Single-truck electric trolley informed by Detroit Publishing LOC `2016806833`; trackless transparent sprite over renderer-drawn fixed rails | `18659bb64b70baa8484066a2d46ad2213cd13e5628273c86ef5d4360cc9ff4a0` (12,006) |

## Decision 133 · Batch 2 Blender tabletop pieces (2026-12-12)

Adopted strictly after Batch 1. Six original procedural Blender meshes (`tools/map/tokens.py`, SHA-256 `9647f98cab3c1ff485cb90022fa9171cc6df25ada82a2ee4afe3cfb98030f3ef`) with distinct silhouettes, consistent lower-right key light (200°/225° azimuth, 45° camera tilt), preserved 208×240 board / 96×110 UI pawn dimensions, foot `(104, 169.5)`, `66.67` px/unit, `TOK.r = 20`, and seat/color/shape assignments. Independently approved in two visual reviews (`pieces-review-1.md`, `pieces-review-2.md`); total 44,142 bytes across 12 WebPs (max pairwise IoU 0.59754).

| Seat & motif | Board token SHA-256 (bytes) | UI pawn SHA-256 (bytes) |
|---|---|---|
| Red circle · Bathhouse dome | `b21fca9a5927a51987873c3fbd03a1da702af63a86c45ec9ad4f440187d5fbd7` (4,632) | `9bd648c636e8ada62d1bc4686942a7840c2bf433a9dc276800761289f95bac7d` (3,404) |
| Blue square · Promenade parasol | `86f5cc43b5391fae3cbb47e4c1c4a05584edf8fd0f7e192d8aac0ccb26ed41f3` (3,688) | `8ef63c4ab958dcf0b881d125e23e595d6fbe7e2dd28f48d8ee1385fbf1c87ff0` (2,924) |
| Green triangle · Pine trailpost | `f55dc6dd7a1e7c84d177728f1628dfc0afec94fd9a32c7bc9a4d46850046dc1b` (3,432) | `d787d56c6a038304eb3bdaab63cc100dedd06bd7c8e0b42a400def5ffb93acc5` (3,110) |
| Gold diamond · Oaklawn horseshoe | `84bb951ac4722cf06aa535e307571413861125856274b8fac82edfa8eb842b88` (4,858) | `da9af1c41e92e31bac65b879f352eaf73dd0b20ed6933be12634d7e5e26fba83` (3,656) |
| Purple star · Mountain Tower | `a14b8ba73390d2e73627c2daaebdfe54afe0e51c0ea7e0db89df4d8700bde60d` (4,056) | `f154c9a178dee15b5b07585ae1b661554f64f4d5739a011bff2b028df9b4e06d` (3,394) |
| White hexagon · Streetcar bell | `63c18f4b924c4b545b029d3fc055d42759bcdd3344e4ce13193a56f4ae53d3fe` (3,938) | `a23f083af42ed1f75181d90880d976272ce5010bd389135f47035ea493d5bc5f` (3,050) |


