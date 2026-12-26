# UX principles

Studbench follows [Studstash's UX principles](https://github.com/PhilippMundhenk/studstash/blob/main/docs/UX.md)
so the two apps feel like one family: the same colours and components ([BRANDING.md](BRANDING.md)),
the same words, the same rules for forms, feedback, touch and accessibility. This page lists how
those rules apply to an editor, and what is different. When a rule and a screen disagree, fix the
screen.

## 1. Screen structure

Studstash pages are lists; Studbench is one work area. The order is fixed:

- the brand bar (icon, name, links such as *Studstash*, the profile's picture with its name as tooltip,
  the menu);
- the 3D view, as large as possible;
- panels at the side on wide screens and as a bottom sheet on phones: the parts palette on the left,
  the selected part's properties on the right;
- the footer with the independence disclaimer and the LDraw licence.

A toolbar above the view keeps its order everywhere: the model name · the *File* menu (New, Open,
Gallery, Save .ldr/.mpd, Save as PNG, Export parts list) · the *Tools* menu (Instructions, Check
stability, Spin and video, Used vs. owned) · undo/redo · the edit tools (turn, delete, mirror, copy,
paste, group, ungroup) · the primary action (*Add part*) on the right · the button that hides the
toolbar (#92). Every action has an icon from one set (Lucide, `public/vendor/lucide/`), its name as
`aria-label` and a tooltip with its key; the build actions show their words only on very wide
screens (#100).

A bigger building area (#92): the toolbar, the parts palette and the footer can each be hidden; the
buttons at the top right of the view bring them back, and each profile remembers its choice in this
browser. With the footer hidden, the ⓘ button in the bar (and *About Studbench* in the menu) shows
the disclaimer and the CC BY credit in one click. *Full screen* (button or `F`) hides everything but
the view, its buttons and the palette; the build buttons float at the bottom of the view. It uses the
browser's full screen where there is one and hides the bars by itself where there is not (iPhone
Safari), so it also works over plain http.

**The view comes first (#131).** Building needs a building surface, not interface: the 3D view is
the biggest thing on every screen and covers at least 55 % of it (aim for 60 %). Toolbars are compact
icon rows or float over the view; they are never stacked full-width rows on short or touch screens.
The palette is a side drawer that can be closed and starts open, with its first part cards visible
without scrolling. The footer is the ⓘ button in the bar on touch screens, short screens (under
650 px high) and in kids mode; the disclaimer and the CC BY credit are in About, one tap away (a
profile can still choose to show the footer). In kids mode no button shows words, also in the panels:
icons, colours, pictures and plates drawn to scale, the words as name and tooltip only.

Layout by screen (#101, #131, #137); `tests/e2e/screens.spec.js` checks every screen on a 390 px and a 360 px phone, an
820 px tablet in portrait, a 1180 px tablet in landscape, a phone held sideways (844 × 390), an open
foldable (889 × 560 in landscape, 884 × 904 in portrait) and a 1280 px desktop, in normal and kids mode: no control is covered by
another (an open panel, menu or dialog covers what is behind it on purpose) or cut off, nothing is
wider than the screen, the 3D view covers at least 55 % of the screen, the first part card shows
without scrolling, and kids mode's panels have no buttons with words. On phones held upright (390 ×
844 and 360 × 780) the page does not scroll, kids see the first colour without scrolling and every
panel is a sheet at the bottom that leaves the view above it free; `tests/e2e/sheets.spec.js` drives
the sheet by touch through its three heights and checks that *Done*, the context bar and the build
buttons stay free in each.

- Desktop: the toolbar in one row above the view, the palette on the left, panels over the view.
- The compact page: tablets and foldables (touch, both ways round), short screens and kids mode on
  anything wider than a phone. The bar and the file actions share one row (the brand is its icon);
  the build buttons float at the bottom of the view, centred over it, and wrap to a second row
  instead of scrolling, so *Add part* is always visible; panels over the view end above them. The
  palette's search fields are two to a row; in kids mode the colours are a rail beside the part
  cards, under the button that closes the palette, and the icons are 56 px.
- A phone held sideways (under 500 px high): the same compact page with a narrower palette whose
  fields name themselves by placeholder and accessible name, and lower part cards.
- Full screen (wider than a phone): the build buttons are a row under the view, never over it, and
  the palette is a drawer over the left of the view that its buttons open and close.
- Phone held upright (any window up to 700 px wide, #137): one screen, the page never scrolls. The
  bar, the file bar (kids: the file actions and the bar share one row), the 3D view, and the parts as
  a bottom sheet with a handle and three heights: *peek* (kids: the crumbs, the colours in one row
  and the first row of tiles; grown-ups: the first row of parts, search and fields from *half* up),
  *half* and *full* (the view keeps room for its buttons, the context bar and the build buttons). A
  tap on the handle (or Enter) goes to the next height, a drag moves the sheet with the finger and it
  snaps to the nearest height; choosing a part goes back to *peek*, so the view is big for placing.
  The build buttons float over the bottom of the view just above the sheet, *Done* above them at the
  left; the context bar is one row. Hiding the parts gives the view the whole height; full screen
  keeps the sheet. Panels (instructions, gallery, stability, spin, used vs. owned, baseplate, PNG,
  library, profiles, About) take the sheet's place at the bottom, at most half the screen high, and
  the build buttons wait until they close, so the view above shows the model they are about. The
  view's buttons are a row at its top right; the footer is the ⓘ button.
- The palette says in one short line how many parts it lists, how many have no picture (the ! on each
  card says why) and, rarely, where the list comes from.

## 2. Words

Studstash's terms, plus the editor's own. One term per thing:

| Term | Means |
| --- | --- |
| part | an LDraw part (brick, plate, tile, ...) in a colour |
| colour | an LDraw colour, shown with its name ("Bright Red"), never only its code |
| model | what you build; saved as one `.ldr` or `.mpd` file |
| MOC | a model of your own, as Studstash calls it when you hand it over |
| baseplate | the plate the model stands on |
| parts library | the LDraw parts library the palette is built from |

Never show internal ids as the main text: show *Brick 2 x 4* with `3001` as secondary text, and
colour names instead of numbers. Plain words, short sentences, no exclamation marks; errors say what
to do next.

## 3. Feedback and states

- Anything that takes longer than a moment shows progress in place (the parts library download,
  loading a model).
- Empty states say what to do first ("No parts library yet. Download it once, about 140 MB.").
- Destructive actions (new model, delete several parts) can be undone; when they cannot, they ask
  and name what is lost.

## 4. Input

- Parts go on studs (#161): on a part whose studs are known from its file the ghost sits on its real
  studs (half a stud over on a jumper, only on the studs of a slope); over a tile it is red with "there
  are no studs there to hold it". The arrow keys still move by whole studs on the grid.
- Ball joints and tow balls (#169): a ball goes into its socket near the pointer, the parts facing each
  other (a trailer behind a car); *Turn* turns the part about the ball.
- Bars and clips (#167): a bar goes into a clip near the pointer turned to fit, *Turn* turns it end for
  end; a clip (a flag) goes onto a bar where the pointer is along it, and *Turn* turns it round the bar.
- Side studs (#166): over a stud on the side of a part (a headlight brick, a bracket) the part being
  placed goes on it on its side, its bottom against the stud; *Turn* rolls it round the stud.
- Hinges and turntables (#165): a hinge top, a finger hinge plate, a click hinge or a turntable top
  snaps onto its partner near the pointer; then *Turn* (also in kids mode) steps its angle instead of
  turning it: hinges bend by 22.5° up to 90° each way, turntables and swivel hinges turn by 15° (click
  hinges 22.5°) all the way round, while placing and for a selected part.
- *Tip over* (#164, Tools menu and key `T`; on touch also a handle next to the selected part, #212, for
  kids too as a picture of a brick tipping over) turns the selected part, or the part being placed, a
  quarter about the left-right axis: its top goes to the front, four tips bring it back. A selected part
  keeps its bottom on what it stands on.
- Mouse: left-drag turns the view, right-drag moves it, the wheel zooms; on a part, left-drag moves
  the part.
- Keyboard: every action has a key and a button. With nothing selected the arrows turn the view,
  `Shift`+arrows move it, `+` and `-` zoom and `Home` resets it (also the *Reset view* button), framed on the model so it
  fills the view (the whole baseplate when the model is empty; opening a model frames it too);
  with a selection the arrows move the selection by one stud, `R` rotates
  by 90°, `M` mirrors, `P` opens Paint's colour picker (arrows move between the swatches, `Enter`
  paints, `Esc` closes; also *Paint* in the build bar and the *Tools* menu, #178), `Delete` removes, `Ctrl+C` / `Ctrl+V` copy and paste, `Ctrl+G` /
  `Ctrl+Shift+G` group and ungroup, `Ctrl+A` selects all, `Ctrl+Z` / `Ctrl+Shift+Z` undo and redo.
  `Shift`+click adds a part to the selection or takes it away, `Shift`+drag from an empty spot
  selects with a box (the view then moves with right-drag only). A click on a part of a group
  selects the group. Every action on several parts is one undo step. Focus is visible.
- Touch: targets at least 48 × 48 px (kids mode 56 px and more; the CSS variable `--target` is 44 px for a mouse and 48 px for a coarse pointer, #139), nothing only on hover, one finger turns the view or drags a part
  (while placing it only aims, #211), two fingers pan, pinch to zoom and twist to turn; a second finger cancels a placing or dragging gesture (#15, #136).
- Touch placing: press to aim, lift to place (#211, replacing #136's "a drag while placing turns the
  view"), the same for kids and grown-ups (the numbers in `public/js/touch.js`). Placing and turning
  the view are separate: while placing, one finger only aims and places.
  - A finger down on the view shows the ghost at once right under it: on the plate or a part's top it
    stands there, on a part's side face it goes next to that face. Where it would float there (the front
    of a wall's upper brick, #236), it goes where the finger points behind that part when that is the gap
    inside a wall (right behind it, closed off on the far side), else on the part's top; when neither fits
    it is red, "nothing holds it up there", never a green spot in the air. So the stud inside a wall is the
    first aim and a quick tap puts the part there. Where the part would overlap the parts in its way (a
    plate pressed over the gap between two wheel holders, the plate below showing through, #239), it goes up
    onto the top of the highest of them, where the finger points, on their studs: across both holders, for
    kids too instead of the nearest free spot beside the car. It is green or red (kids: snapped to
    the nearest place that fits, with the ✓ or ✗ sign on it), so you see where the part goes before it
    is down. Sliding the finger moves the ghost along the surfaces; within the 10 px slop it stays put,
    so a wobbling finger places one part where it came down.
  - Lifting the finger puts the part where the ghost shows; a quick tap is still one tap, one part.
    A quick one-finger swipe across the view (the old way to turn it: at least 96 px from where the
    finger came down, within 1.2 s, lifted on the move, less than 0.2 s at rest) places nothing; the
    turn button pulses to show how the view turns now (#240). A finger that slides to aim rests and
    looks before it lifts, so its part goes down.
    Where it cannot go (red, beyond the plate) nothing goes down and the red ghost stays to say why.
  - After a part went down no ghost is left inside it: the ghost hides until the next finger comes down.
  - Snap and target feedback (#214), while aiming by finger or mouse: the studs the part will cover
    glow (yellow discs on what it stands on); a pin, clip, hinge line, side stud or door frame it
    connects to shows a yellow ring there; a finger feels a short tick for each new place, a double
    tick when it connects and a buzz when it turns red (where the device can, the menu switches it
    off). Parts between the camera and a landing they hide are drawn see-through, and the words say
    "fits here, behind other parts" instead of a plain "fits here". A finger held still for about a
    second and a half also sees through the part under it: that part turns see-through and the aim goes behind it
    (the stud inside a wall), with a tick; held on, the next one (a wall two bricks high); moving on brings them back.
    A green aim is only given up for a place that fits right behind the part seen through (#241): held still on
    the top of a tower, the aim stays on the top, so the lift never refuses or moves a place shown green. The whole opening of a
    door or window frame is a target: a finger anywhere in the doorway hangs the door on the hinge
    nearer to it. *Turn* on a door, hinge or turntable (placing or selected) shows the angle it is at
    next to the part for a moment: an arc, and for grown-ups the degrees (kids: the arc only, the
    degrees as its name).
  - A dragged part floats (#213): once the finger moves (and while a tile is dragged in, or a selected part
    is moved, by finger or mouse) the ghost floats 1.5 studs above where it lands, a shadow in its colour
    covers that footprint and a thin stem joins them, so the part is seen above the finger and the landing
    is marked. The landing stays where the finger is (a lift in px went studs deep, #202). A moved part's
    outline at its old place goes while it is dragged; dragged back to where it started, the move is off
    (the part shows where it is, lifting changes nothing).
  - Sliding off the view (onto the parts, a bar or a button) or a second finger takes the aim back: the
    ghost goes and lifting places nothing. Holding still never ends placing (*Done*, the active tile
    or `Esc` do); it sees through the part under the finger (#214).
  - A part tile dragged into the view does the same (#211): a drag that starts sideways on a tile, or
    a tile held a quarter second and then dragged, starts placing that part; over the view the ghost
    follows the finger, and lifting puts the part there and goes on placing. Lifted over the palette
    it places nothing. A swipe up or down on the list still scrolls it; a tap still starts placing.
    The mouse drags a tile the same way. On a phone held upright (#242) the parts are in the bottom
    sheet under the view, so the way to the view is straight up, the way the list scrolls: there a
    finger on a tile scrolls the list itself (no browser scroll takes the finger away), and the moment
    it leaves the sheet at the top the part comes along and the list goes back where it was. So a tile
    dragged straight up into the view, after a hold, or sideways first is placed where the finger
    lifts, in both modes (before: 0 of 3, the swipe only scrolled the list); a swipe that stays in the
    sheet scrolls it as before.
  - Even-sized parts go where the finger is, centred under it as near as the studs allow (#211): a
    part's stud holes follow its own studs, not its box, so a wheel holder (whose pins make its box a
    stud wider) lands on whole studs and a 2 × 4 plate fits over two of them.
- The camera by touch (#136, #211). The camera never edits anything:
  - Not placing: one finger on empty space (or an unselected part) orbits after the slop.
  - Always: two fingers moving together pan, a pinch zooms, a twist of more than about 11° turns the
    view. After two fingers the last finger does nothing until it lifts.
  - The view's turn knob (while placing on a touch screen, with *Full screen* and *Reset view* at the
    top right): a finger dragged on it turns the view round and up and down, a tap turns it by 22.5°.
    It is the one-finger way to turn the view while placing; it goes when placing ends (then one
    finger on the view turns it), so it never takes room from the context bar.
  - A dragged part keeps the offset to where the finger took it (its foot follows the finger).
  - The view follows the build (#219): after a part went down or a move ended (never while a finger or
    button is down), when the model or that part reaches the outer tenth of the view, the camera glides
    (a third of a second, keeping its angle) to show the whole model, zooming out as it grows; on a
    touch screen no further out than a 1 × 1 plate of 32 px; when the model is bigger than that, it
    moves just far enough to show the part that went down, so the rest moves out of view as little as
    possible. It keeps room for what comes next where the build shows the way (#241): two bricks above a part
    that went down on another part (the next brick of a tower and the kids' sign over its ghost) and, after two
    steps the same way, the part's own size further that way (the next brick of a row), so a tower of 12 and a
    row to the plate's edge need no pan; plain building on the plate is framed as before. A pan or a zoom (two fingers, a twist, the wheel, a right-drag, the keys, a double-tap zoom)
    pauses following until *Reset view* or a new model: *Reset view* then shows a dot and says "Reset
    view, follow the build". Turning the view round (one finger, the knob, a left-drag) keeps it on.
  - Framing: on a touch screen the start view and *Reset view* frame the model (an empty model: the
    middle of the plate), no further out than a 1 × 1 plate of 32 px (`public/js/framing.js`). A
    double-tap on a part zooms to it.
- Touch details (#139):
  - The ☰ drawer and the *File* / *Tools* menus close on a tap outside and on Back. While one is open it
    holds one step in the browser history, so Back closes it instead of leaving the page; closed another
    way, the step goes again. A tap on the 3D view that closes a menu does nothing else; a tap in a panel
    or question the menu opened (the PIN) leaves the menu open.
  - Gesture help: on the first start on a touch screen a card shows six moving pictures (press where it
    goes and lift, holding still to look inside a wall; ✓ *Done*; tap to select; the arrows beside a
    selected part; the turn button or two fingers turn the view; pinch to zoom and two fingers move it,
    #240), each with a short
    caption for grown-ups; kids mode shows the pictures and a big ✓ only (the words are the names for
    screen readers). ✓, a tap beside the card, `Esc` and Back close it; it does not come back by itself
    (`studbench.gestureHelp` in this browser), the menu's *Finger gestures* shows it again. The
    pictures stand still with "reduce motion".
  - The kids PIN: while an on-screen keyboard covers part of the page (the visual viewport is shorter
    than the window), the PIN panel sits in the free part with 8 px margin and drops its sentence, so
    the field, *OK* and *Cancel* stay above the keyboard; it goes back when the keyboard closes.
- Touch editing (#132), the same for kids and grown-ups:
  - The mode is always visible and always has a way out by touch. While placing, a big ✓ *Done*
    button sits at the bottom right of the view (kids: a pointing hand); one tap places one part and
    placing goes on (the ghost shows with the next finger) until *Done*, a second tap on the palette's active tile, or `Esc`.
  - Placing and its buttons follow one rule (#151). While placing, *Turn* turns the ghost and *Delete*
    takes back the part placed last (as *Undo* would), so both do something; *Delete* is disabled until
    a part is down. When placing ends (*Done*, the active tile again, `Esc`) the part placed last is
    selected, with its context bar after touch, so *Turn*, *Delete* and *Paint* act on it at once. A
    tap on a placed part stacks on it (#136); a finger held on it only aims (#211, before: it ended
    placing). *Add part* (+) while placing starts the chosen part again. A disabled
    button looks disabled in every theme and colour: faded to 40 % and without its colour.
  - The palette's highlighted tile means one thing only: this part is being placed now. It goes on
    when placing starts and off for every way placing ends, in the kids' and grown-ups' palettes and
    the phone's sheet; the part chosen last (for *Add part*) is remembered without a highlight.
  - A tap only places on the view itself and on the plate (#151): a tap on a sign or a status line
    over the view does nothing, and a tap beyond the plate's edge places nothing and leaves the ghost
    where it was. A ghost dragged (or a mouse moved) beyond the edge waits at the plate's nearest edge
    in red, never hanging in the air far away.
  - The status on touch is one short line (#238): while the ghost has something to say ("cannot go here:
    …", "connects here") it takes the line, otherwise what is being placed or selected shows; long words
    end in "…" (the whole text is still read out). A finger reaches the view through the line, so it
    never hides a place the user aims at, and while a finger is under it the line fades to let the part
    beneath show. With a mouse a click on a status line still does nothing. Before, a phone held upright
    stacked two wrapped lines (238 × 121 px) over the model, and a minifigure's head and hair could not go
    on a neck beneath them; now the head goes on with the first press. The screens guard (`statusLine`
    in `guard.js`) checks on every touch screen that at most one line shows, one line high, and that it
    lets the finger through.
  - A tap selects. A finger only moves a part after it travelled 10 px on a part that was already
    selected; a drag that starts on an unselected part or on empty space turns the view. Nothing
    moves by accident. A tap on empty space clears the selection, and does nothing with none.
  - Hitting small parts: a tap that misses every part takes the nearest part within 24 px of the finger
    (`public/js/touch.js`: the hit tolerance, the tap slop and the long-press time in one place).
  - A tap picks the part whose shape is under the finger, not the one whose box is (#174): a door in its
    frame, a pane in a window, a tyre on a rim. Within the 24 px the part whose surface is nearest to the
    finger wins. A second tap on the same spot picks the next part there, one whose box holds that spot (frame, door, frame; a brick behind is not "there")
    and the outline lights up for a moment; two quick taps still zoom to the part.
  - A context bar floats next to the selection, where the finger is: *Paint* (a colour picker at the bar,
    #152), *Copy* (a copy next to it), *Undo*, *Delete* (red bin), *Select more*, *Done*. *Turn*, *Tip
    over* and the grown-ups' *Mirror*, *Group*, *Ungroup* are on the handles beside the selection (#212,
    below); the bar has them too only while the view has no room for the handles. On touch it is the one place
    for actions (#215): the build bar keeps only *Undo*, *Redo* and *+* (and *Turn* while placing, for
    the ghost). The buttons are one size. The bar never covers the selection, a ring of
    `--handle-room` px around it (the selection's handles, #212), the status line or another bar (the
    build bar, the view's buttons, the parts list, *Done*); only on a view too small for anything else
    does it go over the selection. It leaves the other parts tappable (#237): it keeps clear of the
    places a finger takes them at (the middle of each one's top, of its box and of its outline), else
    leaves each part at least one of them, and takes a second or third row when that is what keeps them
    free (on a foldable held sideways the six buttons stand 3 × 2 beside the model instead of one row
    over the row of bricks). It is one row otherwise: what does not fit the view's width (at most 8
    buttons) waits behind "…" in a fixed order of importance (the moves when they are in the bar, #237, then Delete, Done, Turn, Paint, Copy, Select
    more, Undo, Tip over, then the grown-ups' Mirror, Group, Ungroup). On a phone (48 px buttons) a
    grown-up's row is Turn, Paint, Copy, Delete, Select more, Done and "…" (Undo is in the build bar
    there too); tablets and foldables show Undo and Tip over in the row. Kids mode shows icons only, 64 px. It appears for a selection made by
    touch; with a mouse the build bar keeps every action.
  - Free view (#215): the bars over the view never overlap, and at least 55 % of the 3D view stays free
    of them (a tap there reaches the view), with nothing selected, with a part selected and while
    placing, on every screen of the guard (`screens.spec.js`, `freeView` in `guard.js`). Measured on
    the phone held sideways: 84 % idle, 66 % with a part selected (was 54 %, and the bars overlapped).
  - Handles on the selection (#212, `public/js/handles.js`): a pad of round buttons right next to the
    selected parts moves them without a drag under the finger:
    - four blue ground arrows move one stud along the plate. They go by the view: *right* is the
      screen's right, *back* goes up the screen into the view, and each arrow points along the plate's
      axis it moves on;
    - ↑ / ↓ move one level, the part's own height (a plate 8 LDU, a brick 24). Up may leave it in the air
      (to slide it over another part); down lands on what is below it and is refused, with the reason,
      when it already stands on something;
    - *Turn* says what it does by its icon: turn by 90°, bend a hinge, swing a door, swivel on a turntable,
      ball or swivel hinge (while placing on a side stud the build bar's *Turn* shows *roll*). An arc round
      it shows the angle, grown-ups also see the number (22.5°);
    - *Tip* is a picture of a brick tipping over (one part only);
    - grown-ups also get "…" with *Mirror*, *Group* and *Ungroup*.

    Kids get the same without "…". Each tap is one step and one undo step, with a short buzz where the
    device can; a finger (or the mouse) held on an arrow repeats it until something is in the way, and a
    refused step says why (kids: the ✗ at the part). A group moves as one and lands as one (#210).

    The pad is at least 48 px a button (kids 64 px, 56 px on a phone either way round). It stands beside the selection in the ring the bar
    leaves free (`--handle-room`, else above or below it), inside the view, never over the selection, the bars or the view's buttons. It keeps clear of the
    finger that selected and, where there is room, of the other parts (else of their middles, where a
    finger takes them). It stays where it is while a
    finger is on it. Where a 3 × 3 pad has no room it becomes two rows like a keyboard's arrows, or two
    columns docked at the view's edge (a phone held sideways).
    Every other part stays tappable (#237): where no place beside the selection is clear of the parts,
    the pad goes where every part keeps at least one place to tap it, docked away from the selection if
    it must (on a phone held sideways in kids mode: two columns at the view's left edge), and only then
    over the fewest of them. The bar and the pad are placed several ways (the bar first; the pad first,
    in each of its shapes; no handles and the moves in the bar) and the first that is as it should be
    wins, else the best by these rules in order: the bar never over another bar or the handles (#215),
    every other part tappable, the four arrows and ↑ / ↓ in reach, the bar off the selection's middle,
    the fewest parts left without a place to tap, the handles rather than the moves in the bar. A pad
    that would now block a part does not stay. So where the handles would lie over a part (two bricks
    seen close on a phone, a sheet pulled up) the view does not jump: the bar has the four arrows and
    ↑ / ↓ first, in up to two rows (icons only, turning with the view, in the handles' colours), then
    *Turn* and *Tip over*, so moving never needs a drag; the handles come back as soon as there is room. In a short, wide view (a phone held sideways) the home
    view (*Reset view*, a model opened) moves a model that would start under the floating build bar up
    just clear of it, as far as the parts list and the status line at the top allow. The screens guard
    (`touchBars` in `guard.js`) checks on every touch screen that a part selected by a tap leaves every
    part tappable that was tappable before, the arrows and ↑ / ↓ in reach, and the bar off the
    selection's middle. Measured with eight parts and one selected (`handles-room.spec.js`): parts the
    handles and the bar left without a place to tap were 1–2 of 7 on phones, the phone held sideways and
    the foldable, now 0 on every screen. Only the buttons catch a finger: a tap between them reaches the view. The
    handles come with a selection made by touch, like the context bar; a mouse or a keyboard (Tab,
    Enter) can use them there too.
  - *Paint* (#152) opens swatches right at the bar (above it when there is room, else below it, else the
    free place nearest to it, #237; never over the bar, the handles or the selection); a tap on a swatch paints every selected part at once, as one undo step, and closes
    the picker. A tap beside it, `Esc`, Back or *Paint* again close it without a change, and a tap
    beside it only closes (it does not select or place). The selection's colour is marked, none for a
    mixed selection. Kids get the six starter colours as 64 px swatches without words; grown-ups get
    the colours used most in the model first, six of them, and *More colours* for the rest, each with
    its name as tooltip and accessible name. The palette's colour stays the colour for new parts.
  - Several parts: *Select more* makes taps add and take away parts; a long press (half a second)
    on a part adds it and turns *Select more* on; with it on, a finger on empty space draws a box.
  - A busy page never turns a quick press-drag into a long press (#233): the long press is decided only
    after the finger's moves and lift that are already waiting have been handled (and taken back when
    moves or a lift arrive later but happened within the long-press time by their time stamps, #231), and the part
    pictures pause while a finger is down (each picture also yields before its work).
  - After a delete by touch an *Undo* button stays at the same place for a few seconds (it pulses).
  - Feedback: the selection's outline is drawn over the parts, and a short vibration confirms a
    selection, a placed part and a delete where the device can (Android); the menu switches it off.

- "Only what we have" (#39) limits the palette to owned parts and says per card how many are left
  ("3 left", "none left in Red": text, not colour). A colour with none left is replaced by the nearest
  colour you own, said in words; changing parts to substitutes is one undoable step per part.

- Kids mode (#37) belongs to a profile (menu: Profile). It shows the picture palette (#98), snaps a part to the
  nearest place that fits instead of showing red, makes buttons at least 56 px high, hides search and the
  file, export and owned-parts tools and, since #138, every grown-up tool (see below). Deleting a part asks nothing (Undo brings it back): the part puffs
  away and the Undo button pulses (#109). It is not a lock: a grown-up turns it off in the menu.
- Kids mode's picture palette (#98): picture tiles of the part groups (Favourites = the starter set,
  Bricks, Plates, Tiles, Slopes, Round parts, Wheels and vehicles, Windows and doors, Figures, Plants and
  animals, Technic, Arches and hinges, More), each a part drawn in the chosen colour with an emoji
  until (or when no) picture is there; every big group splits into sub-groups a child recognises (#156:
  bricks, plates and tiles by 1 × n, 2 × n and round; Technic into gears, panels, connectors, pins and
  axles, beams; wheels into wheels and tyres, holders, vehicle parts; windows into panes, doors, frames;
  figures into assembled figures, hats and hair, heads, legs, bodies, tools; slopes, plants and animals, arches and hinges,
  cones and dishes likewise); a sub-group shows at most 24 parts, the common ones first, and a ➕ tile
  for the rest. A house icon
  goes back to all groups, the group's emoji back to its sub-groups, a magnifier opens the search;
  colour swatches (64 px) replace the colour list. No words on screen: names are tooltips and
  accessible names. Odd parts (stickers, printed variants, very large plates, other systems) are left
  out unless `kidsAllParts` is set. Grown-ups find the same groups in *Category*.
- Kids catalogue (#156), a setting of each kids profile in the menu (*Parts for this child*), changed
  only with the grown-up PIN when one is set: *Small* (the default) is a hand-picked list of about 300
  common parts (`public/data/kids-parts.json`, numbers per group with the reason for the choice);
  *Medium* adds the parts a group lists for it (the single Minifig body parts) and the simplest parts of
  every group (the shortest names, up to 48 per group); *All* is
  everything above. Small and medium leave out tiny technical parts that do nothing alone (bushes, half
  pins, axle joiners) and moved or alias files. A search looks in the chosen size; the ➕ tile at the
  end of the results widens it to the next size until the child goes home. *Only parts the family owns* (shown once
  the family's parts are known from Studstash or its export file) keeps the parts owned in any colour.
- Minifigures in three taps (#162, #184): the Figures group starts with assembled hips and legs and torsos
  with arms and hands (a plain one of each first, then a few printed bodies picked by hand); legs on the
  plate, then the body on the hips, then the head on the neck, then hair or a hat on the head and a tool
  in a hand: a tap near the joint is enough (32 LDU), the part turns to face the way the figure faces, and
  the ghost is green. Paint and the colour swatches change only a part's main colour: a torso's hands keep
  their fixed colour. Single arms and hands hang straight down (LDraw's default pose) and do not swing
  until parts turn in every direction (#164).
- Part and colour names follow the interface language (#98, [TRANSLATIONS.md](TRANSLATIONS.md)): the
  translated short name on the card, the English name below it and as tooltip; a word without a
  translation stays English. The search takes words of the language and English alike.
- Search finds the common part first (#216): the part the query names exactly (its words and sizes in any
  order, in the language or English, or its number) comes first, then the common parts (the kids'
  catalogue lists), then the rest; within each, names that hold the query as a phrase, then whole words,
  then the simpler part. "plate 2 x 4" shows Plate 2 x 4 at the top (it was not among the first 60). An empty search
  starts with the parts used last, then the common parts (bricks first), not "Animal Ant".
- Questions (#109) are the app's own dialog, never the browser's `confirm()`, `alert()` or `prompt()`:
  a title, a sentence, sometimes a picture (the model's thumbnail) and two buttons, ✓ and ✗ (Escape
  is ✗); a text field where a name is asked. Only what cannot be undone asks: starting a new model,
  replacing the model with a file or a kept model, deleting a kept model, removing a profile. In kids
  mode the dialog shows only the picture or a big icon and big ✓ / ✗ buttons; the words stay as its
  accessible names. The browser tests fail on any native dialog.
- Kids mode uses as few words as possible (#100): the actions of both menus stand in the bar as big
  icons (64 px), each in its own colour with a white icon; words stay as tooltip and accessible name.
  The bar shows only the child's picture (an animal in a colour, #104); a tap on it opens a grid of
  the profiles' pictures to switch. Outside kids mode the bar shows the picture too, its name as
  tooltip, so it does not read like a link (#101); the first profile is called *Family*, never a mode.
- Kids mode shows no words on the build screen (#101): no model name, no list of the model's parts,
  no palette heading or count; cards are pictures (names for screen readers), colours are swatches;
  the footer is one line. Words that remain are tooltips and accessible names.
- Kids mode without words and with fewer tools (#138). No sentences on screen: the status lines
  (what is selected, what was placed, "cannot go here", errors, also the panels' status lines) stay
  for screen readers in their live regions and are not shown on the view. What a child sees is told
  at the part (#151): the ghost is green or red, and ONE small sign on top of it follows it, a green ✓
  while it fits and a red ✗ that shakes when something cannot be done (also when both status lines
  say it: one sign for one state). The sign is no button: no disc, no shadow, the finger goes through
  it and a tap on it does nothing. Without a ghost a ✗ shows for a moment at the selected part (or the
  middle of the view). A panel's status line shows the same ✗ as a plain sign in the panel; a small
  pop shows where a part lands (`public/js/kids-feedback.js`). Round, shadowed things are always
  buttons, and every icon is centred in its box (a test checks both). "Nothing found" and "offline" are icons; the search has no example
  text. About 6–8 big actions: *New*, *Gallery*, *Undo*, *Redo*, *Turn*, *Delete* and *Add part* in
  the bars (on touch *Turn* and *Delete* are in the context bar, #215), the swatches for the colour,
  *Done* while placing, and the view's own buttons (full screen, reset view); the context bar has
  *Paint*, *Undo*, *Delete* and *Done*, and the handles beside the selection have the arrows, ↑ / ↓,
  *Turn* and *Tip* (a picture); a long press still adds a part. Mirror, Copy, Paste, Group, Ungroup, Save, Instructions, Baseplate, Check stability,
  Spin and video and hiding the toolbar are for grown-ups (their keys still work). The kids' build
  buttons fit in one row on every screen, so on an open foldable in landscape (889 × 560) the view
  covers 61 % of the screen and 57 % is free of the floating bar (was 46 %). `screens.spec.js` checks
  on every guarded screen that kids mode shows no text longer than 3 characters outside tooltips,
  names, the ⓘ (About and the footer) and the grown-ups' ☰ menu, on the build view, the search and
  the kids' panels.

- Instructions (#44, button *Instructions* in the file bar) is a side panel like the stability check:
  "Step 2 of 5" with *Previous step* and *Next step*, the step's parts with pictures and counts
  ("2 × Brick 2 x 4, Red"), and the buttons that change the steps. Opening it makes the steps from the
  build order and says so; every change of the steps is one undo step. Closing it shows all parts again.

- A model opened by a link (#146, `?open=`, Studstash's *Open in Studbench*): the address leaves the
  bar at once (a reload shows the kept model, nothing is fetched again); "Loading the model from
  studstash.lan…" while it comes, and when the parts library is not there yet, that it opens as soon as it
  is. Unsaved work (the model is not kept in the browser as it is) is replaced only after the app's own
  question. After opening, the report shows the credit (author, licence with a link to its text, where it
  came from) and the parts the library does not have with *Get the parts library…*. Every failure is one
  sentence that says what to change: not allowed in Studstash (CORS), no such model, an error answer, an
  address that is not this page or `studstashUrl`, an https page and an http address, the service mode.

- Build it yourself (#146, the hand in the build bar, only for a model with more than one step): a side
  panel with a progress bar through the steps ("Step 2 of 5" as its name and tooltip), the step's parts
  as big picture buttons with "×2" (named "2 × Brick 2 x 4, Red"), and *Stop building*. In the view the
  step's parts are see-through ghosts where they go. A wrong part goes away again and the panel's ✗
  shakes; the right part stays and its ghost goes; a finished step shows the next; at the end a big ✓.
  In kids mode the panel has no words at all (the hint and the title are for screen readers). The model
  comes back as it was when the panel closes; New or opening another model end the building.

- Baseplate (#96, button *Baseplate…*): size buttons, colour swatches (named for screen readers, at least
  48 px, 64 px in kids mode, where only the starter colours and the size buttons are shown) and *No
  baseplate*. Changes apply at once and never delete parts; parts off the plate are said in words.

- The gallery (#43, button *Gallery* in the file bar) lists the kept models as cards: picture, name, and
  the buttons Open, Rename, Copy, Delete, each named with the model (screen readers hear "Delete House").
  Opening and deleting ask first; a model without a picture shows "No picture yet".

## 5. Accessibility

- axe clean in light and dark, desktop, tablet and phone (Playwright `axe()` helper).
- Messages never start with an English word added by the style sheet; an error status shows a ⚠ sign
  and its colour, the words come from the language files (#101).
- Over plain http the menu says in plain words that offline use and installing as an app need https
  (#101); everything else works the same.
- The 3D view has a text alternative: the model's parts are also listed as text (name, colour,
  count).
- State is never shown by colour alone.

## 6. Speed

- The page opens with an empty scene in well under a second; the parts library loads only the
  parts that are used, and caches them.
- Rendering happens on demand (after a change or a camera move), not in a loop.

## Checking a screen

Before merging a UI change, check it against this list in light and dark, at 390 px, 820 px,
1180 px and 1280 px,
and update the screenshots (`npm run screenshots`, see [DEVELOPMENT.md](DEVELOPMENT.md)).
