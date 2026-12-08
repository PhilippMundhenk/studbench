// The app's own questions (#109) instead of the browser's confirm() and prompt(): a modal <dialog>
// with the question, an optional picture and two buttons, ✓ and ✗. In kids mode the CSS shows only
// the picture and big ✓ / ✗ icons; the words stay as the dialog's name and the buttons' names.
// Escape or ✗ answers no. Only one question at a time; the focus goes back where it was.

export function createAsk(ui) {
  let pending = null;

  function finish(value) {
    if (!pending) return;
    const { resolve, from } = pending;
    pending = null;
    if (ui.dialog.open) ui.dialog.close();
    ui.dialog.hidden = true;
    if (from?.isConnected && from.getClientRects().length) from.focus();
    resolve(value);
  }

  ui.ok.addEventListener('click', () => finish(ui.input.hidden ? true : ui.input.value));
  ui.cancel.addEventListener('click', () => finish(ui.input.hidden ? false : null));
  ui.dialog.addEventListener('cancel', (event) => { // Escape
    event.preventDefault();
    ui.cancel.click();
  });
  ui.dialog.addEventListener('close', () => finish(ui.input.hidden ? false : null)); // closed by the browser
  ui.input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      ui.ok.click();
    }
  });

  /**
   * Shows a question; resolves true/false, or for `value` (a text field) the text or null.
   * { title, text, ok, cancel, picture (an image URL), icon (a Lucide name), value, label, danger }
   */
  function ask({ title, text = '', ok = 'OK', cancel = 'Cancel', picture = '', icon = 'check', value, label = '', danger = false }) {
    if (pending) finish(pending.textField ? null : false);
    const textField = value !== undefined;
    ui.title.textContent = title;
    ui.text.textContent = text;
    ui.text.hidden = !text;
    ui.picture.hidden = !picture;
    if (picture) ui.picture.src = picture;
    ui.icon.dataset.icon = icon;
    ui.icon.hidden = !!picture;
    ui.input.hidden = !textField;
    ui.inputLabel.hidden = !textField;
    ui.inputLabel.textContent = label;
    ui.input.value = textField ? value : '';
    ui.okLabel.textContent = ok;
    ui.ok.setAttribute('aria-label', ok);
    ui.ok.title = ok;
    ui.cancelLabel.textContent = cancel;
    ui.cancel.setAttribute('aria-label', cancel);
    ui.cancel.title = cancel;
    ui.ok.classList.toggle('button-danger', danger);
    const from = document.activeElement;
    return new Promise((resolve) => {
      pending = { resolve, from, textField };
      ui.dialog.hidden = false;
      if (typeof ui.dialog.showModal === 'function') ui.dialog.showModal();
      else ui.dialog.setAttribute('open', '');
      (textField ? ui.input : danger ? ui.cancel : ui.ok).focus();
      if (textField) ui.input.select();
    });
  }
  return ask;
}
