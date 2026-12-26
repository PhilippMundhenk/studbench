# Lucide icons (vendored)

[Lucide](https://lucide.dev/) 1.89.0 (npm package `lucide-static`), ISC licence; the icons Lucide
took over from [Feather](https://feathericons.com/) are MIT. Both texts are in `LICENSE`.

Studbench uses them for every toolbar and menu action, the full-screen and collapse buttons, the
About button, the profile pictures, the kids palette's house and magnifier, the touch bars, the gesture help (#139), the panels' buttons in kids mode, kids mode's signs for "nothing found" and "offline" and the handles on the selection (#100, #104, #98, #131, #132, #138, #212). The handles' *Tip* picture (`icons/tip-over.svg`) is Studbench's own drawing. The files are the original SVGs, unchanged;
`css/app.css` shows them as CSS masks (`.icon[data-icon="…"]`), so each button gives them its
colour (one colour for grown-ups, a colour per action in kids mode). Nothing is loaded from a CDN.

Update or add icons with `sh tools/vendor-lucide.sh <version>` (the list is in the script; see
`docs/DEVELOPMENT.md`).
