// Quick-capture parsing — a port of Sources/NaturalLanguage.swift.
// Kept deliberately close to the Swift so the two stay comparable; the test
// harness in tools/parser-parity.mjs checks they agree.

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
                 jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const WEEKDAYS = { sun: 0, sunday: 0,
                   mon: 1, monday: 1,
                   tue: 2, tues: 2, tuesday: 2,
                   wed: 3, weds: 3, wednesday: 3,
                   thu: 4, thur: 4, thurs: 4, thursday: 4,
                   fri: 5, friday: 5,
                   sat: 6, saturday: 6 };

const startOfDay = (d) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

function nextWeekday(weekday, skipToday = false) {
  const today = startOfDay(new Date());
  let delta = (weekday - today.getDay() + 7) % 7;
  if (delta === 0 && skipToday) delta = 7;
  return addDays(today, delta);
}

function makeDate(day, month, year = null) {
  const now = new Date();
  const y = year ?? now.getFullYear();
  const d = new Date(y, month - 1, day);
  if (d.getMonth() !== month - 1) return null;          // 31 Feb and friends
  // No year given and the date has gone — they mean next year.
  if (year === null && d < startOfDay(now)) return new Date(y + 1, month - 1, day);
  return d;
}

/** A day of the month, plain or ordinal: 24, 24th, 1st, 2nd, 3rd. */
function dayNumber(s) {
  let str = s;
  for (const suffix of ['st', 'nd', 'rd', 'th']) {
    if (str.endsWith(suffix)) { str = str.slice(0, -2); break; }
  }
  if (!/^\d+$/.test(str)) return null;
  const d = parseInt(str, 10);
  return d >= 1 && d <= 31 ? d : null;
}

function parseTime(s) {
  if (s === 'noon') return [12, 0];
  if (s === 'midnight') return [0, 0];
  let str = s, pm = false, am = false;
  if (str.endsWith('pm')) { pm = true; str = str.slice(0, -2); }
  else if (str.endsWith('am')) { am = true; str = str.slice(0, -2); }

  let h, m = 0;
  if (str.includes(':')) {
    const parts = str.split(':');
    if (parts.length !== 2 || !/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) return null;
    h = +parts[0]; m = +parts[1];
  } else if ((am || pm) && /^\d+$/.test(str)) {
    h = +str;
  } else return null;

  if (h > 23 || m > 59) return null;
  if (pm && h < 12) h += 12;
  if (am && h === 12) h = 0;
  return [h, m];
}

function numericDate(s) {
  const sep = ['/', '.', '-'].find((c) => s.includes(c));
  if (!sep) return null;
  const parts = s.split(sep);
  if (parts.length < 2) return null;
  if (!/^\d+$/.test(parts[0]) || !/^\d+$/.test(parts[1])) return null;
  const d = +parts[0], m = +parts[1];
  if (d < 1 || d > 31 || m < 1 || m > 12) return null;
  let year = null;
  if (parts.length === 3 && /^\d+$/.test(parts[2])) {
    const y = +parts[2];
    year = y < 100 ? 2000 + y : y;
  }
  return makeDate(d, m, year);
}

function priorityOf(t) {
  if (['!high', '!h', '!1', 'p1', '!!!'].includes(t)) return 3;
  if (['!med', '!medium', '!m', '!2', 'p2', '!!'].includes(t)) return 2;
  if (['!low', '!l', '!3', 'p3', '!'].includes(t)) return 1;
  return null;
}

function estimateOf(s) {
  if (s.endsWith('h')) { const v = parseFloat(s.slice(0, -1)); return isNaN(v) ? null : v; }
  if (s.endsWith('m')) { const v = parseFloat(s.slice(0, -1)); return isNaN(v) ? null : v / 60; }
  const v = parseFloat(s);
  return isNaN(v) ? null : v;
}

const FILLER = new Set(['on', 'at', 'by', 'due', 'before', 'until', 'till',
                        'the', 'this', 'next', 'is', '-', '–', ',']);

export function parseCapture(raw) {
  const out = { title: '', tagNames: [], projectQuery: null, priority: 0,
                due: null, estimateHours: null, hints: [] };
  const tokens = raw.split(' ').filter((t) => t.length > 0);
  const titleWords = [];
  let dayPart = null, timePart = null, i = 0;

  while (i < tokens.length) {
    const tok = tokens[i];
    const t = tok.toLowerCase();
    const next = i + 1 < tokens.length ? tokens[i + 1].toLowerCase() : '';
    const after = i + 2 < tokens.length ? tokens[i + 2].toLowerCase() : '';
    let consumed = 1;
    const p = priorityOf(t);

    if (t.startsWith('#') && t.length > 1) {
      out.tagNames.push(t.slice(1));
      out.hints.push('#' + t.slice(1));
    } else if (t.startsWith('@') && t.length > 1) {
      out.projectQuery = tok.slice(1);
      out.hints.push('in ' + tok.slice(1));
    } else if (t.startsWith('~') && estimateOf(t.slice(1)) !== null) {
      out.estimateHours = estimateOf(t.slice(1));
      out.hints.push(out.estimateHours.toFixed(1) + 'h estimate');
    } else if (p !== null) {
      out.priority = p;
      out.hints.push(['', 'low', 'medium', 'high'][p] + ' priority');
    } else if (t === 'today' || t === 'tod') {
      dayPart = startOfDay(new Date());
    } else if (t === 'tomorrow' || t === 'tmr' || t === 'tom') {
      dayPart = addDays(startOfDay(new Date()), 1);
    } else if (t === 'eod') {
      dayPart = startOfDay(new Date()); timePart = [18, 0];
    } else if (t === 'tonight') {
      dayPart = startOfDay(new Date()); timePart = [20, 0];
    } else if (t === 'eow') {
      dayPart = nextWeekday(5); timePart = [17, 0];
    } else if (t === 'next' && next === 'week') {
      dayPart = addDays(startOfDay(new Date()), 7); consumed = 2;
    } else if (t === 'next' && next === 'month') {
      const d = startOfDay(new Date()); d.setMonth(d.getMonth() + 1); dayPart = d; consumed = 2;
    } else if (t === 'next' && next in WEEKDAYS) {
      dayPart = nextWeekday(WEEKDAYS[next], true); consumed = 2;
    } else if (t === 'this' && next in WEEKDAYS) {
      dayPart = nextWeekday(WEEKDAYS[next]); consumed = 2;
    } else if ((t === 'on' || t === 'by' || t === 'due') &&
               (next in WEEKDAYS || next === 'today' || next === 'tomorrow' ||
                (dayNumber(next) !== null && after && MONTHS[after.slice(0, 3)] !== undefined))) {
      consumed = 1;                                   // drop the preposition
    } else if (t === 'in' && /^\d+$/.test(next) && i + 2 < tokens.length) {
      const n = +next, unit = after;
      if (unit.startsWith('day'))        { dayPart = addDays(startOfDay(new Date()), n); consumed = 3; }
      else if (unit.startsWith('week'))  { dayPart = addDays(startOfDay(new Date()), n * 7); consumed = 3; }
      else if (unit.startsWith('month')) { const d = startOfDay(new Date()); d.setMonth(d.getMonth() + n); dayPart = d; consumed = 3; }
      else titleWords.push(tok);
    } else if (t in WEEKDAYS) {
      dayPart = nextWeekday(WEEKDAYS[t]);
    } else if (dayNumber(t) !== null && MONTHS[next.slice(0, 3)] !== undefined) {
      dayPart = makeDate(dayNumber(t), MONTHS[next.slice(0, 3)]); consumed = 2;
    } else if (MONTHS[t.slice(0, 3)] !== undefined && t.length <= 9 && dayNumber(next) !== null) {
      dayPart = makeDate(dayNumber(next), MONTHS[t.slice(0, 3)]); consumed = 2;
    } else if (numericDate(t)) {
      dayPart = numericDate(t);
    } else if (parseTime(t)) {
      timePart = parseTime(t);
    } else {
      titleWords.push(tok);
    }
    i += consumed;
  }

  if (dayPart) {
    if (timePart) {
      const d = new Date(dayPart);
      d.setHours(timePart[0], timePart[1], 0, 0);
      out.due = d;
    } else out.due = dayPart;
  } else if (timePart) {
    const today = new Date();
    today.setHours(timePart[0], timePart[1], 0, 0);
    out.due = today > new Date() ? today : addDays(today, 1);
  }

  // Drop trailing words that only introduced the date, so "Data Viz exam on
  // 20 Nov" does not become "Data Viz exam on".
  while (titleWords.length) {
    const last = titleWords[titleWords.length - 1].toLowerCase().replace(/^[,.\-]+|[,.\-]+$/g, '');
    if (FILLER.has(last)) titleWords.pop(); else break;
  }

  out.title = titleWords.join(' ').replace(/^[\s,\-–]+|[\s,\-–]+$/g, '');
  return out;
}

/** What a captured line looks like, unless you say otherwise. Port of suggestedKind in QuickAdd.swift. */
export function suggestKind(p) {
  const words = p.title.toLowerCase();
  if (words.startsWith('learn') || /read |course|study|practice|tutorial/.test(words)) return 'learning';
  if (p.due && (p.due.getHours() || p.due.getMinutes())) return 'event';
  if (p.estimateHours >= 4) return 'project';
  return 'task';
}

/** Port of Resource.parse — finds the link anywhere in the line. */
export function parseResource(raw) {
  const flat = raw.replace(/[\r\n]+/g, ' ').trim();
  const tokens = flat.split(' ').filter((t) => t.length > 0);
  const i = tokens.findIndex(looksLikeURL);
  if (i === -1) return { url: '', title: collapse(tokens) };
  const rest = tokens.slice();
  const url = rest.splice(i, 1)[0];
  return { url, title: collapse(rest) };
}

export function looksLikeURL(token) {
  const t = token.trim();
  if (!t || t.includes(' ')) return false;
  if (t.includes('://')) return true;
  if (t.toLowerCase().startsWith('www.')) return true;
  const host = t.split('/')[0];
  const parts = host.split('.');
  if (parts.length < 2 || !parts[0]) return false;
  const tld = parts[parts.length - 1];
  return tld.length >= 2 && /^[a-zA-Z]+$/.test(tld);
}

function collapse(tokens) {
  const joined = tokens.join(' ');
  const half = Math.floor(joined.length / 2);
  if (half > 3 && joined.length % 2 === 1 &&
      joined.slice(0, half) === joined.slice(half + 1) && joined[half] === ' ') {
    return joined.slice(0, half);
  }
  return joined;
}
