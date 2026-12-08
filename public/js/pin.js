// The grown-ups' PIN for kids mode (#83, ADR 0005). The server checks it (api/kids-pin); the
// browser never sees the PIN itself: config.json says only whether one is set (`kids.pin` is "set"
// or empty). Leaving kids mode, removing a profile and the like ask for it; once it was typed right
// it is remembered for five minutes in this page's memory (not in storage), so a grown-up changing
// several things is asked once, and it goes along with writes to the shared model folder.

const TTL_MS = 5 * 60 * 1000;

/** True when the (served) config says a PIN is set. */
export const pinRequired = (config) => typeof config?.kids?.pin === 'string' && config.kids.pin !== '';

/** Asks api/kids-pin; { ok, message } in plain words. */
export async function verifyPin(pin, fetchFn = globalThis.fetch.bind(globalThis)) {
  try {
    const res = await fetchFn('api/kids-pin', {
      method: 'POST',
      headers: { 'X-Studbench': 'kids-pin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ pin }),
      cache: 'no-store',
    });
    if (res.ok) return { ok: true, message: '' };
    if (res.status === 403) return { ok: false, message: 'That PIN is not right. Try again.' };
    return { ok: false, message: 'The PIN could not be checked. Try again in a moment.' };
  } catch {
    return { ok: false, message: 'The PIN could not be checked, the server cannot be reached.' };
  }
}

/**
 * `required()` says whether a PIN is set, `ask(message)` shows the question and gives the typed text
 * (or null when the person gives up), `verify(pin)` is verifyPin.
 */
export function createPin({ required, ask, verify = verifyPin, now = Date.now }) {
  let kept = null; // { pin, at }
  const fresh = () => kept !== null && now() - kept.at < TTL_MS;
  return {
    /** Resolves to true when the grown-up action may go on. */
    async require(reason = '') {
      if (!required() || fresh()) return true;
      let message = reason;
      for (;;) {
        const typed = await ask(message);
        if (typed === null) return false;
        const result = await verify(typed);
        if (result.ok) {
          kept = { pin: typed, at: now() };
          return true;
        }
        message = result.message;
      }
    },
    /** The PIN to send along with a write to the server, or '' when none was typed lately. */
    get header() { return fresh() ? kept.pin : ''; },
    forget() { kept = null; },
  };
}

/** The PIN question as a small panel with a password field. */
export function initPinPanel(ui) {
  let done = null;
  function close(value) {
    ui.panel.hidden = true;
    ui.input.value = '';
    const finish = done;
    done = null;
    if (finish) finish(value);
  }
  ui.ok.addEventListener('click', () => close(ui.input.value));
  ui.cancel.addEventListener('click', () => close(null));
  ui.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      close(ui.input.value);
    } else if (event.key === 'Escape') {
      close(null);
    }
  });
  return (message) => new Promise((resolve) => {
    done = resolve;
    ui.status.textContent = message;
    ui.status.dataset.state = message ? 'error' : 'info';
    ui.panel.hidden = false;
    ui.input.value = '';
    ui.input.focus();
  });
}
