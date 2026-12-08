#!/bin/sh
# Writes the palette's index of an LDraw parts library (#90): <ldraw dir>/studbench-parts.tsv, one line per
# file in parts/ with "file<TAB>description<TAB>!CATEGORY<TAB>!LDRAW_ORG type" from the file's header.
# The browser filters and sorts it (public/js/part-index.js). Run after unpacking, and at start for a library
# that has no index yet.
#   studbench-ldraw-index /data/ldraw
set -eu
dir=${1:?usage: studbench-ldraw-index <ldraw dir>}
[ -d "$dir/parts" ] || { echo "no parts folder in $dir" >&2; exit 1; }
tmp=$dir/studbench-parts.tsv.tmp
find "$dir/parts" -maxdepth 1 -type f -iname '*.dat' -exec awk '
  function flush() { if (f != "") print f "\t" d "\t" c "\t" t }
  { sub(/\r$/, "") }
  FNR == 1 { flush(); f = FILENAME; sub(/.*\//, "", f); d = $0; sub(/^0[ \t]*/, "", d); gsub(/\t/, " ", d); c = ""; t = "" }
  FNR > 1 && FNR <= 40 && c == "" && /^0[ \t]+!CATEGORY[ \t]/ { c = $0; sub(/^0[ \t]+!CATEGORY[ \t]+/, "", c); gsub(/\t/, " ", c) }
  FNR > 1 && FNR <= 40 && t == "" && /^0[ \t]+!LDRAW_ORG[ \t]/ { t = $0; sub(/^0[ \t]+!LDRAW_ORG[ \t]+/, "", t); gsub(/\t/, " ", t) }
  END { flush() }' {} + > "$tmp"
mv "$tmp" "$dir/studbench-parts.tsv"
echo "indexed $(wc -l < "$dir/studbench-parts.tsv") parts in $dir"
