import type { IconDefinition } from '@fortawesome/free-solid-svg-icons';
import { faBolt } from '@fortawesome/free-solid-svg-icons/faBolt';
import { faShoePrints } from '@fortawesome/free-solid-svg-icons/faShoePrints';
import { faHeart } from '@fortawesome/free-solid-svg-icons/faHeart';
import { faFire } from '@fortawesome/free-solid-svg-icons/faFire';
import { faRoute } from '@fortawesome/free-solid-svg-icons/faRoute';
import { faStairs } from '@fortawesome/free-solid-svg-icons/faStairs';
import { faPersonRunning } from '@fortawesome/free-solid-svg-icons/faPersonRunning';
import { faBrain } from '@fortawesome/free-solid-svg-icons/faBrain';
import { faLungs } from '@fortawesome/free-solid-svg-icons/faLungs';
import { faTemperatureHalf } from '@fortawesome/free-solid-svg-icons/faTemperatureHalf';
import { faDroplet } from '@fortawesome/free-solid-svg-icons/faDroplet';
import { faSun } from '@fortawesome/free-solid-svg-icons/faSun';
import { faArrowUp } from '@fortawesome/free-solid-svg-icons/faArrowUp';
import { faMoon } from '@fortawesome/free-solid-svg-icons/faMoon';
import { faCalendarDay } from '@fortawesome/free-solid-svg-icons/faCalendarDay';
import type { DataSource, WatchElement } from '@/types/watchface';

/** What a configurable Garmin complication slot can show (order = setting value). */
export const SLOT_OPTIONS: { source: DataSource; label: string; icon: IconDefinition }[] = [
  { source: 'battery', label: 'Battery', icon: faBolt },
  { source: 'steps', label: 'Steps', icon: faShoePrints },
  { source: 'heartRate', label: 'Heart rate', icon: faHeart },
  { source: 'calories', label: 'Calories', icon: faFire },
  { source: 'distance', label: 'Distance', icon: faRoute },
  { source: 'floors', label: 'Floors', icon: faStairs },
  { source: 'pai', label: 'Intensity minutes', icon: faPersonRunning },
  { source: 'stress', label: 'Stress', icon: faBrain },
  { source: 'spo2', label: 'Pulse Ox', icon: faLungs },
  { source: 'weather', label: 'Temperature', icon: faTemperatureHalf },
  { source: 'humidity', label: 'Humidity', icon: faDroplet },
  { source: 'uvIndex', label: 'UV index', icon: faSun },
  { source: 'sunrise', label: 'Sunrise', icon: faArrowUp },
  { source: 'sunset', label: 'Sunset', icon: faMoon },
  { source: 'dayNumber', label: 'Day of month', icon: faCalendarDay },
];

export function iconPathOf(def: IconDefinition): { iconPath: string; iconWidth: number } {
  const [w, , , , p] = def.icon;
  return { iconPath: Array.isArray(p) ? p.join(' ') : p, iconWidth: w };
}

export interface Slot {
  /** Connect IQ property id, e.g. "slot_left" */
  key: string;
  name: string;
  /** Default option index */
  def: number;
}

const keyOf = (name: string) => 'slot_' + (name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'x');

/** Collects the slots used by the design (normal + AOD), defaulting to each slot's first data source. */
export function collectSlots(elements: WatchElement[], warnings: string[]): Map<string, Slot> {
  const slots = new Map<string, Slot>();
  for (const el of elements) {
    if (!el.slot || (el.type !== 'number' && el.type !== 'progressBar' && el.type !== 'icon')) continue;
    const name = el.slot.trim();
    let slot = slots.get(name);
    if (!slot) {
      slot = { key: keyOf(name), name, def: -1 };
      slots.set(name, slot);
    }
    if (slot.def < 0 && el.type !== 'icon') {
      const idx = SLOT_OPTIONS.findIndex((o) => o.source === el.source);
      if (idx >= 0) slot.def = idx;
      else warnings.push(`Slot "${name}": "${el.source}" isn't a selectable option — it starts on ${SLOT_OPTIONS[0].label}.`);
    }
  }
  for (const s of slots.values()) if (s.def < 0) s.def = 0;
  return slots;
}

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** resources/settings/*.xml plus the strings they reference (slots + color theme). */
export function settingsResources(slots: Slot[], themeNames: string[] = []) {
  const hasThemes = themeNames.length > 1;
  const props = [
    ...(hasThemes ? ['    <property id="theme" type="number">0</property>'] : []),
    ...slots.map((s) => `    <property id="${s.key}" type="number">${s.def}</property>`),
  ];
  const list = (key: string, title: string, entries: string[]) => `    <setting propertyKey="@Properties.${key}" title="@Strings.${title}">
        <settingConfig type="list">
${entries.map((e, i) => `            <listEntry value="${i}">@Strings.${e}</listEntry>`).join('\n')}
        </settingConfig>
    </setting>`;
  const settingsList = [
    ...(hasThemes ? [list('theme', 'theme_title', themeNames.map((_, i) => `theme_opt_${i}`))] : []),
    ...slots.map((s) => list(s.key, `${s.key}_title`, SLOT_OPTIONS.map((_, i) => `slot_opt_${i}`))),
  ];
  const properties = `<properties>\n${props.join('\n')}\n</properties>\n`;
  const settings = `<settings>\n${settingsList.join('\n')}\n</settings>\n`;
  const strings = [
    ...(hasThemes
      ? ['    <string id="theme_title">Color</string>', ...themeNames.map((n, i) => `    <string id="theme_opt_${i}">${xml(n)}</string>`)]
      : []),
    ...slots.map((s) => `    <string id="${s.key}_title">${xml(s.name)} complication</string>`),
    ...(slots.length ? SLOT_OPTIONS.map((o, i) => `    <string id="slot_opt_${i}">${xml(o.label)}</string>`) : []),
  ];
  return { properties, settings, strings };
}
