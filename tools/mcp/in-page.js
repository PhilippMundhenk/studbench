// The parts of render.js that run inside the page in headless Chromium (#147), not in node: they are
// handed to page.evaluate, which sends their source text, so each is self-contained. Coverage tools
// cannot see them there (.c8rc.json leaves this file out); the MCP protocol test runs them for real
// (tests/mcp/protocol.test.js renders a picture and exports a PDF).

/** A PNG of the view from azimuth and elevation (degrees), framed on the model, as base64. */
export async function pictureInPage([az, el]) {
  const v = window.studbench.view;
  // the picture is the whole page: the view fills it, above the bars and panels
  const canvas = document.getElementById('scene');
  canvas.style.cssText = 'position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647';
  v.resize();
  v.resetView();
  const offset = v.camera.position.clone().sub(v.controls.target);
  const r = offset.length() * 1.1;
  const a = (az * Math.PI) / 180;
  const e = (el * Math.PI) / 180;
  offset.set(r * Math.cos(e) * Math.sin(a), r * Math.sin(e), r * Math.cos(e) * Math.cos(a));
  v.camera.position.copy(v.controls.target).add(offset);
  v.controls.update();
  const { blob } = await v.capture({ scale: 1 });
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** The building instructions PDF the app makes (instructions-panel.js), as base64. */
export async function pdfInPage() {
  const app = window.studbench;
  let made = null;
  app.files.download = (blob) => { made = blob; };
  await app.instructions.savePdf();
  if (!made) throw new Error(document.getElementById('steps-status')?.textContent || 'the PDF could not be made');
  const bytes = new Uint8Array(await made.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** Before the app starts: the model to show is the current one, nothing else is kept. */
export function seedStorage([name, ldr]) {
  if (!window.sessionStorage.getItem('studbench.render')) {
    window.localStorage.clear();
    window.localStorage.setItem('studbench.current', JSON.stringify({ name, ldr }));
    window.sessionStorage.setItem('studbench.render', '1');
  }
}

/** True once the app has the library and has opened the model (autosave says "saved" when it is in). */
export const opened = () => document.documentElement.dataset.library === 'server' && document.documentElement.dataset.autosave === 'saved';

/** Waits until every part is drawn. */
export const drawn = () => window.studbench.editor.drawn();
