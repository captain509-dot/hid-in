// Lightweight in-app toast bus replacing raw browser dialogs (Apple Guideline 4.2)

const listeners = new Set();
let nextId = 1;

export function showToast(message, type = 'info', durationMs = 4000) {
  const text = String(message || '').trim();
  if (!text) return;
  const item = { id: nextId++, message: text, type, durationMs };
  listeners.forEach((fn) => {
    try {
      fn(item);
    } catch {}
  });
}

export function subscribeToasts(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
