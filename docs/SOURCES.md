# Data sources and their terms

Every external source Studbench (the app, its tools or CI) reads, what it may be used for, and the terms it was
checked against. A new source is added here, with its terms quoted and dated, before it is used.

| Source | Used for | How |
| --- | --- | --- |
| LDraw parts library (library.ldraw.org) | part shapes, `LDConfig.ldr` colours | downloaded by the user or the container on request; CC BY 4.0, credited in the footer |
| Rebrickable Downloads (`colors.csv.gz`) | colour ids for the id map | downloaded by hand for `tools/update-id-map.mjs`, at most once a day |
| Rebrickable API | LDraw / Rebrickable part numbers that differ, for the needed parts only | `tools/update-id-map.mjs` with the user's own key, see [ID-MAPPING.md](ID-MAPPING.md) |
| BrickLink | nothing is fetched | only BrickLink XML files the user exports or imports |
| Wiktionary (en.wiktionary.org) | checking the meaning of part-name words for the translation tables (#98) | read by hand; nothing copied, see [TRANSLATIONS.md](TRANSLATIONS.md) |

## Rebrickable

Read 2026-12-08.

- API documentation (rebrickable.com/api/): "If you just want a full list of all Sets/Parts/Minifigs/etc you
  must use the CSV files from the Downloads page instead." The API is meant for about one request per second.
  Studbench therefore takes bulk data only from the CSV downloads (at most once a day) and asks the API only
  for specific part numbers, batched with `part_nums=`, with the user's own key in the `Authorization: key`
  header, about one request per second, waiting on HTTP 429, with a local cache (#85).
- Terms of Service: no MOC-related data at all (§5.1); pictures only hotlinked on demand with a local cache,
  no automated bulk image downloads except the LDraw-rendered parts images archive (§5.2); no automation other
  than the API and the Downloads page (§5.3); no content for AI/ML training (§5.4). Studbench uses none of
  these. Credit: "data sourced from Rebrickable".

## Wiktionary

Read 2026-12-09 (Wiktionary:Copyrights): text is dual-licensed under "the Creative Commons
Attribution-ShareAlike 4.0 International License" and the GNU FDL; reusers must "attribute the work in the
manner specified by the author or licensor" and license their material "under the same, similar, or
compatible license". Studbench's word tables (`public/i18n/parts/`) are own translations of single common
words; the Wiktionary entries for *brick*, *hinge*, *axle* and *gear* were only consulted to check meanings,
no text was taken, so no attribution is owed. Any entry copied in the future must be credited here under
CC BY-SA 4.0. The Hindi and Chinese words are machine-assisted and marked as such (TRANSLATIONS.md).

## BrickLink

BrickLink's terms forbid automated fetching; Studbench never contacts bricklink.com. Users may open BrickLink
XML files they exported themselves.
