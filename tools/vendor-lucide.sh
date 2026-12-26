#!/bin/sh
# Vendors the Lucide icons Studbench uses (ISC; some derived from Feather, MIT) into
# public/vendor/lucide/ (#100):
#   sh tools/vendor-lucide.sh 1.89.0
# Only the icons in ICONS are copied, unchanged, plus the licence. The CSS uses them as masks
# (css/app.css, .icon), so they take the colour of the button; nothing is loaded from a CDN.
set -eu
version=${1:?usage: vendor-lucide.sh <npm version of lucide-static>}
ICONS="file-plus folder-open images save file-code rotate-3d image list-checks shield-check book-open share-2
pencil undo-2 redo-2 rotate-cw trash-2 flip-horizontal-2 copy clipboard-paste group ungroup plus
maximize minimize chevron-up chevron-down panel-left-close panel-left-open info x check menu folder wrench
locate-fixed grid-2x2 users cat dog bird fish rabbit squirrel turtle snail panda rocket house search
pointer palette square-plus
chevron-left chevron-right file-down video play ban refresh-cw
wifi-off search-x
hand box zoom-in rotate-cw-square
sparkles send square settings ellipsis
arrow-big-right chevrons-up chevrons-down spline door-open iteration-cw"
root=$(dirname "$0")/..
dest=$root/public/vendor/lucide
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
npm pack --silent --pack-destination "$work" "lucide-static@$version" >/dev/null
files="package/LICENSE"
for name in $ICONS; do files="$files package/icons/$name.svg"; done
# shellcheck disable=SC2086 # the list is split on purpose
tar -xzf "$work"/lucide-static-*.tgz -C "$work" $files
rm -f "$dest"/*.svg
mkdir -p "$dest"
cp "$work/package/LICENSE" "$dest/"
for name in $ICONS; do cp "$work/package/icons/$name.svg" "$dest/"; done
echo "Lucide $version: $(echo $ICONS | wc -w) icons vendored into public/vendor/lucide/"
