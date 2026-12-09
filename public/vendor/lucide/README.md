# Lucide icons (vendored)

[Lucide](https://lucide.dev/) 1.89.0 (npm package `lucide-static`), ISC licence; the icons Lucide
took over from [Feather](https://feathericons.com/) are MIT. Both texts are in `LICENSE`.

Studbench uses them for every toolbar and menu action, the full-screen and collapse buttons, the
About button, the profile pictures and the kids palette's house and magnifier (#100, #104, #98). The files are the original SVGs, unchanged;
`css/app.css` shows them as CSS masks (`.icon[data-icon="…"]`), so each button gives them its
colour (one colour for grown-ups, a colour per action in kids mode). Nothing is loaded from a CDN.

Update or add icons with `sh tools/vendor-lucide.sh <version>` (the list is in the script; see
`docs/DEVELOPMENT.md`).
