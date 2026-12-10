# Studbench: branding guide

One product, one surface: the web app. This file is the single source of the names, colours, type
and the few components the app uses. Studbench is the sister project of
[Studstash](https://github.com/PhilippMundhenk/studstash): the same tokens, type and tone, so the two
look like one family, but its own name and icon. Code references: the CSS variables at the top of
`public/css/app.css`, `public/index.html`, `public/icons/`, `public/manifest.webmanifest`.

> Studbench is an independent open-source project. It has no relation to the LEGO Group or
> LDraw.org and is neither endorsed nor supported by them. "LEGO" is a trademark of the LEGO Group
> and only says which bricks Studbench can describe. LDraw™ is a trademark owned and licensed by the
> Estate of James Jessiman. The LDraw parts library is the work of the LDraw.org contributors, used
> under its licences (CC BY 2.0 and CC BY 4.0, per part file). The icon uses a generic toy-brick shape
> and imitates no brand's logo.

Both trademark notices (LEGO, LDraw) and the disclaimer are in the README, in the page's footer and in
About, in every interface language. The credit for the parts library always names both licences, each with
its link, and links the library (wording and reasons: [SOURCES.md](SOURCES.md#ldraw)).

## 1. Name

| Where | Name |
| --- | --- |
| Product (titles, docs, UI) | **Studbench** |
| Code name (config, env prefix, identifiers) | `studbench`: `STUDBENCH_*` |
| Repository and image | `PhilippMundhenk/studbench`, `ghcr.io/philippmundhenk/studbench` |

Casing: **Studbench** in prose and titles, `studbench` in identifiers, never "StudBench" or
"STUDBENCH" except in environment variable names. Third-party names are written the way their
owners write them and only used to say what Studbench works with.

## 2. Colours

The same tokens and values as Studstash; `--scene-bg` is Studbench's own (the 3D work area).

| Token (CSS) | Light | Dark | Used for |
| --- | --- | --- | --- |
| `--primary` | `#2A6FDB` | `#8AB4F8` | brand bar, primary button, selected state |
| `--on-primary` | `#FFFFFF` | `#0B2A5B` | text on primary |
| `--link` | `#1D5BC4` | `#8AB4F8` | links, secondary and link buttons |
| `--bg` | `#F3F4F6` | `#121212` | page background |
| `--card` | `#FFFFFF` | `#1E1E1E` | panels, dialogs, footer |
| `--field` | `#F7F7F7` | `#262626` | inputs |
| `--fg` | `#1A1A1A` | `#EEEEEE` | text |
| `--muted` | `#666666` | `#AAAAAA` | labels, hints, section titles |
| `--line` | `#E3E3E3` | `#333333` | borders |
| `--ok` | `#2E7D32` | `#81C995` | success, owned |
| `--warn` | `#8F5600` | `#FDD663` | notices that need attention |
| `--bad` | `#C62828` | `#F28B82` | errors, missing parts, destructive actions |
| `--scene-bg` | `#E8EBF0` | `#1A1C20` | background of the 3D view |

Light is the default; dark applies when the user picks it in the theme menu, or under
`prefers-color-scheme: dark` while the menu is on *System* (the default). The choice is stored in the
browser (`studbench.theme`) and applied as `data-theme` on `<html>`. Both sets are written out in
the CSS; the dark set is never derived by filters. The 3D view reads `--scene-bg` when the theme
changes.

The brand bar is `--primary` with `--on-primary` text in light. In dark it is `--card` with `--fg`
text and a 2 px `--primary` line at the bottom, as in Studstash.

### Contrast (WCAG 2.1 AA)

Text needs 4.5:1, borders and graphical objects 3:1. The shared tokens have Studstash's measured
values (`--fg` on `--card` 17.4 light / 14.4 dark, `--muted` on `--card` 5.7 / 7.2, `--on-primary`
on `--primary` 4.8 / 6.7, `--bad` on `--card` 5.6 / 7.0). The hint on the 3D view sits on a `--card`
box, never on the scene colour. axe runs in both themes in the browser tests. State is never shown
by colour alone: it always comes with a word or a mark.

## 3. Typography

System font stack (`system-ui`), 15 px / 1.5. Section titles 13 px, muted, all caps, 0.04 em
spacing. Numbers with tabular figures (`font-variant-numeric: tabular-nums`); no monospace in the UI.

## 4. Components

Brand bar with icon, name, links and the menu (theme) · the 3D work area filling the rest of the
screen · panels (parts palette, properties) on `--card` with a 1 px `--line` border and 8 px radius ·
one filled primary button per panel, secondary buttons outlined · notices on `--card` with a
`--warn` or `--bad` left border · footer with the independence disclaimer (it can be hidden; the
About panel keeps the same texts one click away). Touch targets at least 48 × 48 px.

Action icons (#100): [Lucide](https://lucide.dev/) (ISC; the Feather-derived ones MIT), vendored as
SVG in `public/vendor/lucide/` with the licence, shown as CSS masks in the button's text colour, so
they follow light and dark. Kids mode gives every action its own fill with a white icon, all at least
3:1 against white: green `#2E7D32` (new, add), purple `#6A1B9A` (gallery, mirror), blue `#1D5BC4`
(save, copy, paste), teal `#00796B` (spin, turn), amber `#B45309` (stability, group, open), pink
`#AD1457` (instructions), red `#C62828` (delete), slate `#455A64` (the rest). Profile pictures use
the same eight colours with an animal icon (the first profile: a family icon).

## 5. Icon

Source: `docs/branding/icon.svg` (64 x 64, solid shapes, no text, no gradients). A red 2 x 2 brick in
isometric view stands on a white 4 x 4 plate, on the primary-blue rounded square. It says what
Studbench is for: building with bricks in 3D. The blue square and the brick red (`#E53935`) are
shared with Studstash's icon, so the two read as siblings; the drawing is different (Studstash: a
sorting box on a booklet).

The brick is a generic shape drawn by hand from isometric geometry (`ex = (6.06, 3.5)` per stud);
no brand logo or lettering. The studs carry no text.

Derived files (`node docs/branding/render-icons.mjs`, needs Playwright's Chromium, or
`CHROME=<chromium>`):

| File | Use |
| --- | --- |
| `public/icons/icon.svg` | favicon and brand mark in the bar (a copy of the source) |
| `public/icons/apple-touch-icon.png` | 180 px, iOS home screen |
| `public/icons/icon-192.png`, `icon-512.png` | web manifest |
| `public/icons/icon-maskable-512.png` | web manifest, full-bleed with the drawing inside the safe zone |
| `docs/branding/social-preview.png` | 1280 x 640, upload in the repository's *Settings, Social preview* (manual step for the owner) |

## 6. Tone

Short sentences, plain words, no exclamation marks. Errors say what to do next ("This browser cannot
show 3D. Turn on hardware acceleration ..."). Menu paths in italics in the docs. Words for things
follow Studstash's [UX.md](UX.md) (part, colour, set, MOC).
