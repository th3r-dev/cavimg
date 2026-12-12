# Report: cavimg scrambled delivery

**Answer to the PoC question ([SRS §1](SRS.md)):** yes for a casual user (T1) and a naive scraper
(T2). With `manifest` mode, the Network tab shows 8 files, each an eighth of a shuffled grid;
scripts can't read the canvas in Chromium, Firefox or WebKit; saved, tampered and swapped links
are refused; and the picture looks the same as a plain JPEG. The cost is bytes: +19% on a photo,
up to +83% on flat artwork.
A developer who reads the code (T3) still gets the picture, and a test proves it.

## Requirements

| Req | Result | Evidence |
|---|---|---|
| FR-1 scramble layout | Pass | T-6 to T-8 |
| FR-2 shared permutation | Pass | Golden vectors from an independent Python reference; same output in Node and all three engines (T-1 to T-5) |
| FR-3 keyed seed | Pass | T-9, T-10 |
| FR-4 manifest allowlist, signed links, `v` check | Pass | T-11 to T-17 |
| FR-5 no CORS on the image | Pass | T-18, T-19; the image request carries no `Origin` header |
| FR-6 looks like a plain JPEG | Pass | All three engines: 34.2 dB vs 34.2 dB for the plain JPEG; tile edges 34.4 vs 34.2 dB (T-20) |
| FR-7 canvas unreadable | Pass | `SecurityError` for `toDataURL` and `getImageData` in Chromium, Firefox and WebKit (T-23) |
| FR-8 no printing | Pass | T-24, T-25 |
| FR-9 `src` mode unchanged | Pass | All 30 original unit tests and both original e2e tests pass |
| FR-10 T3 ceiling | Pass (by design) | A Node script rebuilds the picture from all 8 pieces as well as a plain JPEG (T-27) |
| FR-11 pieces | Pass | 532 tiles in 8 pieces of at most 67, in order; each piece under 20% of the picture's area, own signed link, no CORS; bad piece lists fire `cav-error` (T-33 to T-37) |
| NFR-1 bytes ≤ 1.40× (grainy fixture, 8 pieces) | Pass | 1.34×. Reported, not gated: +19% real photo, +83% flat art |
| NFR-2 time | Pass | Scramble about 100–130 ms; unscramble 0.9 ms (Chromium), 2.0 ms (Firefox), under 1 ms (WebKit, whose timer is coarse) |
| NFR-3 bundle | Pass | 5,882 bytes minified (was 3,615), no runtime dependencies |
| NFR-4 leak | Pass | Wire file decodes to PSNR < 15 dB against the source (T-32) |

Totals: 56 unit tests in `cavimg`, 24 in `cavimg-origin`, 20 e2e runs over three engines (4
server-side checks run once, in Chromium).

## What building it changed

- **The seam check found a real defect.** With tiles shuffled edge to edge, Chromium and Firefox
  blend 4:2:0 colour across every tile edge with whatever tile sits next to it in the shuffled
  file. That left a faint grid on gradients and cost 7 dB on flat artwork. WebKit was unaffected.
  A 1 px gutter of repeated edge pixels in each 16-aligned cell fixed it in every engine. The
  gutter is where the extra bytes come from. Measurements are in [SRS §6 A-10](SRS.md).
- **The quality bar moved.** A 35 dB bar against the raw source failed even for a plain JPEG of
  the grainy fixture (34.2 dB), and comparing pixels with the plain JPEG penalised layouts that
  move JPEG artifacts without adding any. FR-6 now compares both renderings with the source.
- **The original 15% byte goal holds for photos only.** NFR-1 states the measured budget instead.
- **Pieces came after the first build** (A-11). Splitting into 8 files costs about 4 more points of
  bytes on a photo and 9 on flat art, and adds 8 requests. Splitting the bytes of one file instead
  was rejected: script-joined bytes would leave the canvas readable.

## Assumptions to confirm (SRS §6)

- Keyed shuffle, not encryption (A-2). Encryption would leave the canvas readable.
- Cell 48 px, tile 46 px, 532 tiles for 1280×840 (A-3). A 32 px cell gives 1,204 tiles for about 3%
  more bytes.
- The seed changes every hour; image links expire after 60 s (A-4).
- The manifest is served by the image origin, with CORS only for allowlisted pages (A-7).

## Not proven, and what a full build needs

- **Screenshots (#8):** still Cannot. Per-viewer forensic watermarks are the next step.
- **Determined developers (T3):** out of scope by design.
- **Production origin:** the scramble cache is an unbounded in-memory map (marked in the code). It
  needs an LRU or a CDN in front (the image URL already carries the epoch, so edge caches key
  correctly), plus rate limiting, bot detection and a real secret from the environment.
- **Progressive drawing and decoy tiles:** pieces are drawn once all have arrived, and there are
  no fake tiles yet (A-11).
- **Formats:** JPEG only. WebP and AVIF predict across blocks and would need their own seam study.
- **Release:** `cavimg-origin` is private and unpublished; `manifest` mode is undocumented in the
  README until it is released.
