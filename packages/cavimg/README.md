<h1><img src="https://raw.githubusercontent.com/th3r-dev/cavimg/main/brand/wordmark-light.svg" alt="cavimg" width="264" height="64"></h1>

`<cav-img>` draws an image to a `<canvas>`. The image can't be saved with a right-click or
dragged to the desktop, and its URL doesn't show in the DOM inspector. It works in any
framework and has no runtime dependencies.

It stops casual copying only. The browser still downloads the file, so anyone with DevTools
can get it.

**[Try it in your browser](https://th3r-dev.github.io/cavimg/)**

![A plain <img> opens its save menu and drags out; a <cav-img> does neither](https://raw.githubusercontent.com/th3r-dev/cavimg/main/images/showcase.gif)

![How cavimg works, in two modes. src mode, no server change: your page loads the image in memory and draws it on a canvas with the URL removed, which blocks right-click save and drag-out but not the Network tab or toDataURL. Manifest mode, with cavimg-origin: the server shuffles the image into 8 signed pieces and the element puts them back on a canvas scripts can't read, which blocks the Network tab and toDataURL but not screenshots or people who read the code.](https://raw.githubusercontent.com/th3r-dev/cavimg/main/images/how-it-works-light.svg)

## Install

```bash
npm i cavimg
```

Without a bundler: `<script src="https://cdn.jsdelivr.net/npm/cavimg"></script>`

## Use

```html
<script type="module">import 'cavimg';</script>

<cav-img src="/photo.jpg" alt="Product shot" fit="cover"></cav-img>
```

- **Next.js:** `useEffect(() => { import('cavimg').then((m) => m.defineCavImg()); }, [])`. Custom elements only exist in the browser.
- **Angular:** call `defineCavImg()` and add `CUSTOM_ELEMENTS_SCHEMA`.

## API

| Name | Kind | Does |
|---|---|---|
| `src` | attribute, property | Image URL. Removed from the DOM after load; the property still returns it. |
| `fit` | attribute, property | `contain` (default), `cover` or `fill`. |
| `alt` | attribute | Becomes `aria-label`. The element has `role="img"`. |
| `load(url)` | method | Loads a new image. |
| `cav-load`, `cav-error` | events | The image was drawn, or failed to load. |
| `renderToCanvas(canvas, url, { fit })` | function | Draws into a canvas you own. |
| `defineCavImg(tag?)` | function | Registers the element. Does nothing on the server. |

Images from another host need CORS headers, or `cav-error` fires.

## Limits

Blocks right-click save, drag-out, copy image, and the URL in the Elements panel. Can't
block the Network tab, `canvas.toDataURL()`, screenshots or headless scraping. Don't use it
for images that have to stay private.
[Threat matrix](https://github.com/th3r-dev/cavimg/blob/main/docs/threat-matrix.md)

## License

MIT © th33raphat
