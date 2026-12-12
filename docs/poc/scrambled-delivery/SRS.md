# SRS: cavimg scrambled delivery

## 1. Purpose

`docs/threat-matrix.md` lists 15 ways to copy an image shown by `<cav-img>`. Five are marked
**Cannot**, and they come down to two facts:

- **The real file crosses the network.** #6 *Network tab*: the browser downloads the image, so
  DevTools can save it. #14 *headless scraping*: a bot fetches the same URL.
- **The canvas can be read back by script.** #7 `canvas.toDataURL()` and #15 `getImageData()` work
  because cavimg loads images with CORS on purpose. Extensions that read canvases (#10) rely on
  this too.

This PoC answers one question: **for a casual user and a naive scraper, can the image origin keep
the real image file off the wire and the drawn pixels out of script's reach, at almost no cost in
bytes or time, while the picture still looks the same?**

The method is a keyed jigsaw. The origin cuts the image into square tiles, shuffles them with an
order derived from a server-side secret, and serves the shuffled picture as a normal JPEG. The
browser puts the tiles back with `drawImage` onto a canvas that is deliberately *tainted*.

### Who it must stop, and who it won't

| Attacker | Example | Must fail? |
|---|---|---|
| **T1 casual user** | right-click, drag, *Save* in the Network tab, `toDataURL()` in the console, an image-download extension, *Print* | Yes, on every vector in §4 |
| **T2 naive scraper** | `wget` of a URL seen in the page, a saved or shared link, hotlinking from another site, a headless browser that reads the canvas | Yes |
| **T3 determined developer** | reads cavimg's client code, fetches the manifest and image, reruns the unshuffle | **No.** The scheme is obfuscation, not encryption (§6 A-2). A test proves T3 succeeds, so the docs can say so plainly. |

Screenshots and screen recording (#8) defeat every tier and no web API stops them. They stay
**Cannot**: a screenshot is a lossy re-capture at screen size, never the original file.

### Glossary

- **Cell and tile:** the scrambled image is a grid of square *cells*, `cell` px on a side (a
  multiple of 16, default 48). Each cell holds one *tile* of the picture, `cell − 2` px on a side,
  with a 1 px *gutter* around it that repeats the tile's edge pixels (§6 A-10).
- **Permutation:** the order the tiles are shuffled into, generated from the seed.
- **Seed:** 128 bits from `HMAC-SHA256(secret, "<imageId>:<epoch>")`. The secret stays on the
  origin; the seed is sent to the browser.
- **Epoch:** `floor(unixSeconds / epochSeconds)`, default one hour. Each epoch gets a new seed and a
  new shuffle.
- **Piece:** one of the image files the jigsaw is split into (default 8). Piece `p` holds the cells
  for shuffled positions `from … from + count − 1`, laid out `cols` cells wide.
- **Manifest:** the JSON the browser fetches first:
  `{v, width, height, tile, gutter, seed, pieces: [{img, from, count, cols}]}`.
- **Signed image URL:** one per piece, `/i/<id>/<epoch>/<p>.jpg?exp=<unix>&sig=<hex>`, with
  `sig = HMAC-SHA256(secret, "i:<id>:<epoch>:<p>:<exp>")`.
- **Tainted canvas:** a canvas that has drawn a cross-origin image loaded without CORS. The browser
  then refuses to let script read its pixels (`SecurityError`).
- **PSNR:** peak signal-to-noise ratio between two images of the same size. ≥ 35 dB looks the same
  to the eye; < 15 dB is a different picture.

## 2. Scope

In scope:
- `packages/cavimg-origin` (Node): `scramble`, `deriveSeed`, `signImage`, and an HTTP handler that
  serves manifests and signed scrambled images.
- `cavimg`: a `manifest` attribute on `<cav-img>`, an exported `unscramble` function, a
  `cavimg/permutation` entry that Node and the browser share, and a print rule.
- A two-origin demo server and Playwright tests in Chromium, Firefox and WebKit.
- An updated `docs/threat-matrix.md` with each row's new status and the test that backs it.

Out of scope, recorded as next steps in the threat matrix:
- #8 screenshots: forensic per-viewer watermarking or EME-backed rendering.
- Rate limiting, bot detection and user auth on the origin.
- Encrypting the image bytes (§6 A-2).
- Per-viewer seeds, other formats (WebP, AVIF), CDN setup. The manifest's `v` field leaves room for
  them; the image URL already carries the epoch, so edge caches key correctly.
- The Go MCP server.

## 3. Background / Prior Art

- Comic and manga readers ship pages as tile-shuffled images and unshuffle them on a canvas. It
  stops *Save image* and Network-tab grabs. It doesn't stop anyone who reads the page's JS, and
  edge-matching jigsaw solvers can recover small tile counts.
- HTML canvas origin rule: drawing a cross-origin image loaded without CORS makes the canvas not
  origin-clean. `toDataURL`, `toBlob` and `getImageData` then throw `SecurityError`, but
  `drawImage` with source rectangles still works. A pure geometric unshuffle needs no pixel reads.
- JPEG codes 8×8 blocks in 16×16 MCUs with 4:2:0 chroma. Tiles on a 16 px grid keep block edges on
  tile edges, so shuffling doesn't smear tiles into each other.
- Signed, expiring URLs (an HMAC over path and expiry) are the standard way to make a saved link go
  dead, as in S3 and CloudFront presigned URLs.
- Decrypting with WebCrypto puts raw bytes in JS and gives a same-origin blob, which leaves the
  canvas readable and defeats CDN caching.
- Spike, before tests (sharp 0.35.6 with mozjpeg, q82, 4:2:0, 1280×832, flat poster and photo):

  | Tile | Size vs plain JPEG | Rebuilt vs plain JPEG | Scramble time |
  |---|---|---|---|
  | 16 px | +0.6% to +1.7% | 40.8 to 46.8 dB | 115 to 135 ms |
  | 32 px | +0.5% to +1.0% | 43.1 to 47.9 dB | 105 to 133 ms |
  | 64 px | +0.3% to +0.6% | 45.2 to 48.9 dB | 101 to 136 ms |

## 4. Functional Requirements

- FR-1: `scramble(image, {cell, seed, quality})` shall pad the image right and bottom to whole
  tiles by repeating edge pixels, then return a 4:2:0 JPEG of cells in which the cell at position
  `k` holds source tile `permutation(seed, n)[k]` plus a 1 px gutter of its own edge pixels.
- FR-2: `permutation(seed, n)` shall use integer arithmetic only, return each index 0…n-1 exactly
  once, match a fixed golden vector, give the same result in Node and in every browser tested, and
  differ for different seeds. A seed that isn't 32 hex characters shall throw.
- FR-3: `deriveSeed(secret, id, epoch)` shall return the first 128 bits of
  `HMAC-SHA256(secret, "<id>:<epoch>")` as hex: the same for the same inputs, different for another
  epoch or another secret.
- FR-4: The origin shall serve `GET /m/<id>` (manifest) only to page origins on its allowlist,
  answering with `Access-Control-Allow-Origin: <that origin>`, and refuse any other origin with 403.
  `GET /i/<id>/<epoch>.jpg` shall return 403 when `sig` doesn't match or `exp` has passed.
  `<cav-img>` shall fire `cav-error` for a manifest whose `v` isn't 1.
- FR-5: The image response shall carry no `Access-Control-Allow-Origin`, and `<cav-img>` shall load
  it without a `crossorigin` attribute, from a different origin than the page.
- FR-6: `<cav-img manifest="…">` shall show the image unshuffled, no worse than a plain JPEG.
  In each browser, a Playwright screenshot of the element (DPR 1, exactly `width × height` CSS
  px) and a screenshot of a plain `<img>` of the *baseline* (the source as a plain JPEG at the
  same quality and subsampling, A-1) are both compared with the source. The element's PSNR shall
  be within 1 dB of the plain image's, both overall and on pixels within 2 px of a tile edge
  (§6 A-9).
- FR-7: Once drawn, `toDataURL()` and `getImageData()` on the element's canvas shall throw an error
  named `SecurityError`, in Chromium, Firefox and WebKit.
- FR-8: Under `@media print` the element's canvas shall be hidden.
- FR-9: `src` mode shall behave as before: every existing unit and e2e test passes unchanged.
- FR-11 Pieces: the origin shall split the shuffled cells into `pieces` files (default 8; 1 gives a
  single file). The pieces together hold every cell exactly once, in order; no piece holds more than
  `ceil(n / pieces)` tiles, and each has its own signed link. The element shall load all pieces
  without CORS and draw each tile from its piece. A manifest whose pieces leave a gap, overlap, or
  don't add up to the tile count shall fire `cav-error`.
- FR-10 (T3 ceiling): a Node script given only a manifest and the signed image URL shall be able to
  rebuild the image to within 1 dB of the baseline's PSNR against the source. This test is
  expected to pass; it documents what the scheme does not protect.

## 5. Non-Functional Requirements

- NFR-1 Size: the scrambled JPEGs together shall be at most 40% larger than the baseline on the
  grainy test fixture with the default 8 pieces (30% was the single-file budget; A-11). Measured
  with 8 pieces: +34% grainy fixture, +19% real photo, +83% flat poster art. Measured on other content and reported, not gated: +15% on a real photo, +64% on flat
  poster art (§6 A-10). The original goal of 15% holds for photos only.
- NFR-2 Time: scrambling 1280×840 on the origin shall take under 250 ms (median of 3). Unshuffling
  in the browser shall take under 50 ms (median of 5).
- NFR-3 Weight: the `cavimg` ESM bundle shall stay under 6 KB minified (uncompressed) with no
  runtime dependencies.
- NFR-4 Leak: the bytes of the image response, decoded, shall score PSNR < 15 dB against the source.

## 6. Assumptions

- A-1 JPEG through `sharp` (mozjpeg, quality 82, `chromaSubsampling: '4:2:0'`), for both the
  scrambled image and the NFR-1 baseline. WebP's intra prediction crosses macroblocks, so seams
  would be worse.
- A-2 Keyed permutation, not encryption. The request asked to "encrypt" with a hash secret. Real
  encryption puts the plain bytes in JS memory and an untainted canvas, which reopens #7 and #15.
  The permutation hides the file from T1 and T2 only, and the docs say so.
- A-3 Default cell 48 px (tile 46 px): 532 tiles for 1280×840. Superseded the first choice of 32 px
  tiles with no gutter after A-10. A 32 px cell gives 1,204 tiles at +3% more bytes; 48 keeps the
  photo case at the original 15%.
- A-4 The seed reaches the browser. It changes every epoch; image URLs expire after 60 s by default,
  so saved and shared links go dead (T2). Neither stops T3.
- A-5 Two local origins (`127.0.0.1` and `localhost` on different ports) stand in for the page host
  and the image origin.
- A-6 GitHub Issues is the tracker (user's choice).
- A-7 The manifest is served by the image origin with an allowlisted
  `Access-Control-Allow-Origin`; the image route sends none. This resolves the manifest/CORS
  contradiction the Outsider raised.
- A-11 Pieces (added after the first build, at the user's request): the jigsaw is split into 8
  files by default so no single response holds more than an eighth of the tiles. Measured total
  bytes against one scrambled file: +3% (4 pieces), +6% (8), +18% (32), about +200% (one file per
  tile, from per-file headers and worse compression). As built, 8 pieces against a plain JPEG:
  +34% grainy, +19% photo, +83% flat art (one file: +27%, +15%, +65%). Splitting the *bytes* of one file and joining
  them in JS was rejected: script-assembled bytes become a same-origin blob, which leaves the
  canvas readable and reopens #7 and #15. Decoy tiles and drawing pieces as they arrive are left
  for later. Not re-councilled: the change is narrow and its cost was measured before building.
- A-10 Found while building: with no gutter, Chromium and Firefox (whose JPEG decoder matches
  sharp's exactly) blend 4:2:0 colour across each tile edge with whichever tile happens to sit next
  to it in the shuffled file. The seam band dropped to 30.9 dB and a faint grid was visible on
  gradients; on flat poster art the whole image lost 7 dB. WebKit was unaffected. Measured fixes,
  PSNR against the source vs a plain JPEG's: a 1 px replicated gutter inside 16-aligned cells
  matched plain JPEG within 0 to 2 dB on all three test images; 4:4:4 at q72 matched on two of three
  but lost 2 dB on the photo; 4:4:4 at q82 cost 2.4× the bytes. The gutter is the default; its cost
  is bytes (NFR-1).
- A-9 Found while building: on the grainy test fixture a plain q82 JPEG scores 34.2 dB against the
  raw source, so a 35 dB bar against the raw source fails with no scrambling at all. FR-6 and FR-10
  compare with the plain-JPEG baseline instead, as the Contrarian proposed. A-10 then showed that
  comparing pixels with the baseline penalises any layout that moves where JPEG artifacts fall, so
  FR-6 compares both renderings with the source instead.
- A-8 The element keeps the unshuffled canvas as its draw source, not an `ImageBitmap`, so taint
  doesn't depend on how each browser handles `createImageBitmap` on a tainted canvas.

Council edits:

| Lens | Edit | Taken? |
|---|---|---|
| Contrarian | Add a T3 rebuild test and record that it succeeds | Yes, FR-10 |
| Contrarian | Seam-local metric, not only global PSNR | Yes, FR-6 |
| Contrarian | Bind requests to Origin/Referer or single-use tokens | Partly. Allowlisted origin on the manifest and expiring signed image URLs (FR-4); single-use tokens rejected because they break caching and a T3 script forges headers anyway |
| Contrarian | Shuffling will cost > 15% in bytes | Refuted by the spike (≤ 1.7%) |
| First Principles | Ask "is it worth shipping" | Yes, as the attacker table in §1 with a pass/fail per tier |
| First Principles | Phase 1 throwaway experiment first | Already done as the spike in §3 |
| First Principles | Defer HMAC, epochs and signing | No: T2 (saved links, hotlinking) needs them |
| First Principles | Test 16, 32 and 64 px tiles | Yes, in the spike |
| Expansionist | `v` field, client refuses unknown | Yes, FR-4 |
| Expansionist | `viewer` term, `fmt` and `kid` fields | No: speculative; three of five peer reviewers called it gold-plating. `v` covers a later change |
| Expansionist | Epoch in the image URL | Yes, in the URL format |
| Outsider | Glossary and the cited threat rows inline | Yes, §1 |
| Outsider | Which origin serves the manifest; what `sig` covers | Yes, A-7 and the glossary |
| Outsider | Define the PSNR reference | Yes, FR-6 |
| Executor | Integer PRNG and a golden vector | Yes, FR-2 |
| Executor | 4:2:0 and the same settings for the baseline | Yes, A-1 |
| Executor | Screenshot at DPR 1 and exact size; `SecurityError` by name; no `crossorigin` | Yes, FR-5, FR-6, FR-7 |
| Peer review | Attacker never defined | Yes, §1 table |
| Peer review | Taint is only cited, not checked across browsers | Yes, FR-7 runs in three engines |
| Peer review | Hotlinking the image URL | Yes, FR-4 tests the image route too |
| Peer review | Accessibility | Unchanged: `role="img"` and `aria-label` from `alt` already apply in manifest mode |

## 7. Success Criteria

The PoC **proves** the idea if one automated run of the two-origin demo in Chromium, Firefox and
WebKit shows all of these:
- The image response decodes to a different picture (NFR-4).
- The element shows the source (FR-6).
- `toDataURL` and `getImageData` throw `SecurityError` (FR-7).
- Bad, expired or foreign-origin requests get 403 (FR-4).
- The canvas doesn't print (FR-8).
- The scrambled file stays within its byte budget and the timings hold (NFR-1, NFR-2).
- The T3 rebuild still works (FR-10), so the docs claim nothing beyond T1 and T2.

It **disproves** the idea if the unshuffled picture can't stay within 1 dB of a plain JPEG
(FR-6) at any cell size, or if any of the three engines leaves the canvas readable.

## 8. Council Review

- **Agrees:** the seed and permutation reach the client, so the scheme can't stop someone who reads
  the code (Contrarian, First Principles, and three peer reviewers). The PSNR and screenshot
  measurement was underspecified (Executor, Outsider, Contrarian).
- **Clashes:** First Principles wanted HMAC, epochs and signing deferred; the Expansionist wanted
  more fields now. The spec keeps signing, because without it T2 wins by saving a link, and takes
  only `v` from the Expansionist.
- **Blind spots:** only the peer review found that no attacker was defined (four of five reviewers),
  that image URLs could be hotlinked, and that taint was assumed rather than tested per browser.
- **Verdict:** the question narrows to T1 and T2, and T3's success becomes a recorded test. The
  attacker table, the per-engine taint checks and the seam metric are what make the PoC able to
  fail.
- **First move:** `packages/cavimg/src/permutation.ts` with the golden-vector test (FR-2).
- **Pieces (A-11):** added after the council, without a second one; see A-11 for why.
- **After the build:** the seam check the council asked for found a real defect in two of three
  engines (§6 A-10). The fix (gutters) and its cost (bytes) are now part of the spec.
