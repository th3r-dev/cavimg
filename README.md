# cavimg

[![npm version](https://img.shields.io/npm/v/cavimg?logo=npm&color=cb3837)](https://www.npmjs.com/package/cavimg)
[![npm downloads](https://img.shields.io/npm/dm/cavimg)](https://www.npmjs.com/package/cavimg)
[![license](https://img.shields.io/npm/l/cavimg)](LICENSE)

`<cav-img>` draws an image to a `<canvas>`. The image can't be saved with a right-click or
dragged to the desktop, and its URL doesn't show in the DOM inspector. It works in any
framework and has no runtime dependencies.

It stops casual copying only. The browser still downloads the file, so anyone with DevTools
can get it. See [Limits](#limits).

**[Try it in your browser](https://theeraphatstudent.github.io/cavimg/)**: right-click a
plain `<img>` and a `<cav-img>` side by side.

![A plain <img> opens its save menu and drags out; a <cav-img> does neither](images/showcase.gif)

## How it works

![Six steps: the page declares a cav-img tag, the element loads the image in memory, decodes it to an ImageBitmap, draws it to a canvas, removes the src attribute and hardens the canvas. Right-click save, drag-out and the URL in the Elements panel are blocked. The Network tab, canvas.toDataURL and screenshots still work.](images/how-it-works.svg)

The image is fetched and decoded in memory, drawn to a canvas inside a shadow root, and the `src` attribute is then removed from the page. The right half of the diagram is what it can't stop; see [Limits](#limits).

## Install

```bash
npm i cavimg
```

Without a bundler:

```html
<script src="https://cdn.jsdelivr.net/npm/cavimg"></script>
```

## Use

Importing `cavimg` registers `<cav-img>`.

```html
<script type="module">import 'cavimg';</script>

<cav-img src="/photo.jpg" alt="Product shot" fit="cover"></cav-img>
```

**Next.js.** Custom elements only exist in the browser, so register it in an effect:

```tsx
'use client';
useEffect(() => {
  import('cavimg').then((m) => m.defineCavImg());
}, []);
```

**Angular.** Call `defineCavImg()` once and add `CUSTOM_ELEMENTS_SCHEMA` to the component
that uses the tag.

Working apps for all three are in [`examples/`](examples/).

## API

| Name | Kind | Does |
|---|---|---|
| `src` | attribute, property | Image URL. Removed from the DOM after load; the property still returns it. |
| `fit` | attribute, property | `contain` (default), `cover` or `fill`. |
| `alt` | attribute | Becomes `aria-label`. The element has `role="img"`. |
| `load(url)` | method | Loads a new image. |
| `cav-load`, `cav-error` | events | The image was drawn, or failed to load. |
| `renderToCanvas(canvas, url, { fit })` | function | Draws into a canvas you own. |
| `defineCavImg(tag?)` | function | Registers the element, under another tag if you pass one. Does nothing on the server. |

Images from another host need CORS headers. cavimg loads them with
`crossOrigin="anonymous"`, so a host without CORS fires `cav-error` and nothing is drawn.

## What the inspector sees

| Plain `<img>`: URL in the page | `<cav-img>`: a canvas, no `src` |
|:---:|:---:|
| ![Elements panel showing img src="https://cataas.com/cat"](images/usage-img.png) | ![Elements panel showing cav-img with a shadow root and a canvas, no src](images/usage-cavimg.png) |

The pixels are the same. The Playwright tests in [`e2e/`](e2e/) render the same picture
both ways in Vite, Next.js and Angular and save the DOM of each
([`images/dom-*.json`](images/)). After load the `<cav-img>` has no `<img>` and no `src`.

| | Plain `<img>` | `<cav-img>` |
|---|---|---|
| Vite | ![](images/before-vite.png) | ![](images/after-vite.png) |
| Next.js | ![](images/before-next.png) | ![](images/after-next.png) |
| Angular | ![](images/before-angular.png) | ![](images/after-angular.png) |

## Performance

Time from page start until each element is ready, with the same 1200×800 image, from one
Playwright run on localhost. One run is noisy, so a few milliseconds either way means
nothing.

| App | `<img>` (ms) | `<cav-img>` (ms) | Difference (ms) | JS heap |
|---|---|---|---|---|
| Vite | 30 | 29 | -1 | ~10.0 MB |
| Next.js | 33 | 31 | -2 | ~11.9 MB |
| Angular | 56 | 68 | +11 | ~10.0 MB |

The extra work is decoding to an `ImageBitmap` and drawing it, which grows with image size.
Resizing or re-mounting redraws from the cached bitmap without fetching again.

## Limits

cavimg blocks right-click save, drag-out, copy image, and the URL in the Elements panel. It
can't block the Network tab, `canvas.toDataURL()`, `getImageData()`, screenshots or
headless scraping, and neither can any other client-side canvas library. Don't use it for
images that have to stay private. Every copy path and what cavimg does about it is in the
[threat matrix](docs/threat-matrix.md).

## Development

A pnpm workspace:

```bash
pnpm install
pnpm --filter cavimg test        # unit tests
pnpm --filter cavimg build
pnpm --filter @cavimg/e2e test   # Playwright, against examples/vite
```

- `packages/cavimg`: the library
- `packages/cavimg-mcp`: an MCP server (Go) that finds `<img>` tags in a project and swaps them for `<cav-img>`
- `examples/`: Vite, Next.js and Angular apps
- `site/`: the demo page, deployed to GitHub Pages by `.github/workflows/pages.yaml`

Design notes: [project architecture](docs/project-architecture.md).

## License

MIT © th33raphat
