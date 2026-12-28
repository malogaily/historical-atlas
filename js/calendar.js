// Gregorian ↔ Hijri conversion.
//
// Years in the app are *historical* years: negative = BCE, there is no year 0
// (…, -2, -1, 1, 2, …). Hijri years ≤ 0 from the tabular formula are shown as
// "before Hijra" (BH): AH 0 → 1 BH, AH -1 → 2 BH, …
//
// The Hijri side uses the standard tabular (arithmetical) Islamic calendar, which
// is within a day or two of the observed calendar: more than enough for an atlas.

const ISLAMIC_EPOCH = 1948439.5; // JD of 1 Muharram 1 AH (16 July 622, Julian)

export const toAstro = (y) => (y < 0 ? y + 1 : y);      // -1 (1 BCE) → 0
export const fromAstro = (a) => (a <= 0 ? a - 1 : a);   // 0 → -1

// Skip the non-existent year 0 when nudging a year.
export function addYears(y, n) {
  return fromAstro(toAstro(y) + n);
}

export function normalizeYear(y) {
  y = Math.round(y);
  return y === 0 ? 1 : y;
}

/** Proleptic Gregorian date → Julian Day (at midnight). `y` is astronomical. */
function gregToJd(y, m, d) {
  const a = Math.floor((14 - m) / 12);
  const yy = y + 4800 - a;
  const mm = m + 12 * a - 3;
  return d + Math.floor((153 * mm + 2) / 5) + 365 * yy + Math.floor(yy / 4)
    - Math.floor(yy / 100) + Math.floor(yy / 400) - 32045 - 0.5;
}

/** Julian Day → proleptic Gregorian astronomical year. */
function jdToGregYear(jd) {
  const z = Math.floor(jd + 0.5);
  const a = z + 32044;
  const b = Math.floor((4 * a + 3) / 146097);
  const c = a - Math.floor(146097 * b / 4);
  const d = Math.floor((4 * c + 3) / 1461);
  const e = c - Math.floor(1461 * d / 4);
  const m = Math.floor((5 * e + 2) / 153);
  return 100 * b + d - 4800 + Math.floor(m / 10);
}

function islamicToJd(year, month, day) {
  return day + Math.ceil(29.5 * (month - 1)) + (year - 1) * 354
    + Math.floor((3 + 11 * year) / 30) + ISLAMIC_EPOCH - 1;
}

function jdToIslamicYear(jd) {
  jd = Math.floor(jd) + 0.5;
  return Math.floor((30 * (jd - ISLAMIC_EPOCH) + 10646) / 10631);
}

/** Hijri (tabular) year in effect on 1 January and 31 December of a historical Gregorian year. */
export function hijriRangeOfGregYear(y) {
  const a = toAstro(y);
  return [jdToIslamicYear(gregToJd(a, 1, 1)), jdToIslamicYear(gregToJd(a, 12, 31))];
}

/** The Hijri year that covers most of the given Gregorian year (by its mid-point). */
export function hijriOfGregYear(y) {
  return jdToIslamicYear(gregToJd(toAstro(y), 7, 2));
}

/** Historical Gregorian year in which the middle of a Hijri year falls. */
export function gregOfHijriYear(h) {
  return fromAstro(jdToGregYear(islamicToJd(h, 6, 15)));
}

/** Convert a "BH" count (1 BH, 2 BH…) to a raw tabular AH year (0, -1…). */
export const bhToAh = (n) => 1 - n;

/** Split a raw tabular AH year into {n, before} for display. */
export function splitHijri(h) {
  return h > 0 ? { n: h, before: false } : { n: 1 - h, before: true };
}

export function splitGreg(y) {
  return y > 0 ? { n: y, before: false } : { n: -y, before: true };
}
