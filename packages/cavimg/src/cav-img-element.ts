import { loadImageBitmap } from './loader';
import { loadScrambled } from './scrambled';
import { drawBitmap, type DrawSource } from './render';
import { harden } from './protect';
import type { FitMode } from './types';

const FIT_MODES: readonly FitMode[] = ['contain', 'cover', 'fill'];
const SHADOW_CSS =
  ':host{display:block}canvas{display:block;width:100%;height:100%}@media print{canvas{visibility:hidden}}';

type Source = 'src' | 'manifest';

export class CavImgElement extends HTMLElement {
  static get observedAttributes(): string[] {
    return ['src', 'manifest', 'fit', 'alt'];
  }

  #canvas: HTMLCanvasElement;
  #url: string | null = null;
  #source: Source = 'src';
  #bitmap: DrawSource | null = null;
  #ro: ResizeObserver | null = null;
  #unharden: (() => void) | null = null;
  #connected = false;
  #token = 0;
  #pending = false;

  constructor() {
    super();
    const root = this.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = SHADOW_CSS;
    this.#canvas = document.createElement('canvas');
    root.append(style, this.#canvas);
  }

  get src(): string | null {
    return this.#url ?? this.getAttribute('src');
  }
  set src(value: string | null) {
    if (value == null || value === '') {
      this.#url = null;
      this.removeAttribute('src');
      return;
    }
    this.#loadFrom(value, 'src');
  }

  get fit(): FitMode {
    const value = this.getAttribute('fit');
    return FIT_MODES.includes(value as FitMode) ? (value as FitMode) : 'contain';
  }
  set fit(value: FitMode) {
    this.setAttribute('fit', value);
  }

  load(url: string): void {
    this.#loadFrom(url, 'src');
  }

  connectedCallback(): void {
    this.#connected = true;
    this.setAttribute('role', 'img');
    this.#unharden = harden(this.#canvas);
    this.#ro = new ResizeObserver(() => this.#redraw());
    this.#ro.observe(this);

    const alt = this.getAttribute('alt');
    if (alt != null) this.setAttribute('aria-label', alt);
    else this.removeAttribute('aria-label');

    if (this.#bitmap) {
      this.#redraw();
    } else if (this.#pending) {
      // A load started before connect is already in flight; it will render on resolve.
    } else if (this.#url) {
      this.#loadFrom(this.#url, this.#source);
    } else {
      const manifest = this.getAttribute('manifest');
      const src = this.getAttribute('src');
      if (manifest) this.#loadFrom(manifest, 'manifest');
      else if (src) this.#loadFrom(src, 'src');
    }
  }

  disconnectedCallback(): void {
    this.#connected = false;
    this.#ro?.disconnect();
    this.#ro = null;
    this.#unharden?.();
    this.#unharden = null;
    // Intentionally retain #url and #bitmap so reconnect redraws without a refetch.
  }

  attributeChangedCallback(name: string, _old: string | null, value: string | null): void {
    if (!this.#connected) return; // ignore initial-parse attribute sets; connectedCallback handles them
    if (name === 'src' || name === 'manifest') {
      if (value) this.#loadFrom(value, name);
    } else if (name === 'fit') {
      this.#redraw();
    } else if (name === 'alt') {
      if (value == null) this.removeAttribute('aria-label');
      else this.setAttribute('aria-label', value);
    }
  }

  #loadFrom(url: string, source: Source): void {
    this.#url = url;
    this.#source = source;
    this.#pending = true;
    const token = ++this.#token;
    const load: Promise<DrawSource> = source === 'manifest' ? loadScrambled(url) : loadImageBitmap(url);
    load
      .then((bitmap) => {
        if (token !== this.#token) {
          if ('close' in bitmap) bitmap.close?.();
          return;
        }
        this.#pending = false;
        this.#bitmap = bitmap;
        this.removeAttribute(source); // scrub the URL from the DOM; #url still holds it
        this.style.aspectRatio = `${bitmap.width} / ${bitmap.height}`;
        this.#redraw();
        this.dispatchEvent(new CustomEvent('cav-load'));
      })
      .catch(() => {
        if (token !== this.#token) return; // superseded load failed — ignore
        this.#pending = false;
        this.dispatchEvent(new CustomEvent('cav-error'));
      });
  }

  #redraw(): void {
    if (!this.#bitmap) return;
    drawBitmap({
      canvas: this.#canvas,
      bitmap: this.#bitmap,
      fit: this.fit,
      dpr: (typeof window !== 'undefined' && window.devicePixelRatio) || 1,
    });
  }
}
