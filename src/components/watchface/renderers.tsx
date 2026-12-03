import type {
  ComplicationElement,
  DigitalTimeElement,
  HandElement,
  IconElement,
  ImageElement,
  LiveData,
  NumberElement,
  ProgressBarElement,
  ShapeElement,
  TextElement,
  TickMarksElement,
  WatchElement,
  WeatherIconElement,
} from '@/types/watchface';
import { COMPLICATION_GLYPHS, ICONS, WEATHER_GLYPHS, type Glyph } from '@/data/icons';
import {
  type BoundaryPoint,
  circleBoundaryPoint,
  clamp,
  describeArc,
  offsetAlongNormal,
  polar,
  resolvePivot,
  roundedPolygonPath,
  roundedRectBoundaryPoint,
} from '@/lib/geometry';
import { forecastAt, formatTime, handAngle, rotationSourceAngle, sourceValue } from '@/lib/time';
import { DEFAULT_LANGUAGE, WEEKDAY_NAMES } from '@/lib/i18n';
import { ShadowDefs, effectiveShadows, useShadowFilterId } from './shadows';
import { useResolvedElement } from './gradientDefs';

/** Ratio between rendered font size and element box height for text elements */
export const FONT_HEIGHT_RATIO = 0.78;

/** Renders a Font Awesome glyph centered at (0, y), scaled to `size` height. */
function GlyphIcon({ glyph, size, y, fill }: { glyph: Glyph; size: number; y: number; fill: string }) {
  const scale = size / 512;
  return (
    <g transform={`translate(0 ${y}) scale(${scale}) translate(${-glyph.width / 2} -256)`}>
      <path d={glyph.path} fill={fill} />
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Complications                                                       */
/* ------------------------------------------------------------------ */

/** Resolved per-part text settings with legacy fallbacks */
function textParts(el: ComplicationElement) {
  const base = el.textScale ?? 1;
  return {
    value: {
      color: el.valueColor ?? el.textColor,
      font: el.valueFont ?? el.fontFamily,
      scale: el.valueScale ?? base,
      dx: el.valueDx ?? 0,
      dy: el.valueDy ?? 0,
    },
    label: {
      color: el.labelColor ?? el.textColor,
      font: el.labelFont ?? el.fontFamily,
      scale: el.labelScale ?? base,
      dx: el.labelDx ?? 0,
      dy: el.labelDy ?? 0,
    },
  };
}

function DateCard({
  el,
  data,
  staticOnly,
}: {
  el: ComplicationElement;
  data: LiveData;
  staticOnly?: boolean;
}) {
  const s = Math.min(el.width, el.height);
  const { value, label } = textParts(el);
  const w = s * 0.82;
  const h = s * 0.92;
  const headerH = h * 0.32;
  return (
    <g>
      <rect
        x={-w / 2}
        y={-h / 2}
        width={w}
        height={h}
        rx={s * 0.14}
        fill="rgba(0,0,0,0.35)"
        stroke={el.accentColor}
        strokeWidth={Math.max(1.5, s * 0.02)}
      />
      <path
        d={`M ${-w / 2} ${-h / 2 + headerH} h ${w}`}
        stroke={el.accentColor}
        strokeWidth={Math.max(1, s * 0.014)}
      />
      {!staticOnly && (
        <>
          <text
            x={label.dx}
            y={-h / 2 + headerH / 2 + label.dy}
            textAnchor="middle"
            dominantBaseline="central"
            fill={el.labelColor ?? el.accentColor}
            fontFamily={label.font}
            fontWeight={600}
            fontSize={h * 0.17 * label.scale}
            letterSpacing={s * 0.01}
          >
            {WEEKDAY_NAMES[data.language ?? DEFAULT_LANGUAGE][data.now.getDay()]}
          </text>
          <text
            x={value.dx}
            y={headerH / 2 + h * 0.02 + value.dy}
            textAnchor="middle"
            dominantBaseline="central"
            fill={value.color}
            fontFamily={value.font}
            fontWeight={700}
            fontSize={h * 0.4 * value.scale}
          >
            {data.now.getDate()}
          </text>
        </>
      )}
    </g>
  );
}

function Complication({
  el,
  data,
  staticOnly,
}: {
  el: ComplicationElement;
  data: LiveData;
  staticOnly?: boolean;
}) {
  if (el.kind === 'date') return <DateCard el={el} data={data} staticOnly={staticOnly} />;
  const s = Math.min(el.width, el.height);
  const { value, label } = textParts(el);
  const source = el.kind === 'weather' ? 'weather' : el.kind;
  const info = sourceValue(source, data);
  const ringW = Math.max(2, s * 0.055);
  const r = s / 2 - ringW / 2 - 1;
  const circumference = 2 * Math.PI * r;
  const fraction = Math.max(0.02, Math.min(1, info.fraction));
  const glyph = COMPLICATION_GLYPHS[el.kind];
  return (
    <g>
      {el.showRing && (
        <>
          <circle
            r={r}
            fill="rgba(0,0,0,0.28)"
            stroke="rgba(255,255,255,0.14)"
            strokeWidth={ringW}
          />
          {!staticOnly && (
            <circle
              r={r}
              fill="none"
              stroke={el.accentColor}
              strokeWidth={ringW}
              strokeLinecap="round"
              strokeDasharray={`${circumference * fraction} ${circumference}`}
              transform="rotate(-90)"
            />
          )}
        </>
      )}
      {el.showIcon && glyph && (
        <GlyphIcon glyph={glyph} size={s * 0.2} y={-s * 0.235} fill={el.accentColor} />
      )}
      {!staticOnly && (
        <text
          x={value.dx}
          y={s * 0.035 + value.dy}
          textAnchor="middle"
          dominantBaseline="central"
          fill={value.color}
          fontFamily={value.font}
          fontWeight={700}
          fontSize={s * 0.24 * value.scale}
        >
          {info.value}
        </text>
      )}
      {el.showLabel && (
        <text
          x={label.dx}
          y={s * 0.29 + label.dy}
          textAnchor="middle"
          dominantBaseline="central"
          fill={label.color}
          opacity={el.labelColor ? 1 : 0.6}
          fontFamily={label.font}
          fontWeight={500}
          fontSize={s * 0.095 * label.scale}
          letterSpacing={s * 0.008}
        >
          {info.label}
        </text>
      )}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Hands                                                               */
/* ------------------------------------------------------------------ */

function Hand({ el }: { el: HandElement }) {
  const L = el.height / 2;
  const W = el.width;
  const tail = L * 0.22;
  let body: JSX.Element;
  switch (el.style) {
    case 'classic':
      body = (
        <>
          <path
            d={`M 0 ${-L} L ${W * 0.5} ${-L * 0.18} L ${W * 0.32} ${tail} L ${-W * 0.32} ${tail} L ${-W * 0.5} ${-L * 0.18} Z`}
            fill={el.color}
          />
          <path
            d={`M 0 ${-L * 0.92} L ${W * 0.18} ${-L * 0.2} L ${-W * 0.18} ${-L * 0.2} Z`}
            fill={el.accentColor}
          />
        </>
      );
      break;
    case 'sword':
      body = (
        <>
          <path
            fillRule="evenodd"
            d={
              `M 0 ${-L} L ${W * 0.5} ${-L * 0.68} L ${W * 0.4} ${tail} L ${-W * 0.4} ${tail} L ${-W * 0.5} ${-L * 0.68} Z ` +
              `M 0 ${-L * 0.8} L ${W * 0.2} ${-L * 0.6} L ${W * 0.16} ${tail * 0.35} L ${-W * 0.16} ${tail * 0.35} L ${-W * 0.2} ${-L * 0.6} Z`
            }
            fill={el.color}
          />
          <path
            d={`M 0 ${-L} L ${W * 0.5} ${-L * 0.68} L 0 ${-L * 0.74} L ${-W * 0.5} ${-L * 0.68} Z`}
            fill={el.accentColor}
          />
        </>
      );
      break;
    default:
      body = (
        <>
          <rect
            x={-W * 0.16}
            y={-L}
            width={W * 0.32}
            height={L + tail}
            rx={W * 0.16}
            fill={el.color}
          />
          <circle cy={tail} r={W * 0.55} fill={el.color} />
        </>
      );
  }
  return (
    <g>
      {body}
      {el.showCap && (
        <>
          <circle r={Math.max(3, W * 0.5)} fill={el.color} />
          <circle r={Math.max(1.5, W * 0.24)} fill={el.accentColor} />
        </>
      )}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Text-like                                                           */
/* ------------------------------------------------------------------ */

// paintOrder puts the stroke behind the fill so outlined glyphs keep their
// full fill weight instead of the stroke eating into it.
function strokeProps(el: { strokeColor?: string; strokeWidth?: number }) {
  return el.strokeColor && (el.strokeWidth ?? 0) > 0
    ? { stroke: el.strokeColor, strokeWidth: el.strokeWidth, paintOrder: 'stroke' as const }
    : {};
}

function DigitalTime({ el, data }: { el: DigitalTimeElement; data: LiveData }) {
  const { main, ampm } = formatTime(data.now, el.format);
  const fontSize = el.height * FONT_HEIGHT_RATIO;
  return (
    <text
      textAnchor="middle"
      dominantBaseline="central"
      fill={el.color}
      fontFamily={el.fontFamily}
      fontWeight={el.fontWeight}
      fontSize={fontSize}
      letterSpacing={el.letterSpacing}
      {...strokeProps(el)}
    >
      {main}
      {el.showAmPm && ampm && (
        <tspan fontSize={fontSize * 0.34} dx={fontSize * 0.1} dy={-fontSize * 0.18}>
          {ampm}
        </tspan>
      )}
    </text>
  );
}

function NumberText({ el, data }: { el: NumberElement; data: LiveData }) {
  const info = sourceValue(el.source, data, el.dayOffset ?? 0);
  return (
    <text
      textAnchor="middle"
      dominantBaseline="central"
      fill={el.color}
      fontFamily={el.fontFamily}
      fontWeight={el.fontWeight}
      fontSize={el.height * FONT_HEIGHT_RATIO}
      letterSpacing={el.letterSpacing}
      {...strokeProps(el)}
    >
      {info.value}
      {el.showUnit && info.unit}
    </text>
  );
}

function TextLabel({ el }: { el: TextElement }) {
  return (
    <text
      textAnchor="middle"
      dominantBaseline="central"
      fill={el.color}
      fontFamily={el.fontFamily}
      fontWeight={el.fontWeight}
      fontSize={el.height * FONT_HEIGHT_RATIO}
      letterSpacing={el.letterSpacing}
      {...strokeProps(el)}
    >
      {el.uppercase ? el.text.toUpperCase() : el.text}
    </text>
  );
}

/* ------------------------------------------------------------------ */
/* Icon / Image                                                        */
/* ------------------------------------------------------------------ */

function Icon({ el }: { el: IconElement }) {
  // The glyph is drawn inside a scale() transform, so divide the stroke width
  // by that scale to keep the slider meaning on-canvas pixels.
  const iconStroke = (scale: number) =>
    el.strokeColor && (el.strokeWidth ?? 0) > 0
      ? { stroke: el.strokeColor, strokeWidth: el.strokeWidth! / scale, paintOrder: 'stroke' as const }
      : {};
  if (el.iconPath) {
    const gw = el.iconWidth ?? 512;
    const scale = Math.min(el.width / gw, el.height / 512);
    return (
      <g transform={`scale(${scale}) translate(${-gw / 2} -256)`}>
        <path d={el.iconPath} fill={el.color} {...iconStroke(scale)} />
      </g>
    );
  }
  // Legacy built-in 24×24 icons
  const s = Math.min(el.width, el.height);
  const path = ICONS[el.icon] ?? ICONS.star;
  return (
    <g transform={`scale(${s / 24}) translate(-12 -12)`}>
      <path d={path} fill={el.color} {...iconStroke(s / 24)} />
    </g>
  );
}

function WeatherIcon({ el, data }: { el: WeatherIconElement; data: LiveData }) {
  const condition =
    el.condition === 'live'
      ? (el.dayOffset ? forecastAt(data, el.dayOffset)?.condition : undefined) ?? data.weatherCondition
      : el.condition;
  const glyph = WEATHER_GLYPHS[condition] ?? WEATHER_GLYPHS.sunny;
  const scale = Math.min(el.width / glyph.width, el.height / 512);
  return (
    <g transform={`scale(${scale}) translate(${-glyph.width / 2} -256)`}>
      <path d={glyph.path} fill={el.color} />
    </g>
  );
}

const FIT_MAP = {
  contain: 'xMidYMid meet',
  cover: 'xMidYMid slice',
  stretch: 'none',
} as const;

function ImageEl({ el }: { el: ImageElement }) {
  return (
    <image
      href={el.src}
      x={-el.width / 2}
      y={-el.height / 2}
      width={el.width}
      height={el.height}
      preserveAspectRatio={FIT_MAP[el.fit]}
    />
  );
}

/* ------------------------------------------------------------------ */
/* Progress bars                                                       */
/* ------------------------------------------------------------------ */

function ProgressBar({
  el,
  data,
  staticOnly,
}: {
  el: ProgressBarElement;
  data: LiveData;
  staticOnly?: boolean;
}) {
  const info = sourceValue(el.source, data);
  const fraction = Math.max(0, Math.min(1, info.fraction));
  const cap = el.rounded ? 'round' : 'butt';
  if (el.variant === 'linear') {
    const w = el.width;
    const t = Math.min(el.thickness, el.height);
    const radius = el.cornerRadius ?? (el.rounded ? t / 2 : 0);
    if (el.segmented) {
      const n = Math.max(1, Math.round(el.segmentCount ?? 5));
      const gap = el.segmentGap ?? 4;
      const segW = Math.max(1, (w - gap * (n - 1)) / n);
      const segRx = Math.min(radius, segW / 2, t / 2);
      return (
        <g>
          {Array.from({ length: n }, (_, i) => {
            const xi = -w / 2 + i * (segW + gap);
            const segFrac = clamp(fraction * n - i, 0, 1);
            return (
              <g key={i}>
                <rect x={xi} y={-t / 2} width={segW} height={t} rx={segRx} fill={el.trackColor} />
                {!staticOnly && segFrac > 0 && (
                  <rect
                    x={xi}
                    y={-t / 2}
                    width={Math.min(segW, Math.max(segRx * 2, segW * segFrac))}
                    height={t}
                    rx={segRx}
                    fill={el.fillColor}
                  />
                )}
              </g>
            );
          })}
        </g>
      );
    }
    return (
      <g>
        <rect x={-w / 2} y={-t / 2} width={w} height={t} rx={radius} fill={el.trackColor} />
        {!staticOnly && (
          <rect
            x={-w / 2}
            y={-t / 2}
            width={Math.max(t, w * fraction)}
            height={t}
            rx={radius}
            fill={el.fillColor}
          />
        )}
      </g>
    );
  }
  const r = Math.min(el.width, el.height) / 2 - el.thickness / 2;
  const sweep = Math.max(10, Math.min(360, el.sweep));
  const start = el.startAngle;
  return (
    <g>
      <path
        d={describeArc(0, 0, r, start, start + sweep)}
        fill="none"
        stroke={el.trackColor}
        strokeWidth={el.thickness}
        strokeLinecap={cap}
      />
      {!staticOnly && fraction > 0.005 && (
        <path
          d={
            el.reverse
              ? describeArc(0, 0, r, start + sweep * (1 - fraction), start + sweep)
              : describeArc(0, 0, r, start, start + sweep * fraction)
          }
          fill="none"
          stroke={el.fillColor}
          strokeWidth={el.thickness}
          strokeLinecap={cap}
        />
      )}
      {!staticOnly && el.showValue && (
        <text
          textAnchor="middle"
          dominantBaseline="central"
          fill={el.fillColor}
          fontFamily={el.fontFamily}
          fontWeight={700}
          fontSize={r * 0.42 * (el.textScale ?? 1)}
        >
          {info.value}
        </text>
      )}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Tick marks                                                          */
/* ------------------------------------------------------------------ */

function TickMarks({ el, data }: { el: TickMarksElement; data: LiveData }) {
  const r = Math.min(el.width, el.height) / 2;
  const showTicks = el.showTicks ?? true;
  const isRectLayout = el.layout === 'rect';
  const pathCorner = el.pathCornerRadius ?? 0;

  const boundaryAt = (t: number): BoundaryPoint =>
    isRectLayout
      ? roundedRectBoundaryPoint(el.width, el.height, pathCorner, t)
      : circleBoundaryPoint(r, t);

  const ticks: JSX.Element[] = [];
  for (let i = 0; showTicks && i < el.count; i++) {
    const bp = boundaryAt(i / el.count);
    const major = el.majorEvery > 0 && i % el.majorEvery === 0;
    const len = major ? el.majorLength : el.length;
    const color = major ? el.majorColor : el.color;
    const thickness = major ? (el.majorThickness ?? el.thickness) : el.thickness;
    if (el.shape === 'dot') {
      const c = offsetAlongNormal(bp, -len / 2);
      ticks.push(<circle key={i} cx={c.x} cy={c.y} r={thickness} fill={color} {...strokeProps(el)} />);
    } else if (el.shape === 'rect') {
      const mid = offsetAlongNormal(bp, -len / 2);
      const radius = Math.min(el.cornerRadius ?? 0, thickness / 2, len / 2);
      ticks.push(
        <g key={i} transform={`translate(${mid.x} ${mid.y}) rotate(${bp.angle})`}>
          <rect
            x={-thickness / 2}
            y={-len / 2}
            width={thickness}
            height={len}
            rx={radius}
            fill={color}
            {...strokeProps(el)}
          />
        </g>,
      );
    } else {
      const inner = offsetAlongNormal(bp, -len);
      ticks.push(
        <line
          key={i}
          x1={bp.x}
          y1={bp.y}
          x2={inner.x}
          y2={inner.y}
          stroke={color}
          strokeWidth={thickness}
          strokeLinecap="round"
        />,
      );
    }
  }
  const numbers: JSX.Element[] = [];
  if (el.showNumbers) {
    const lang = data.language ?? DEFAULT_LANGUAGE;
    // Monday-first / 1-first orderings match the weekday and monthday
    // rotators' zero-at-top conventions, so a pointer lines up with the ring.
    const dayLabels =
      el.dayMode === 'weekday'
        ? [1, 2, 3, 4, 5, 6, 0].map((d) => WEEKDAY_NAMES[lang][d])
        : el.dayMode === 'monthday'
          ? Array.from({ length: 31 }, (_, i) => String(i + 1))
          : undefined;
    const count = dayLabels
      ? dayLabels.length
      : Math.max(1, Math.round(el.numberCount ?? 12));
    const step = el.numberStep ?? 1;
    const fontSize = r * 0.16 * (el.numberScale ?? 1);
    // Without ticks the numerals hug the outer edge instead of sitting inside them
    const inset = showTicks ? el.majorLength + fontSize * 0.9 : fontSize * 0.65;
    const numberBoundaryAt = (t: number): BoundaryPoint =>
      isRectLayout
        ? roundedRectBoundaryPoint(
            Math.max(0, el.width - 2 * inset),
            Math.max(0, el.height - 2 * inset),
            Math.max(0, pathCorner - inset),
            t,
          )
        : circleBoundaryPoint(Math.max(0, r - inset), t);
    const labels = dayLabels ?? el.labels?.filter((s) => s.length > 0);
    for (let i = 0; i < count; i++) {
      const p = numberBoundaryAt(i / count);
      const value =
        labels && labels.length > 0
          ? labels[i % labels.length]
          : i === 0
            ? (el.zeroAtTop ? 0 : count * step)
            : i * step;
      // Tangent to the ring at this point; flip 180° in the bottom half so
      // labels stay upright/readable instead of rendering upside down.
      let rotation = p.angle % 360;
      if (rotation > 90 && rotation < 270) rotation -= 180;
      numbers.push(
        <text
          key={`n${i}`}
          x={p.x}
          y={p.y}
          textAnchor="middle"
          dominantBaseline="central"
          fill={el.numberColor}
          fontFamily={el.fontFamily}
          fontWeight={el.numberWeight ?? 600}
          fontSize={fontSize}
          transform={el.curveLabels ? `rotate(${rotation} ${p.x} ${p.y})` : undefined}
          {...strokeProps(el)}
        >
          {value}
        </text>,
      );
    }
  }
  return (
    <g>
      {ticks}
      {numbers}
    </g>
  );
}

/* ------------------------------------------------------------------ */
/* Shape                                                               */
/* ------------------------------------------------------------------ */

function Shape({ el }: { el: ShapeElement }) {
  const hasStroke = !!el.strokeColor && (el.strokeWidth ?? 0) > 0;
  const common = {
    fill: el.fill,
    stroke: hasStroke ? el.strokeColor : undefined,
    strokeWidth: hasStroke ? el.strokeWidth : undefined,
  };
  if (el.shapeKind === 'circle') {
    return <ellipse cx={0} cy={0} rx={el.width / 2} ry={el.height / 2} {...common} />;
  }
  if (el.shapeKind === 'rectangle') {
    const r = clamp(el.cornerRadius ?? 0, 0, Math.min(el.width, el.height) / 2);
    return (
      <rect x={-el.width / 2} y={-el.height / 2} width={el.width} height={el.height} rx={r} {...common} />
    );
  }
  const sides = clamp(Math.round(el.sides ?? 3), 3, 12);
  return <path d={roundedPolygonPath(sides, el.width, el.height, Math.max(0, el.cornerRadius ?? 0))} {...common} />;
}

/* ------------------------------------------------------------------ */
/* Dispatcher                                                          */
/* ------------------------------------------------------------------ */

export function ElementRenderer({
  el,
  data,
  staticOnly,
}: {
  el: WatchElement;
  data: LiveData;
  /** Export mode: draw only the non-live parts (tracks, chrome) of dynamic elements */
  staticOnly?: boolean;
}) {
  switch (el.type) {
    case 'complication':
      return <Complication el={el} data={data} staticOnly={staticOnly} />;
    case 'hand':
      return <Hand el={el} />;
    case 'digitalTime':
      return <DigitalTime el={el} data={data} />;
    case 'number':
      return <NumberText el={el} data={data} />;
    case 'text':
      return <TextLabel el={el} />;
    case 'icon':
      return <Icon el={el} />;
    case 'weatherIcon':
      return <WeatherIcon el={el} data={data} />;
    case 'progressBar':
      return <ProgressBar el={el} data={data} staticOnly={staticOnly} />;
    case 'tickMarks':
      return <TickMarks el={el} data={data} />;
    case 'image':
      return <ImageEl el={el} />;
    case 'shape':
      return <Shape el={el} />;
  }
}

/** Live rotation for hands and any element with `rotateWith` set (0 for everything else). */
export function elementTimeRotation(el: WatchElement, data: LiveData): number {
  if (el.type === 'hand') return handAngle(el.hand, data.now, el.hand === 'hour' && el.steppedHour);
  if (el.rotateWith) {
    const step = el.rotateStepSeconds ?? 0;
    const src = el.rotateWith;
    let base: number;
    if (step > 1 && (src === 'hour' || src === 'minute' || src === 'second')) {
      const d = data.now;
      let t = d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds();
      t -= t % step;
      base = src === 'second' ? (t % 60) * 6 : src === 'minute' ? (t % 3600) * 0.1 : (t % 43200) / 120;
    } else {
      base = rotationSourceAngle(src, data, el.rotateSteppedHour);
    }
    const angle = base * (el.rotateRatio ?? 1);
    return el.rotateReverse ? -angle : angle;
  }
  return 0;
}

/** Positions + rotates an element; hands and rotateWith elements add live rotation. */
export function ElementNode({
  el,
  data,
  staticOnly,
  allElements,
}: {
  el: WatchElement;
  data: LiveData;
  staticOnly?: boolean;
  /** Full current-mode element list, for resolving pivotTargetId. Defaults to just this element. */
  allElements?: WatchElement[];
}) {
  if (!el.visible) return null;
  const rotation = el.rotation + elementTimeRotation(el, data);
  const world = resolvePivot(el, allElements ?? [el]);
  const pivot = { x: world.x - el.x, y: world.y - el.y };
  // Filter + rotation share this <g>, so a rotated element's shadow rotates
  // with it — same as CSS `filter: drop-shadow` under a `transform`.
  const shadows = effectiveShadows(el);
  const filterId = useShadowFilterId(shadows);
  const { el: resolvedEl, defs: gradientDefs } = useResolvedElement(el);
  // Flip is applied last (innermost) so it mirrors the element's own content
  // around its own center, independent of rotation/pivot — matches "flip the
  // artwork", not "flip the pivot".
  const flip =
    el.flipX || el.flipY ? ` scale(${el.flipX ? -1 : 1} ${el.flipY ? -1 : 1})` : '';
  return (
    <g
      transform={`translate(${el.x} ${el.y}) rotate(${rotation} ${pivot.x} ${pivot.y})${flip}`}
      opacity={el.opacity}
      filter={filterId ? `url(#${filterId})` : undefined}
    >
      {(filterId || gradientDefs.length > 0) && (
        <defs>
          {filterId && <ShadowDefs id={filterId} shadows={shadows!} />}
          {gradientDefs}
        </defs>
      )}
      <ElementRenderer el={resolvedEl} data={data} staticOnly={staticOnly} />
    </g>
  );
}
