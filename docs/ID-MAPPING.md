# Part and colour id mapping

Studbench models use LDraw part numbers and colour codes. Studstash exports and imports Rebrickable part
numbers and colour ids. `public/js/id-map.js` maps both ways; the data is `public/data/id-map.json`.

## Sources and licences

| Data | Source | Licence / terms |
| --- | --- | --- |
| Rebrickable colour ids and names | `colors.csv.gz` from <https://rebrickable.com/downloads/> | Rebrickable's download terms (free for personal and non-commercial use; they ask for attribution) |
| LDraw colour codes and names | `LDConfig.ldr` from the LDraw library | CC BY 4.0 (LDraw.org) |
| Differing part numbers (optional) | Rebrickable API, `external_ids`, with the user's own key | Rebrickable API terms; the key never leaves the user's machine |

Findings: `colors.csv` has no LDraw column and the colour list needs no key, but the API's `external_ids` do.
`LDConfig.ldr` has no Rebrickable ids. The shipped table therefore joins the two lists by colour name
(case, `_`/`-` and gray/grey ignored) plus a few hand-checked overrides in `tools/update-id-map.mjs`. Colours
only one side has (Modulex, Duplo, HO, glitter variants and similar) are left out and reported as unknown.
Many ids are equal (black 0, red 4, white 15, light bluish gray 71), but not all: Rebrickable's transparent
light blue is 41, LDraw's is 43. Colours are never assumed equal.

Parts: Rebrickable and LDraw numbers mostly agree, so the shipped table lists no differences and equal numbers
pass through. Run the refresh with an API key to fill in the ones that differ.

## Refresh on demand

    curl -sSLO https://cdn.rebrickable.com/media/downloads/colors.csv.gz
    curl -sSLO https://library.ldraw.org/library/official/LDConfig.ldr
    node tools/update-id-map.mjs --colors colors.csv.gz --ldconfig LDConfig.ldr
    REBRICKABLE_API_KEY=... node tools/update-id-map.mjs --colors ... --ldconfig ...   # adds part numbers

In the container, mount a refreshed file over `/srv/studbench/data/id-map.json`.

## Use

    const map = await loadIdMap(fetch);
    const { parts, unknown, messages } = mapLdrawToRebrickable(map, modelParts); // then mocPartsCsv(parts)
    const { rows, unknown, messages } = mapRebrickableToLdraw(map, parseOwnedParts(text));

Entries that cannot be mapped (unknown colour, LDraw colour 16 or 24 still unset) are returned in `unknown` with
a plain-words sentence in `messages`; the UI shows them, nothing is dropped silently.
