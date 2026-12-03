/**
 * Monkey C source for the generated Connect IQ watch face.
 *
 * `source/SylarSpec.mc` (generated per export) supplies the layer lists; this
 * file is the fixed interpreter that draws them in `onUpdate`, mirroring the
 * Zepp runtime: baked PNG segments for everything static, live drawing for
 * time / numbers / progress / hands, all in the design's own layer order.
 * Every sensor read is defensive — anything unavailable shows "--".
 */
export const APP_MC = `import Toybox.Application;
import Toybox.WatchUi;

class SylarApp extends Application.AppBase {
    function initialize() {
        AppBase.initialize();
    }

    function onStart(state) {
    }

    function onStop(state) {
    }

    function getInitialView() {
        return [new SylarView()];
    }

    // On-watch settings (long-press the face -> Customize / Settings)
    function getSettingsView() {
        if (SylarSpec.slots().size() == 0 && SylarSpec.THEME_COUNT < 2) {
            return null;
        }
        return [SylarSlots.menu(), new SylarSlotMenuDelegate()];
    }

    function onSettingsChanged() {
        WatchUi.requestUpdate();
    }
}
`;

export const VIEW_MC = `import Toybox.Activity;
import Toybox.ActivityMonitor;
import Toybox.Graphics;
import Toybox.Lang;
import Toybox.Math;
import Toybox.SensorHistory;
import Toybox.System;
import Toybox.Time;
import Toybox.Time.Gregorian;
import Toybox.Weather;
import Toybox.WatchUi;

class SylarView extends WatchUi.WatchFace {
    var sleeping = false;
    var cache = {};
    var normalLayers;
    var aodLayers;
    var week;
    var months;
    var clock;
    var greg;
    var wx = null;
    var wxLoaded = false;
    var options;
    var slotIdx = {};
    var variants;
    var theme = 0;

    // Garmin Weather.CONDITION_* (0..53) -> Sylar condition index
    // (0 sunny, 1 partly, 2 cloudy, 3 rain, 4 showers, 5 storm, 6 snow,
    //  7 fog, 8 wind, 9 night, 10 partly night)
    var wxMap = [
        0, 1, 2, 3, 6, 8, 5, 6, 7, 7, 5, 4, 5, 3, 3, 4, 6, 6, 6, 6,
        2, 6, 1, 0, 4, 4, 4, 4, 5, 7, 8, 3, 5, 7, 6, 8, 8, 8, 7, 7,
        0, 5, 5, 6, 6, 3, 6, 6, 6, 3, 6, 6, 1, 1
    ];

    function initialize() {
        WatchFace.initialize();
        normalLayers = SylarSpec.layers();
        options = SylarSpec.options();
        variants = SylarSpec.variants();
        aodLayers = SylarSpec.aodLayers();
        week = SylarSpec.week();
        months = SylarSpec.months();
    }

    function onEnterSleep() {
        sleeping = true;
        WatchUi.requestUpdate();
    }

    function onExitSleep() {
        sleeping = false;
        WatchUi.requestUpdate();
    }

    function bmp(id) {
        if (theme > 0) {
            var alt = variants.get(id);
            if (alt != null) {
                id = alt[theme - 1];
            }
        }
        var b = cache.get(id);
        if (b == null) {
            b = WatchUi.loadResource(id);
            cache.put(id, b);
        }
        return b;
    }

    function burnInDevice() {
        var s = System.getDeviceSettings();
        return (s has :requiresBurnInProtection) && s.requiresBurnInProtection;
    }

    function onUpdate(dc) {
        if (dc has :setAntiAlias) {
            dc.setAntiAlias(true);
        }
        dc.setColor(Graphics.COLOR_BLACK, Graphics.COLOR_BLACK);
        dc.clear();
        clock = System.getClockTime();
        greg = Gregorian.info(Time.now(), Time.FORMAT_SHORT);
        wxLoaded = false;
        slotIdx = {};
        var t = SylarSlots.current("theme");
        if (t != theme) {
            theme = t;
            cache = {};
        }
        wx = null;

        var list = normalLayers;
        if (sleeping && burnInDevice()) {
            // AMOLED low-power mode: only the AOD design (or nothing) may be lit.
            if (aodLayers.size() == 0) {
                return;
            }
            list = aodLayers;
        }
        for (var i = 0; i < list.size(); i++) {
            drawLayer(dc, list[i]);
        }
    }

    function drawLayer(dc, l) {
        var k = l["k"];
        if (k.equals("bg")) {
            dc.drawBitmap(l["x"] == null ? 0 : l["x"], l["y"] == null ? 0 : l["y"], bmp(l["b"]));
        } else if (k.equals("text")) {
            drawText(dc, l);
        } else if (k.equals("arc")) {
            drawArcLayer(dc, l);
        } else if (k.equals("bar")) {
            drawBar(dc, l);
        } else if (k.equals("wx")) {
            drawWeather(dc, l);
        } else if (k.equals("sicon")) {
            var icons = l["b"];
            dc.drawBitmap(l["x"], l["y"], bmp(icons[slotIndex(l["slot"])]));
        } else if (k.equals("hand")) {
            drawHand(dc, l);
        }
    }

    /* ------------------------------ drawing ------------------------------ */

    function canTransform(dc) {
        return (dc has :drawBitmap2) && (Graphics has :AffineTransform);
    }

    // a native color, or one per color theme
    function col(c) {
        if (c instanceof Lang.Array) {
            return c[theme < c.size() ? theme : 0];
        }
        return c;
    }

    function slotIndex(key) {
        var i = slotIdx.get(key);
        if (i == null) {
            i = SylarSlots.current(key);
            slotIdx.put(key, i);
        }
        return i;
    }

    // data source of a layer: its own, or the one picked for its configurable slot
    function srcOf(l) {
        var key = l["slot"];
        if (key == null) {
            return l["src"];
        }
        return options[slotIndex(key)];
    }

    function textFor(l) {
        if (l["tk"].equals("time")) {
            var hh = clock.hour;
            if (l["tw"]) {
                hh = hh % 12;
                if (hh == 0) {
                    hh = 12;
                }
            }
            var out = hh.format("%02d") + ":" + clock.min.format("%02d");
            if (l["sec"]) {
                out += ":" + clock.sec.format("%02d");
            }
            if (l["ampm"]) {
                out += clock.hour < 12 ? " AM" : " PM";
            }
            return out;
        }
        var v = val(srcOf(l));
        var str = v[0];
        if (l["unit"]) {
            str += v[2];
        }
        return str;
    }

    function drawText(dc, l) {
        var str = textFor(l);
        var chars = l["chars"];
        var adv = l["adv"];
        var ids = l["b"];
        var sp = l["sp"];
        var idx = [];
        var total = 0.0;
        for (var i = 0; i < str.length(); i++) {
            var found = chars.find(str.substring(i, i + 1));
            if (found != null) {
                idx.add(found);
                total += adv[found];
            }
        }
        if (idx.size() == 0) {
            return;
        }
        total += sp * (idx.size() - 1);
        var cx = l["cx"];
        var cy = l["cy"];
        var h = l["h"];
        var pad = l["pad"];
        var ang = l["ang"];
        var rotate = ang != 0 && canTransform(dc);
        var x = -total / 2.0;
        for (var j = 0; j < idx.size(); j++) {
            var g = idx[j];
            var b = bmp(ids[g]);
            if (rotate) {
                var t = new Graphics.AffineTransform();
                t.rotate(Math.toRadians(ang));
                t.translate(x - pad, -h / 2.0);
                dc.drawBitmap2(cx, cy, b, {:transform => t});
            } else {
                dc.drawBitmap(Math.round(cx + x - pad).toNumber(), Math.round(cy - h / 2.0).toNumber(), b);
            }
            x += adv[g] + sp;
        }
    }

    function clamp01(f) {
        if (f == null || f < 0) {
            return 0.0;
        }
        if (f > 1) {
            return 1.0;
        }
        return f;
    }

    function norm(d) {
        while (d < 0) {
            d += 360;
        }
        while (d >= 360) {
            d -= 360;
        }
        return d;
    }

    function cap(dc, cx, cy, r, deg, w) {
        var a = Math.toRadians(deg);
        dc.fillCircle(Math.round(cx + r * Math.sin(a)).toNumber(), Math.round(cy - r * Math.cos(a)).toNumber(), Math.round(w / 2.0).toNumber());
    }

    // Sylar angles: 0 = 12 o'clock, clockwise. Connect IQ: 0 = 3 o'clock, counterclockwise.
    function drawArcLayer(dc, l) {
        var f = clamp01(val(srcOf(l))[1]);
        if (f <= 0) {
            return;
        }
        var sweep = l["sw"] * f;
        var st = l["st"];
        if (l["rev"]) {
            st = st + l["sw"] - sweep;
        }
        var cx = l["cx"];
        var cy = l["cy"];
        var r = l["r"];
        dc.setColor(col(l["c"]), Graphics.COLOR_TRANSPARENT);
        dc.setPenWidth(l["w"]);
        if (sweep >= 359.5) {
            dc.drawCircle(cx, cy, r);
        } else {
            dc.drawArc(cx, cy, r, Graphics.ARC_CLOCKWISE, norm(90 - st), norm(90 - st - sweep));
            if (l["rnd"]) {
                cap(dc, cx, cy, r, st, l["w"]);
                cap(dc, cx, cy, r, st + sweep, l["w"]);
            }
        }
        dc.setPenWidth(1);
    }

    function drawBar(dc, l) {
        var f = clamp01(val(srcOf(l))[1]);
        var n = l["n"];
        var w = l["w"];
        var h = l["h"];
        var gap = l["gap"];
        dc.setColor(col(l["c"]), Graphics.COLOR_TRANSPARENT);
        for (var i = 0; i < n; i++) {
            var sf = f * n - i;
            if (sf <= 0) {
                break;
            }
            if (sf > 1) {
                sf = 1;
            }
            var ww = Math.round(w * sf).toNumber();
            if (ww < 1) {
                continue;
            }
            var rr = l["r"];
            if (rr * 2 > ww) {
                rr = ww / 2;
            }
            if (rr * 2 > h) {
                rr = h / 2;
            }
            dc.fillRoundedRectangle(l["x"] + i * (w + gap), l["y"], ww, h, rr);
        }
    }

    function drawWeather(dc, l) {
        var idx = 1;
        var c = weather();
        if (c != null && c.condition != null && c.condition >= 0 && c.condition < wxMap.size()) {
            idx = wxMap[c.condition];
        }
        if (idx <= 1 && isNight()) {
            idx = idx == 0 ? 9 : 10;
        }
        var ids = l["b"];
        dc.drawBitmap(l["x"], l["y"], bmp(ids[idx]));
    }

    function isNight() {
        var now = clock.hour * 60 + clock.min;
        var rise = sunMinutes(true);
        var set = sunMinutes(false);
        if (rise == null || set == null) {
            return clock.hour < 6 || clock.hour >= 20;
        }
        return now < rise || now >= set;
    }

    function drawHand(dc, l) {
        var src = l["src"];
        if (sleeping && src.equals("second")) {
            return;
        }
        var d = 0.0;
        var step = l["step"];
        if (step != null && step > 1 && (src.equals("hour") || src.equals("minute") || src.equals("second"))) {
            // advance only every <step> seconds, seconds included (so even hour wheels visibly step)
            var t = clock.hour * 3600 + clock.min * 60 + clock.sec;
            t -= t % step;
            if (src.equals("second")) {
                d = (t % 60) * 6.0;
            } else if (src.equals("minute")) {
                d = (t % 3600) * 0.1;
            } else {
                d = (t % 43200) / 120.0;
            }
        } else if (src.equals("hour")) {
            d = (clock.hour % 12 + clock.min / 60.0) * 30.0;
        } else if (src.equals("hourStep")) {
            d = (clock.hour % 12) * 30.0;
        } else if (src.equals("minute")) {
            d = (clock.min + clock.sec / 60.0) * 6.0;
        } else if (src.equals("second")) {
            d = clock.sec * 6.0;
        } else if (src.equals("weekday")) {
            d = ((greg.day_of_week + 5) % 7) * (360.0 / 7);
        } else if (src.equals("monthday")) {
            d = (greg.day - 1) * (360.0 / 31);
        } else if (src.equals("battery")) {
            d = clamp01(System.getSystemStats().battery / 100.0) * 360.0;
        }
        var ratio = l["ratio"];
        if (ratio != null && ratio != 1) {
            d = d * ratio;
        }
        if (l["rev"]) {
            d = -d;
        }
        d += l["off"];
        var b = bmp(l["b"]);
        if (canTransform(dc)) {
            var t = new Graphics.AffineTransform();
            t.rotate(Math.toRadians(d));
            t.translate(-l["px"], -l["py"]);
            dc.drawBitmap2(l["cx"], l["cy"], b, {:transform => t});
        } else {
            dc.drawBitmap(l["cx"] - l["px"], l["cy"] - l["py"], b);
        }
    }

    /* ------------------------------- data -------------------------------- */

    function weather() {
        if (!wxLoaded) {
            wxLoaded = true;
            if (Toybox has :Weather) {
                wx = Weather.getCurrentConditions();
            }
        }
        return wx;
    }

    function temp(t) {
        if (t == null) {
            return null;
        }
        if (System.getDeviceSettings().temperatureUnits == System.UNIT_STATUTE) {
            return Math.round(t * 9 / 5.0 + 32).toNumber();
        }
        return Math.round(t).toNumber();
    }

    function sunMinutes(rise) {
        var c = weather();
        if (c == null || !(Weather has :getSunrise)) {
            return null;
        }
        var loc = c.observationLocationPosition;
        if (loc == null) {
            return null;
        }
        var m = rise ? Weather.getSunrise(loc, Time.now()) : Weather.getSunset(loc, Time.now());
        if (m == null) {
            return null;
        }
        var g = Gregorian.info(m, Time.FORMAT_SHORT);
        return g.hour * 60 + g.min;
    }

    function heartRate() {
        var ai = Activity.getActivityInfo();
        if (ai != null && ai.currentHeartRate != null) {
            return ai.currentHeartRate;
        }
        if (ActivityMonitor has :getHeartRateHistory) {
            var it = ActivityMonitor.getHeartRateHistory(1, true);
            var s = it != null ? it.next() : null;
            if (s != null && s.heartRate != null && s.heartRate != ActivityMonitor.INVALID_HR_SAMPLE) {
                return s.heartRate;
            }
        }
        return null;
    }

    function spo2() {
        if ((Toybox has :SensorHistory) && (SensorHistory has :getOxygenSaturationHistory)) {
            var it = SensorHistory.getOxygenSaturationHistory({:period => 1, :order => SensorHistory.ORDER_NEWEST_FIRST});
            var s = it != null ? it.next() : null;
            if (s != null && s.data != null) {
                return Math.round(s.data).toNumber();
            }
        }
        return null;
    }

    function stress() {
        if ((Toybox has :SensorHistory) && (SensorHistory has :getStressHistory)) {
            var it = SensorHistory.getStressHistory({:period => 1, :order => SensorHistory.ORDER_NEWEST_FIRST});
            var s = it != null ? it.next() : null;
            if (s != null && s.data != null) {
                return Math.round(s.data).toNumber();
            }
        }
        return null;
    }

    function stepGoal(am) {
        if (am != null && am.stepGoal != null && am.stepGoal > 0) {
            return am.stepGoal;
        }
        return SylarSpec.STEPS_GOAL;
    }

    function num(v, max, unit) {
        if (v == null) {
            return ["--", 0.0, unit];
        }
        return [v.toString(), v.toFloat() / max, unit];
    }

    function deg(v) {
        if (v == null) {
            return ["--", 0.0, ""];
        }
        return [v + "°", v / 40.0, ""];
    }

    function hhmm(mins) {
        if (mins == null) {
            return ["--:--", 0.0, ""];
        }
        return [(mins / 60).format("%02d") + ":" + (mins % 60).format("%02d"), mins / 1440.0, ""];
    }

    // [text, fraction 0..1, unit]
    function val(src) {
        if (src.equals("hour")) {
            return [clock.hour.format("%02d"), clock.hour / 24.0, ""];
        }
        if (src.equals("hour12")) {
            var h12 = clock.hour % 12;
            return [(h12 == 0 ? 12 : h12).format("%02d"), h12 / 12.0, ""];
        }
        if (src.equals("minute")) {
            return [clock.min.format("%02d"), clock.min / 60.0, ""];
        }
        if (src.equals("second")) {
            return [clock.sec.format("%02d"), clock.sec / 60.0, ""];
        }
        if (src.equals("ampm")) {
            return [clock.hour < 12 ? "AM" : "PM", clock.hour < 12 ? 0.0 : 1.0, ""];
        }
        if (src.equals("dayNumber")) {
            return [greg.day.toString(), greg.day / 31.0, ""];
        }
        if (src.equals("dayName")) {
            var dw = greg.day_of_week - 1;
            return [week[dw], (dw == 0 ? 7 : dw) / 7.0, ""];
        }
        if (src.equals("month")) {
            return [greg.month.format("%02d"), greg.month / 12.0, ""];
        }
        if (src.equals("monthName")) {
            return [months[greg.month - 1], greg.month / 12.0, ""];
        }
        if (src.equals("year")) {
            return [greg.year.toString(), 1.0, ""];
        }
        if (src.equals("heartRate")) {
            return num(heartRate(), 180.0, " BPM");
        }
        if (src.equals("battery")) {
            var bat = Math.round(System.getSystemStats().battery).toNumber();
            return [bat + "%", bat / 100.0, ""];
        }
        if (src.equals("spo2")) {
            var o2 = spo2();
            return o2 == null ? ["--", 0.0, ""] : [o2 + "%", o2 / 100.0, ""];
        }
        if (src.equals("stress")) {
            return num(stress(), 100.0, "");
        }

        var am = ActivityMonitor.getInfo();
        if (src.equals("steps")) {
            return num(am.steps, stepGoal(am).toFloat(), "");
        }
        if (src.equals("stepsGoal")) {
            return [stepGoal(am).toString(), 1.0, ""];
        }
        if (src.equals("calories")) {
            return num(am.calories, 600.0, " KCAL");
        }
        if (src.equals("distance")) {
            if (am.distance == null) {
                return ["--", 0.0, " KM"];
            }
            var km = am.distance / 100000.0;
            return [km.format("%.2f"), km / 10.0, " KM"];
        }
        if (src.equals("floors")) {
            return num((am has :floorsClimbed) ? am.floorsClimbed : null, 20.0, " FL");
        }
        if (src.equals("pai")) {
            // No PAI on Garmin: weekly intensity minutes against the weekly goal.
            if ((am has :activeMinutesWeek) && am.activeMinutesWeek != null) {
                var goal = (am has :activeMinutesWeekGoal) && am.activeMinutesWeekGoal != null && am.activeMinutesWeekGoal > 0
                    ? am.activeMinutesWeekGoal : 150;
                return num(am.activeMinutesWeek.total, goal.toFloat(), "");
            }
            return ["--", 0.0, ""];
        }

        var c = weather();
        if (src.equals("weather")) {
            return deg(c == null ? null : temp(c.temperature));
        }
        if (src.equals("weatherMin")) {
            return deg(c == null ? null : temp(c.lowTemperature));
        }
        if (src.equals("weatherMax")) {
            return deg(c == null ? null : temp(c.highTemperature));
        }
        if (src.equals("humidity")) {
            if (c == null || c.relativeHumidity == null) {
                return ["--", 0.0, ""];
            }
            var hu = Math.round(c.relativeHumidity).toNumber();
            return [hu + "%", hu / 100.0, ""];
        }
        if (src.equals("uvIndex")) {
            if (c == null || !(c has :uvIndex) || c.uvIndex == null) {
                return ["--", 0.0, " UV"];
            }
            return num(Math.round(c.uvIndex).toNumber(), 11.0, " UV");
        }
        if (src.equals("sunrise")) {
            return hhmm(sunMinutes(true));
        }
        if (src.equals("sunset")) {
            return hhmm(sunMinutes(false));
        }
        if (src.equals("standHours")) {
            return ["--", 0.0, "/12"];
        }
        if (src.equals("sleepDuration")) {
            return ["--", 0.0, " H"];
        }
        return ["--", 0.0, ""];
    }
}
`;

export const SETTINGS_MC = `import Toybox.Application;
import Toybox.Lang;
import Toybox.WatchUi;

// Configurable complication slots: stored as Application properties
// (also editable from the Connect IQ app via resources/settings).
module SylarSlots {
    function isTheme(key) {
        return key.equals("theme");
    }

    function count(key) {
        return isTheme(key) ? SylarSpec.THEME_COUNT : SylarSpec.OPTION_COUNT;
    }

    function labels(key) {
        return isTheme(key) ? SylarSpec.themeNames() : SylarSpec.optionLabels();
    }

    function defaultFor(key) {
        if (isTheme(key)) {
            return 0;
        }
        var slots = SylarSpec.slots();
        for (var i = 0; i < slots.size(); i++) {
            if (slots[i][0].equals(key)) {
                return slots[i][2];
            }
        }
        return 0;
    }

    function current(key) {
        var v = null;
        try {
            v = Application.Properties.getValue(key);
        } catch (e) {
            v = null;
        }
        if (v == null || !(v instanceof Lang.Number) || v < 0 || v >= count(key)) {
            return defaultFor(key);
        }
        return v;
    }

    function menu() {
        var labels = SylarSpec.optionLabels();
        var slots = SylarSpec.slots();
        var m = new WatchUi.Menu2({:title => "Watch face"});
        if (SylarSpec.THEME_COUNT > 1) {
            m.addItem(new WatchUi.MenuItem("Color", SylarSpec.themeNames()[current("theme")], "theme", {}));
        }
        for (var i = 0; i < slots.size(); i++) {
            m.addItem(new WatchUi.MenuItem(slots[i][1], labels[current(slots[i][0])], slots[i][0], {}));
        }
        return m;
    }
}

class SylarSlotMenuDelegate extends WatchUi.Menu2InputDelegate {
    function initialize() {
        Menu2InputDelegate.initialize();
    }

    function onSelect(item) {
        var key = item.getId();
        var labels = SylarSlots.labels(key);
        var cur = SylarSlots.current(key);
        var sub = new WatchUi.Menu2({:title => item.getLabel()});
        for (var i = 0; i < labels.size(); i++) {
            sub.addItem(new WatchUi.MenuItem(labels[i], i == cur ? "Selected" : null, i, {}));
        }
        WatchUi.pushView(sub, new SylarOptionDelegate(key, item), WatchUi.SLIDE_LEFT);
    }
}

class SylarOptionDelegate extends WatchUi.Menu2InputDelegate {
    var key;
    var parent;

    function initialize(k, p) {
        Menu2InputDelegate.initialize();
        key = k;
        parent = p;
    }

    function onSelect(item) {
        var idx = item.getId();
        Application.Properties.setValue(key, idx);
        parent.setSubLabel(SylarSlots.labels(key)[idx]);
        WatchUi.requestUpdate();
        WatchUi.popView(WatchUi.SLIDE_RIGHT);
    }
}
`;
