# Test plan: cavimg scrambled delivery

Every requirement in [SRS.md](SRS.md) has at least one passing case and one failing-path case. The
tests are real files; this page is the index.

- **Unit (browser lib):** `packages/cavimg/test/permutation.test.ts`, `packages/cavimg/test/manifest.test.ts`
- **Unit (origin):** `packages/cavimg-origin/test/origin.test.ts`
- **E2E, two origins, Chromium + Firefox + WebKit:** `e2e/scramble/scramble.spec.ts`, run with
  `pnpm --filter @cavimg/e2e run test:scramble`

## Test Matrix

| Test ID | Requirement | Scenario | Type | Expected Result |
|---|---|---|---|---|
| T-1 | FR-2 | Golden vectors for two seeds at n=10, and the first 8 of n=1080 | unit | Literal arrays from an independent Python reference |
| T-2 | FR-2 | n ∈ {1, 2, 1080}: every index exactly once | unit | Sorted output is 0…n-1 |
| T-3 | FR-2 | Two different seeds | unit | Different order |
| T-4 | FR-2 | Seed of wrong length, non-hex, or negative n | unit | Throws |
| T-5 | FR-2 | Same seed in Chromium, Firefox and WebKit | e2e | Same array as Node |
| T-6 | FR-1 | Image of 6×4 tiles, each a unique solid colour, scrambled | unit | Cell at k has the colour of source tile perm[k], gutter included |
| T-7 | FR-1 | 1280×840 with cell 48 | unit | 28×19 cells, output 1344×912; reported width/height stay 1280×840 |
| T-8 | FR-1 | Cell not a multiple of 16, or < 32 | unit | Throws |
| T-9 | FR-3 | Same secret, id and epoch twice | unit | Same 32-hex seed |
| T-10 | FR-3 | Next epoch; other secret; other id | unit | Different seed each time |
| T-11 | FR-4 | Manifest from an allowlisted origin | unit | 200, `Access-Control-Allow-Origin` echoes it, `v: 1`, signed `img` URL |
| T-12 | FR-4 | Manifest from another origin, or with no Origin | unit | 403 |
| T-13 | FR-4 | Image with a valid signature | unit | 200 `image/jpeg` |
| T-14 | FR-4 | Image with a tampered `sig`, a changed `exp`, or after `exp` | unit | 403 each |
| T-15 | FR-4 | Unknown image id | unit | 404 |
| T-16 | FR-4 | `<cav-img>` given a manifest with `v: 2` | unit | `cav-error`, nothing drawn |
| T-17 | FR-4 | Signed image URL fetched again after it expires (hotlink, saved link) | e2e | 403 |
| T-18 | FR-5 | Image response headers | unit + e2e | No `Access-Control-Allow-Origin` |
| T-19 | FR-5 | The `Image` the element creates | unit | `crossOrigin` empty |
| T-20 | FR-6 | Element and plain-`<img>` baseline screenshots at DPR 1, both vs source | e2e | Element within 1 dB of plain, overall and near tile edges |
| T-21 | FR-6 | Element unshuffles with one `drawImage` per tile, skipping the gutter | unit | n tile draws from inside each cell, `cav-load` fired, `manifest` attribute removed |
| T-22 | FR-6 | Manifest fetch fails or image 403 | unit | `cav-error` |
| T-23 | FR-7 | `toDataURL()` and `getImageData()` after load | e2e | Error name `SecurityError` in all three engines |
| T-24 | FR-8 | Shadow styles | unit | Contains a print rule hiding the canvas |
| T-25 | FR-8 | `emulateMedia({ media: 'print' })` | e2e | Canvas computed `visibility` is `hidden` |
| T-26 | FR-9 | Existing suites | unit + e2e | All earlier tests pass unchanged |
| T-27 | FR-10 | Node attacker with only the manifest and signed URL | unit | Rebuilds the image within 1 dB of the baseline's PSNR vs source (the documented ceiling) |
| T-28 | NFR-1 | Scrambled vs plain JPEG, same q82 and 4:2:0, grainy fixture | unit | ≤ 1.30× the bytes |
| T-29 | NFR-2 | Scramble 1280×840, median of 3 | unit | < 250 ms |
| T-30 | NFR-2 | `unscramble` in the browser, median of 5 | e2e | < 50 ms |
| T-31 | NFR-3 | `packages/cavimg/dist/index.js` size and `dependencies` | e2e | < 6,144 bytes, no runtime dependencies |
| T-32 | NFR-4 | Image response bytes decoded vs source | unit + e2e | PSNR < 15 dB |
| T-33 | FR-11 | 532 tiles in 8 pieces | unit | Pieces cover 0…531 in order, each ≤ 67 tiles, each its own JPEG and signed link |
| T-34 | FR-11 | Manifest pieces with a gap, an overlap, or the wrong total | unit | `cav-error` |
| T-35 | FR-11 | Element with two pieces | unit | Each tile drawn from its own piece and cell |
| T-36 | FR-11 | Demo page in three engines | e2e | 8 image responses, none with CORS, none holding more than its share of tiles |
| T-37 | FR-11 | One piece's link tampered or reused after expiry | unit + e2e | 403 |
