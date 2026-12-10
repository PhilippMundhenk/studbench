# Part and colour id mapping

Studbench models use LDraw part numbers and colour codes. Studstash exports and imports Rebrickable part
numbers and colour ids. `public/js/id-map.js` maps both ways; the data is `public/data/id-map.json`.

## Sources and licences

| Data | Source | Licence / terms |
| --- | --- | --- |
| Rebrickable colour ids and names | `colors.csv.gz` from <https://rebrickable.com/downloads/> | Rebrickable's download terms (free for personal and non-commercial use; they ask for attribution) |
| LDraw colour codes and names | `LDConfig.ldr` from the LDraw library | CC BY 2.0 and CC BY 4.0 (LDraw.org; `LDConfig.ldr` names its licence in its header) |
| Differing part numbers (optional) | Rebrickable API, `external_ids` of the needed parts only, with the user's own key | Rebrickable API terms ([SOURCES.md](SOURCES.md)); the key never leaves the user's machine |

Findings: `colors.csv` has no LDraw column and the colour list needs no key, but the API's `external_ids` do.
`LDConfig.ldr` has no Rebrickable ids. The shipped table therefore joins the two lists by colour name
(case, `_`/`-` and gray/grey ignored) plus a few hand-checked overrides in `tools/update-id-map.mjs`. Colours
only one side has (Modulex, Duplo, HO, glitter variants and similar) are left out and reported as unknown.
Many ids are equal (black 0, red 4, white 15, light bluish gray 71), but not all: Rebrickable's transparent
light blue is 41, LDraw's is 43. Colours are never assumed equal.

Parts: Rebrickable and LDraw numbers mostly agree, so the shipped table lists no differences and equal numbers
pass through. The ones that differ are looked up for the parts that are actually needed (a model's parts, or
numbers you name), never for the whole parts list: Rebrickable says full lists must come from the CSV
downloads, not the API (#85, [SOURCES.md](SOURCES.md)).

## Refresh on demand

    curl -sSLO https://cdn.rebrickable.com/media/downloads/colors.csv.gz   # at most once a day
    curl -sSLO https://library.ldraw.org/library/official/LDConfig.ldr
    node tools/update-id-map.mjs --colors colors.csv.gz --ldconfig LDConfig.ldr
    REBRICKABLE_API_KEY=... node tools/update-id-map.mjs --colors ... --ldconfig ... --model my.ldr --parts 3626bp01

Rules for the part lookups, as the tool follows them:

- only the part numbers given with `--model` and `--parts`, minus those already in the local cache
  `.cache/rebrickable-parts.json` (answers are kept there, also "not found", and never asked again);
- batched: up to 50 numbers per request with `part_nums=` (`inc_part_details=1&inc_color_details=0`), then
  one request with `ldraw_id=` for each number Rebrickable does not use itself;
- the user's own key in the `Authorization: key ...` header, never written to a file;
- about one request per second; on HTTP 429 it waits as long as `Retry-After` says (else 10, 20, 40 s ...)
  and gives up after five tries;
- no paging through lists, no MOC data, no pictures.

In the container, mount a refreshed file over `/srv/studbench/data/id-map.json`.

## Use

    const map = await loadIdMap(fetch);
    const { parts, unknown, messages } = mapLdrawToRebrickable(map, modelParts); // then mocPartsCsv(parts)
    const { rows, unknown, messages } = mapRebrickableToLdraw(map, parseOwnedParts(text));

Entries that cannot be mapped (unknown colour, LDraw colour 16 or 24 still unset) are returned in `unknown` with
a plain-words sentence in `messages`; the UI shows them, nothing is dropped silently.
