# cavimg — Client-Side Copy Threat Matrix

`cavimg` makes an image harder to copy. This page lists every way a visitor can still get the
picture, and what cavimg does about each one in its two modes:

- **`src` mode** (`<cav-img src="…">`): the image is drawn to a canvas in the browser. No server
  changes are needed.
- **`manifest` mode** (`<cav-img manifest="…">`, experimental): an image origin running
  `cavimg-origin` sends the picture as a keyed jigsaw (tiles shuffled with an order derived from a
  server secret) behind signed links that expire. The element puts the tiles back on a canvas the
  browser won't let scripts read. Spec, council review and tests:
  [`docs/poc/scrambled-delivery/`](poc/scrambled-delivery/SRS.md).

Legend: **Blocks** = the casual path fails · **Raises bar** = harder, still doable · **Cannot** =
out of reach of any web page. Test IDs refer to the
[test plan](poc/scrambled-delivery/TEST_PLAN.md).

| # | Copy vector | `src` mode | `manifest` mode | Notes |
|---|---|---|---|---|
| 1 | Right-click "Save image as…" | **Blocks** | **Blocks** | `contextmenu` is cancelled on the canvas; there is no `<img>` to save. |
| 2 | Drag the image to the desktop or another app | **Blocks** | **Blocks** | `draggable=false` and `dragstart` cancelled. |
| 3 | URL in the Elements panel | **Blocks** | **Blocks** | `src` or `manifest` is removed from the DOM after load. |
| 4 | Copy image (browser context action) | **Blocks** | **Blocks** | Same as #1. |
| 5 | View source, "Save page as" | **Raises bar** | **Blocks** | In `manifest` mode the source only holds the manifest URL; the origin answers only allowlisted page origins (T-12), so a saved copy of the page loads nothing. |
| 6 | **Network tab** (save the file from DevTools) | **Cannot** | **Blocks** | The file on the wire is the shuffled grid, a different picture (T-32, PSNR < 15 dB against the source). |
| 7 | `canvas.toDataURL()` / `toBlob()` in the console | **Cannot** | **Blocks** | The scrambled image is cross-origin without CORS, so the canvas is tainted: `SecurityError` in Chromium, Firefox and WebKit (T-23). |
| 8 | OS or browser **screenshot**, screen recording | **Cannot** | **Cannot** | Outside the page. A screenshot is a re-capture at screen size, never the original file. Next step: per-viewer forensic watermarks. |
| 9 | Print, "Save as PDF" | **Blocks** | **Blocks** | The canvas is hidden under `@media print` in both modes (T-24, T-25). |
| 10 | Image-downloader extensions | **Raises bar** | **Raises bar** | Ones that scan `<img>` or read canvases get nothing or the jigsaw. Extensions that capture the visible tab are the same as #8. |
| 11 | JavaScript disabled | **Raises bar** | **Raises bar** | Nothing renders, so there is nothing to take. |
| 12 | Accessibility tree, screen readers | **Blocks (as image)** | **Blocks (as image)** | `role="img"` plus `aria-label` from `alt`; no pixels through accessibility APIs. |
| 13 | CSS `background-image` sniffing | **Blocks** | **Blocks** | No background images are used. |
| 14 | Scraping, `wget`, headless browsers | **Cannot** | **Raises bar** | Signed image links expire after 60 s and refuse tampering (T-14, T-17); a fetched file is the jigsaw; a headless page can't read the canvas (#7). A bot can still screenshot (#8), and a developer can rebuild the picture (below). |
| 15 | `getImageData()` pixel read | **Cannot** | **Blocks** | Same taint as #7 (T-23). |

## Who still gets the picture

`manifest` mode is obfuscation, not encryption. The browser has to receive the order the tiles go
back in, so **someone who reads cavimg's code can fetch the manifest and the file and put the tiles
back themselves**. Test T-27 does exactly that in a few lines of Node and gets the full picture
back. cavimg makes no claim against that person, or against screenshots (#8). Use it to stop
casual saving and naive scraping, never to protect images that must stay private.

## What manifest mode costs

- **Bytes:** each tile carries a 1 px gutter so browsers don't blend colour across shuffled
  neighbours. On the tests' grainy photo the file is up to 30% bigger than a plain JPEG; measured
  +15% on a real photo and +64% on flat poster art.
- **Quality:** the same as a plain JPEG at the same settings, overall and at tile edges, in all
  three engines (T-20).
- **Time:** about 100–130 ms to scramble a 1280×840 image on the origin, cached per image per hour;
  under 5 ms to put it back in the browser (T-29, T-30).
- **Weight:** the browser bundle grows from 3.6 KB to 5.5 KB minified, still with no dependencies
  (T-31).

## CORS caveat (`src` mode)

`src` mode loads images with `crossOrigin="anonymous"`, so images from hosts **without** permissive
CORS headers fail to load and fire `cav-error`. Host your images with CORS enabled, or on the same
origin. `manifest` mode is the opposite: the origin must **not** send CORS headers on the image, and
it sends them on the manifest only for allowlisted page origins.
