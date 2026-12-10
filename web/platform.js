// The one place that knows whether we are a web page or a native window.
// Everything else calls these and does not care.

const T = () => globalThis.__TAURI__;
export const isNative = () => !!T();

const KEY = 'momentum.store';

/** Returns the stored text, or null when there is nothing saved yet. */
export async function loadStore() {
  if (isNative()) return await T().core.invoke('load_store');
  return localStorage.getItem(KEY);
}

export async function saveStore(text) {
  if (isNative()) return await T().core.invoke('save_store', { contents: text });
  localStorage.setItem(KEY, text);
}

/** Keeps a store that will not parse instead of letting an empty one replace it. */
export async function setAsideStore(text) {
  if (isNative()) {
    try { return await T().core.invoke('set_aside_store'); } catch { return null; }
  }
  const name = KEY + '.unreadable.' + Date.now();
  localStorage.setItem(name, text);
  return name;
}

export async function storeLocation() {
  if (isNative()) return await T().core.invoke('store_location');
  return "your browser's local storage, on this machine";
}

export async function openExternal(url) {
  if (isNative()) return await T().opener.openUrl(url);
  window.open(url, '_blank', 'noopener');
}

/** A save panel natively, a download in a browser. */
export async function saveAs(suggestedName, text) {
  if (isNative()) {
    const path = await T().dialog.save({
      defaultPath: suggestedName,
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (!path) return null;
    await T().core.invoke('write_file', { path, contents: text });
    return path;
  }
  const blob = new Blob([text], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = suggestedName;
  a.click();
  URL.revokeObjectURL(a.href);
  return suggestedName;
}

/** An open panel natively; in a browser the caller falls back to a file input. */
export async function openFile() {
  if (!isNative()) return null;
  const path = await T().dialog.open({
    multiple: false,
    filters: [{ name: 'JSON', extensions: ['json'] }],
  });
  if (!path) return null;
  return await T().core.invoke('read_file', { path });
}

/** The global hotkey arrives as an event from the Rust side. */
export async function onQuickCapture(fn) {
  if (!isNative()) return;
  await T().event.listen('momentum://quick-capture', fn);
}
