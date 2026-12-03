import type { Language } from '@/lib/i18n';
import type { ColorVariant } from '@/lib/colorVariants';

export type DeviceShape = 'round' | 'rect';

export type DeviceBrand = 'amazfit' | 'garmin';

export interface Device {
  id: string;
  brand: DeviceBrand;
  name: string;
  screen: string;
  width: number;
  height: number;
  shape: DeviceShape;
  cornerRadius?: number;
  /** Device display name in the Zepp OS toolchain (zeus -t), when different from name */
  zeppName?: string;
  /** Connect IQ product id (manifest.xml <iq:product id>), Garmin devices only */
  ciqProduct?: string;
}

export type DataSource =
  | 'hour'
  | 'hour12'
  | 'minute'
  | 'second'
  | 'ampm'
  | 'dayNumber'
  | 'dayName'
  | 'month'
  | 'monthName'
  | 'year'
  | 'heartRate'
  | 'steps'
  | 'battery'
  | 'calories'
  | 'distance'
  | 'weather'
  | 'weatherMin'
  | 'weatherMax'
  | 'humidity'
  | 'uvIndex'
  | 'pai'
  | 'spo2'
  | 'stress'
  | 'standHours'
  | 'sleepScore'
  | 'sleepDuration'
  | 'floors'
  | 'stepsGoal'
  | 'sunrise'
  | 'sunset'
  | 'forecastDay'
  | 'forecastHigh'
  | 'forecastLow';

export type HandKind = 'hour' | 'minute' | 'second';
export type HandStyle = 'classic' | 'sword' | 'thin';

/** Live value an element's rotation can continuously track */
export type RotationSource = HandKind | 'weekday' | 'monthday' | 'battery';

export type ComplicationKind =
  | 'heartRate'
  | 'steps'
  | 'battery'
  | 'calories'
  | 'weather'
  | 'date'
  | 'distance';

export interface ShadowSpec {
  id: string;
  offsetX: number;
  offsetY: number;
  blur: number;
  spread: number;
  color: string;
  opacity: number;
  inner: boolean;
}

export interface BevelSpec {
  /** 'bevel' = raised out of the face, 'emboss' = pressed into it (highlight/shade swapped) */
  style: 'bevel' | 'emboss';
  /** How far the highlight/shade bands reach into the shape, in px */
  depth: number;
  /** Softness of the bands, in px */
  blur: number;
  /** Direction the light comes from, degrees clockwise from the top (315 = top-left) */
  angle: number;
  highlightColor: string;
  highlightOpacity: number;
  shadowColor: string;
  shadowOpacity: number;
}

export interface ElementBase {
  id: string;
  name: string;
  /** Center position in canvas units */
  x: number;
  y: number;
  width: number;
  height: number;
  /** Degrees, user-set offset (added on top of any live rotation below) */
  rotation: number;
  opacity: number;
  visible: boolean;
  locked: boolean;
  /** Continuously rotates the element to track a live value (ignored on hand elements, which use `hand` instead) */
  rotateWith?: RotationSource;
  /**
   * Rotate counterclockwise as the value grows — for dial artwork whose scale
   * increases counterclockwise, or meshing gears. Time sources (hour/minute/
   * second) honor it on Garmin only (Zepp exports them as native pointers).
   */
  rotateReverse?: boolean;
  /**
   * Speed multiplier for the live rotation (default 1) — e.g. a small gear
   * meshing with a big one turns teethBig/teethSmall times faster. Garmin and
   * the editor only; Zepp time pointers ignore it.
   */
  rotateRatio?: number;
  /**
   * Only advance every N seconds (e.g. 2 or 3): the live angle is taken from
   * the time floored to a multiple of N seconds, and hour/minute/second
   * sources then include the seconds (so even an hour wheel visibly steps).
   * Garmin and the editor only.
   */
  rotateStepSeconds?: number;
  /** rotateWith === 'hour' only: jump hour-to-hour instead of sweeping smoothly with the minutes */
  rotateSteppedHour?: boolean;
  /** Rotation pivot as a fraction of the box (each axis may fall outside 0–1); defaults to the center (0.5, 0.5) */
  pivotX?: number;
  pivotY?: number;
  /** Element to pivot around instead of pivotX/pivotY, when set (uses the target's center) */
  pivotTargetId?: string;
  /**
   * Garmin only: name of a user-configurable complication slot. number /
   * progressBar / icon elements sharing a slot name switch data source
   * together from the watch face's settings (on the watch or in the Connect IQ
   * app); the element's own source is the default.
   */
  slot?: string;
  /** Mirrors the element's own rendered content left-right/top-bottom, independent of rotation */
  flipX?: boolean;
  flipY?: boolean;
  /** Stacked drop-shadows, rendered back-to-front (array order) */
  shadows?: ShadowSpec[];
  /** Bevel/emboss edge lighting, rendered as a pair of inner shadows on top of `shadows` */
  bevel?: BevelSpec;
}

export interface ComplicationElement extends ElementBase {
  type: 'complication';
  kind: ComplicationKind;
  accentColor: string;
  /** Fallback color/font/scale for both texts (value/label overrides win) */
  textColor: string;
  fontFamily: string;
  textScale?: number;
  showRing: boolean;
  showIcon: boolean;
  showLabel: boolean;
  /** Value text (or day number on the date card) */
  valueColor?: string;
  valueFont?: string;
  valueScale?: number;
  valueDx?: number;
  valueDy?: number;
  /** Title/label text (or weekday on the date card) */
  labelColor?: string;
  labelFont?: string;
  labelScale?: number;
  labelDx?: number;
  labelDy?: number;
}

export interface HandElement extends ElementBase {
  type: 'hand';
  hand: HandKind;
  style: HandStyle;
  color: string;
  accentColor: string;
  showCap: boolean;
  /** Hour hand only: jump hour-to-hour instead of sweeping smoothly with the minutes */
  steppedHour?: boolean;
}

export type TimeFormat = 'HH:mm' | 'hh:mm' | 'HH:mm:ss' | 'hh:mm:ss';

export interface DigitalTimeElement extends ElementBase {
  type: 'digitalTime';
  format: TimeFormat;
  showAmPm: boolean;
  fontFamily: string;
  fontWeight: number;
  /** Fill paint; 'none' = unfilled (outline-only text via stroke) */
  color: string;
  letterSpacing: number;
  strokeColor?: string;
  /** 0 or unset = no stroke */
  strokeWidth?: number;
}

export interface TextElement extends ElementBase {
  type: 'text';
  text: string;
  fontFamily: string;
  fontWeight: number;
  /** Fill paint; 'none' = unfilled (outline-only text via stroke) */
  color: string;
  letterSpacing: number;
  uppercase: boolean;
  strokeColor?: string;
  /** 0 or unset = no stroke */
  strokeWidth?: number;
}

export interface NumberElement extends ElementBase {
  type: 'number';
  source: DataSource;
  fontFamily: string;
  fontWeight: number;
  /** Fill paint; 'none' = unfilled (outline-only text via stroke) */
  color: string;
  letterSpacing: number;
  showUnit: boolean;
  strokeColor?: string;
  /** 0 or unset = no stroke */
  strokeWidth?: number;
  /**
   * Only meaningful when source is 'weather': render as a Zepp OS TEXT_IMG
   * widget bound natively to the device's live current-temperature data
   * type, instead of the usual sensor-polled TEXT widget (which has no true
   * "current temperature" reading and falls back to a diurnal high/low
   * approximation). Uses digit-sprite images generated from fontFamily.
   */
  nativeWeather?: boolean;
  /** Forecast sources (forecastDay/High/Low): 0 = today, 1 = tomorrow, … up to 6 */
  dayOffset?: number;
}

export type WeatherCondition =
  | 'sunny'
  | 'partly'
  | 'cloudy'
  | 'rain'
  | 'showers'
  | 'storm'
  | 'snow'
  | 'fog'
  | 'wind'
  | 'night'
  | 'partlyNight';

export interface WeatherIconElement extends ElementBase {
  type: 'weatherIcon';
  color: string;
  /** 'live' follows the watch's weather; any other value pins a fixed condition */
  condition: WeatherCondition | 'live';
  /** With condition 'live': 0 = today's forecast icon, 1 = tomorrow, … up to 6 */
  dayOffset?: number;
}

export interface IconElement extends ElementBase {
  type: 'icon';
  /** Font Awesome icon name (or legacy built-in key) */
  icon: string;
  /** Fill paint; 'none' = unfilled (outline-only icon via stroke) */
  color: string;
  /** Font Awesome SVG path data (viewBox `iconWidth` × 512); legacy elements omit it */
  iconPath?: string;
  iconWidth?: number;
  strokeColor?: string;
  /** Outline width in on-canvas px (compensated for the glyph's internal scale); 0 or unset = no stroke */
  strokeWidth?: number;
}

export interface ProgressBarElement extends ElementBase {
  type: 'progressBar';
  variant: 'linear' | 'circular';
  source: DataSource;
  trackColor: string;
  fillColor: string;
  thickness: number;
  /** Circular: arc cap (round/butt). Linear: legacy full-pill shortcut, superseded by cornerRadius when set. */
  rounded: boolean;
  /** Linear only: numeric corner radius in px. Undefined falls back to `rounded` (0 or thickness/2). */
  cornerRadius?: number;
  /** Linear only: draw as N discrete blocks that fill left-to-right instead of one continuous bar. */
  segmented?: boolean;
  /** Linear + segmented only: number of blocks (default 5). */
  segmentCount?: number;
  /** Linear + segmented only: gap between blocks in px (default 4). */
  segmentGap?: number;
  /** Circular only: degrees, 0 = 12 o'clock */
  startAngle: number;
  sweep: number;
  /** Circular only: fill from the end of the arc back toward the start (counterclockwise) */
  reverse?: boolean;
  showValue: boolean;
  fontFamily: string;
  /** Multiplier applied to the value text size (default 1) */
  textScale?: number;
}

export interface TickMarksElement extends ElementBase {
  type: 'tickMarks';
  count: number;
  majorEvery: number;
  shape: 'line' | 'dot' | 'rect';
  /** Tick fill; 'none' = unfilled (outline-only via stroke; dot/rect shapes only) */
  color: string;
  majorColor: string;
  /** Outline around ticks (dot/rect shapes) and labels; 0 or unset = no stroke */
  strokeColor?: string;
  strokeWidth?: number;
  length: number;
  majorLength: number;
  thickness: number;
  /** Thickness of major ticks; falls back to `thickness` when unset */
  majorThickness?: number;
  /** Corner rounding for 'rect' shaped ticks — 0 = sharp, thickness/2 = pill */
  cornerRadius?: number;
  /** How the ticks are arranged: around a circle (default) or a rounded-rectangle track */
  layout?: 'circle' | 'rect';
  /** Corner rounding of the rectangular arrangement track (layout: 'rect' only) */
  pathCornerRadius?: number;
  /** Draw the tick lines/dots (default true; the Labels preset turns this off) */
  showTicks?: boolean;
  showNumbers: boolean;
  fontFamily: string;
  /** Font weight (400 regular, 700 bold, 900 black, etc. — depends on the font). Default 600. */
  numberWeight?: number;
  numberColor: string;
  /** Multiplier applied to the label size (default 1) */
  numberScale?: number;
  /** How many labels ring the circle (default 12) */
  numberCount?: number;
  /** Increment between adjacent numbers — ignored once `labels` is set */
  numberStep?: number;
  /** Show 0 at the 12 o'clock position instead of the full value (count × step) — ignored once `labels` is set */
  zeroAtTop?: boolean;
  /**
   * Custom per-position text (e.g. day names) that replaces the generated
   * numbers. Cycles with modulo if shorter than `numberCount`; falls back to
   * the numeric sequence above when empty/unset.
   */
  labels?: string[];
  /**
   * Auto-generates the ring text — localized weekday names (7 positions,
   * Monday at top, matching the weekday rotator) or day-of-month numbers
   * (31 positions, 1 at top, matching the monthday rotator). Overrides
   * `labels` and the numeric fields while set.
   */
  dayMode?: 'weekday' | 'monthday';
  /**
   * Rotate each label to follow the ring's curve (tangent to the circle at
   * its position) instead of staying upright. Bottom-half labels are flipped
   * 180° so they stay readable instead of rendering upside down.
   */
  curveLabels?: boolean;
}

export type ShapeKind = 'circle' | 'rectangle' | 'polygon';

export interface ShapeElement extends ElementBase {
  type: 'shape';
  shapeKind: ShapeKind;
  /** Polygon only: number of sides, 3 (triangle) to 12 */
  sides?: number;
  /** Rectangle: corner radius. Polygon: vertex rounding. Ignored for circle. */
  cornerRadius?: number;
  fill: string;
  strokeColor?: string;
  /** 0 or unset = no stroke */
  strokeWidth?: number;
}

export type ImageFit = 'contain' | 'cover' | 'stretch';

export interface ImageElement extends ElementBase {
  type: 'image';
  assetId: string;
  src: string;
  fit: ImageFit;
}

export type WatchElement =
  | ComplicationElement
  | HandElement
  | DigitalTimeElement
  | TextElement
  | NumberElement
  | IconElement
  | WeatherIconElement
  | ProgressBarElement
  | TickMarksElement
  | ImageElement
  | ShapeElement;

export type ElementType = WatchElement['type'];

export interface AssetItem {
  id: string;
  name: string;
  src: string;
}

/** User-uploaded TTF/OTF font, embedded as a data URL */
export interface CustomFontItem {
  id: string;
  family: string;
  src: string;
}

export type EditorMode = 'normal' | 'aod';

/** A named color swatch. Any color field can bind to one — editing the swatch updates every bound field. */
export interface ThemeColor {
  id: string;
  name: string;
  color: string;
}

export interface WatchfaceProject {
  id: string;
  name: string;
  deviceId: string;
  backgroundColor: string;
  aodBackgroundColor: string;
  normal: WatchElement[];
  aod: WatchElement[];
  assets: AssetItem[];
  /** Optional for projects saved before custom fonts existed */
  fonts?: CustomFontItem[];
  /** Optional for projects saved before themes existed */
  theme?: ThemeColor[];
  /** Maps a binding key ("el:<elementId>:<propKey>" or "bg:normal"/"bg:aod") to a theme color id */
  themeBindings?: Record<string, string>;
  /** Language for day/month names (dayName, monthName, date complication). Undefined = English. */
  language?: Language;
  /** Daily step target used for step-progress fractions and the "stepsGoal" data source. Undefined = 10000. */
  stepsGoal?: number;
  /** Garmin only: extra color variants the wearer can pick in settings (the design itself is variant 0) */
  colorVariants?: ColorVariant[];
  /** Garmin only: settings name of the design's own colors (default "Original") */
  colorVariantBaseName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSummary {
  id: string;
  name: string;
  deviceId: string;
  updatedAt: string;
  thumbnail?: string;
  /** Full design data — present for locally stored projects, used for live previews */
  project?: WatchfaceProject;
}

export interface LiveData {
  now: Date;
  heartRate: number;
  steps: number;
  battery: number;
  calories: number;
  distance: number;
  weatherTemp: number;
  weatherTempMin: number;
  weatherTempMax: number;
  weatherCondition: WeatherCondition;
  humidity: number;
  uvIndex: number;
  pai: number;
  spo2: number;
  stress: number;
  standHours: number;
  sleepScore: number;
  /** Total sleep in minutes */
  sleepMinutes: number;
  floors: number;
  /** Today's sunrise / sunset, minutes after midnight */
  sunriseMinutes: number;
  sunsetMinutes: number;
  /** Daily forecast, index 0 = today */
  forecast?: { condition: WeatherCondition; high: number; low: number }[];
  /** Past days as remembered on the watch, index 0 = yesterday (negative day offsets) */
  forecastPast?: { condition: WeatherCondition; high: number; low: number }[];
  /** Language for dayName/monthName lookups. Undefined = English. */
  language?: Language;
  /** Daily step target (project.stepsGoal). Undefined = 10000. */
  stepsGoal?: number;
}
