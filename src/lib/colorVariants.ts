/**
 * Color variants ("themes") of a whole watch face, Garmin only: the export
 * re-renders every bitmap through a hue/saturation/brightness transform and
 * the wearer picks the variant in the watch face settings. Designed around a
 * gold base; any base works, the transform is relative.
 */
export interface ColorVariant {
  id: string;
  name: string;
  /** degrees */
  hue: number;
  saturate: number;
  brightness: number;
}

export const VARIANT_PRESETS: ColorVariant[] = [
  { id: 'rose', name: 'Rose gold', hue: -22, saturate: 0.85, brightness: 1.02 },
  { id: 'pale', name: 'Pale gold', hue: -4, saturate: 0.42, brightness: 1.12 },
  { id: 'lilac', name: 'Lilac metallic', hue: 235, saturate: 0.75, brightness: 1.05 },
  { id: 'red', name: 'Red metallic', hue: -38, saturate: 1.4, brightness: 0.95 },
];

type M3 = number[][];
const mul = (a: M3, b: M3): M3 => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));

/** Hue rotation then saturation (W3C Filter Effects matrices) — both keep neutral greys unchanged. */
function hueSatMatrix(v: ColorVariant): M3 {
  const a = (v.hue * Math.PI) / 180;
  const c = Math.cos(a), s = Math.sin(a);
  const hue: M3 = [
    [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928],
    [0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283],
    [0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072],
  ];
  const k = v.saturate;
  const sat: M3 = [
    [0.213 + 0.787 * k, 0.715 - 0.715 * k, 0.072 - 0.072 * k],
    [0.213 - 0.213 * k, 0.715 + 0.285 * k, 0.072 - 0.072 * k],
    [0.213 - 0.213 * k, 0.715 - 0.715 * k, 0.072 + 0.928 * k],
  ];
  return mul(sat, hue);
}

/*
 * Brightness only applies to colored pixels: weight = clamp(K * (chroma - T)),
 * chroma = (|R-B| + |G-B| + |R-G|) / 255 after hue/saturation. Blacks, greys,
 * mist and other neutrals keep their brightness.
 */
const CHROMA_T = 0.15;
const CHROMA_K = 2.5;
const clamp255 = (x: number) => (x < 0 ? 0 : x > 255 ? 255 : x);

function makePixel(v: ColorVariant) {
  const m = hueSatMatrix(v);
  return (r: number, g: number, b: number): [number, number, number] => {
    const R = clamp255(m[0][0] * r + m[0][1] * g + m[0][2] * b);
    const G = clamp255(m[1][0] * r + m[1][1] * g + m[1][2] * b);
    const B = clamp255(m[2][0] * r + m[2][1] * g + m[2][2] * b);
    const chroma = (Math.abs(R - B) + Math.abs(G - B) + Math.abs(R - G)) / 255;
    const w = Math.max(0, Math.min(1, CHROMA_K * (Math.min(1, chroma) - CHROMA_T)));
    const f = 1 + (v.brightness - 1) * w;
    return [clamp255(R * f), clamp255(G * f), clamp255(B * f)];
  };
}

/** 0xRRGGBB through the variant (natively drawn colors) */
export function filterColor(rgb: number, v: ColorVariant): number {
  const [r, g, b] = makePixel(v)((rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255);
  return (Math.round(r) << 16) | (Math.round(g) << 8) | Math.round(b);
}

/** In-place recolor of canvas ImageData (unpremultiplied RGBA). */
export function recolorImageData(data: Uint8ClampedArray, v: ColorVariant): void {
  const px = makePixel(v);
  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] === 0) continue;
    const [r, g, b] = px(data[i], data[i + 1], data[i + 2]);
    data[i] = r;
    data[i + 1] = g;
    data[i + 2] = b;
  }
}

/** SVG <filter> doing the same as recolorImageData, for the live canvas preview. */
export function variantFilterSvg(id: string, v: ColorVariant): string {
  const diff = (a: string) => `<feColorMatrix in="hs" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  ${a} 0 0"`;
  const pairs = ['1 0 -1', '-1 0 1', '0 1 -1', '0 -1 1', '1 -1 0', '-1 1 0'];
  const b = v.brightness;
  return `<filter id="${id}" color-interpolation-filters="sRGB" x="0" y="0" width="100%" height="100%">
  <feColorMatrix type="hueRotate" values="${v.hue}" result="h"/>
  <feColorMatrix in="h" type="saturate" values="${v.saturate}" result="hs"/>
  ${pairs.map((p, i) => `${diff(p)} result="d${i}"/>`).join('')}
  <feComposite in="d0" in2="d1" operator="arithmetic" k2="1" k3="1" result="s1"/>
  <feComposite in="s1" in2="d2" operator="arithmetic" k2="1" k3="1" result="s2"/>
  <feComposite in="s2" in2="d3" operator="arithmetic" k2="1" k3="1" result="s3"/>
  <feComposite in="s3" in2="d4" operator="arithmetic" k2="1" k3="1" result="s4"/>
  <feComposite in="s4" in2="d5" operator="arithmetic" k2="1" k3="1" result="s5"/>
  <feColorMatrix in="s5" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 ${CHROMA_K} ${-CHROMA_K * CHROMA_T}" result="m0"/>
  <feComposite in="m0" in2="SourceAlpha" operator="in" result="mask"/>
  <feComponentTransfer in="hs" result="bright"><feFuncR type="linear" slope="${b}"/><feFuncG type="linear" slope="${b}"/><feFuncB type="linear" slope="${b}"/></feComponentTransfer>
  <feComposite in="bright" in2="mask" operator="in" result="bm"/>
  <feComposite in="bm" in2="hs" operator="over"/>
</filter>`;
}
