import { zipSync, strToU8 } from 'fflate';
import type { DataSource, LiveData, WatchElement, WatchfaceProject } from '@/types/watchface';
import { getDevice } from '@/data/devices';
import { WEATHER_CONDITIONS } from '@/data/icons';
import { PREVIEW_DATA } from '@/store/liveDataStore';
import { resolvePivot } from '@/lib/geometry';
import { slugify } from '@/lib/download';
import { hasPartialShadowSupport, supportsShadow } from '@/lib/elementClassification';
import { DEFAULT_LANGUAGE, MONTH_NAMES, WEEKDAY_NAMES } from '@/lib/i18n';
import { sourceValue } from '@/lib/time';
import { WatchfaceSVG } from '@/components/watchface/WatchfaceSVG';
import { ElementRenderer, FONT_HEIGHT_RATIO } from '@/components/watchface/renderers';
import { ShadowDefs, effectiveShadows, shadowFilterMargin } from '@/components/watchface/shadows';
import { resolveElementGradients } from '@/components/watchface/gradientDefs';
import { cropTransparent, litFraction, recolorPng, renderGlyphSet, renderNodeToPng } from '@/export/zepp/rasterize';
import { filterColor } from '@/lib/colorVariants';
import {
  complicationSource,
  cssToZeppColor,
  isBaked,
  isHandLike,
  isLiveWeather,
} from '@/export/zepp/generator';
import { APP_MC, SETTINGS_MC, VIEW_MC } from './runtime';
import { SLOT_OPTIONS, collectSlots, iconPathOf, settingsResources } from './slots';

export interface GarminExportResult {
  zip: Uint8Array;
  filename: string;
  warnings: string[];
  /** Fraction (0–1) of screen pixels lit by the AOD design, null when there is no AOD layout */
  aodLit: number | null;
}

/** Garmin AMOLED low-power rule: at most 10% of the pixels may be lit */
export const AOD_LIT_LIMIT = 0.1;

/** Reference to a compiled bitmap resource (emitted as `Rez.Drawables.<id>`) */
interface Rez {
  rez: string;
}

type McValue = number | string | boolean | null | Rez | McValue[] | { [k: string]: McValue };

/** Serializes a JSON-like value as a Monkey C literal. */
function mc(v: McValue): string {
  if (v === null) return 'null';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return '0';
    return Number.isInteger(v) ? String(v) : String(Math.round(v * 1000) / 1000);
  }
  if (typeof v === 'string') return `"${v.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
  if (Array.isArray(v)) return `[${v.map(mc).join(', ')}]`;
  if ('rez' in v && typeof v.rez === 'string') return `Rez.Drawables.${v.rez}`;
  const entries = Object.entries(v as Record<string, McValue>);
  return `{${entries.map(([k, val]) => `${mc(k)} => ${mc(val)}`).join(', ')}}`;
}

const hex = (css: string) => '#' + cssToZeppColor(css).toString(16).padStart(6, '0');

/** Glyphs a live text may ever need — digits, "--" fallback and the source's own symbols. */
function charsFor(source: DataSource, showUnit: boolean, data: LiveData, language: keyof typeof WEEKDAY_NAMES) {
  const info = sourceValue(source, data);
  let extra = info.value + (showUnit ? info.unit : '');
  if (source === 'battery' || source === 'spo2' || source === 'humidity') extra += '%';
  if (source.startsWith('weather')) extra += '°';
  if (source === 'distance') extra += '.';
  if (source === 'sleepDuration' || source === 'sunrise' || source === 'sunset') extra += ':';
  if (source === 'standHours') extra += '/';
  if (source === 'dayName') extra += WEEKDAY_NAMES[language].join('');
  if (source === 'monthName') extra += MONTH_NAMES[language].join('');
  if (source === 'ampm') extra += 'AMP';
  return [...new Set('0123456789-' + extra)].join('');
}

async function projectAppId(projectId: string): Promise<string> {
  // Stable per project, so re-exports update the same app on the watch.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`sylar:${projectId}`));
  return [...new Uint8Array(digest).slice(0, 16)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const xmlEscape = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export async function generateGarminProject(
  project: WatchfaceProject,
  onProgress: (step: string) => void,
): Promise<GarminExportResult> {
  const warnings: string[] = [];
  const device = getDevice(project.deviceId);
  if (device.brand !== 'garmin' || !device.ciqProduct) {
    throw new Error(`${device.name} is not a Garmin device`);
  }
  const language = project.language ?? DEFAULT_LANGUAGE;
  const previewData: LiveData = { ...PREVIEW_DATA, language, stepsGoal: project.stepsGoal ?? 10000 };
  const files: Record<string, Uint8Array> = {};
  const bitmaps: { id: string; file: string }[] = [];

  const addBitmap = (id: string, png: Uint8Array): Rez => {
    const file = `${id}.png`;
    files[`resources/drawables/${file}`] = png;
    bitmaps.push({ id, file });
    return { rez: id };
  };

  const slots = collectSlots([...project.normal, ...project.aod], warnings);
  const slotKey = (el: WatchElement) => (el.slot ? slots.get(el.slot.trim())?.key ?? null : null);

  let bgIndex = 0;
  let textIndex = 0;
  let handIndex = 0;
  let wxIndex = 0;
  let slotIconIndex = 0;

  /** Live text drawn from pre-rendered glyph sprites (pixel-faithful to the editor's font). */
  const glyphText = async (opts: {
    cx: number;
    cy: number;
    boxH: number;
    fontSize: number;
    fontFamily: string;
    fontWeight: number;
    color: string;
    stroke?: { color: string; width: number };
    spacing: number;
    angle: number;
    time?: { twelve: boolean; seconds: boolean; ampm: boolean };
    source?: DataSource;
    showUnit?: boolean;
    slot?: string | null;
  }) => {
    const chars = opts.time
      ? [...new Set('0123456789:' + (opts.time.ampm ? ' AMP' : ''))].join('')
      : opts.slot
        ? [...new Set([opts.source!, ...SLOT_OPTIONS.map((o) => o.source)].map((src) => charsFor(src, !!opts.showUnit, previewData, language)).join(''))].join('')
        : charsFor(opts.source!, !!opts.showUnit, previewData, language);
    const h = Math.max(1, Math.round(opts.boxH));
    const fill = opts.color === 'none' ? 'rgba(0,0,0,0)' : hex(opts.color);
    const set = await renderGlyphSet(chars, h, opts.fontFamily, opts.fontWeight, opts.fontSize, fill, opts.stroke);
    const idx = textIndex++;
    const ids = set.pngs.map((png, i) => addBitmap(`t${idx}_${i}`, png));
    return {
      k: 'text',
      tk: opts.time ? 'time' : 'src',
      src: opts.source ?? '',
      slot: opts.slot ?? null,
      unit: !!opts.showUnit,
      tw: !!opts.time?.twelve,
      sec: !!opts.time?.seconds,
      ampm: !!opts.time?.ampm,
      cx: Math.round(opts.cx),
      cy: Math.round(opts.cy),
      h,
      ang: ((opts.angle % 360) + 360) % 360,
      chars,
      b: ids,
      adv: set.adv,
      pad: set.pad,
      sp: opts.spacing,
    };
  };

  const strokeOf = (el: { strokeColor?: string; strokeWidth?: number }) =>
    el.strokeColor && (el.strokeWidth ?? 0) > 0 ? { color: hex(el.strokeColor), width: el.strokeWidth! } : undefined;

  /** Renders one element on its own, centered in a w×h PNG (hands, rotators, weather icons). */
  const renderIsolated = async (el: WatchElement, w: number, h: number, override?: Partial<WatchElement>) => {
    const shadows = effectiveShadows(el);
    const flip = el.flipX || el.flipY ? ` scale(${el.flipX ? -1 : 1} ${el.flipY ? -1 : 1})` : '';
    const { el: resolvedEl, defs: gradientDefs } = resolveElementGradients(el);
    return renderNodeToPng(
      <svg viewBox={`0 0 ${w} ${h}`} width={w} height={h} xmlns="http://www.w3.org/2000/svg">
        <g
          transform={`translate(${w / 2} ${h / 2})${flip}`}
          opacity={el.opacity}
          filter={shadows ? 'url(#iso-shadow)' : undefined}
        >
          {(shadows || gradientDefs.length > 0) && (
            <defs>
              {shadows ? <ShadowDefs id="iso-shadow" shadows={shadows} /> : null}
              {gradientDefs}
            </defs>
          )}
          <ElementRenderer el={{ ...resolvedEl, ...override } as WatchElement} data={previewData} />
        </g>
      </svg>,
      w,
      h,
    );
  };

  const buildLayers = async (elements: WatchElement[], aod: boolean, bgColor: string) => {
    const layers: McValue[] = [];
    let segment: WatchElement[] = [];
    let first = true;

    const flush = async (force: boolean) => {
      if (segment.length === 0 && !force) return;
      onProgress(aod ? 'Rendering AOD layers' : 'Rendering layers');
      const png = await renderNodeToPng(
        <WatchfaceSVG
          device={device}
          elements={segment}
          background={first ? bgColor : 'transparent'}
          data={previewData}
          width={device.width}
          staticOnly
        />,
        device.width,
        device.height,
      );
      // overlay segments are mostly transparent: keep only their content box
      const cut = first ? { png, x: 0, y: 0 } : await cropTransparent(png);
      layers.push({ k: 'bg', b: addBitmap(`bg${bgIndex++}`, cut.png), x: cut.x, y: cut.y });
      first = false;
      segment = [];
    };

    for (const el of elements) {
      if (!el.visible) continue;

      if (isHandLike(el)) {
        await flush(first);
        const source = el.type === 'hand' ? el.hand : el.rotateWith;
        if (!source) continue;
        if (el.type === 'digitalTime' || el.type === 'number' || el.type === 'weatherIcon') {
          warnings.push(`"${el.name}" rotates with a live value, so its own content is baked showing the preview value.`);
        }
        onProgress(`Rendering ${source} hand`);
        const margin = Math.ceil(shadowFilterMargin(effectiveShadows(el)));
        const w = Math.max(2, Math.round(el.width)) + margin * 2;
        const h = Math.max(2, Math.round(el.height)) + margin * 2;
        const png = await renderIsolated(el, w, h);
        const world = resolvePivot(el, elements);
        const stepped = source === 'hour' && (el.type === 'hand' ? el.steppedHour : el.rotateSteppedHour);
        layers.push({
          k: 'hand',
          src: stepped ? 'hourStep' : source,
          b: addBitmap(`h${handIndex++}`, png),
          cx: Math.round(world.x),
          cy: Math.round(world.y),
          px: Math.round(w / 2 + (world.x - el.x)),
          py: Math.round(h / 2 + (world.y - el.y)),
          off: el.rotation,
          rev: !!el.rotateReverse,
          ratio: el.rotateRatio ?? 1,
          step: el.type === 'hand' ? 0 : (el.rotateStepSeconds ?? 0),
        });
        continue;
      }

      if (isLiveWeather(el) && el.type === 'weatherIcon') {
        await flush(first);
        onProgress('Rendering weather icons');
        const margin = Math.ceil(shadowFilterMargin(effectiveShadows(el)));
        const w = Math.round(el.width) + margin * 2;
        const h = Math.round(el.height) + margin * 2;
        const idx = wxIndex++;
        const ids: Rez[] = [];
        for (const [i, cond] of WEATHER_CONDITIONS.entries()) {
          const png = await renderIsolated(el, w, h, { condition: cond.value } as Partial<WatchElement>);
          ids.push(addBitmap(`w${idx}_${i}`, png));
        }
        layers.push({ k: 'wx', x: Math.round(el.x - w / 2), y: Math.round(el.y - h / 2), b: ids });
        continue;
      }

      if (el.type === 'digitalTime') {
        await flush(first);
        const twelve = el.format.startsWith('hh');
        layers.push(
          await glyphText({
            cx: el.x,
            cy: el.y,
            boxH: el.height,
            fontSize: el.height * FONT_HEIGHT_RATIO,
            fontFamily: el.fontFamily,
            fontWeight: el.fontWeight,
            color: el.color,
            stroke: strokeOf(el),
            spacing: el.letterSpacing ?? 0,
            angle: el.rotation,
            time: { twelve, seconds: el.format.endsWith('ss'), ampm: el.showAmPm && twelve },
          }),
        );
        continue;
      }

      if (el.type === 'number') {
        await flush(first);
        if (el.source === 'standHours' || el.source === 'sleepScore' || el.source === 'sleepDuration') {
          warnings.push(`"${el.name}" shows ${el.source}, which Garmin doesn't expose to watch faces — it will read "--".`);
        } else if (el.source === 'pai') {
          warnings.push(`"${el.name}" shows PAI — Garmin has no PAI, so it shows weekly intensity minutes instead.`);
        }
        layers.push(
          await glyphText({
            cx: el.x,
            cy: el.y,
            boxH: el.height,
            fontSize: el.height * FONT_HEIGHT_RATIO,
            fontFamily: el.fontFamily,
            fontWeight: el.fontWeight,
            color: el.color,
            stroke: strokeOf(el),
            spacing: el.letterSpacing ?? 0,
            angle: el.rotation,
            source: el.source,
            showUnit: el.showUnit,
            slot: slotKey(el),
          }),
        );
        continue;
      }

      if (el.type === 'complication') {
        if (isBaked(el)) segment.push(el);
        await flush(first);
        const s = Math.min(el.width, el.height);
        const valueColor = el.valueColor ?? el.textColor;
        const valueFont = el.valueFont ?? el.fontFamily;
        const valueScale = el.valueScale ?? el.textScale ?? 1;
        if (el.kind === 'date') {
          const h = s * 0.92;
          const headerH = h * 0.32;
          const labelScale = el.labelScale ?? el.textScale ?? 1;
          layers.push(
            await glyphText({
              cx: el.x + (el.labelDx ?? 0),
              cy: el.y - h / 2 + headerH / 2 + (el.labelDy ?? 0),
              boxH: headerH,
              fontSize: h * 0.17 * labelScale,
              fontFamily: el.labelFont ?? el.fontFamily,
              fontWeight: 600,
              color: el.labelColor ?? el.accentColor,
              spacing: 0,
              angle: 0,
              source: 'dayName',
            }),
          );
          layers.push(
            await glyphText({
              cx: el.x + (el.valueDx ?? 0),
              cy: el.y + headerH / 2 + h * 0.02 + (el.valueDy ?? 0),
              boxH: h - headerH,
              fontSize: h * 0.4 * valueScale,
              fontFamily: valueFont,
              fontWeight: 700,
              color: valueColor,
              spacing: 0,
              angle: 0,
              source: 'dayNumber',
            }),
          );
        } else {
          const valueSize = s * 0.24 * valueScale;
          layers.push(
            await glyphText({
              cx: el.x + (el.valueDx ?? 0),
              cy: el.y + s * 0.035 + (el.valueDy ?? 0),
              boxH: valueSize * 1.4,
              fontSize: valueSize,
              fontFamily: valueFont,
              fontWeight: 700,
              color: valueColor,
              spacing: 0,
              angle: 0,
              source: complicationSource(el.kind),
            }),
          );
          if (el.showRing) {
            const ringW = Math.max(2, s * 0.055);
            layers.push({
              k: 'arc',
              cx: Math.round(el.x),
              cy: Math.round(el.y),
              r: Math.round(s / 2 - ringW / 2 - 1),
              w: Math.round(ringW),
              c: cssToZeppColor(el.accentColor),
              st: 0,
              sw: 360,
              src: complicationSource(el.kind),
              rnd: true,
            });
          }
        }
        continue;
      }

      if (el.type === 'progressBar') {
        if (isBaked(el)) segment.push(el);
        await flush(first);
        if (el.variant === 'circular') {
          const r = Math.min(el.width, el.height) / 2 - el.thickness / 2;
          layers.push({
            k: 'arc',
            cx: Math.round(el.x),
            cy: Math.round(el.y),
            r: Math.round(r),
            w: Math.round(el.thickness),
            c: cssToZeppColor(el.fillColor),
            st: el.startAngle,
            sw: Math.max(10, Math.min(360, el.sweep)),
            src: el.source,
            slot: slotKey(el),
            rnd: el.rounded,
            rev: !!el.reverse,
          });
          if (el.showValue) {
            const size = r * 0.42 * (el.textScale ?? 1);
            layers.push(
              await glyphText({
                cx: el.x,
                cy: el.y,
                boxH: size * 1.4,
                fontSize: size,
                fontFamily: el.fontFamily,
                fontWeight: 700,
                color: el.fillColor,
                spacing: 0,
                angle: 0,
                source: el.source,
                slot: slotKey(el),
              }),
            );
          }
        } else {
          const t = Math.min(el.thickness, el.height);
          const radius = el.cornerRadius ?? (el.rounded ? t / 2 : 0);
          const n = el.segmented ? Math.max(1, Math.round(el.segmentCount ?? 5)) : 1;
          const gap = el.segmented ? (el.segmentGap ?? 4) : 0;
          const segW = Math.max(1, (el.width - gap * (n - 1)) / n);
          layers.push({
            k: 'bar',
            x: Math.round(el.x - el.width / 2),
            y: Math.round(el.y - t / 2),
            w: Math.round(segW),
            h: Math.round(t),
            r: Math.round(Math.min(radius, segW / 2, t / 2)),
            c: cssToZeppColor(el.fillColor),
            src: el.source,
            slot: slotKey(el),
            n,
            gap: Math.round(gap),
          });
          if (el.rotation !== 0) {
            warnings.push(`"${el.name}" rotation is ignored — linear bars export axis-aligned.`);
          }
        }
        continue;
      }

      if (el.type === 'icon' && slotKey(el)) {
        await flush(first);
        onProgress('Rendering slot icons');
        const margin = Math.ceil(shadowFilterMargin(effectiveShadows(el)));
        const w = Math.max(2, Math.round(el.width)) + margin * 2;
        const h = Math.max(2, Math.round(el.height)) + margin * 2;
        const idx = slotIconIndex++;
        const ids: Rez[] = [];
        for (const [i, opt] of SLOT_OPTIONS.entries()) {
          const png = await renderIsolated(el, w, h, { ...iconPathOf(opt.icon), icon: opt.icon.iconName } as Partial<WatchElement>);
          ids.push(addBitmap(`s${idx}_${i}`, png));
        }
        layers.push({ k: 'sicon', slot: slotKey(el), x: Math.round(el.x - w / 2), y: Math.round(el.y - h / 2), b: ids });
        continue;
      }

      // Everything else is fully static and baked (icon, text, ticks, shape, image).
      segment.push(el);
    }
    await flush(first);
    return layers;
  };

  const hasAod = project.aod.length > 0;
  const normalLayers = await buildLayers(project.normal, false, project.backgroundColor);
  const aodLayers = hasAod ? await buildLayers(project.aod, true, project.aodBackgroundColor) : [];
  if (!hasAod) {
    warnings.push(
      'No Always-On design: with "Always on" enabled the watch shows a black screen in low-power mode. Add an AOD layout to show something there.',
    );
  }

  // Measure the AOD the way the watch sees it: any non-black pixel counts as lit.
  let aodLit: number | null = null;
  if (hasAod) {
    onProgress('Measuring Always-On pixels');
    const aodPng = await renderNodeToPng(
      <WatchfaceSVG
        device={device}
        elements={project.aod}
        background={project.aodBackgroundColor}
        data={previewData}
        width={device.width}
      />,
      device.width,
      device.height,
    );
    aodLit = await litFraction(aodPng, device.shape === 'round');
    if (aodLit > AOD_LIT_LIMIT) {
      warnings.push(
        `Always-On lights ${(aodLit * 100).toFixed(1)}% of the screen — over Garmin's 10% limit, so the watch will blank it. Use thinner outlines, dimmer colors or fewer elements.`,
      );
    }
  }

  for (const el of [...project.normal, ...project.aod]) {
    if (!el.shadows?.length && !el.flipX && !el.flipY) continue;
    if (hasPartialShadowSupport(el)) {
      warnings.push(`"${el.name}": shadow/flip only applies to its static parts, not the live fill/value.`);
    } else if (!supportsShadow(el)) {
      warnings.push(`"${el.name}": shadow/flip isn't applied to live text.`);
    }
  }

  onProgress('Rendering launcher icon');
  const icon = await renderNodeToPng(
    <WatchfaceSVG
      device={device}
      elements={project.normal}
      background={project.backgroundColor}
      data={previewData}
      width={65}
    />,
    65,
    Math.round((65 * device.height) / device.width),
  );
  addBitmap('LauncherIcon', icon);

  /* ----------------------------- color variants ---------------------------- */
  // Every bitmap is re-tinted once per variant; natively drawn colors (arcs,
  // bars) become one color per variant. The watch picks by the "theme" setting.
  const variants = project.colorVariants ?? [];
  const themeNames = [project.colorVariantBaseName?.trim() || 'Original', ...variants.map((v) => v.name)];
  const variantMap: string[] = [];
  if (variants.length) {
    const base = bitmaps.filter((b) => b.id !== 'LauncherIcon');
    for (const [n, b] of base.entries()) {
      onProgress(`Tinting color variants (${n + 1}/${base.length})`);
      const src = files[`resources/drawables/${b.file}`];
      const ids: string[] = [];
      for (const [k, v] of variants.entries()) {
        const id = `${b.id}_v${k + 1}`;
        addBitmap(id, await recolorPng(src, v));
        ids.push(`Rez.Drawables.${id}`);
      }
      variantMap.push(`Rez.Drawables.${b.id} => [${ids.join(', ')}]`);
    }
    for (const l of [...normalLayers, ...aodLayers] as Record<string, McValue>[]) {
      if ((l.k === 'arc' || l.k === 'bar') && typeof l.c === 'number') {
        const c = l.c;
        l.c = [c, ...variants.map((v) => filterColor(c, v))];
      }
    }
  }

  onProgress('Generating code');
  const specMc = `import Toybox.Lang;

// Generated by Sylar Watchface Studio — layer lists for ${project.name.replace(/\n/g, ' ')}
module SylarSpec {
    const STEPS_GOAL = ${project.stepsGoal ?? 10000};

    function week() {
        return ${mc(WEEKDAY_NAMES[language])};
    }

    function months() {
        return ${mc(MONTH_NAMES[language])};
    }

    const OPTION_COUNT = ${SLOT_OPTIONS.length};
    const THEME_COUNT = ${themeNames.length};

    function themeNames() {
        return ${mc(themeNames)};
    }

    // base bitmap -> its color-variant bitmaps
    function variants() {
        return {${variantMap.length ? '\n            ' + variantMap.join(',\n            ') + '\n        ' : ''}};
    }

    // configurable complication slots: [propertyKey, title, default option]
    function slots() {
        return ${mc([...slots.values()].map((sl) => [sl.key, sl.name, sl.def]))};
    }

    function options() {
        return ${mc(SLOT_OPTIONS.map((o) => o.source))};
    }

    function optionLabels() {
        return ${mc(SLOT_OPTIONS.map((o) => o.label))};
    }

    function layers() {
        return [
            ${normalLayers.map(mc).join(',\n            ')}
        ];
    }

    function aodLayers() {
        return [
            ${aodLayers.map(mc).join(',\n            ')}
        ];
    }
}
`;

  const appId = await projectAppId(project.id);
  const manifest = `<?xml version="1.0"?>
<iq:manifest version="3" xmlns:iq="http://www.garmin.com/xml/connectiq">
    <iq:application id="${appId}" type="watchface" name="@Strings.AppName" entry="SylarApp" launcherIcon="@Drawables.LauncherIcon" minApiLevel="3.2.0">
        <iq:products>
            <iq:product id="${device.ciqProduct}"/>
        </iq:products>
        <iq:permissions>
            <iq:uses-permission id="SensorHistory"/>
        </iq:permissions>
        <iq:languages>
            <iq:language>eng</iq:language>
        </iq:languages>
        <iq:barrels/>
    </iq:application>
</iq:manifest>
`;

  const drawablesXml = `<drawables>
${bitmaps.map((b) => `    <bitmap id="${b.id}" filename="${b.file}" automaticPalette="false" packingFormat="png"/>`).join('\n')}
</drawables>
`;
  const slotRes = settingsResources([...slots.values()], themeNames);
  const stringsXml = `<strings>
    <string id="AppName">${xmlEscape(project.name)}</string>
${slotRes.strings.length ? slotRes.strings.join('\n') + '\n' : ''}</strings>
`;
  if (slots.size || themeNames.length > 1) {
    files['resources/settings/properties.xml'] = strToU8(slotRes.properties);
    files['resources/settings/settings.xml'] = strToU8(slotRes.settings);
  }
  const jungle = `project.manifest = manifest.xml
project.typecheck = 0
`;

  const readme = `# ${project.name} — Garmin Connect IQ watch face

Generated by Sylar Watchface Studio for ${device.name} (${device.width}×${device.height}, product \`${device.ciqProduct}\`).

## Build

1. Install the Connect IQ SDK Manager (developer.garmin.com/connect-iq/sdk), download the
   latest SDK and the **${device.name}** device, and install Java 17+.
2. Create a developer key once (VS Code: "Monkey C: Generate a Developer Key", or
   \`openssl genrsa -out key.pem 4096 && openssl pkcs8 -topk8 -inform PEM -outform DER -in key.pem -out developer_key.der -nocrypt\`).
3. Build:
   \`\`\`
   monkeyc -f monkey.jungle -d ${device.ciqProduct} -y developer_key.der -o bin/sylar.prg
   \`\`\`
   Or open this folder in VS Code with the Monkey C extension and use "Run" to try it in the simulator.

## Install on the watch

Connect the watch by USB and copy \`bin/sylar.prg\` into \`GARMIN/APPS/\`. Unplug — the face appears in
the watch-face list. (Phone installs only work through the Connect IQ Store.)

## How it works

- Static layers are baked into \`resources/drawables/bg*.png\` at device resolution.
- Live values (time, date, heart rate, steps, battery, weather, …) are drawn in \`onUpdate\` from
  pre-rendered glyph images, so they keep the editor's fonts. Hands rotate with \`drawBitmap2\`.
- Low-power (AMOLED Always-On) draws the AOD layout once a minute.
${slots.size ? `- Configurable complications (${[...slots.values()].map((sl) => sl.name).join(', ')}): on the watch, long-press the face → Customize/Settings → Complications; or in the Connect IQ app (store installs).` : ''}
${warnings.length ? `\n## Export warnings\n\n${warnings.map((w) => `- ${w}`).join('\n')}\n` : ''}`;

  files['manifest.xml'] = strToU8(manifest);
  files['monkey.jungle'] = strToU8(jungle);
  files['resources/drawables/drawables.xml'] = strToU8(drawablesXml);
  files['resources/strings/strings.xml'] = strToU8(stringsXml);
  files['source/SylarApp.mc'] = strToU8(APP_MC);
  files['source/SylarView.mc'] = strToU8(VIEW_MC);
  files['source/SylarSpec.mc'] = strToU8(specMc);
  files['source/SylarSettings.mc'] = strToU8(SETTINGS_MC);
  files['README.md'] = strToU8(readme);

  onProgress('Zipping');
  const zip = zipSync(files, { level: 6 });
  return { zip, filename: `${slugify(project.name)}-connectiq.zip`, warnings, aodLit };
}
