// Copied from github.com/franciscop/polystore
const times = /^(-?(?:\d+\.?\d*|\d*\.?\d+)(?:e[-+]?\d+)?)\s*([\p{L}]*)$/iu;

// Seconds per unit. No prototype, so "1 constructor" is not a unit
const units: Record<string, number> = Object.create(null);
units.millisecond = units.msec = units.ms = 0.001;
units.second = units.sec = units.s = units[""] = 1;
units.minute = units.min = units.m = units.s * 60;
units.hour = units.hr = units.h = units.m * 60;
units.day = units.d = units.h * 24;
units.week = units.wk = units.w = units.d * 7;
units.year = units.yr = units.y = units.d * 365.25;
units.month = units.b = units.y / 12;

// Human durations ("5min", "1 hour") into seconds, null if it's not one
export function parse(str: string | number | null | undefined): number | null {
  if (str === null || str === undefined) return null;
  if (typeof str === "number") return str;
  if (typeof str !== "string") {
    throw new Error(`Not a string: ${str} (${typeof str})`);
  }
  // ignore commas/placeholders
  const cleaned = str.trim().toLowerCase().replace(/[,_]/g, "");
  const [, value, unit] = times.exec(cleaned) || [];
  if (value === undefined || unit === undefined) return null;
  const seconds = units[unit] ?? units[unit.replace(/s$/, "")];
  if (seconds === undefined) return null;
  return Math.round(seconds * parseFloat(value) * 1000) / 1000;
}
