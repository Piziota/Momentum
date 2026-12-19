// One stroke-drawn set, so icons look the same on every machine. The Unicode
// symbols they replace came out as colour emoji on some and thin glyphs on others.

const PATHS = {
  today: '<circle cx="12" cy="12" r="4"/><path d="M12 3v1.6M12 19.4V21M3 12h1.6M19.4 12H21M5.6 5.6l1.2 1.2M17.2 17.2l1.2 1.2M18.4 5.6l-1.2 1.2M6.8 17.2l-1.2 1.2"/>',
  calendar: '<rect x="4" y="5.5" width="16" height="14.5" rx="3.5"/><path d="M4 10.2h16M8.5 3.5v3.6M15.5 3.5v3.6"/>',
  upcoming: '<path d="M4 12h15M13 6l6 6-6 6"/>',
  doc: '<path d="M7 3.500h7l4.500 4.500V19a1.500 1.500 0 0 1-1.500 1.500H7A1.500 1.500 0 0 1 5.500 19V5A1.500 1.500 0 0 1 7 3.500z"/><path d="M14 3.500V8h4.500M8.500 12.500h7M8.500 16h5"/>',
  lock: '<rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 7 0v2.500"/>',
  unlock: '<rect x="5" y="10.500" width="14" height="10" rx="2.500"/><path d="M8.500 10.500V8a3.500 3.500 0 0 1 6.800-1.200"/>',
  back: '<path d="m14.500 6-6 6 6 6"/>',
  timeline: '<path d="M4 4.500v15M7.500 7.500h7M10 12h8.500M7.500 16.500h5" stroke-width="2.200"/>',
  book: '<path d="M12 6.8C10.2 5.3 7.6 4.8 4 5v13.2c3.6-.2 6.2.3 8 1.8 1.8-1.500 4.4-2 8-1.800V5c-3.600-.2-6.200.3-8 1.800zM12 6.800V20"/>',
  list: '<path d="M9 6.500h11M9 12h11M9 17.500h11"/><path d="M4.500 6.500h.01M4.500 12h.01M4.500 17.500h.01" stroke-width="2.600"/>',
  tag: '<path d="M9.500 4 7.500 20M16.500 4l-2 16M4.500 9h16M3.500 15h16"/>',
  search: '<circle cx="10.800" cy="10.800" r="6.300"/><path d="m15.500 15.500 4.500 4.500"/>',
  theme: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  import: '<path d="M12 4v10.500M8 10.800l4 4 4-4M5 15.500V17a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3v-1.500"/>',
  export: '<path d="M12 15V4.200M8 8l4-4 4 4M5 15.500V17a3 3 0 0 0 3 3h8a3 3 0 0 0 3-3v-1.500"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5.500 12.500 4.300 4.300L18.500 7.500"/>',
  alert: '<path d="M12 4.200 3.600 18.800a.9.9 0 0 0 .8 1.200h15.200a.9.9 0 0 0 .8-1.200zM12 10v4.200M12 17h.01"/>',
  clock: '<circle cx="12" cy="12" r="8"/><path d="M12 7.500V12l3 2"/>',
  folder: '<path d="M3.500 8a2.500 2.500 0 0 1 2.500-2.500h3.300l2.200 2.500H18a2.500 2.500 0 0 1 2.500 2.500V16a2.500 2.500 0 0 1-2.500 2.500H6A2.500 2.500 0 0 1 3.500 16z"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1"/>',
  trash: '<path d="M4.500 7h15M9.500 7V4.800h5V7M6.500 7l.8 11.200A2 2 0 0 0 9.300 20h5.400a2 2 0 0 0 2-1.800L17.500 7M10.300 11v5M13.700 11v5"/>',
  pencil: '<path d="m4.500 19.500.9-4L16 4.900a1.700 1.700 0 0 1 2.400 0l.7.7a1.700 1.700 0 0 1 0 2.400L8.500 18.600z"/>',
  chevron: '<path d="m9.500 6 6 6-6 6"/>',
  steps: '<path d="m4 7 1.600 1.600L8.500 5.500M4 16l1.600 1.600 2.900-3.100M12 7.500h8M12 16.500h8"/>',
  star: '<path d="m12 4 2.400 5 5.600.8-4 3.900.9 5.500L12 16.600l-4.900 2.600.9-5.500-4-3.900 5.600-.8z"/>',
  repeat: '<path d="M5 11a6 6 0 0 1 6-5h7M15.500 3.500 18 6l-2.500 2.500M19 13a6 6 0 0 1-6 5H6M8.500 20.500 6 18l2.500-2.500"/>',
  hourglass: '<path d="M7 4h10M7 20h10M8 4c0 4 2.500 5.500 4 8-1.500 2.500-4 4-4 8M16 4c0 4-2.500 5.500-4 8 1.500 2.500 4 4 4 8"/>',
  bolt: '<path d="M13.500 3 5.500 13.500h5.700L10.500 21l8-10.500h-5.700z" fill="currentColor"/>',
};

export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('class', 'icn');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = PATHS[name];
  return s;
}
