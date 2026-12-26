// Minifigure joints (#162): legs in the hips, hips under the torso, arms on the shoulders, hands on the
// arms, the head on the neck, hair and hats on the head's stud and tools in a hand. Pure, tested in node.
//
// A figure connector is { kind: 'fig', gender, slot, at, axis, toward } in the part's own LDraw
// coordinates: only the same `slot` fits (a right arm only on the right shoulder), `toward` is the
// figure's front (-z), so a part goes on facing the way the figure faces.
//
// LDraw draws every Minifig part at a fixed offset from the torso (its origin is the top of the torso,
// between the shoulders): the head and the headwear 24 LDU above it, the hips 32 below, the legs 12 below
// the hips, the arms at x = -15.552 (right) and 15.552 (left), 9 below. The numbers below were read from
// the parts' files and the shortcut files that put the parts together in the LDraw parts library
// (CC BY 2.0 and CC BY 4.0, library.ldraw.org; 73200b-f1 "Minifig Hips and Legs (Standing)" and 76382
// "Minifig Torso with Arms and Hands") and are listed in docs/SOURCES.md:
// - torso 973: neck (0, 0, 0), hips (0, 32, 0), shoulders (-15.552, 9, 0) and (15.552, 9, 0);
// - hips 3815b: hip studs (`hipstud.dat`) at x = -10 and 10 on its top (0, 0, 0); the legs 3816c (right)
//   and 3817c (left) on its axle at (0, 12, 0);
// - arms 3818 (right) and 3819 (left, its mirror): the arm knob (`knob1.dat`) at the origin; the hand
//   socket at (-4.994, 18.891, -9.898) (3819: x = 4.994), from the hand's place in 76382 turned back by
//   the arm's 10 degree tilt there;
// - hand 3820: its wrist at the origin, the grip (the middle of its C-shaped hole, `2-4cylo.dat` at
//   (0, 4.502, -8.518) over (0, -10.65, -2.754)) at (0, -0.823, -9.895);
// - heads 3626a/b/c: the neck socket 24 below the origin (0, 24, 0), the top stud at the origin;
// - hair, hats and helmets: the tube under them (`stud4*.dat` at (0, -4, 0), pointing down) goes over
//   the head's stud, so their origin is the head's;
// - tools: the middle of the handle a hand holds (GRIPS below), on the handle's axis (radius 4 LDU).
//
// Printed parts follow their mould (3626cp01 like 3626c, 973p1f like 973). A part made of figure parts
// (a shortcut such as 73200b-f1 or 76382p00) gets the connectors of its parts, without the ones it
// joins itself (its own arms on its own shoulders).
//
// Limits: parts turn only by quarter turns about the vertical axis (#164), so single arms and hands go
// on in LDraw's default pose (straight down, no tilt) and do not swing; the shortcuts keep the tilt
// their files give them.

const v = (x, y, z) => ({ x, y, z });
const Y = v(0, 1, 0);
const FRONT = v(0, 0, -1);
const fig = (gender, slot, at) => ({ kind: 'fig', gender, slot, at, axis: Y, toward: FRONT });

/** How near the pointer must come to a figure's joint: a figure is small, a tap anywhere near it counts. */
export const FIG_RADIUS = 32;

const TORSO = [fig('F', 'neck', v(0, 0, 0)), fig('F', 'hips', v(0, 32, 0)), fig('F', 'shoulder-right', v(-15.552, 9, 0)), fig('F', 'shoulder-left', v(15.552, 9, 0))];
const HIPS = [fig('M', 'hips', v(0, 0, 0)), fig('F', 'leg-right', v(0, 12, 0)), fig('F', 'leg-left', v(0, 12, 0))];
const ARM_RIGHT = [fig('M', 'shoulder-right', v(0, 0, 0)), fig('F', 'hand', v(-4.994, 18.891, -9.898))];
const ARM_LEFT = [fig('M', 'shoulder-left', v(0, 0, 0)), fig('F', 'hand', v(4.994, 18.891, -9.898))];
const HEAD = [fig('M', 'neck', v(0, 24, 0)), fig('F', 'hat', v(0, 0, 0))];

/** Tools and things to hold: the middle of the handle a hand holds, in the part's coordinates. */
export const GRIPS = Object.freeze({
  '3837.dat': v(0, 30, 0), // shovel: handle y -12..40, the blade at the top
  '3841.dat': v(0, 30, 0), // pickaxe: handle y -8..40
  '4332.dat': v(0, 20, 0), // broom: handle y 1..89, the brush at the bottom
  '3836.dat': v(0, 20, 0), // push broom: handle y 0..70
  '95330.dat': v(0, 0, 0), // axe: handle y 10..-41
  '3959.dat': v(0, 10, 0), // torch: handle y 4..16
  '3899.dat': v(0, 11, 20), // cup: handle y 4..18 at z = 20
  '3852a.dat': v(0, 11, 0), // hairbrush: handle y -2..24
  '3962b.dat': v(0, 0, 0), // radio: handle y -7..7
  '55295.dat': v(0, 9, 0), // tools with a handle y 6..12: hammer, wrench, spanner
  '55298.dat': v(0, 9, 0),
  '55300.dat': v(0, 9, 0),
  '3849.dat': v(0, 8, 0), // lance: grip y 0..16
  '3846.dat': v(0, 9, 0), // triangular shield: handle y 0..18
  '4499.dat': v(0, -6, 0), // bow: grip y -13..1
});

/**
 * A plain bar in a hand (#220): a hand's grip also holds a bar (3.18 mm, as a clip does, #167), at the
 * same place as a tool's handle and upright like one. { kind: 'clip', gender: 'F', at, axis, hand: true }
 * for every upright hand grip among a part's figure connectors; a hand a shortcut tilts holds only tools.
 */
export function handClips(connectors) {
  return connectors.filter((c) => c.kind === 'fig' && c.slot === 'grip' && c.gender === 'F' && Math.abs(c.axis.y) > 0.999)
    .map((c) => ({ kind: 'clip', gender: 'F', at: { ...c.at }, axis: { ...c.axis }, hand: true }));
}

/** The figure parts whose files say nothing about their joints (moulds; printed variants follow them). */
export const FIGURE = Object.freeze({
  '973.dat': TORSO,
  '3815b.dat': HIPS,
  '3816c.dat': [fig('M', 'leg-right', v(0, 0, 0))],
  '3817c.dat': [fig('M', 'leg-left', v(0, 0, 0))],
  '3818.dat': ARM_RIGHT,
  '3819.dat': ARM_LEFT,
  '16000.dat': ARM_RIGHT, // the dual mould arms are drawn like 3818 and 3819
  '16001.dat': ARM_LEFT,
  '3820.dat': [fig('M', 'hand', v(0, 0, 0)), fig('F', 'grip', v(0, -0.823, -9.895))],
  '3626a.dat': HEAD,
  '3626b.dat': HEAD,
  '3626c.dat': HEAD,
  ...Object.fromEntries(Object.entries(GRIPS).map(([part, at]) => [part, [fig('M', 'grip', at)]])),
});

/** The mould of a figure part in FIGURE: the part itself, or the part without its print (3626cp01 -> 3626c); else null. */
export function mouldOf(part) {
  const name = String(part).toLowerCase().replace(/^.*[\\/]/, '');
  if (Object.hasOwn(FIGURE, name)) return name;
  const m = /^(.+?)p[0-9a-z]+\.dat$/.exec(name);
  return m && Object.hasOwn(FIGURE, `${m[1]}.dat`) ? `${m[1]}.dat` : null;
}

/** True when two figure slots fit: the same, or an arm whose side is not known on either shoulder. */
export function slotFits(a, b) {
  if (a === b) return true;
  return [a, b].includes('shoulder') && [a, b].every((s) => String(s).startsWith('shoulder'));
}

const round = (n) => Math.round(n * 1000) / 1000 + 0;
const tidy = (p) => v(round(p.x), round(p.y), round(p.z));
const apply = (m, p) => v(m[0] * p.x + m[1] * p.y + m[2] * p.z, m[3] * p.x + m[4] * p.y + m[5] * p.z, m[6] * p.x + m[7] * p.y + m[8] * p.z);
const close = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1;

/**
 * The figure connectors of a part: from FIGURE by its mould, else those of the figure parts its file
 * puts together (type 1 lines of `text`), without the pairs it joins itself; [] when it has none.
 */
export function figureConnectors(part, text = '') {
  const mould = mouldOf(part);
  if (mould) return FIGURE[mould].map((c) => ({ ...c }));
  const found = [];
  for (const raw of String(text ?? '').split(/\r\n|\r|\n/)) {
    const f = raw.trim().split(/\s+/);
    if (f[0] !== '1' || f.length < 15) continue;
    const n = f.slice(2, 14).map(Number);
    const sub = mouldOf(f.slice(14).join(' '));
    if (!sub || n.some((x) => !Number.isFinite(x))) continue;
    const m = n.slice(3);
    for (const c of FIGURE[sub]) {
      const at = apply(m, c.at);
      found.push({ ...c, at: tidy(v(at.x + n[0], at.y + n[1], at.z + n[2])), axis: tidy(apply(m, c.axis)), toward: tidy(apply(m, c.toward)) });
    }
  }
  // a joint the part makes itself (its own arm on its own shoulder) is no connector any more
  const used = new Set();
  found.forEach((a, i) => {
    if (used.has(i) || a.gender !== 'M') return;
    const j = found.findIndex((b, k) => !used.has(k) && b.gender === 'F' && b.slot === a.slot && close(a.at, b.at));
    if (j >= 0) used.add(i).add(j);
  });
  return found.filter((_, i) => !used.has(i));
}

/**
 * Figure connectors from primitives (for parts not in FIGURE): `hips` are the places of `hipstud.dat`
 * (two side by side: the hips' top between them), `knobs` of `knob1.dat` (one: an arm of either side),
 * `tubes` the stud tubes (`stud4*.dat`) with their axis (one at (0, -4, 0) pointing down: headwear).
 */
export function figureFromPrimitives({ hips = [], knobs = [], tubes = [] }) {
  const out = [];
  if (hips.length === 2 && Math.abs(hips[0].y - hips[1].y) < 0.01 && Math.abs(hips[0].z - hips[1].z) < 0.01 && Math.abs(Math.abs(hips[0].x - hips[1].x) - 20) < 0.01) {
    out.push(fig('M', 'hips', tidy(v((hips[0].x + hips[1].x) / 2, hips[0].y, hips[0].z))));
  }
  if (knobs.length === 1) out.push(fig('M', 'shoulder', tidy(knobs[0])));
  if (tubes.length === 1) {
    const { at, axis } = tubes[0];
    if (close(at, v(0, -4, 0)) && axis.y < -0.99) out.push(fig('M', 'hat', v(0, 0, 0)));
  }
  return out;
}
