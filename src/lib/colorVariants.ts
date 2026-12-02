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

export const cssFilterOf = (v: ColorVariant): string =>
  `hue-rotate(${v.hue}deg) saturate(${v.saturate}) brightness(${v.brightness})`;

type M3 = number[][];
const mul = (a: M3, b: M3): M3 => a.map((r) => [0, 1, 2].map((j) => r[0] * b[0][j] + r[1] * b[1][j] + r[2] * b[2][j]));

/** Same math as the CSS filter functions (W3C Filter Effects), for solid colors drawn natively. */
function matrixOf(v: ColorVariant): M3 {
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
  const b = v.brightness;
  const bri: M3 = [[b, 0, 0], [0, b, 0], [0, 0, b]];
  // applied in order hue -> saturate -> brightness
  return mul(bri, mul(sat, hue));
}

/** 0xRRGGBB through the variant transform */
export function filterColor(rgb: number, v: ColorVariant): number {
  const m = matrixOf(v);
  const ch = [(rgb >> 16) & 255, (rgb >> 8) & 255, rgb & 255];
  const out = m.map((r) => Math.max(0, Math.min(255, Math.round(r[0] * ch[0] + r[1] * ch[1] + r[2] * ch[2]))));
  return (out[0] << 16) | (out[1] << 8) | out[2];
}
