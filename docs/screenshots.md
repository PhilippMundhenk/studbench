# Screenshots

Made by `npm run screenshots` in CI (artifact `screenshots`) with demo content only, so WebGL is the
same software renderer for everyone. Update them with every visible change (see [UX.md](UX.md)).

## Desktop

The first start: brand bar with the menu, the toolbar (Turn, Delete, Add part), the 3D
view with the 32 × 32 stud baseplate, the panel that explains how to get the parts library, the
*Reset view* button, the hint for the camera, and the footer with the independence disclaimer and
the parts library's attribution (CC BY 2.0 and CC BY 4.0).

| Light | Dark |
| --- | --- |
| ![Desktop, light](screenshots/desktop-light.png) | ![Desktop, dark](screenshots/desktop-dark.png) |

The build view: the parts palette with search, category, colour and pictures, and a small demo model
(from hand-written demo parts, `tools/demo-library/`, with the palette's list of parts
`studbench-parts.tsv` like a real server has it).

| Light | Dark |
| --- | --- |
| ![Desktop build, light](screenshots/build-desktop-light.png) | ![Desktop build, dark](screenshots/build-desktop-dark.png) |

The stability check: floating parts and joints held by a single stud, listed in plain words and
framed in the view (red: floats, amber: single stud).

| Light | Dark |
| --- | --- |
| ![Stability check, light](screenshots/stability-desktop-light.png) | ![Stability check, dark](screenshots/stability-desktop-dark.png) |

Building instructions: the model after step 2, the step's parts framed and listed with pictures,
and the buttons that change the steps or save the PDF.

| Light | Dark |
| --- | --- |
| ![Building instructions, light](screenshots/instructions-desktop-light.png) | ![Building instructions, dark](screenshots/instructions-desktop-dark.png) |

Connections: a Technic pin lined up with the hole of a Technic brick while it is placed; the ghost
says "connects here".

| Light | Dark |
| --- | --- |
| ![Connections, light](screenshots/connections-desktop-light.png) | ![Connections, dark](screenshots/connections-desktop-dark.png) |

The baseplate panel: a green 48 x 48 plate, size buttons and colour swatches.

| Light | Dark |
| --- | --- |
| ![Baseplate, light](screenshots/baseplate-desktop-light.png) | ![Baseplate, dark](screenshots/baseplate-desktop-dark.png) |

The gallery of the models kept in this browser, and *Used vs. owned* with a Studstash export of the
house's parts (#101).

| Light | Dark |
| --- | --- |
| ![Gallery, light](screenshots/gallery-desktop-light.png) | ![Gallery, dark](screenshots/gallery-desktop-dark.png) |
| ![Used vs. owned, light](screenshots/owned-desktop-light.png) | ![Used vs. owned, dark](screenshots/owned-desktop-dark.png) |

The first two pages of the building instructions' PDF (#44): the cover with the model's name, how many
parts and steps it has and its picture, then the first step with its parts.

| Page 1 | Page 2 |
| --- | --- |
| ![PDF page 1](screenshots/pdf-page-1.png) | ![PDF page 2](screenshots/pdf-page-2.png) |

Notices and errors (#101): offline, the note in the menu over plain http (offline use and installing
need https), the server that cannot download the library, and a browser without WebGL.

| Offline | Plain http |
| --- | --- |
| ![Offline notice](screenshots/offline-desktop-light.png) | ![Menu over plain http](screenshots/http-menu-desktop-light.png) |

| Library download failed | No WebGL |
| --- | --- |
| ![Library download error](screenshots/error-library-desktop-light.png) | ![No WebGL](screenshots/error-webgl-desktop-light.png) |

## Phone

The same at 390 px width.

| Light | Dark |
| --- | --- |
| ![Phone, light](screenshots/phone-light.png) | ![Phone, dark](screenshots/phone-dark.png) |

The build view on a phone held upright (#137): one screen without scrolling, the 3D view on top and
the parts as a bottom sheet with a handle (peek, half, full); the build buttons float just above it.

| Light | Dark |
| --- | --- |
| ![Phone build, light](screenshots/build-phone-light.png) | ![Phone build, dark](screenshots/build-phone-dark.png) |

The gallery, *Used vs. owned*, the notices and the errors on a phone: panels are sheets at the bottom
of the screen that take the parts' place, and the view above them stays free (#101, #137).

| Gallery | Used vs. owned | Offline | Plain http |
| --- | --- | --- | --- |
| ![Gallery, phone](screenshots/gallery-phone-light.png) | ![Used vs. owned, phone](screenshots/owned-phone-light.png) | ![Offline, phone](screenshots/offline-phone-light.png) | ![Menu over plain http, phone](screenshots/http-menu-phone-light.png) |

| Library download failed | No WebGL | Gallery, dark | Used vs. owned, dark |
| --- | --- | --- | --- |
| ![Library download error, phone](screenshots/error-library-phone-light.png) | ![No WebGL, phone](screenshots/error-webgl-phone-light.png) | ![Gallery, phone, dark](screenshots/gallery-phone-dark.png) | ![Used vs. owned, phone, dark](screenshots/owned-phone-dark.png) |

## Tablet in landscape (1180 × 820, touch)

| | Light | Dark |
| --- | --- | --- |
| First start | ![Tablet landscape, light](screenshots/tablet-landscape-light.png) | ![Tablet landscape, dark](screenshots/tablet-landscape-dark.png) |
| Build view | ![Tablet landscape build, light](screenshots/build-tablet-landscape-light.png) | ![Tablet landscape build, dark](screenshots/build-tablet-landscape-dark.png) |
| *File* menu | ![File menu, tablet landscape, light](screenshots/menu-tablet-landscape-light.png) | ![File menu, tablet landscape, dark](screenshots/menu-tablet-landscape-dark.png) |
| Full screen | ![Full screen, tablet landscape, light](screenshots/fullscreen-tablet-landscape-light.png) | ![Full screen, tablet landscape, dark](screenshots/fullscreen-tablet-landscape-dark.png) |
| Kids mode | ![Kids mode, tablet landscape, light](screenshots/kids-tablet-landscape-light.png) | ![Kids mode, tablet landscape, dark](screenshots/kids-tablet-landscape-dark.png) |
| Kids mode, bricks | ![Kids bricks, tablet landscape, light](screenshots/kids-bricks-tablet-landscape-light.png) | ![Kids bricks, tablet landscape, dark](screenshots/kids-bricks-tablet-landscape-dark.png) |
| Profiles | ![Profiles, tablet landscape, light](screenshots/profiles-tablet-landscape-light.png) | ![Profiles, tablet landscape, dark](screenshots/profiles-tablet-landscape-dark.png) |

## Open foldable in landscape (889 × 560, touch)

The compact page (#131): the bar and the file actions in one row, the build buttons over the view, the
footer as the ⓘ button; in kids mode the colours are a rail beside the part cards.

| | Light | Dark |
| --- | --- | --- |
| First start | ![First start, open foldable in landscape, light](screenshots/foldable-landscape-light.png) | ![First start, open foldable in landscape, dark](screenshots/foldable-landscape-dark.png) |
| Build view | ![Build view, open foldable in landscape, light](screenshots/build-foldable-landscape-light.png) | ![Build view, open foldable in landscape, dark](screenshots/build-foldable-landscape-dark.png) |
| *File* menu | ![*File* menu, open foldable in landscape, light](screenshots/menu-foldable-landscape-light.png) | ![*File* menu, open foldable in landscape, dark](screenshots/menu-foldable-landscape-dark.png) |
| Full screen | ![Full screen, open foldable in landscape, light](screenshots/fullscreen-foldable-landscape-light.png) | ![Full screen, open foldable in landscape, dark](screenshots/fullscreen-foldable-landscape-dark.png) |
| Kids mode | ![Kids mode, open foldable in landscape, light](screenshots/kids-foldable-landscape-light.png) | ![Kids mode, open foldable in landscape, dark](screenshots/kids-foldable-landscape-dark.png) |
| Kids mode, bricks | ![Kids mode, bricks, open foldable in landscape, light](screenshots/kids-bricks-foldable-landscape-light.png) | ![Kids mode, bricks, open foldable in landscape, dark](screenshots/kids-bricks-foldable-landscape-dark.png) |
| Profiles | ![Profiles, open foldable in landscape, light](screenshots/profiles-foldable-landscape-light.png) | ![Profiles, open foldable in landscape, dark](screenshots/profiles-foldable-landscape-dark.png) |

## Open foldable, upright (884 × 904, touch)

| | Light | Dark |
| --- | --- | --- |
| First start | ![First start, open foldable, upright, light](screenshots/foldable-light.png) | ![First start, open foldable, upright, dark](screenshots/foldable-dark.png) |
| Build view | ![Build view, open foldable, upright, light](screenshots/build-foldable-light.png) | ![Build view, open foldable, upright, dark](screenshots/build-foldable-dark.png) |
| *File* menu | ![*File* menu, open foldable, upright, light](screenshots/menu-foldable-light.png) | ![*File* menu, open foldable, upright, dark](screenshots/menu-foldable-dark.png) |
| Full screen | ![Full screen, open foldable, upright, light](screenshots/fullscreen-foldable-light.png) | ![Full screen, open foldable, upright, dark](screenshots/fullscreen-foldable-dark.png) |
| Kids mode | ![Kids mode, open foldable, upright, light](screenshots/kids-foldable-light.png) | ![Kids mode, open foldable, upright, dark](screenshots/kids-foldable-dark.png) |
| Kids mode, bricks | ![Kids mode, bricks, open foldable, upright, light](screenshots/kids-bricks-foldable-light.png) | ![Kids mode, bricks, open foldable, upright, dark](screenshots/kids-bricks-foldable-dark.png) |
| Profiles | ![Profiles, open foldable, upright, light](screenshots/profiles-foldable-light.png) | ![Profiles, open foldable, upright, dark](screenshots/profiles-foldable-dark.png) |

## Compact toolbar, full screen, kids mode (#92, #100, #104)

The *File* menu open: the file actions with their icons; the build actions are icons with tooltips.

| | Light | Dark |
| --- | --- | --- |
| Desktop | ![File menu, desktop, light](screenshots/menu-desktop-light.png) | ![File menu, desktop, dark](screenshots/menu-desktop-dark.png) |
| Tablet | ![File menu, tablet, light](screenshots/menu-tablet-light.png) | ![File menu, tablet, dark](screenshots/menu-tablet-dark.png) |
| Phone | ![File menu, phone, light](screenshots/menu-phone-light.png) | ![File menu, phone, dark](screenshots/menu-phone-dark.png) |

Full-screen building: only the view, its buttons, the palette and the floating build buttons.

| | Light | Dark |
| --- | --- | --- |
| Desktop | ![Full screen, desktop, light](screenshots/fullscreen-desktop-light.png) | ![Full screen, desktop, dark](screenshots/fullscreen-desktop-dark.png) |
| Tablet | ![Full screen, tablet, light](screenshots/fullscreen-tablet-light.png) | ![Full screen, tablet, dark](screenshots/fullscreen-tablet-dark.png) |
| Phone | ![Full screen, phone, light](screenshots/fullscreen-phone-light.png) | ![Full screen, phone, dark](screenshots/fullscreen-phone-dark.png) |

Kids mode: every action as a big, colourful icon, the child's picture in the bar, and the parts as
picture groups (#98).

| | Light | Dark |
| --- | --- | --- |
| Desktop | ![Kids mode, desktop, light](screenshots/kids-desktop-light.png) | ![Kids mode, desktop, dark](screenshots/kids-desktop-dark.png) |
| Tablet | ![Kids mode, tablet, light](screenshots/kids-tablet-light.png) | ![Kids mode, tablet, dark](screenshots/kids-tablet-dark.png) |
| Phone | ![Kids mode, phone, light](screenshots/kids-phone-light.png) | ![Kids mode, phone, dark](screenshots/kids-phone-dark.png) |

Inside a picture group of kids mode (#98): big pictures of the parts, the house icon to go back, the
magnifier for the search and the colour swatches.

| | Light | Dark |
| --- | --- | --- |
| Desktop | ![Kids mode bricks, desktop, light](screenshots/kids-bricks-desktop-light.png) | ![Kids mode bricks, desktop, dark](screenshots/kids-bricks-desktop-dark.png) |
| Tablet | ![Kids mode bricks, tablet, light](screenshots/kids-bricks-tablet-light.png) | ![Kids mode bricks, tablet, dark](screenshots/kids-bricks-tablet-dark.png) |
| Phone | ![Kids mode bricks, phone, light](screenshots/kids-bricks-phone-light.png) | ![Kids mode bricks, phone, dark](screenshots/kids-bricks-phone-dark.png) |

Who is building: a tap on the picture in the bar shows the profiles' pictures.

| | Light | Dark |
| --- | --- | --- |
| Desktop | ![Profiles, desktop, light](screenshots/profiles-desktop-light.png) | ![Profiles, desktop, dark](screenshots/profiles-desktop-dark.png) |
| Tablet | ![Profiles, tablet, light](screenshots/profiles-tablet-light.png) | ![Profiles, tablet, dark](screenshots/profiles-tablet-dark.png) |
| Phone | ![Profiles, phone, light](screenshots/profiles-phone-light.png) | ![Profiles, phone, dark](screenshots/profiles-phone-dark.png) |

The build view on a tablet (820 × 1180, touch): the build buttons at the bottom of the screen, in the
page's flow (#101).

| Light | Dark |
| --- | --- |
| ![Tablet build, light](screenshots/build-tablet-light.png) | ![Tablet build, dark](screenshots/build-tablet-dark.png) |

## Languages (#99)

The interface follows the browser's language; here German, on a desktop and a phone.

| Desktop | Phone |
| --- | --- |
| ![Build view in German, desktop](screenshots/build-desktop-light-de.png) | ![Build view in German, phone](screenshots/build-phone-light-de.png) |
| ![First start in German, desktop](screenshots/desktop-light-de.png) | ![First start in German, phone](screenshots/phone-light-de.png) |
