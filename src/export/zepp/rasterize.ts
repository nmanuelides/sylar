import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { toPng, getFontEmbedCSS } from 'html-to-image';
import { loadedFontFamilies } from '@/data/fonts';
import { recolorImageData, type ColorVariant } from '@/lib/colorVariants';

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const base64 = dataUrl.slice(dataUrl.indexOf(',') + 1);
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

// html-to-image's own used-font detector only walks HTMLElement children
// (see its embed-webfonts.js), so it never enters an SVG subtree — every
// element we bake (SVGTextElement etc.) is invisible to it, and it silently
// skips embedding any font, leaving baked text to fall back to a default
// font. Work around it by probing with a plain HTMLElement whose own
// font-family lists every family loaded this session — the detector reads
// the root node's own style directly, no traversal needed — then reuse the
// resulting (already base64-embedded) CSS for every bake in this session.
let embedCacheKey = '';
let embedCache: Promise<string> | null = null;
function getEmbeddedFontCSS(): Promise<string> {
  const key = loadedFontFamilies().join('|');
  if (!key) return Promise.resolve('');
  if (!embedCache || key !== embedCacheKey) {
    embedCacheKey = key;
    const probe = document.createElement('div');
    probe.style.position = 'fixed';
    probe.style.opacity = '0';
    probe.style.pointerEvents = 'none';
    probe.style.fontFamily = loadedFontFamilies()
      .map((f) => `"${f}"`)
      .join(', ');
    document.body.appendChild(probe);
    embedCache = getFontEmbedCSS(probe).finally(() => probe.remove());
  }
  return embedCache;
}

/**
 * Renders a single character directly onto a <canvas> and returns PNG bytes.
 * Used instead of renderNodeToPng for single-glyph digit sprites: baking text
 * via an SVG-as-image (html-to-image's approach — serialize to a data: URI,
 * draw it as an <img>) never picks up embedded custom webfonts here, for any
 * font, even with the embedding fixes above — the <img>'s internal font
 * parsing races its own decode() and consistently loses. Canvas 2D text
 * reads straight from the main document's `document.fonts` (already awaited
 * ready by the caller), with no serialize/decode round-trip to race against.
 */
export async function renderGlyphToPng(
  ch: string,
  width: number,
  height: number,
  fontFamily: string,
  fontWeight: number,
  fontSize: number,
  color: string,
): Promise<Uint8Array> {
  // document.fonts.ready only covers loads already in flight — a family
  // that's never been asked to render digits/hyphen before (true for most
  // projects) may not have fetched that specific glyph subset yet. Force it.
  await document.fonts.load(`${fontWeight} 10px "${fontFamily}"`, '0123456789-').catch(() => {});
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.font = `${fontWeight} ${fontSize}px "${fontFamily}"`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(ch, width / 2, height / 2);
  return dataUrlToBytes(canvas.toDataURL('image/png'));
}

export interface GlyphSet {
  /** PNG per character, same order as the input string */
  pngs: Uint8Array[];
  /** Horizontal advance of each character (px) — used to lay glyphs out like real text */
  adv: number[];
  /** Transparent margin left of the glyph origin inside each PNG (overhang room) */
  pad: number;
}

/**
 * Renders one unrotated PNG per character, each exactly `height` tall with the
 * glyph's advance measured, so the watch runtime can lay the characters out
 * with proportional spacing and rotate them as a group (rotated live text —
 * Zepp OS TEXT widgets can't rotate, but IMG widgets can).
 */
export async function renderGlyphSet(
  chars: string,
  height: number,
  fontFamily: string,
  fontWeight: number,
  fontSize: number,
  color: string,
  stroke?: { color: string; width: number },
): Promise<GlyphSet> {
  await document.fonts.load(`${fontWeight} 10px "${fontFamily}"`, chars).catch(() => {});
  const font = `${fontWeight} ${fontSize}px "${fontFamily}"`;
  const pad = Math.ceil(fontSize * 0.15 + (stroke?.width ?? 0));
  const h = Math.max(1, Math.round(height));
  const pngs: Uint8Array[] = [];
  const adv: number[] = [];
  for (const ch of chars) {
    const measure = document.createElement('canvas').getContext('2d')!;
    measure.font = font;
    const a = measure.measureText(ch).width;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.ceil(a + pad * 2));
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.font = font;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    if (stroke && stroke.width > 0) {
      ctx.strokeStyle = stroke.color;
      ctx.lineWidth = stroke.width;
      ctx.lineJoin = 'round';
      ctx.strokeText(ch, pad, h / 2);
    }
    ctx.fillStyle = color;
    ctx.fillText(ch, pad, h / 2);
    pngs.push(dataUrlToBytes(canvas.toDataURL('image/png')));
    adv.push(Math.round(a * 100) / 100);
  }
  return { pngs, adv, pad };
}

/** 1×1 fully transparent PNG — the "empty slot" image for rotated text. */
export function blankPng(): Uint8Array {
  const c = document.createElement('canvas');
  c.width = 1;
  c.height = 1;
  return dataUrlToBytes(c.toDataURL('image/png'));
}

/**
 * Renders a React node offscreen and rasterizes it to PNG bytes at exactly
 * width × height. Used to bake watchface layers into device-resolution assets.
 */
export async function renderNodeToPng(
  node: ReactNode,
  width: number,
  height: number,
): Promise<Uint8Array> {
  const host = document.createElement('div');
  host.style.position = 'fixed';
  host.style.left = '-100000px';
  host.style.top = '0';
  document.body.appendChild(host);
  const target = document.createElement('div');
  target.style.width = `${width}px`;
  target.style.height = `${height}px`;
  host.appendChild(target);
  const root = createRoot(target);
  try {
    root.render(node);
    await document.fonts.ready;
    // let React commit + images decode
    await wait(120);
    const fontEmbedCSS = await getEmbeddedFontCSS();
    const dataUrl = await toPng(target, { width, height, pixelRatio: 1, fontEmbedCSS });
    return dataUrlToBytes(dataUrl);
  } finally {
    root.unmount();
    host.remove();
  }
}

async function toCanvas(bytes: Uint8Array): Promise<HTMLCanvasElement> {
  const bmp = await createImageBitmap(new Blob([bytes as unknown as BlobPart], { type: 'image/png' }));
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  c.getContext('2d')!.drawImage(bmp, 0, 0);
  bmp.close();
  return c;
}

/** Re-tints a PNG with a color variant (same math as the editor preview), keeping alpha. */
export async function recolorPng(bytes: Uint8Array, v: ColorVariant): Promise<Uint8Array> {
  const c = await toCanvas(bytes);
  const ctx = c.getContext('2d')!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  recolorImageData(img.data, v);
  ctx.putImageData(img, 0, 0);
  return dataUrlToBytes(c.toDataURL('image/png'));
}

/** Crops fully transparent margins; returns the offset of the kept box. */
export async function cropTransparent(bytes: Uint8Array): Promise<{ png: Uint8Array; x: number; y: number }> {
  const c = await toCanvas(bytes);
  const { width: w, height: h } = c;
  const data = c.getContext('2d')!.getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (data[(y * w + x) * 4 + 3] > 0) {
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
    }
  }
  if (x1 < 0) return { png: blankPng(), x: 0, y: 0 };
  if (x0 === 0 && y0 === 0 && x1 === w - 1 && y1 === h - 1) return { png: bytes, x: 0, y: 0 };
  const out = document.createElement('canvas');
  out.width = x1 - x0 + 1;
  out.height = y1 - y0 + 1;
  out.getContext('2d')!.drawImage(c, -x0, -y0);
  return { png: dataUrlToBytes(out.toDataURL('image/png')), x: x0, y: y0 };
}

/** Fraction of lit (non-black, non-transparent) pixels, inside the circle on round screens. */
export async function litFraction(bytes: Uint8Array, round: boolean): Promise<number> {
  const c = await toCanvas(bytes);
  const { width: w, height: h } = c;
  const data = c.getContext('2d')!.getImageData(0, 0, w, h).data;
  const cx = (w - 1) / 2, cy = (h - 1) / 2, r2 = (Math.min(w, h) / 2) ** 2;
  let lit = 0, total = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (round && (x - cx) ** 2 + (y - cy) ** 2 > r2) continue;
      total++;
      const i = (y * w + x) * 4;
      if (data[i + 3] > 0 && (data[i] > 0 || data[i + 1] > 0 || data[i + 2] > 0)) lit++;
    }
  }
  return total ? lit / total : 0;
}
