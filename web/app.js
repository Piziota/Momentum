import { Store, KINDS, startOfDay, resourceDisplayTitle, resourceHost, resourceHasLink, resourceURL } from './store.js';
import { parseCapture, parseResource, suggestKind } from './parser.js';
import { seed } from './sample.js';
import { icon } from './icons.js';
import { isPin, protect, reseal, unlock } from './vault.js';
import { isNative, openExternal, saveAs, openFile, onQuickCapture, storeLocation } from './platform.js';

const store = new Store();
let route = { kind: 'today' };
let query = '';
let openTopics = new Set();

const $ = (sel) => document.querySelector(sel);
const el = (tag, cls, text) => {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text !== undefined) n.textContent = text;
  return n;
};
const iconButton = (name, label, cls) => {
  const b = el('button', cls);
  b.title = label;
  b.setAttribute('aria-label', label);
  b.append(icon(name));
  return b;
};

// ---- formatting ---------------------------------------------------------

const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function dueLabel(t) {
  const d = store.due(t);
  if (!d) return '';
  const off = store.dueDayOffset(t);
  const time = (d.getHours() || d.getMinutes())
    ? ' ' + d.getHours().toString().padStart(2, '0') + ':' + d.getMinutes().toString().padStart(2, '0')
    : '';
  if (off === 0) return 'Today' + time;
  if (off === 1) return 'Tomorrow' + time;
  if (off === -1) return 'Yesterday' + time;
  if (off > 1 && off < 7) return DAY[d.getDay()] + time;
  return d.getDate() + ' ' + MON[d.getMonth()] + time;
}

const dayMonth = (iso) => { const d = new Date(iso); return d.getDate() + ' ' + MON[d.getMonth()]; };
const PRIO_COLOR = ['transparent', 'var(--blue)', 'var(--amber)', 'var(--red)'];
const KIND = {
  project: { label: 'Project', blurb: 'Multi-step, over days', glyph: 'folder' },
  learning: { label: 'Learning', blurb: 'Ongoing, no deadline', glyph: 'book' },
  event: { label: 'Event', blurb: 'Happens on one day', glyph: 'star' },
  task: { label: 'Task', blurb: 'A single thing to do', glyph: 'check' },
};

// ---- sidebar ------------------------------------------------------------

function navRow({ glyph, dot, label, count, on, onClick }) {
  const b = el('button', 'row' + (on ? ' on' : ''));
  if (dot) { const d = el('div', 'dot'); d.style.background = dot; b.append(d); }
  else b.append(icon(glyph));
  b.append(el('span', 'label', label));
  if (count) b.append(el('span', 'count', String(count)));
  b.onclick = onClick;
  return b;
}

function go(r) {
  if (r.kind !== route.kind || r.id !== route.id) timelineScroll = null;
  // Leaving a document locks it again.
  if (route.kind === 'doc' && !(r.kind === 'doc' && openDoc?.id === r.id)) closeDoc();
  route = r; query = ''; $('#search').value = '';
  render();
  // Only a change of page animates. render() also runs on every tick of a checkbox.
  const view = $('#view');
  view.scrollTop = 0;
  view.classList.remove('enter');
  void view.offsetWidth;
  view.classList.add('enter');
}

function renderNav() {
  const nav = $('#nav');
  nav.replaceChildren();
  const is = (k, id) => route.kind === k && route.id === id;

  nav.append(
    navRow({ glyph: 'today', label: 'Today', count: store.overdue.length + store.dueToday.length,
             on: is('today'), onClick: () => go({ kind: 'today' }) }),
    navRow({ glyph: 'calendar', label: 'Calendar',
             on: is('calendar'), onClick: () => go({ kind: 'calendar' }) }),
    navRow({ glyph: 'upcoming', label: 'Upcoming', count: store.upcoming.length,
             on: is('upcoming'), onClick: () => go({ kind: 'upcoming' }) }),
    navRow({ glyph: 'book', label: 'Learning', count: store.unreadLinks,
             on: is('learning'), onClick: () => go({ kind: 'learning' }) }),
    navRow({ glyph: 'doc', label: 'Documents', count: store.documents.length,
             on: is('documents') || route.kind === 'doc', onClick: () => go({ kind: 'documents' }) }),
    navRow({ glyph: 'list', label: 'All tasks', count: store.openTasks.length,
             on: is('all'), onClick: () => go({ kind: 'all' }) }),
  );

  nav.append(sectionHead('Projects', () => startInline('project')));
  if (adding === 'project') nav.append(inlineField('New project', (v) => {
    const p = store.addProject(v); go({ kind: 'project', id: p.id });
  }));
  for (const p of store.projects.filter((p) => !p.archived)) {
    nav.append(navRow({ dot: p.colorHex, label: p.name,
      count: store.openTasks.filter((t) => t.projectID === p.id).length,
      on: is('project', p.id), onClick: () => go({ kind: 'project', id: p.id }) }));
  }

  nav.append(sectionHead('Tags', () => startInline('tag')));
  if (adding === 'tag') nav.append(inlineField('New tag', (v) => {
    const t = store.tagNamed(v); go({ kind: 'tag', id: t.id });
  }));
  for (const t of store.tags) {
    nav.append(navRow({ glyph: 'tag', label: t.name,
      count: store.openTasks.filter((x) => (x.tagIDs ?? []).includes(t.id)).length,
      on: is('tag', t.id), onClick: () => go({ kind: 'tag', id: t.id }) }));
  }
}

let adding = null;
function startInline(what) { adding = what; renderNav(); setTimeout(() => $('.inline-add input')?.focus(), 0); }

function sectionHead(label, onAdd) {
  const h = el('div', 'nav-section');
  h.append(el('span', null, label));
  const b = iconButton('plus', 'Add a ' + label.toLowerCase().replace(/s$/, ''));
  b.onclick = onAdd;
  h.append(b);
  return h;
}

function inlineField(placeholder, commit) {
  const wrap = el('div', 'inline-add');
  const i = el('input');
  i.placeholder = placeholder;
  i.onkeydown = (e) => {
    if (e.key === 'Enter' && i.value.trim()) { adding = null; commit(i.value.trim()); }
    if (e.key === 'Escape') { adding = null; renderNav(); }
  };
  i.onblur = () => { adding = null; renderNav(); };
  wrap.append(i);
  return wrap;
}

// ---- task rows ----------------------------------------------------------

function taskRow(t) {
  const row = el('div', 'task' + (store.isDone(t) ? ' done' : ''));
  if (route.kind === 'calendar' && !query) dragTask(row, t);

  const prio = el('div', 'prio');
  prio.style.background = PRIO_COLOR[t.priority ?? 0];
  row.append(prio);

  const check = iconButton('check', store.isDone(t) ? 'Mark not done' : 'Mark done',
    'check' + (store.isDone(t) ? ' done' : ''));
  check.onclick = () => store.toggleDone(t.id);
  row.append(check);

  const body = el('div', 'task-body');
  body.append(el('div', 'task-title', t.title));

  const meta = el('div', 'task-meta');
  const add = (glyph, text, cls) => {
    const c = el('span', 'chip' + (cls ? ' ' + cls : ''));
    c.append(icon(glyph), text);
    meta.append(c);
  };
  if (store.due(t)) add(store.isOverdue(t) ? 'alert' : 'clock', dueLabel(t), store.isOverdue(t) ? 'late' : null);
  const kind = KIND[t.kind] ?? KIND.task;
  const kindChip = el('button', 'chip kind');
  kindChip.title = 'Change category';
  kindChip.setAttribute('aria-label', 'Category: ' + kind.label + '. Change');
  kindChip.append(icon(kind.glyph), kind.label);
  kindChip.onclick = () => changeKind(t);
  meta.append(kindChip);
  if (t.projectID) {
    const c = el('span', 'chip');
    const d = el('span', 'dot');
    d.style.background = store.projects.find((p) => p.id === t.projectID)?.colorHex;
    c.append(d, store.projectName(t.projectID));
    meta.append(c);
  }
  const cps = t.checkpoints ?? [];
  if (cps.length) add('steps', cps.filter((c) => c.done).length + '/' + cps.length);
  if (store.links(t).length) add('link', String(store.links(t).length));
  if (t.estimateHours) add('hourglass', t.estimateHours + 'h');
  for (const id of t.tagIDs ?? []) {
    const tag = store.tag(id);
    if (!tag) continue;
    const c = el('span', 'tagchip', tag.name);
    meta.append(c);
  }
  body.append(meta);

  if (cps.length) {
    const list = el('div', 'cps');
    for (const c of cps) {
      const r = el('div', 'cp' + (c.done ? ' done' : ''));
      const box = iconButton('check', c.done ? 'Mark step not done' : 'Mark step done',
        'box' + (c.done ? ' done' : ''));
      box.onclick = () => store.toggleCheckpoint(t.id, c.id);
      r.append(box, el('span', null, c.title));
      list.append(r);
    }
    body.append(list);
  }
  row.append(body);

  const acts = el('div', 'task-actions');
  const cp = iconButton('steps', 'Add a checkpoint');
  cp.onclick = async () => {
    const v = await ask({ title: 'New checkpoint', input: '', placeholder: 'What is the next step?', ok: 'Add' });
    if (v) store.addCheckpoint(t.id, v);
  };
  const del = iconButton('trash', 'Delete');
  del.onclick = async () => {
    if (await ask({ title: 'Delete “' + t.title + '”?', body: 'This can’t be undone.', ok: 'Delete', danger: true })) store.remove(t.id);
  };
  acts.append(cp, del);
  row.append(acts);
  return row;
}

function taskList(items, emptyText) {
  if (!items.length) return emptyState('check', emptyText);
  const card = el('div', 'card');
  items.forEach((t) => card.append(taskRow(t)));
  return card;
}

function emptyState(glyph, text) {
  const e = el('div', 'empty');
  const big = el('div', 'big');
  big.append(icon(glyph));
  e.append(big, el('div', null, text));
  return e;
}

function sectionHeading(label, count, color) {
  const h = el('h3', 'section-head', label);
  if (count) {
    const n = el('span', null, String(count));
    n.style.color = color;
    h.append(n);
  }
  return h;
}

// ---- views --------------------------------------------------------------

function todayView(view) {
  const now = new Date();
  const hour = now.getHours();
  const greet = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
  view.append(el('div', 'greet', greet));
  view.append(el('div', 'greet-sub', now.toLocaleDateString(undefined,
    { weekday: 'long', day: 'numeric', month: 'long' })));

  const over = store.overdue, today = store.dueToday;

  const stats = el('div', 'stats card');
  const stat = (n, label, glyph, late) => {
    const s = el('div', 'stat' + (late ? ' late' : ''));
    const cap = el('div', 'cap');
    cap.append(icon(glyph), label);
    s.append(cap, el('div', 'n', String(n)));
    return s;
  };
  stats.append(
    stat(today.length, 'Due today', 'today'),
    stat(over.length, 'Overdue', 'alert', over.length > 0),
    stat(store.openTasks.length, 'Open', 'list'),
    stat(store.unreadLinks, 'Links to read', 'book'),
  );
  view.append(stats);

  const lists = el('div');
  if (over.length) lists.append(sectionHeading('Overdue', over.length, 'var(--red)'), taskList(over, ''));
  lists.append(sectionHeading('Today', today.length, 'var(--text-faint)'),
    taskList(today, over.length ? 'Nothing else due today.' : "Nothing is due — you're clear."));
  const cols = el('div', 'today-cols');
  cols.append(lists, miniMonth());
  view.append(cols);
}

// ---- calendar -----------------------------------------------------------

const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const sameDay = (a, b) => a.toDateString() === b.toDateString();
const longDay = (d) => d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });

// 0 is Sunday. Where a week starts depends on the region, so ask.
const locale = new Intl.Locale(navigator.language);
const WEEK_START = ((locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay ?? 1) % 7;

let calDay = startOfDay(new Date());    // the selected day
let calMonth = calDay;      // any day in the month on show

function showDay(d) { calDay = calMonth = startOfDay(d); }

/** Whole weeks covering the month, so the first and last rows borrow from its neighbours. */
function monthDays() {
  const first = new Date(calMonth.getFullYear(), calMonth.getMonth(), 1);
  const lead = (first.getDay() - WEEK_START + 7) % 7;
  const length = new Date(calMonth.getFullYear(), calMonth.getMonth() + 1, 0).getDate();
  return Array.from({ length: Math.ceil((lead + length) / 7) * 7 }, (_, i) => addDays(first, i - lead));
}

function monthHead(cls) {
  const h = el('div', cls);
  h.append(el('h3', null, calMonth.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })));
  const shift = (name, label, n) => {
    const b = iconButton('chevron', label, name);
    b.onclick = () => {
      calMonth = new Date(calMonth.getFullYear(), calMonth.getMonth() + n, 1);
      render();
      $('#view .' + name).focus();
    };
    return b;
  };
  const now = el('button', 'btn ghost', 'Today');
  now.onclick = () => { showDay(new Date()); render(); };
  h.append(now, shift('prev', 'Previous month', -1), shift('next', 'Next month', 1));
  return h;
}

function weekdayRow() {
  return Array.from({ length: 7 }, (_, i) => el('div', 'weekday', DAY[(WEEK_START + i) % 7]));
}

function dayClasses(d) {
  return (sameDay(d, new Date()) ? ' today' : '') + (d.getMonth() === calMonth.getMonth() ? '' : ' outside');
}

/** The small month on Today. Picking a day opens it on the Calendar page. */
function miniMonth() {
  const wrap = el('aside', 'mini');
  const grid = el('div', 'mini-grid card');
  grid.append(...weekdayRow());
  for (const d of monthDays()) {
    const open = store.tasksOn(d).filter((t) => !store.isDone(t));
    const b = el('button', 'mini-day' + dayClasses(d), String(d.getDate()));
    b.setAttribute('aria-label', longDay(d) + (open.length ? ', ' + open.length + ' due' : ''));
    if (open.length) b.append(el('span', 'due-dot' + (open.some((t) => store.isOverdue(t)) ? ' late' : '')));
    b.onclick = () => { showDay(d); go({ kind: 'calendar' }); };
    grid.append(b);
  }
  wrap.append(monthHead('section-head month-head'), grid);
  return wrap;
}

function dragTask(node, t) {
  node.draggable = true;
  node.ondragstart = (e) => {
    e.stopPropagation();
    e.dataTransfer.setData('text/plain', t.id);
    e.dataTransfer.effectAllowed = 'move';
  };
}

function dayCell(d) {
  const tasks = store.tasksOn(d), selected = sameDay(d, calDay);
  const cell = el('div', 'day' + dayClasses(d) + (selected ? ' on' : ''));
  cell.setAttribute('role', 'button');
  cell.setAttribute('aria-pressed', String(selected));
  cell.setAttribute('aria-label', longDay(d) + ', ' + tasks.length + (tasks.length === 1 ? ' task' : ' tasks'));
  cell.tabIndex = selected ? 0 : -1;
  cell.append(el('span', 'num', String(d.getDate())));

  // Four lines fit. With more than that, the last one says how many are hidden.
  const shown = tasks.length > 4 ? 3 : tasks.length;
  for (const t of tasks.slice(0, shown)) {
    const c = el('div', 'event' + (store.isDone(t) ? ' done' : store.isOverdue(t) ? ' late' : ''), t.title);
    c.style.setProperty('--c', store.project(t.projectID)?.colorHex ?? 'var(--text-faint)');
    c.title = t.title;
    dragTask(c, t);
    cell.append(c);
  }
  if (tasks.length > shown) cell.append(el('div', 'more', '+' + (tasks.length - shown) + ' more'));

  cell.onclick = () => { calDay = d; render(); $('.day.on')?.focus(); };
  cell.ondragover = (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'move'; cell.classList.add('over'); };
  cell.ondragleave = (e) => { if (!cell.contains(e.relatedTarget)) cell.classList.remove('over'); };
  cell.ondrop = (e) => {
    e.preventDefault();
    cell.classList.remove('over');
    const t = store.tasks.find((x) => x.id === e.dataTransfer.getData('text/plain'));
    if (!t) return;
    calDay = d;
    store.moveTo(t.id, d);
    toast('Moved “' + t.title + '” to ' + dayMonth(d));
  };
  return cell;
}

function calendarView(view) {
  const grid = el('div', 'month card');
  grid.append(...weekdayRow(), ...monthDays().map(dayCell));
  grid.onkeydown = (e) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (!step) return;
    e.preventDefault();
    showDay(addDays(calDay, step));
    render();
    $('.day.on').focus();
  };

  const agenda = el('div', 'agenda card');
  agenda.append(el('h3', null, longDay(calDay)));
  const tasks = store.tasksOn(calDay);
  if (tasks.length) agenda.append(...tasks.map(taskRow));
  else agenda.append(el('p', null, 'Nothing scheduled. Drag a task here, or add one below.'));

  const add = el('div', 'paste');
  const i = el('input');
  i.placeholder = 'Add to this day';
  i.setAttribute('aria-label', 'Add a task on ' + longDay(calDay));
  i.onkeydown = (e) => {
    if (e.key === 'Enter' && addCaptured(i.value, { day: calDay })) $('.agenda .paste input').focus();
  };
  add.append(icon('plus'), i);
  agenda.append(add);

  const cols = el('div', 'cal-cols');
  cols.append(grid, agenda);
  view.append(monthHead('month-head'), cols);
}

function learningView(view) {
  const add = el('div', 'card');
  const paste = el('div', 'paste');
  const i = el('input');
  i.placeholder = 'New topic — what are you learning?';
  i.onkeydown = (e) => {
    if (e.key === 'Enter' && i.value.trim()) {
      const t = store.addTopic(i.value.trim());
      openTopics.add(t.id);
      i.value = '';
    }
  };
  paste.append(icon('plus'), i);
  add.append(paste);
  view.append(add);

  const topics = query ? store.learningTopics.filter((t) =>
      t.title.toLowerCase().includes(query.toLowerCase()) ||
      store.links(t).some((r) => (r.title + ' ' + r.url).toLowerCase().includes(query.toLowerCase())))
    : store.learningTopics;

  if (!topics.length) {
    view.append(emptyState('book', 'No topics yet. Add one above, then paste links under it.'));
    return;
  }
  topics.forEach((t) => view.append(topicCard(t)));
}

function topicCard(t) {
  const card = el('div', 'card topic');
  const head = el('div', 'topic-head');
  const caret = iconButton('chevron', openTopics.has(t.id) ? 'Hide links' : 'Show links',
    'caret' + (openTopics.has(t.id) ? ' open' : ''));
  caret.onclick = () => {
    openTopics.has(t.id) ? openTopics.delete(t.id) : openTopics.add(t.id);
    render();
  };
  const links = store.links(t), unread = store.unread(t);
  head.append(caret, el('h3', null, t.title));
  head.append(el('span', 'badge read', (links.length - unread) + ' of ' + links.length + ' read'));
  if (unread) head.append(el('span', 'badge todo', unread + ' to read'));
  const spacer = el('span'); spacer.style.flex = '1';
  const del = iconButton('trash', 'Delete this topic', 'quiet');
  del.onclick = async () => {
    if (await ask({ title: 'Delete “' + t.title + '”?', body: 'Its links go with it. This can’t be undone.', ok: 'Delete', danger: true })) store.remove(t.id);
  };
  const recat = iconButton('pencil', 'Change category', 'quiet');
  recat.onclick = () => changeKind(t);
  head.append(spacer, recat, del);
  card.append(head);

  if (openTopics.has(t.id) || query) {
    links.forEach((r) => card.append(resourceRow(t, r)));
    const paste = el('div', 'paste');
    const i = el('input');
    i.placeholder = 'Paste a link…';
    i.onkeydown = (e) => {
      if (e.key === 'Enter' && i.value.trim()) {
        const p = parseResource(i.value.trim());
        store.addResource(t.id, p.url, p.title);
        i.value = '';
      }
    };
    paste.append(icon('link'), i);
    card.append(paste);
  }
  return card;
}

function resourceRow(t, r) {
  const row = el('div', 'res' + (r.done ? ' done' : ''));
  const check = iconButton('check', r.done ? 'Mark unread' : 'Mark read', 'check' + (r.done ? ' done' : ''));
  check.onclick = () => store.toggleResource(t.id, r.id);
  row.append(check);

  const body = el('div', 'task-body');
  const title = el('div', 'res-title', resourceDisplayTitle(r));
  if (resourceHasLink(r)) {
    title.style.cursor = 'pointer';
    title.onclick = () => openExternal(resourceURL(r));
  }
  body.append(title);

  const sub = el('div', 'res-sub');
  if (resourceHasLink(r)) sub.append(el('span', null, resourceHost(r)));
  else sub.append(el('span', 'nolink', 'no link'));
  sub.append(el('span', null, ' · added ' + dayMonth(r.addedAt)));
  body.append(sub);
  row.append(body);

  const acts = el('div', 'task-actions');
  if (!resourceHasLink(r)) {
    const addLink = iconButton('link', 'Add the link');
    addLink.onclick = async () => {
      const v = await ask({ title: 'Add the link', input: '', placeholder: 'https://', ok: 'Add' });
      if (v) { const p = parseResource(v); store.updateResource(t.id, r.id, { url: p.url }); }
    };
    acts.append(addLink);
  }
  const ren = iconButton('pencil', 'Rename');
  ren.onclick = async () => {
    const v = await ask({ title: 'Rename link', input: r.title || resourceDisplayTitle(r), ok: 'Save' });
    if (v !== null) store.updateResource(t.id, r.id, { title: v });
  };
  const del = iconButton('trash', 'Remove');
  del.onclick = () => store.removeResource(t.id, r.id);
  acts.append(ren, del);
  row.append(acts);
  return row;
}

// ---- render -------------------------------------------------------------

function routeInfo() {
  switch (route.kind) {
    case 'today': return ['Today', store.overdue.length + ' overdue · ' + store.dueToday.length + ' due today'];
    case 'calendar': return ['Calendar', store.openTasks.filter((t) => store.due(t)).length + ' open with a date'];
    case 'upcoming': return ['Upcoming', store.upcoming.length + ' with a date ahead'];
    case 'learning': return ['Learning',
      store.learningTopics.length + ' topics · ' + store.totalLinks + ' links · ' + store.unreadLinks + ' to read'];
    case 'documents': return ['Documents', store.documents.length === 1 ? '1 document' : store.documents.length + ' documents'];
    case 'doc': return ['Documents', ''];
    case 'all': return ['All tasks', store.openTasks.length + ' open · ' + store.tasks.length + ' in all'];
    case 'project': return [store.projectName(route.id), ''];
    case 'tag': return ['#' + (store.tag(route.id)?.name ?? ''), ''];
  }
  return ['Momentum', ''];
}

function render() {
  renderNav();
  renderModes();
  const plotting = mode === 'timeline' && LIST_ROUTES.includes(route.kind);
  // A timeline is searched within its own list, as on the Mac; the list view searches everything.
  const [title, sub] = query && !plotting ? ['Search', '"' + query + '"'] : routeInfo();
  $('#route-title').textContent = title;
  $('#route-sub').textContent = plotting && query ? 'Matching "' + query + '"' : sub;

  const view = $('#view');
  view.replaceChildren();

  if (plotting) return timelineView(view, listItems());
  if (query && route.kind !== 'learning') {
    view.append(taskList(store.search(query), 'Nothing matches "' + query + '".'));
    return;
  }
  switch (route.kind) {
    case 'today': return todayView(view);
    case 'calendar': return calendarView(view);
    case 'learning': return learningView(view);
    case 'documents': return docsView(view);
    case 'doc': return docView(view);
    case 'upcoming': return void view.append(taskList(store.upcoming, 'Nothing scheduled ahead.'));
    case 'all': return void view.append(taskList(
      [...store.openTasks, ...store.tasks.filter((t) => store.isDone(t))], 'No tasks yet.'));
    case 'project': return void view.append(taskList(
      store.tasks.filter((t) => t.projectID === route.id), 'Nothing in this project yet.'));
    case 'tag': return void view.append(taskList(
      store.tasks.filter((t) => (t.tagIDs ?? []).includes(route.id)), 'Nothing with this tag yet.'));
  }
}

// ---- timeline -----------------------------------------------------------
// The Mac app's Gantt chart: a bar per task from start to due, grouped by
// project, with checkpoint progress, events as diamonds and dependency arrows.
// As on the Mac it is not a page of its own but a way of looking at a list:
// Today, Upcoming, All tasks, a project or a tag, through the List / Timeline switch.

const LIST_ROUTES = ['today', 'upcoming', 'all', 'project', 'tag'];
let mode = 'list';

function renderModes() {
  const box = $('#modes');
  box.replaceChildren();
  box.hidden = !LIST_ROUTES.includes(route.kind);
  for (const [value, label, glyph] of [['list', 'List', 'list'], ['timeline', 'Timeline', 'timeline']]) {
    const b = el('button');
    b.append(icon(glyph), label);
    b.setAttribute('aria-pressed', String(mode === value));
    b.onclick = () => { mode = value; timelineScroll = null; render(); };
    box.append(b);
  }
}

/**
 * What the Mac app's AppStore.items(for:) gives a list, which is what its
 * timeline plots: Today is overdue, due today or in progress; Upcoming is
 * anything with a due date; finished tasks are left out; the search box
 * narrows it the way the Mac's does.
 */
function listItems() {
  let out;
  switch (route.kind) {
    case 'today': out = store.tasks.filter((t) => store.isOverdue(t) || store.dueDayOffset(t) === 0 || t.status === 'active'); break;
    case 'upcoming': out = store.tasks.filter((t) => store.due(t)); break;
    case 'project': out = store.tasks.filter((t) => t.projectID === route.id); break;
    case 'tag': out = store.tasks.filter((t) => (t.tagIDs ?? []).includes(route.id)); break;
    default: out = store.tasks;
  }
  out = out.filter((t) => !store.isDone(t));
  const q = query.trim().toLowerCase();
  if (q) {
    const has = (s) => (s ?? '').toLowerCase().includes(q);
    out = out.filter((t) => has(t.title) || has(t.notes)
      || (t.checkpoints ?? []).some((c) => has(c.title))
      || (t.pages ?? []).some((p) => has(p.title) || has(p.body))
      || (t.tagIDs ?? []).some((id) => has(store.tag(id)?.name)));
  }
  return out;
}

let dayWidth = 30;           // the zoom
let timelineScroll = null;   // kept across redraws, so a drag does not jump the view

const NAME_W = 230, GROUP_H = 32, ROW_H = 38;
const days = (a, b) => Math.round((startOfDay(b) - startOfDay(a)) / 864e5);
const shiftISO = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x.toISOString(); };

function timelineRows(items) {
  const groups = store.projects.map((p) => [p, items.filter((t) => t.projectID === p.id)]);
  const loose = items.filter((t) => !store.project(t.projectID));
  if (loose.length) groups.push([null, loose]);
  const rows = [];
  for (const [p, list] of groups) {
    if (!list.length) continue;
    rows.push({ group: p, count: list.filter((t) => !store.isDone(t)).length });
    list.sort((a, b) => store.span(a).start - store.span(b).start).forEach((t) => rows.push({ task: t }));
  }
  return rows;
}

function timelineView(view, items) {
  const rows = timelineRows(items);
  const tools = el('div', 'gantt-tools');
  const zoom = el('label', 'zoom');
  const range = el('input');
  Object.assign(range, { type: 'range', min: 14, max: 62, value: dayWidth });
  range.setAttribute('aria-label', 'Zoom');
  range.oninput = () => { dayWidth = +range.value; render(); $('.zoom input')?.focus(); };
  zoom.append(icon('timeline'), range);
  const legend = el('div', 'legend');
  legend.innerHTML = '<span><i class="lg-plan"></i>Planned</span><span><i class="lg-done"></i>Progress</span>' +
    '<span><i class="lg-event"></i>Event</span><span><i class="lg-today"></i>Today</span><span><i class="lg-dep"></i>Depends on</span>';
  tools.append(zoom, legend);
  view.append(tools);
  if (!rows.length) return void view.append(emptyState('timeline', query
    ? 'Nothing here matches "' + query + '".'
    : 'Nothing to plot. Give a task a start and a due date and it shows up here as a bar.'));

  // Bounds: everything, today, and a little air either side.
  const today = startOfDay(new Date());
  const spans = rows.filter((r) => r.task).map((r) => store.span(r.task));
  let lo = new Date(Math.min(today, ...spans.map((s) => startOfDay(s.start))));
  let hi = new Date(Math.max(today, ...spans.map((s) => startOfDay(s.end))));
  lo = addDays(lo, -4); hi = addDays(hi, 8);
  const count = Math.max(32, days(lo, hi) + 1);
  const W = count * dayWidth;

  // Where each task's bar sits, in days from the first column.
  const place = new Map();
  let y = 0;
  for (const r of rows) {
    r.y = y;
    y += r.group !== undefined ? GROUP_H : ROW_H;
    if (!r.task) continue;
    const t = r.task, s = store.span(t);
    if (t.kind === 'event') place.set(t.id, { a: days(lo, store.due(t) ?? s.end), b: null, y: r.y });
    else place.set(t.id, { a: days(lo, s.start), b: days(lo, s.end), y: r.y });
  }
  const H = y;

  const wrap = el('div', 'gantt card');
  const scroller = el('div', 'gantt-scroll');
  scroller.onscroll = () => { timelineScroll = scroller.scrollLeft; };
  const inner = el('div', 'gantt-inner');
  inner.style.width = NAME_W + W + 'px';

  // Header: months over days.
  const head = el('div', 'g-head');
  const corner = el('div', 'g-name g-corner', 'Task');
  const dates = el('div', 'g-dates');
  dates.style.width = W + 'px';
  const months = el('div', 'g-months'), dayStrip = el('div', 'g-days');
  for (let i = 0; i < count; i++) {
    const d = addDays(lo, i);
    // One run per month; its label sticks beside the names while the month is on screen.
    if (i === 0 || d.getDate() === 1) {
      const run = el('div');
      const left = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate() - d.getDate() + 1;
      run.style.width = Math.min(left, count - i) * dayWidth + 'px';
      run.append(el('span', null, d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })));
      months.append(run);
    }
    const c = el('span', 'g-day' + (sameDay(d, today) ? ' today' : '') + (d.getDay() % 6 === 0 ? ' weekend' : ''));
    c.style.width = dayWidth + 'px';
    if (dayWidth >= 26) c.append(el('small', null, DAY[d.getDay()][0]));
    c.append(el('b', null, String(d.getDate())));
    dayStrip.append(c);
  }
  dates.append(months, dayStrip);
  head.append(corner, dates);

  // Body: names on the left, the plot beside them.
  const body = el('div', 'g-body');
  body.style.height = H + 'px';
  for (const r of rows) {
    const line = el('div', 'g-row' + (r.task ? '' : ' g-group'));
    line.style.height = (r.task ? ROW_H : GROUP_H) + 'px';
    const name = el('div', 'g-name');
    if (r.task) {
      const t = r.task;
      const check = iconButton('check', 'Mark done', 'check');
      check.onclick = () => store.toggleDone(t.id);
      name.append(check, el('span', 'g-title', t.title));
      if (store.isBlocked(t)) { const l = icon('lock'); l.classList.add('g-blocked'); name.append(l); }
      const cps = t.checkpoints ?? [];
      if (cps.length) name.append(el('span', 'g-steps', cps.filter((c) => c.done).length + '/' + cps.length));
    } else {
      const dot = el('span', 'dot');
      dot.style.background = r.group?.colorHex ?? 'var(--text-faint)';
      name.append(dot, el('span', 'g-title', r.group?.name ?? 'No project'), el('span', 'g-count', String(r.count)));
    }
    line.append(name);
    body.append(line);
  }

  const plot = el('div', 'g-plot');
  Object.assign(plot.style, { width: W + 'px', height: H + 'px', left: NAME_W + 'px',
    backgroundSize: dayWidth + 'px 100%' });

  // Weekends, row lines, today and dependency arrows in one drawing.
  const svgNS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNS, 'svg');
  svg.setAttribute('class', 'g-svg');
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  const draw = (tag, attrs) => { const n = document.createElementNS(svgNS, tag); for (const k in attrs) n.setAttribute(k, attrs[k]); svg.append(n); return n; };
  for (let i = 0; i < count; i++) if (addDays(lo, i).getDay() % 6 === 0) draw('rect', { x: i * dayWidth, y: 0, width: dayWidth, height: H, class: 'g-weekend' });
  for (const r of rows) draw('line', { x1: 0, x2: W, y1: r.y, y2: r.y, class: 'g-rule' });
  const tx = days(lo, today) * dayWidth + dayWidth / 2;
  draw('line', { x1: tx, x2: tx, y1: 0, y2: H, class: 'g-today' });
  const box = (id) => {
    const p = place.get(id);
    if (!p) return null;
    const x = p.a * dayWidth + 2, w = p.b === null ? 16 : Math.max(dayWidth - 4, (p.b - p.a + 1) * dayWidth - 4);
    return { x, r: x + w, m: p.y + ROW_H / 2 };
  };
  for (const r of rows) {
    if (!r.task) continue;
    const to = box(r.task.id);
    for (const dep of r.task.dependsOn ?? []) {
      const from = box(dep);
      if (!from || !to) continue;
      const late = from.r > to.x;   // the prerequisite ends after this one starts
      const sx = from.r, sy = from.m, ex = to.x - 5, ey = to.m, mx = Math.max(sx + 10, ex - 12);
      draw('path', { d: `M${sx},${sy} C${mx},${sy} ${mx},${ey} ${ex},${ey}`, class: 'g-dep' + (late ? ' late' : '') });
      draw('path', { d: `M${ex + 5},${ey} L${ex - 1},${ey - 3.4} L${ex - 1},${ey + 3.4} Z`, class: 'g-head-arrow' + (late ? ' late' : '') });
    }
  }
  plot.append(svg);

  for (const r of rows) if (r.task) plot.append(timelineBar(r.task, place.get(r.task.id)));
  body.append(plot);
  inner.append(head, body);
  scroller.append(inner);
  wrap.append(scroller);
  view.append(wrap);

  // Same place as before a redraw; the first time, with today near the left.
  scroller.scrollLeft = timelineScroll ?? Math.max(0, tx - 4 * dayWidth);
}

function timelineBar(t, p) {
  const tint = store.project(t.projectID)?.colorHex ?? 'var(--fill-accent)';
  const event = p.b === null;
  const bar = el('div', event ? 'g-event' : 'g-bar');
  bar.style.setProperty('--c', tint);
  bar.style.top = p.y + (ROW_H - 22) / 2 + 'px';
  const left = p.a * dayWidth + 2;
  const width = event ? 16 : Math.max(dayWidth - 4, (p.b - p.a + 1) * dayWidth - 4);
  Object.assign(bar.style, { left: left + 'px', width: event ? 'auto' : width + 'px' });
  if (store.isDone(t)) bar.classList.add('done');

  const s = store.span(t);
  const tip = [dayMonth(s.start) + ' → ' + dayMonth(s.end)];
  const cps = t.checkpoints ?? [];
  if (cps.length) tip.push(cps.filter((c) => c.done).length + '/' + cps.length + ' checkpoints');
  if (store.progress(t) > 0) tip.push(Math.round(store.progress(t) * 100) + '% done');
  if (store.isBlocked(t)) tip.push('waiting on another task');
  bar.title = t.title + '\n' + tip.join(' · ');

  if (event) {
    bar.append(el('i', 'diamond'), el('span', null, t.title));
  } else {
    const fill = el('i', 'fill');
    fill.style.width = store.progress(t) * 100 + '%';
    bar.append(fill);
    if (width > 54) bar.append(el('span', null, t.title));
    if (store.isOverdue(t)) { bar.classList.add('late'); if (width > 34) bar.append(el('b', null, '!')); }
    bar.append(el('i', 'grip start'), el('i', 'grip end'));
  }

  // Drag the bar to move it; drag a grip to move just that end. Whole days only.
  bar.onpointerdown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const part = e.target.classList.contains('start') ? 'start' : e.target.classList.contains('end') ? 'end' : 'move';
    const x0 = e.clientX;
    let n = 0;
    bar.setPointerCapture(e.pointerId);
    bar.classList.add('dragging');
    bar.onpointermove = (m) => {
      n = Math.round((m.clientX - x0) / dayWidth);
      if (part === 'move') bar.style.transform = `translateX(${n * dayWidth}px)`;
      else if (part === 'start') {
        const k = Math.min(n, p.b - p.a);
        bar.style.left = left + k * dayWidth + 'px';
        bar.style.width = width - k * dayWidth + 'px';
      } else bar.style.width = Math.max(dayWidth - 4, width + n * dayWidth) + 'px';
    };
    bar.onpointerup = bar.onpointercancel = () => {
      bar.onpointermove = bar.onpointerup = bar.onpointercancel = null;
      bar.classList.remove('dragging');
      if (!n) { bar.style.transform = ''; return; }
      if (part === 'move') {
        if (event) store.update(t.id, { due: shiftISO(t.due ?? s.end, n) });
        else store.update(t.id, { start: shiftISO(t.start ?? s.start, n), due: shiftISO(t.due ?? s.end, n) });
        toast('Moved “' + t.title + '” ' + Math.abs(n) + (Math.abs(n) === 1 ? ' day ' : ' days ') + (n > 0 ? 'later' : 'earlier'));
      } else if (part === 'start') {
        store.update(t.id, { start: shiftISO(t.start ?? s.start, Math.min(n, p.b - p.a)) });
      } else {
        // The end never goes before the start.
        store.update(t.id, { due: shiftISO(t.due ?? s.end, Math.max(n, p.a - p.b)) });
      }
    };
  };
  return bar;
}

// ---- documents ----------------------------------------------------------

// The document on screen. While a protected one is open its key and text live
// here, in memory only; closeDoc() forgets both.
let openDoc = null;            // { id, key, text, dirty, seq }
let docSaveTimer = null;
const pinFailures = new Map(); // id -> { count, until }

const isProtected = (d) => !!d.cipher;
const nowISO = () => new Date().toISOString();
const edited = (d) => 'Edited ' + dayMonth(d.updatedAt) + ', ' +
  new Date(d.updatedAt).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });

function saveDoc() {
  clearTimeout(docSaveTimer);
  docSaveTimer = null;
  const o = openDoc;
  const d = o && store.document(o.id);
  if (!d || !o.dirty) return;
  o.dirty = false;
  if (!isProtected(d)) return store.updateDocument(d.id, { body: o.text, updatedAt: nowISO() }, true);
  // Encryption is async; only the newest of overlapping saves may land.
  const seq = o.seq = (o.seq ?? 0) + 1;
  const text = o.text, key = o.key;
  reseal(key, d.cipher, text, d.id).then((cipher) => {
    if (o.seq === seq) store.updateDocument(d.id, { cipher, updatedAt: nowISO() }, true);
  });
}

function closeDoc() {
  saveDoc();
  openDoc = null;
}

/** A 4-digit PIN box. attempt(pin) resolves to a value to finish with, or { error }. */
function pinPrompt({ title, body, repeat = false, ok = 'Unlock', attempt }) {
  return new Promise((resolve) => {
    const box = modal('ask pin');
    const form = el('form');
    form.append(el('h3', null, title));
    if (body) form.append(el('p', null, body));
    const field = (label) => {
      const i = el('input', 'pin-input');
      Object.assign(i, { type: 'password', inputMode: 'numeric', maxLength: 4, autocomplete: 'off', placeholder: '••••' });
      i.setAttribute('aria-label', label);
      i.oninput = () => { i.value = i.value.replace(/\D/g, ''); err.textContent = ''; };
      form.append(i);
      return i;
    };
    const err = el('p', 'pin-error');
    err.setAttribute('role', 'alert');
    const first = field('PIN'), second = repeat ? field('Repeat the PIN') : null;
    form.append(err);
    const acts = el('div', 'ask-actions');
    const no = el('button', 'btn ghost', 'Cancel');
    no.type = 'button';
    no.onclick = () => box.close();
    const yes = el('button', 'btn', ok);
    acts.append(no, yes);
    form.append(acts);

    let done = false;
    form.onsubmit = async (e) => {
      e.preventDefault();
      if (!isPin(first.value)) { err.textContent = 'The PIN is 4 digits.'; return first.focus(); }
      if (second && second.value !== first.value) { err.textContent = 'The two PINs are different.'; return second.focus(); }
      yes.disabled = true;
      yes.textContent = 'Checking…';
      const out = await attempt(first.value);
      yes.disabled = false;
      yes.textContent = ok;
      if (out?.error) {
        err.textContent = out.error;
        first.value = '';
        return first.focus();
      }
      done = true;
      resolve(out);
      box.close();
    };
    // Unlocking goes as soon as the fourth digit is in.
    if (!repeat) first.addEventListener('input', () => { if (isPin(first.value)) form.requestSubmit(); });
    box.addEventListener('close', () => { if (!done) resolve(null); });
    box.append(form);
    box.showModal();
    first.focus();
  });
}

function unlockPrompt(d) {
  return pinPrompt({
    title: 'Enter the PIN', body: '“' + (d.title || 'Untitled') + '” is protected.',
    attempt: async (pin) => {
      const f = pinFailures.get(d.id) ?? { count: 0, until: 0 };
      const wait = Math.ceil((f.until - Date.now()) / 1000);
      if (wait > 0) return { error: 'Too many wrong PINs. Try again in ' + wait + ' s.' };
      const opened = await unlock(pin, d.cipher, d.id);
      if (opened) { pinFailures.delete(d.id); return opened; }
      f.count += 1;
      if (f.count % 5 === 0) f.until = Date.now() + 30000;
      pinFailures.set(d.id, f);
      return { error: f.count % 5 === 0 ? 'Wrong PIN. Wait 30 seconds before trying again.' : 'Wrong PIN.' };
    },
  });
}

async function openDocument(d) {
  if (route.kind === 'doc') closeDoc();
  if (isProtected(d)) {
    const opened = await unlockPrompt(d);
    if (!opened) return;
    openDoc = { id: d.id, key: opened.key, text: opened.text };
  } else {
    openDoc = { id: d.id, key: null, text: d.body ?? '' };
  }
  go({ kind: 'doc', id: d.id });
}

/** Title, and whether to protect it, before the document exists. */
function newDocumentDialog() {
  return new Promise((resolve) => {
    const box = modal('ask doc-new');
    const form = el('form');
    form.append(el('h3', null, 'New document'));
    const title = el('input');
    title.placeholder = 'Title';
    title.setAttribute('aria-label', 'Title');
    form.append(title);

    const choice = el('fieldset', 'choice');
    choice.append(el('legend', null, 'Protect it with a PIN?'));
    const option = (value, label) => {
      const l = el('label');
      const r = el('input');
      Object.assign(r, { type: 'radio', name: 'protect', value, checked: value === 'no' });
      r.onchange = () => { pins.hidden = r.value === 'no' || !r.checked; err.textContent = ''; };
      l.append(r, label);
      choice.append(l);
    };
    option('no', 'No');
    option('yes', 'Yes, 4-digit PIN');
    form.append(choice);

    const pins = el('div', 'pins');
    pins.hidden = true;
    const pinField = (label) => {
      const i = el('input', 'pin-input');
      Object.assign(i, { type: 'password', inputMode: 'numeric', maxLength: 4, autocomplete: 'off', placeholder: label });
      i.setAttribute('aria-label', label);
      i.oninput = () => { i.value = i.value.replace(/\D/g, ''); err.textContent = ''; };
      pins.append(i);
      return i;
    };
    const pin = pinField('PIN'), again = pinField('Repeat PIN');
    pins.append(el('p', 'warn', 'If you forget this PIN, the document cannot be opened again. Nobody can reset it.'));
    form.append(pins);
    const err = el('p', 'pin-error');
    err.setAttribute('role', 'alert');
    form.append(err);

    const acts = el('div', 'ask-actions');
    const no = el('button', 'btn ghost', 'Cancel');
    no.type = 'button';
    no.onclick = () => box.close();
    acts.append(no, el('button', 'btn', 'Create'));
    form.append(acts);

    let done = false;
    form.onsubmit = (e) => {
      e.preventDefault();
      const wantsPin = !pins.hidden;
      if (wantsPin && !isPin(pin.value)) { err.textContent = 'The PIN is 4 digits.'; return pin.focus(); }
      if (wantsPin && again.value !== pin.value) { err.textContent = 'The two PINs are different.'; return again.focus(); }
      done = true;
      resolve({ title: title.value.trim(), pin: wantsPin ? pin.value : null });
      box.close();
    };
    box.addEventListener('close', () => { if (!done) resolve(null); });
    box.append(form);
    box.showModal();
    title.focus();
  });
}

async function newDocument() {
  const answer = await newDocumentDialog();
  if (!answer) return;
  if (route.kind === 'doc') closeDoc();
  const d = store.addDocument({ title: answer.title });
  openDoc = { id: d.id, key: null, text: '' };
  if (answer.pin) {
    const { key, cipher } = await protect(answer.pin, '', d.id);
    store.updateDocument(d.id, { body: undefined, cipher }, true);
    openDoc.key = key;
  }
  go({ kind: 'doc', id: d.id });
  $('.doc-body')?.focus();
}

function docsView(view) {
  const head = el('div', 'docs-head');
  const add = el('button', 'btn', 'New document');
  add.prepend(icon('plus'));
  add.onclick = newDocument;
  head.append(el('p', null, 'Notes to keep. Any of them can be locked with a 4-digit PIN.'), add);
  view.append(head);

  const docs = store.documentsByDate;
  if (!docs.length) return void view.append(emptyState('doc', 'No documents yet.'));
  const grid = el('div', 'doc-grid');
  for (const d of docs) {
    const card = el('button', 'doc-card card');
    const t = el('div', 'doc-name');
    if (isProtected(d)) t.append(icon('lock'));
    t.append(d.title || 'Untitled');
    const text = isProtected(d) ? 'Protected with a PIN' : (d.body ?? '').trim().slice(0, 180) || 'Empty';
    card.append(t, el('div', 'doc-snippet' + (isProtected(d) ? ' locked' : ''), text), el('div', 'doc-date', edited(d)));
    card.onclick = () => openDocument(d);
    grid.append(card);
  }
  view.append(grid);
}

function docView(view) {
  const d = store.document(route.id);
  if (!d) return void view.append(emptyState('doc', 'This document has been deleted.'));
  if (openDoc?.id !== d.id) {
    const e = emptyState('lock', 'This document is locked.');
    const b = el('button', 'btn', 'Enter PIN');
    b.onclick = () => openDocument(d);
    e.append(b);
    return void view.append(e);
  }

  const bar = el('div', 'doc-bar');
  const back = el('button', 'btn ghost', 'Documents');
  back.prepend(icon('back'));
  back.onclick = () => go({ kind: 'documents' });
  const meta = el('span', 'doc-meta', (isProtected(d) ? 'Encrypted with your PIN · ' : '') + edited(d));
  bar.append(back, meta);

  if (isProtected(d)) {
    const lock = iconButton('lock', 'Lock now', 'quiet');
    const off = el('button', 'btn ghost', 'Remove PIN');
    lock.onclick = () => go({ kind: 'documents' });
    off.onclick = async () => {
      const yes = await ask({ title: 'Remove the PIN?', ok: 'Remove PIN',
        body: 'The text will be saved unencrypted, so anyone using this computer can read it.' });
      if (!yes) return;
      saveDoc();
      openDoc.seq = (openDoc.seq ?? 0) + 1;   // an encrypted save still in flight must not land
      openDoc.key = null;
      store.updateDocument(d.id, { cipher: undefined, body: openDoc.text, updatedAt: nowISO() });
    };
    bar.append(off, lock);
  } else {
    const on = el('button', 'btn ghost', 'Add PIN');
    on.prepend(icon('lock'));
    on.onclick = async () => {
      const sealed = await pinPrompt({
        title: 'Choose a 4-digit PIN', repeat: true, ok: 'Protect',
        body: 'If you forget it, the document cannot be opened again.',
        attempt: (pin) => protect(pin, openDoc.text, d.id),
      });
      if (!sealed) return;
      openDoc.key = sealed.key;
      openDoc.dirty = false;
      store.updateDocument(d.id, { body: undefined, cipher: sealed.cipher, updatedAt: nowISO() });
    };
    bar.append(on);
  }
  const del = iconButton('trash', 'Delete document', 'quiet');
  del.onclick = async () => {
    if (!await ask({ title: 'Delete “' + (d.title || 'Untitled') + '”?', body: 'This can’t be undone.', ok: 'Delete', danger: true })) return;
    openDoc = null;
    store.removeDocument(d.id);
    go({ kind: 'documents' });
  };
  bar.append(del);

  const page = el('article', 'doc-page card');
  const title = el('input', 'doc-title');
  title.value = d.title;
  title.placeholder = 'Untitled';
  title.setAttribute('aria-label', 'Title');
  title.oninput = () => {
    store.updateDocument(d.id, { title: title.value, updatedAt: nowISO() }, true);
  };
  title.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); body.focus(); } };
  const body = el('textarea', 'doc-body');
  body.value = openDoc.text;
  body.placeholder = 'Start writing…';
  body.setAttribute('aria-label', 'Document text');
  body.spellcheck = true;
  body.oninput = () => {
    openDoc.text = body.value;
    openDoc.dirty = true;
    clearTimeout(docSaveTimer);
    docSaveTimer = setTimeout(saveDoc, 300);
  };
  body.onblur = saveDoc;
  page.append(title, body);
  view.append(bar, page);
}

// ---- dialogs ------------------------------------------------------------

/** A modal that removes itself however it is closed: Esc, a click outside, or close(). */
function modal(cls) {
  const box = el('dialog', cls + ' glass');
  box.onclick = (e) => { if (e.target === box) box.close(); };
  box.addEventListener('close', () => box.remove());
  document.body.append(box);
  return box;
}

/**
 * Stands in for alert(), confirm() and prompt(). Tauri replaces confirm() with an
 * async version, so `if (confirm(…))` is always true there and deletes unasked.
 * Resolves to the text, or true when there is no input; null when dismissed.
 */
function ask({ title, body, input, placeholder = '', ok = 'OK', danger = false, cancel = true }) {
  return new Promise((resolve) => {
    const box = modal('ask');
    // The first answer is the only one: a promise ignores any later resolve().
    const answer = (v) => { resolve(v); box.close(); box.remove(); };
    const form = el('form');
    form.append(el('h3', null, title));
    if (body) form.append(el('p', null, body));
    let field;
    if (input !== undefined) {
      field = el('input');
      field.value = input;
      field.placeholder = placeholder;
      field.setAttribute('aria-label', title);
      form.append(field);
    }
    const acts = el('div', 'ask-actions');
    const yes = el('button', 'btn' + (danger ? ' danger' : ''), ok);
    if (cancel) {
      const no = el('button', 'btn ghost', 'Cancel');
      no.type = 'button';
      no.onclick = () => answer(null);
      acts.append(no);
    }
    acts.append(yes);
    form.append(acts);
    form.onsubmit = (e) => {
      e.preventDefault();
      answer(field ? field.value.trim() : true);
    };
    box.addEventListener('close', () => resolve(null));
    box.append(form);
    box.showModal();
    (field ?? yes).focus();
    field?.select();
  });
}

const tell = (title, body) => ask({ title, body, cancel: false });

// ---- categories ---------------------------------------------------------

/** One button per category. Radios, so the arrow keys work. */
function kindPicker(legend, onPick) {
  const set = el('fieldset', 'kinds');
  set.append(el('legend', null, legend));
  const radios = {};
  for (const k of KINDS) {
    const r = radios[k] = el('input');
    Object.assign(r, { type: 'radio', name: 'kind', value: k });
    r.onclick = () => onPick(k);
    const name = el('span', 'name');
    name.append(icon(KIND[k].glyph), KIND[k].label);
    const l = el('label');
    l.append(r, name, el('small', null, KIND[k].blurb));
    set.append(l);
  }
  return { set, radios };
}

/** Files something under another category. As on the Mac, its dates stay as they are. */
function changeKind(t) {
  const box = modal('ask recat');
  const form = el('form');
  let kind = KIND[t.kind] ? t.kind : 'task';
  const { set, radios } = kindPicker('Choose a category', (k) => { kind = k; });
  radios[kind].checked = true;
  const no = el('button', 'btn ghost', 'Cancel');
  no.type = 'button';
  no.onclick = () => box.close();
  const acts = el('div', 'ask-actions');
  acts.append(no, el('button', 'btn', 'Save'));
  form.append(el('h3', null, t.title), set, acts);
  form.onsubmit = (e) => {
    e.preventDefault();
    box.close();
    if (kind === t.kind) return;
    store.update(t.id, { kind });
    toast('Moved to ' + KIND[kind].label);
  };
  box.append(form);
  box.showModal();
  radios[kind].focus();
}

/** The category decides how a new item sits in time. The same rules as the Mac's commit(). */
function placeInTime(kind, due) {
  const now = new Date();
  if (kind === 'project') {
    const start = startOfDay(due && due < now ? due : now);
    if (!due) { due = addDays(now, 7); due.setHours(18); }
    return { due, start, status: 'backlog' };
  }
  if (kind === 'event' && !due) { due = startOfDay(now); due.setHours(9); }
  return { due, start: null, status: kind === 'learning' ? 'active' : 'backlog' };
}

// ---- quick capture ------------------------------------------------------

/** Adds a typed line. A day picked on the calendar beats any date in the text. */
function addCaptured(text, { day, kind = 'task' } = {}) {
  const p = parseCapture(text);
  if (!p.title) return null;
  let due = p.due;
  if (day) {
    due = new Date(day);
    // The parser gives a date with no time as midnight.
    const timed = p.due && (p.due.getHours() || p.due.getMinutes());
    due.setHours(timed ? p.due.getHours() : 18, timed ? p.due.getMinutes() : 0, 0, 0);
  }
  const proj = p.projectQuery
    ? store.projects.find((x) => x.name.toLowerCase().startsWith(p.projectQuery.toLowerCase()))
      ?? store.addProject(p.projectQuery)
    : null;
  const when = placeInTime(kind, due);
  return store.add({
    title: p.title,
    kind,
    status: when.status,
    start: when.start?.toISOString(),
    due: when.due?.toISOString(),
    priority: p.priority,
    estimateHours: p.estimateHours ?? undefined,
    projectID: proj?.id,
    tagIDs: p.tagNames.map((n) => store.tagNamed(n).id),
  });
}

function openCapture() {
  if ($('dialog[open]')) return;
  const box = modal('capture');
  const input = el('input');
  input.placeholder = 'What needs doing?';
  input.setAttribute('aria-label', 'Quick capture');
  const hints = el('div', 'hints');
  const legend = el('div', 'legend');
  legend.innerHTML = '<span>Add <kbd>#tag</kbd> <kbd>@project</kbd> <kbd>!high</kbd> <kbd>~2h</kbd> <kbd>fri 5pm</kbd></span>' +
                     '<span><kbd>Enter</kbd> to add</span>';
  let chosen = null;
  const { set, radios } = kindPicker('What is it?', (k) => { chosen = k; preview(); });
  const kindOf = (p) => chosen ?? suggestKind(p);
  // After a mouse click, carry on typing. The arrow keys stay on the choices.
  set.onclick = (e) => { if (e.detail) input.focus(); };
  box.append(input, set, hints, legend);
  box.showModal();
  input.focus();

  const preview = () => {
    const p = parseCapture(input.value);
    const kind = kindOf(p);
    radios[kind].checked = true;
    hints.replaceChildren();
    const due = p.title ? placeInTime(kind, p.due).due : p.due;
    if (due) {
      const h = el('span', 'hint date', due.toLocaleString(undefined,
        { weekday: 'short', day: 'numeric', month: 'short',
          ...(due.getHours() || due.getMinutes() ? { hour: '2-digit', minute: '2-digit' } : {}) }));
      hints.append(h);
    }
    p.hints.forEach((t) => hints.append(el('span', 'hint', t)));
    if (p.title) hints.prepend(el('span', 'hint title', p.title));
    if (!hints.children.length) hints.append(el('span', 'example', 'Try “Submit report fri 5pm #urgent !high”'));
  };

  const close = () => box.close();
  input.oninput = preview;
  box.onkeydown = (e) => {
    const t = e.key === 'Enter' && addCaptured(input.value, { kind: kindOf(parseCapture(input.value)) });
    if (!t) return;
    if (t.kind === 'learning') openTopics.add(t.id);
    toast('Added “' + t.title + '” to ' + KIND[t.kind].label);
    close();
  };
  preview();
}

function toast(text) {
  const t = el('div', 'toast glass', text);
  t.setAttribute('role', 'status');
  document.body.append(t);
  setTimeout(() => t.remove(), 2200);
}

// ---- import / export ----------------------------------------------------

async function exportStore() {
  const name = 'Momentum-' + new Date().toISOString().slice(0, 10) + '.json';
  try {
    const where = await saveAs(name, store.exportJSON());
    if (where) toast('Exported to ' + where);
  } catch (e) { tell('Could not export', String(e)); }
}

function importStore(file) {
  const r = new FileReader();
  r.onload = () => {
    try { toast('Loaded ' + store.importJSON(r.result) + ' tasks'); }
    catch (e) { tell('That file would not load', e.message); }
  };
  r.readAsText(file);
}

// ---- theme --------------------------------------------------------------

// White unless someone picks dark. The key is new because the old one was written
// on every launch, so it holds the system's theme rather than anyone's choice.
const THEME_KEY = 'momentum.appearance';
function applyTheme(name) { document.documentElement.dataset.theme = name; }

// ---- boot ---------------------------------------------------------------

applyTheme(localStorage.getItem(THEME_KEY) ?? 'light');

if (!(await store.load())) { seed(store); store.save(); }
store.learningTopics.slice(0, 2).forEach((t) => openTopics.add(t.id));
store.onChange(render);
onQuickCapture(() => openCapture());

document.querySelectorAll('[data-icon]').forEach((n) => n.prepend(icon(n.dataset.icon)));
if (/Mac/.test(navigator.platform)) $('#capture-key').textContent = '⌘K';

$('#view').onscroll = (e) => e.target.parentElement.classList.toggle('scrolled', e.target.scrollTop > 6);
$('#capture-btn').onclick = openCapture;
$('#theme-btn').onclick = () => {
  const name = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, name);
  applyTheme(name);
};
$('#export-btn').onclick = exportStore;
storeLocation().then((p) => { $('#export-btn').title = 'Export everything · your data lives in ' + p; });
$('#import-btn').onclick = async () => {
  if (!isNative()) return $('#file-input').click();
  try {
    const text = await openFile();
    if (text) toast('Loaded ' + store.importJSON(text) + ' tasks');
  } catch (e) { tell('That file would not load', String(e.message ?? e)); }
};
$('#file-input').onchange = (e) => { if (e.target.files[0]) importStore(e.target.files[0]); };
$('#search').oninput = (e) => { query = e.target.value; render(); };

// The window takes page drags itself (see dragDropEnabled in tauri.conf.json), so a
// file dropped outside the calendar would otherwise open in place of the app.
// Typing in a document saves after a pause; don't lose the last words on close.
addEventListener('pagehide', saveDoc);

addEventListener('dragover', (e) => {
  if (e.defaultPrevented) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = 'none';
});
addEventListener('drop', (e) => e.preventDefault());

addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCapture(); }
  else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); openCapture(); }
  else if (!typing && e.key === '/') { e.preventDefault(); $('#search').focus(); }
});

render();
