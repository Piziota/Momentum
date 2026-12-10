import { Store, resourceDisplayTitle, resourceHost, resourceHasLink, resourceURL } from './store.js';
import { parseCapture, parseResource } from './parser.js';
import { seed } from './sample.js';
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
const KIND_GLYPH = { task: '◻', project: '▣', event: '◆', learning: '▤', habit: '↻' };

// ---- sidebar ------------------------------------------------------------

function navRow({ glyph, dot, label, count, on, onClick }) {
  const b = el('button', 'row' + (on ? ' on' : ''));
  if (dot) { const d = el('div', 'dot'); d.style.background = dot; b.append(d); }
  else b.append(el('span', 'glyph', glyph));
  b.append(el('span', 'label', label));
  if (count) b.append(el('span', 'count', String(count)));
  b.onclick = onClick;
  return b;
}

function go(r) { route = r; query = ''; $('#search').value = ''; render(); }

function renderNav() {
  const nav = $('#nav');
  nav.replaceChildren();
  const is = (k, id) => route.kind === k && route.id === id;

  nav.append(
    navRow({ glyph: '☀', label: 'Today', count: store.overdue.length + store.dueToday.length,
             on: is('today'), onClick: () => go({ kind: 'today' }) }),
    navRow({ glyph: '▦', label: 'Upcoming', count: store.upcoming.length,
             on: is('upcoming'), onClick: () => go({ kind: 'upcoming' }) }),
    navRow({ glyph: '▤', label: 'Learning', count: store.unreadLinks,
             on: is('learning'), onClick: () => go({ kind: 'learning' }) }),
    navRow({ glyph: '≡', label: 'All tasks', count: store.openTasks.length,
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
    nav.append(navRow({ glyph: '#', label: t.name,
      count: store.openTasks.filter((x) => (x.tagIDs ?? []).includes(t.id)).length,
      on: is('tag', t.id), onClick: () => go({ kind: 'tag', id: t.id }) }));
  }
}

let adding = null;
function startInline(what) { adding = what; renderNav(); setTimeout(() => $('.inline-add input')?.focus(), 0); }

function sectionHead(label, onAdd) {
  const h = el('div', 'nav-section');
  h.append(el('span', null, label.toUpperCase()));
  const b = el('button', null, '+');
  b.title = 'Add a ' + label.toLowerCase().replace(/s$/, '');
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

  const prio = el('div', 'prio');
  prio.style.background = PRIO_COLOR[t.priority ?? 0];
  row.append(prio);

  const check = el('button', 'check' + (store.isDone(t) ? ' done' : ''), '✓');
  check.onclick = () => store.toggleDone(t.id);
  row.append(check);

  const body = el('div', 'task-body');
  body.append(el('div', 'task-title', t.title));

  const meta = el('div', 'task-meta');
  const add = (text, cls) => meta.append(el('span', 'chip' + (cls ? ' ' + cls : ''), text));
  if (t.kind !== 'task') add(KIND_GLYPH[t.kind] + ' ' + t.kind);
  if (t.projectID) add('▸ ' + store.projectName(t.projectID));
  if (store.due(t)) add((store.isOverdue(t) ? '⚠ ' : '◷ ') + dueLabel(t), store.isOverdue(t) ? 'late' : null);
  const cps = t.checkpoints ?? [];
  if (cps.length) add('✓ ' + cps.filter((c) => c.done).length + '/' + cps.length);
  if (store.links(t).length) add('🔗 ' + store.links(t).length);
  if (t.estimateHours) add('~' + t.estimateHours + 'h');
  for (const id of t.tagIDs ?? []) {
    const tag = store.tag(id);
    if (!tag) continue;
    const c = el('span', 'tagchip', tag.name);
    c.style.background = tag.colorHex + '28';
    c.style.color = tag.colorHex;
    meta.append(c);
  }
  if (meta.children.length) body.append(meta);

  if (cps.length) {
    const list = el('div', 'cps');
    for (const c of cps) {
      const r = el('div', 'cp' + (c.done ? ' done' : ''));
      const box = el('button', 'box' + (c.done ? ' done' : ''), '✓');
      box.onclick = () => store.toggleCheckpoint(t.id, c.id);
      r.append(box, el('span', null, c.title));
      list.append(r);
    }
    body.append(list);
  }
  row.append(body);

  const acts = el('div', 'task-actions');
  const cp = el('button', null, '+✓');
  cp.title = 'Add a checkpoint';
  cp.onclick = () => { const v = prompt('Checkpoint'); if (v) store.addCheckpoint(t.id, v); };
  const del = el('button', null, '🗑');
  del.title = 'Delete';
  del.onclick = () => { if (confirm('Delete "' + t.title + '"?')) store.remove(t.id); };
  acts.append(cp, del);
  row.append(acts);
  return row;
}

function taskList(items, emptyText) {
  if (!items.length) return emptyState('✓', emptyText);
  const card = el('div', 'card');
  items.forEach((t) => card.append(taskRow(t)));
  return card;
}

function emptyState(glyph, text) {
  const e = el('div', 'empty');
  e.append(el('div', 'big', glyph), el('div', null, text));
  return e;
}

function sectionHeading(label, color) {
  const h = el('div', 'section-head');
  const s = el('span', null, label);
  s.style.color = color;
  h.append(s, el('div', 'line'));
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
  const pill = el('div', 'pill ' + (over.length ? 'warn' : 'ok'),
    over.length ? over.length + ' overdue' : 'Nothing due today');
  view.append(pill);

  const stats = el('div', 'stats');
  const stat = (n, cap, color, glyph) => {
    const s = el('div', 'stat');
    const i = el('div', 'icon', glyph);
    i.style.background = color + '26';
    i.style.color = color;
    const b = el('div');
    b.append(el('div', 'n', String(n)), el('div', 'cap', cap));
    s.append(i, b);
    return s;
  };
  stats.append(
    stat(today.length, 'Due today', 'var(--amber)', '☀'),
    stat(over.length, 'Overdue', 'var(--red)', '⚠'),
    stat(store.openTasks.length, 'Open', 'var(--accent)', '≡'),
    stat(store.unreadLinks, 'Links to read', 'var(--violet)', '▤'),
  );
  view.append(stats);

  if (over.length) { view.append(sectionHeading('⚠ OVERDUE', 'var(--red)')); view.append(taskList(over, '')); }
  view.append(sectionHeading('☀ TODAY', 'var(--amber)'));
  view.append(taskList(today, over.length ? 'Nothing else due today.' : "Nothing is due — you're clear."));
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
  paste.append(el('span', null, '＋'), i);
  add.append(paste);
  view.append(add);

  const topics = query ? store.learningTopics.filter((t) =>
      t.title.toLowerCase().includes(query.toLowerCase()) ||
      store.links(t).some((r) => (r.title + ' ' + r.url).toLowerCase().includes(query.toLowerCase())))
    : store.learningTopics;

  if (!topics.length) {
    view.append(emptyState('▤', 'No topics yet. Add one above, then paste links under it.'));
    return;
  }
  topics.forEach((t) => view.append(topicCard(t)));
}

function topicCard(t) {
  const card = el('div', 'card topic');
  const head = el('div', 'topic-head');
  const caret = el('button', null, openTopics.has(t.id) ? '⌄' : '›');
  caret.style.color = 'var(--text-faint)';
  caret.onclick = () => {
    openTopics.has(t.id) ? openTopics.delete(t.id) : openTopics.add(t.id);
    render();
  };
  const links = store.links(t), unread = store.unread(t);
  head.append(caret, el('h3', null, t.title));
  head.append(el('span', 'badge read', '✓ ' + (links.length - unread) + '/' + links.length));
  if (unread) head.append(el('span', 'badge todo', unread + ' to read'));
  const spacer = el('span'); spacer.style.flex = '1';
  const del = el('button', null, '🗑');
  del.style.color = 'var(--text-faint)';
  del.title = 'Delete this topic';
  del.onclick = () => { if (confirm('Delete topic "' + t.title + '" and its links?')) store.remove(t.id); };
  head.append(spacer, del);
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
    paste.append(el('span', null, '🔗'), i);
    card.append(paste);
  }
  return card;
}

function resourceRow(t, r) {
  const row = el('div', 'res' + (r.done ? ' done' : ''));
  const check = el('button', 'check' + (r.done ? ' done' : ''), '✓');
  check.title = r.done ? 'Mark unread' : 'Mark read';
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
    const addLink = el('button', null, '+🔗');
    addLink.title = 'Add the link';
    addLink.onclick = () => {
      const v = prompt('Paste the link', '');
      if (v) { const p = parseResource(v); store.updateResource(t.id, r.id, { url: p.url }); }
    };
    acts.append(addLink);
  }
  const ren = el('button', null, '✎');
  ren.title = 'Rename';
  ren.onclick = () => {
    const v = prompt('Title', r.title || resourceDisplayTitle(r));
    if (v !== null) store.updateResource(t.id, r.id, { title: v });
  };
  const del = el('button', null, '🗑');
  del.title = 'Remove';
  del.onclick = () => store.removeResource(t.id, r.id);
  acts.append(ren, del);
  row.append(acts);
  return row;
}

// ---- render -------------------------------------------------------------

function routeInfo() {
  switch (route.kind) {
    case 'today': return ['Today', store.overdue.length + ' overdue · ' + store.dueToday.length + ' due today'];
    case 'upcoming': return ['Upcoming', store.upcoming.length + ' with a date ahead'];
    case 'learning': return ['Learning',
      store.learningTopics.length + ' topics · ' + store.totalLinks + ' links · ' + store.unreadLinks + ' to read'];
    case 'all': return ['All tasks', store.openTasks.length + ' open · ' + store.tasks.length + ' in all'];
    case 'project': return [store.projectName(route.id), ''];
    case 'tag': return ['#' + (store.tag(route.id)?.name ?? ''), ''];
  }
  return ['Momentum', ''];
}

function render() {
  renderNav();
  const [title, sub] = query ? ['Search', '"' + query + '"'] : routeInfo();
  $('#route-title').textContent = title;
  $('#route-sub').textContent = sub;

  const view = $('#view');
  view.replaceChildren();

  if (query && route.kind !== 'learning') {
    view.append(taskList(store.search(query), 'Nothing matches "' + query + '".'));
    return;
  }
  switch (route.kind) {
    case 'today': return todayView(view);
    case 'learning': return learningView(view);
    case 'upcoming': return void view.append(taskList(store.upcoming, 'Nothing scheduled ahead.'));
    case 'all': return void view.append(taskList(
      [...store.openTasks, ...store.tasks.filter((t) => store.isDone(t))], 'No tasks yet.'));
    case 'project': return void view.append(taskList(
      store.tasks.filter((t) => t.projectID === route.id), 'Nothing in this project yet.'));
    case 'tag': return void view.append(taskList(
      store.tasks.filter((t) => (t.tagIDs ?? []).includes(route.id)), 'Nothing with this tag yet.'));
  }
}

// ---- quick capture ------------------------------------------------------

function openCapture() {
  const scrim = el('div', 'scrim');
  const box = el('div', 'capture');
  const input = el('input');
  input.placeholder = 'What needs doing?  (try "Submit report fri 5pm #urgent !high")';
  const hints = el('div', 'hints');
  const legend = el('div', 'legend');
  legend.innerHTML = '<kbd>#tag</kbd> <kbd>@project</kbd> <kbd>!high</kbd> <kbd>~2h</kbd> ' +
                     'dates like <kbd>fri 5pm</kbd>, <kbd>24th Nov</kbd>, <kbd>in 3 days</kbd> · ' +
                     '<kbd>Enter</kbd> to add, <kbd>Esc</kbd> to close';
  box.append(input, hints, legend);
  scrim.append(box);
  document.body.append(scrim);
  input.focus();

  const preview = () => {
    const p = parseCapture(input.value);
    hints.replaceChildren();
    if (p.due) {
      const h = el('span', 'hint date', '◷ ' + p.due.toLocaleString(undefined,
        { weekday: 'short', day: 'numeric', month: 'short',
          ...(p.due.getHours() || p.due.getMinutes() ? { hour: '2-digit', minute: '2-digit' } : {}) }));
      hints.append(h);
    }
    p.hints.forEach((t) => hints.append(el('span', 'hint', t)));
    if (p.title) hints.append(el('span', 'hint', '“' + p.title + '”'));
  };

  const close = () => scrim.remove();
  input.oninput = preview;
  input.onkeydown = (e) => {
    if (e.key === 'Escape') { e.preventDefault(); close(); }
    if (e.key !== 'Enter' || !input.value.trim()) return;
    const p = parseCapture(input.value);
    if (!p.title) return;
    const proj = p.projectQuery
      ? store.projects.find((x) => x.name.toLowerCase().startsWith(p.projectQuery.toLowerCase()))
        ?? store.addProject(p.projectQuery)
      : null;
    store.add({
      title: p.title,
      due: p.due ? p.due.toISOString() : undefined,
      priority: p.priority,
      estimateHours: p.estimateHours ?? undefined,
      projectID: proj?.id,
      tagIDs: p.tagNames.map((n) => store.tagNamed(n).id),
      status: 'active',
    });
    toast('Added “' + p.title + '”');
    close();
  };
  scrim.onclick = (e) => { if (e.target === scrim) close(); };
  preview();
}

function toast(text) {
  const t = el('div', 'toast', text);
  document.body.append(t);
  setTimeout(() => t.remove(), 2200);
}

// ---- import / export ----------------------------------------------------

async function exportStore() {
  const name = 'Momentum-' + new Date().toISOString().slice(0, 10) + '.json';
  try {
    const where = await saveAs(name, store.exportJSON());
    if (where) toast('Exported to ' + where);
  } catch (e) { alert('Could not export:\n\n' + e); }
}

function importStore(file) {
  const r = new FileReader();
  r.onload = () => {
    try { toast('Loaded ' + store.importJSON(r.result) + ' tasks'); }
    catch (e) { alert('That file would not load:\n\n' + e.message); }
  };
  r.readAsText(file);
}

// ---- theme --------------------------------------------------------------

const THEME_KEY = 'momentum.theme';
function applyTheme(name) {
  document.documentElement.dataset.theme = name;
  localStorage.setItem(THEME_KEY, name);
}

// ---- boot ---------------------------------------------------------------

applyTheme(localStorage.getItem(THEME_KEY)
  ?? (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'));

if (!(await store.load())) { seed(store); store.save(); }
store.learningTopics.slice(0, 2).forEach((t) => openTopics.add(t.id));
store.onChange(render);
onQuickCapture(() => openCapture());

$('#capture-btn').onclick = openCapture;
$('#new-btn').onclick = openCapture;
$('#theme-btn').onclick = () =>
  applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
$('#export-btn').onclick = exportStore;
storeLocation().then((p) => { $('#export-btn').title = 'Export everything · your data lives in ' + p; });
$('#import-btn').onclick = async () => {
  if (!isNative()) return $('#file-input').click();
  try {
    const text = await openFile();
    if (text) toast('Loaded ' + store.importJSON(text) + ' tasks');
  } catch (e) { alert('That file would not load:\n\n' + (e.message ?? e)); }
};
$('#file-input').onchange = (e) => { if (e.target.files[0]) importStore(e.target.files[0]); };
$('#search').oninput = (e) => { query = e.target.value; render(); };

addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName);
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openCapture(); }
  else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); openCapture(); }
  else if (!typing && e.key === '/') { e.preventDefault(); $('#search').focus(); }
});

render();
