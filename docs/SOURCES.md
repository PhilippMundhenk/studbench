# Data sources and their terms

Every external source Studbench (the app, its tools or CI) reads, what it may be used for, and the terms it was
checked against. A new source is added here, with its terms quoted and dated, before it is used.

| Source | Used for | How |
| --- | --- | --- |
| LDraw parts library (library.ldraw.org) | part shapes, part names, `LDConfig.ldr` colours | downloaded by the user or the container on request; CC BY 2.0 and CC BY 4.0 (per part file), credited in the footer, About, the library panel and the PDF; see [LDraw](#ldraw) |
| LDraw parts library: wheel hubs, tyre and rim radii, train wheel seats (#160) | the tables `RIM_HUBS`, `RIM_RADIUS`, `TYRES` and `WHEELS` in `public/js/connections.js` | read by hand from the part files of the official `complete.zip`; only numbers, with the parts named there; no library file in the repository; see [Wheels](#ldraw-parts-library-wheels-160) |
| LDraw parts library: Minifig joint offsets and tool grips (#162) | the tables `FIGURE` and `GRIPS` in `public/js/minifig.js` | read by hand from the part files and the shortcut files 73200b-f1 and 76382 of the official `complete.zip`; only numbers, with the parts named there; no library file in the repository; see [Minifigures](#ldraw-parts-library-minifigures-162) |
| LDraw model files the user opens (own, other people's, the Official Model Repository) | the model being edited | never fetched by Studbench; header lines, licence and embedded files are kept when saving, see [LDraw](#ldraw) |
| Rebrickable Downloads (`colors.csv.gz`) | colour ids for the id map | downloaded by hand for `tools/update-id-map.mjs`, at most once a day |
| Rebrickable API | LDraw / Rebrickable part numbers that differ, for the needed parts only | `tools/update-id-map.mjs` with the user's own key, see [ID-MAPPING.md](ID-MAPPING.md) |
| BrickLink | nothing is fetched | only BrickLink XML files the user exports or imports |
| LDraw parts library: door, window and garage door hinge positions (#153) | where a door's hinge pins and its frame's pin holes are, for the table `PIVOTS` in `public/js/connections.js` | read by hand from the part files of the official `complete.zip` (CC BY 2.0 and CC BY 4.0); only the numbers are in the code, with the parts named and credited there; no library file is in the repository; see below |
| AI clients through the MCP server (#147) | nothing is fetched; the server hands LDraw data and the user's own models to the AI client the user connects | only the LDraw parts library and the models folder, never Rebrickable content; see [AI and MCP](#ai-and-mcp) |
| The AI provider of *Design with AI* (#148): Anthropic API or an OpenAI-compatible endpoint the user chooses | nothing is fetched as data; the `-mcp` container sends the user's messages, LDraw data and the user's own model to the provider the user set up, with the user's own key | only LDraw data and the user's own models, never Rebrickable content; the provider's terms bind the user's own account; see [AI and MCP](#ai-and-mcp) and [AI.md](AI.md) |
| Wiktionary (en.wiktionary.org) | checking the meaning of part-name words for the translation tables (#98) | read by hand; nothing copied, see [TRANSLATIONS.md](TRANSLATIONS.md) |

## LDraw

Read in full on 2026-12-10 (#149), each fetched once:

- `CAreadme.txt`, the readme of the parts library (<https://library.ldraw.org/library/official/CAreadme.txt>)
- LDraw.org Contributor Agreement
  (<https://library.ldraw.org/documentation/licenses-and-legal/ldraworg-contributor-agreement>; revision
  history up to "2024-06-06: Added an option for CC0 license"), with the superseded agreement of 2022-02-23
  and the superseded "Legacy CA", version 4.2 (23-Oct-04)
- Legal Information (<https://library.ldraw.org/documentation/licenses-and-legal/legal-information>)
- Rules and Procedures for the Official Model Repository
  (<https://library.ldraw.org/documentation/official-model-repository-omr-standards/rules-and-procedures-for-the-official-model-repository>;
  revision history up to "6-Dec-2026: Allow CC0")

### What the texts say

**The licences of the parts** (CAreadme.txt, section 1). The library is "licensed by the Creative Commons
Attribution License 2.0 (CC BY 2.0) and Creative Commons Attribution License 4.0 International (CC BY 4.0) as
specified by the LDraw Contributor Agreement (CA)". Every part says which in its header:

- "Parts submitted/edited before 2023-03-05 where some (but not all) authors or editors have affirmed the new
  CA: `0 !LICENSE Licensed under CC BY 2.0 and CC BY 4.0 : see CAreadme.txt`"
- "Parts submitted/edited on or after 2023-03-05 or Parts submitted/edited before 2023-03-05 where all authors
  and editors have affirmed the new CA: `0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt`"
- the old line `0 !LICENSE Redistributable under CCAL version 2.0 : see CAreadme.txt`: ""CCAL version 2.0"
  should be read to mean CC BY 2.0."
- "All modifications to the original work will be listed in individual !HISTORY lines. For all !HISTORY lines
  dated before 2023-03-05, the modification is licensed under the CC BY 2.0 license. For all !HISTORY lines
  dated on or after 2023-03-05, the modification is licensed under the CC BY 4.0 license".

The readme itself "is not a license"; the legal code is "in the CAlicense.txt file (CC BY 2.0) or
CALicense4.txt (CC BY 4.0)" (the file in the library is spelled `CAlicense4.txt`), and it points to
<http://creativecommons.org/licenses/by/2.0/> and <http://creativecommons.org/licenses/by/4.0/>.

**What a user of the library owes** (CAreadme.txt, section 2). "You are free: To distribute, remix, adapt, and
build upon the material in any medium or format, so long as attribution, as specified by the license, is given
to the creator. To make commercial use of the CA approved LDraw Parts Library. Given the following attribution
is provided: 1. Name the creator 2. Provide a URL for the work 3. Name the license 4. Provide a URL for the
license 5. Note whether the work has been modified. Items 1-4 are provided by either the file itself or this
document. Item 5 is your responsibility if you have modified the work."

**What is a derivative work** (CAreadme.txt, section 4; the readme has no section 3). "What is not considered a
Derivative work? Rendered images generated from the LDraw library. Rendering here covers any conversion of a
3D model file into a 2D image. Model files containing references only (the source code for the part may NOT be
included in any form) to parts in the official LDraw Parts Library at the time of their creation. Part files
which are marked as unofficial at the time of creation may be included in full in the model file. [...]
Alternative libraries of parts which LDraw.org does not own or enforce the copyright. If some or more of the
parts in the library are converted from the LDraw Parts Library then they must be considered a Derivative
Work." And: "Anything else should be considered a Derivative work and an attribution would be required."

**Rendered images** (Legal Information, "Copyright of rendered images"). "the SteerCo does not believe that
rendered images of models, created by the LDraw Parts Library and used in building instructions (on- and/or
offline), books or posters, are covered by the copyright of the parts." But: "File containing LDraw parts
converted to other formats (POV, STL, OBJ, etc...) - containing one or more converted parts from the LDraw
Parts Library - used to generate said renders are considered derivative work and would require proper
attribution." And: "the LDraw SteerCo would appreciate that the items include due credit to reward the efforts
of all those who have contributed to the library. [...] This is, however, not by any means a requirement."

**The Contributor Agreement** (2024-06-06). An author "agrees to release the Work under the Creative Commons
Attribution License 4.0 International License ("CC BY 4.0") (or future versions at the discretion of the
LDraw.org Library Administrator) or, at the Author's option, to the public domain via the Creative Commons CC0
Public Domain Dedication ("CC0")." The agreement of 2022-02-23 named CC BY 4.0 only; the legacy agreement
released work "under the Creative Commons Attribution License version 2.0 ("the CCAL")", for "the LDraw
Parts Library (and all parts within it) and all items at the Official Model Repository (OMR)".

**Models of the Official Model Repository** (Rules and Procedures). "The OMR will only consider new models
that contain the `0 !LICENSE Licensed under CC BY 4.0 : see CAreadme.txt` or `0 !LICENSE Marked with CC0 1.0 :
see CAreadme.txt` statements [...]. All embedded parts will retain the original, unaltered part license line.
Legacy and model updates will use `0 !LICENSE Licensed under CC BY 2.0 and CC BY 4.0 : see CAreadme.txt` unless
it is absolutely certain that the original author has agreed to release the model under the CC BY 4.0
license". And: "Updates of files made after the first official release will contain a !HISTORY line, which
states the date, author and a short description of the change."

**Trademarks** (Legal Information). "LEGO® is a registered trademark of the Lego Group, which does not sponsor,
endorse, or authorize this site." "LDraw™ is a trademark owned and licensed by the Estate of James Jessiman".

### What Studbench does

| Use | What applies | What Studbench does |
| --- | --- | --- |
| Drawing parts from the library the user or the container downloaded (`complete.zip`, unchanged) | attribution, items 1 to 5 | Footer, About, the library panel and the README say: LDraw parts library by the LDraw.org contributors, with a link to the library, "CC BY 2.0 and CC BY 4.0" with links to both licences; About adds that each part file names its authors and licence (link to CAreadme.txt) and that the parts are shown unchanged. The part files themselves are never changed. |
| The part cache in the browser | no distribution | nothing to do |
| The service mode hands the library out to the public (redistribution) | the files must keep their creators and licences | the library is served as unpacked, every header intact; `studbench-ldraw` refuses a library without `CAreadme.txt`, `CAlicense.txt` and `CAlicense4.txt`; About links the three served texts; `tools/service-smoke.sh` checks that they are served |
| `studbench-parts.tsv` (file name, description, `!CATEGORY`, type of every part, written from the part headers) | an adaptation of the library's texts: attribution | it lies in the library's folder next to `CAreadme.txt`; About and this file say that the list and the part names are taken from the LDraw library |
| Part names in other languages (#98, [TRANSLATIONS.md](TRANSLATIONS.md)) | an adaptation: note the modification | About: "the names in other languages were translated by Studbench"; the English name stays below the translated one |
| PNG pictures, turntable videos, PDF instructions | "Rendered images": not a derivative work; credit is appreciated, not required | the PDF's footer keeps the credit (LDraw parts library, CC BY 2.0 and CC BY 4.0, library.ldraw.org) |
| A model somebody else made (their own file, an OMR model), opened and saved or exported | the model's own licence (CC BY 4.0, "CC BY 2.0 and CC BY 4.0", CC0, or whatever its header says): keep creator and licence, note modifications; embedded parts keep their licence line | `ldraw-io.js` keeps the header lines of the file (`0 Author:`, `0 !LICENSE`, `0 !HISTORY`, every other meta) and every embedded `0 FILE` block as they are. A model that was not changed is written exactly as it was read. A changed model gets one `0 !HISTORY <date> {<name>} Modified with Studbench` line per day. The menu shows the model's author and licence; the PDF's cover prints them and "Modified with Studbench."; the parts-list export names them in its message (the CSV itself has part lines only, because Studstash's and Rebrickable's importers accept nothing else). |
| Models made in Studbench | the user's own work | Studbench's own header (`0 Author:` from the author field, `0 // Created with Studbench`), no licence line: the user decides |
| The names "LDraw" and "LEGO" | trademarks | README, BRANDING and the page (footer, About) carry both notices and the independence disclaimer |
| The hand-written parts for tests and demos (`tests/fixtures/ldraw/`, `tools/demo-library/`) | they are not LDraw.org's files | their own author line and `0 !STUDBENCH FIXTURE ...` instead of a `0 !LDRAW_ORG` line, so nothing marks them as official parts; `library.js` tells the 3D loader what such a file is from its folder (`typedByFolder`) |

Limits, said plainly: lines between the parts of a changed model (comments, other programs' metas, parts
Studbench cannot place) are not written back, as before; the report after opening names what was left out.
Line endings of a changed file become `\n`. Saving a changed `.mpd` as `.ldr` cannot keep its embedded files;
the page says so and offers `.mpd`.

## LDraw parts library: hinge positions of doors and windows (#153)

Read 2026-12-10 from the part files of the official library (`library.ldraw.org/library/updates/complete.zip`,
downloaded once for reading, outside the repository). The library's `CAreadme.txt`: parts are licensed under
"CC BY 2.0 and CC BY 4.0" or CC BY 4.0, which allows reuse with credit, a link to the licence and a note of changes.
Studbench takes no file and no geometry from it, only a few positions (in LDraw units) of pin holes and pins that
were read from these files; `connections.js` names each part and the primitive the number comes from.

| Family | Frame | Hanging parts | Read from |
| --- | --- | --- | --- |
| Door 1 x 4 x 6 | 60596 | 60616a, 60616b, 60621, 60623, 5032, 79730, 92589, 60797c01-c04 | frame: `4-4cyli.dat` pin holes at x = ±32, z = 5; doors: hinge pins (`2-4cylc`, `4-8sphe`, `s\60616s01.dat` …) on the origin's vertical line |
| Door 1 x 4 x 6 type 1 | 30179 | 30178c01-c05 | frame: `4-4cyli.dat` holes at x = ±32, z = ±6; doors: `bump5000.dat` pins at y 0 and 132 |
| Window 1 x 4 x 3 | 3853 | panes 3854, shutters 3856, glass 3855a/b | frame: `4-4cyli.dat` pane holes at x = ±34, z = ±4; `bump5000.dat` shutter holes in the tabs at x = ±40, z = -12 |
| Window 1 x 4 x 3 | 60594 | panes 60607, 60608; sash 60603 / 86210 | frame: hinge sockets (`box3u4a.dat`) at x = ±36, z = 3.5; panes and sash: `bump5000.dat` pins |
| Window 1 x 2 x 3 / 1 x 2 x 2 | 60593 / 60592 | panes 60607, 60608; glass 60602, 60601 / 86209 | the frame's rebate (x ±17, z -10 to -2.5; the file has no hole primitives there); glass is drawn in the frame's coordinates |
| Garage door | 821c | 822ac01, 822bc01, 822bc02, 822cc01, 822dc01, 822dc01p01 | frame: `4-4cylo.dat` holes at x = -17.5, y = 33.5, z = ±58; doors: `4-4cylc.dat` pins on their z axis |

Roller doors (4218b, 4219b) slide in grooves and have no pins: they are not in the table.

## The weekly library check (#201)

`.github/workflows/library-check.yml` downloads the official `complete.zip` from LDraw's download page
(`https://library.ldraw.org/library/updates/complete.zip`, the address the app's own download uses) at most once a
week (cached for the ISO week), reads it in the job and publishes only part numbers, names and counts in the job
summary and in one issue. No library file is kept, committed or handed out; the use is reading, as in the app.

## LDraw parts library: ball joints and tow balls (#169)

Read 2026-12-25 from the part files of the official library (`complete.zip`, downloaded once for reading, outside
the repository; parts under CC BY 2.0 and CC BY 4.0 as above). Joint-8 balls and sockets are read at run time from
`joint8ball.dat` and `joint8socket*.dat` (the ball's middle is the primitive's origin). The table `HINGES` in
`public/js/hinges.js` adds:

| What | Parts | Read from |
| --- | --- | --- |
| Tow balls (middle) | 3184 (0, 4, -28), 3731 (0, 4, -40), 6628 (-10, 0, 0), 2736 (-12, 0, 0) | their sphere primitives (`8-8sphe.dat`, radius 8) |
| Tow ball sockets (middle of the ball they hold) | 3183a (0, 4, -22.5), 3183b (0, 4, -22.25), 3183c (0, 4, -18.25) | the files have no socket primitive: the point at which most of the socket faces' points lie 8 LDU (the ball's radius) away, searched in steps of 0.25 LDU; the same search finds the tow balls of 3184 and 3731 exactly where their sphere primitives are |

## LDraw parts library: Technic (#168)

Read at run time from the primitives the part files are built with (direction rule read 2026-12-25 from the
primitives in `p/`: pins along -Y of `connect*.dat` / `confric*.dat`, axle end faces `axleend*.dat`, gear teeth
`toothN.dat`). The table in `public/js/connections.js` adds two axles with one end face only: 87083 (axle 4 with
stop, x -40 to 40) and 2736 (towball axle, 20 LDU of axle from x = 17.5), read from their files.

## LDraw parts library: bars and clips (#167)

Read 2026-12-25 from the part files of the official library (`complete.zip`, downloaded once for reading, outside
the repository; parts under CC BY 2.0 and CC BY 4.0 as above). Clips are read at run time from the clip primitives;
where their bar is was read from the parts that use them. The table `BARS` in `public/js/bars.js` holds the rest:

| What | Parts | Read from |
| --- | --- | --- |
| Vertical clips: the bar along their Y axis through their origin | `clip1.dat`, `clip5.dat` (flag 2335: two clips on the pole's line x = z = 0) | the flag's clips and its box |
| Horizontal clips: the bar along their X axis, 2 LDU below them | `clip3.dat`, `clip6.dat` (6019, 61252) | the clips' inner cylinders (`5-8cyli.dat`) at y = 2 |
| Bars: middle and half length | 87994 (0, 30, 0) ±30 along y, 30374 (0, 40, 0) ±40 along y | the bar cylinder (`4-4cyli.dat`, radius 4) |
| Handles | 2540 (0, 2, -20) along x between its supports at x = ±9; 60478 (30, 2, 0) along z | the handle cylinders and the `phandle1/2.dat` supports |

## LDraw parts library: hinges and turntables (#165)

Read 2026-12-25 from the part files of the official library (`complete.zip`, downloaded once for reading, outside
the repository; parts under CC BY 2.0 and CC BY 4.0 as above). Click hinges are read at run time from the `clh*.dat`
primitives (single fingers clh1, clh2, clh3, clh6, clh8; dual fingers clh4, clh5, clh7; only those standing upright).
The table `HINGES` in `public/js/hinges.js` holds only:

| What | Parts | Read from |
| --- | --- | --- |
| Turntables, turning about the vertical axis through the joint | 3403 + 3404, 3680 + 3679 at the same place; 60474 8 LDU above 61485 | the assembled files 3403c01, 3680c01 and 61485c01 |
| Swivel hinge plate 1 x 4 | 2429 + 2430 at the same place | the assembled file 73983 |
| Hinge brick 1 x 2 and its tops, bending about X through (0, 10, 0) | 3937 with 3938 or 6134 | their pin cylinders (`2-4cyli.dat`, `4-4cyli.dat`) at y = 10 along x |
| Finger hinge plates, bending about Z through (30, 4, 0), end to end | 4275b (3 fingers) with 4276b (2 fingers) | the rounded finger ends (`2-4cylc.dat` at x = 30) and the `h1.dat` / `h2.dat` primitives at the plate's end |

## LDraw parts library: studs (#161)

Nothing is copied: the studs on a part's top and the tubes underneath are read at run time from the
primitives the part files are built with (also the ones pointing sideways, #166: side studs; `stud.dat`, `stud2.dat`, `stud-logo*.dat` and the other stud
primitives; the groups `stug-AxB.dat`, `stug2-AxB.dat` with A rows along z and B columns along x, 20 LDU
apart; tubes `stud3.dat`, `stud4*.dat`, `stud12.dat`, `stud16*.dat`, `stud18a.dat`, `stug3/4-AxB.dat`), as
the library's primitive reference describes them (read 2026-12-25 from the `p/` folder of `complete.zip`).

## LDraw parts library: wheels (#160)

Read 2026-12-10 from the part files of the official library (`complete.zip`, downloaded once for reading, outside
the repository; parts under CC BY 2.0 and CC BY 4.0 as above). Wheel holder pins (`wpin*.dat`), notched hubs
(`wpinhole.dat`, `wpinhol2.dat`) and axle holes are read from the files at run time. The tables hold only:

| What | Parts | Read from |
| --- | --- | --- |
| Hubs of rims without a hub primitive | 4624, 34337, 42610, 50944, 55981, 93593-93595, 30838, 11208 (z = 0); 30027a (z = 6), 6014a (z = 4.25), 2695 (z = -8) | the rim's own box about its Z axis; 30027a and 6014a like 30027b and 6014b, whose `wpinhol2.dat` hubs run z 2..10 and 0.5..8 |
| Outer radius of rims (LDU) | 4624, 34337, 30027a-d, 74967: 10; 6014a/b: 13; 93593-93595, 50944, 30838: 14 | the largest distance of the rim's points from its Z axis |
| Inner radius of tyres and their rims | 3641 (8), 87414 (8.7), 51011 (10) on 4624/34337; 30028b (8) on 30027a-d/74967; 6015, 87697 (12) on 6014a/b; 50951 (12) on 93593-93595/50944/30838 | the smallest distance of the tyre's points from its Z axis; pairs from the LDraw names (`Tyre d/ a x w`, `Wheel Rim d x w`), kept when the rim is 0 to 3 LDU bigger than the tyre's inside |
| Train wheels on bogies | 57878 and 38340 on 2878 and 38339 at x = ±50, y = 34 | the assembled files 2878c02, 57877c01 and 38339c02 |

## LDraw parts library: minifigures (#162)

Read 2026-12-25 from the part files of the official library (`complete.zip`, downloaded once for reading, outside
the repository; parts under CC BY 2.0 and CC BY 4.0 as above). Hip studs (`hipstud.dat`, a pair at x = ±10: the
hips' top between them), arm knobs (`knob1.dat`) and the tube under hair, hats and helmets (`stud4*.dat` at
(0, -4, 0) pointing down, in 310 headwear moulds) are read from the files at run time. The tables hold only
positions in LDraw units, in the part's own coordinates:

| What | Parts | Read from |
| --- | --- | --- |
| Torso: neck (0, 0, 0), hips (0, 32, 0), shoulders (∓15.552, 9, 0) | 973 and its prints | the shortcuts 73200b-f1 (hips at the torso's 0, 32, 0 in LDraw's Minifig convention) and 76382 (arms at x = ∓15.552, y = 9) |
| Hips: top (0, 0, 0), legs on the axle (0, 12, 0) | 3815b and its prints; legs 3816c (right), 3817c (left) | 73200b-f1 (`3816c.dat` and `3817c.dat` at 0, 12, 0); `hipstud.dat` at x = ±10 in `s\3815bs01.dat` |
| Arms: knob (0, 0, 0), hand socket (-4.994, 18.891, -9.898), left arm x = 4.994 | 3818, 3819, dual mould 16000, 16001 | `knob1.dat` in `s\3818s01.dat`; the hand's place in 76382 (-23.69, 26.774, -9.898) turned back by the arm's 10° tilt there; 3819 is 3818 mirrored in x |
| Hand: wrist (0, 0, 0), grip (0, -0.823, -9.895) | 3820 | the middle of the C-shaped hole, `2-4cylo.dat` at (0, 4.502, -8.518) over (0, -10.65, -2.754) |
| Heads: neck socket (0, 24, 0), top stud (0, 0, 0) | 3626a, 3626b, 3626c and their prints | the head's box (y -4 to 24) and its stud (`stud2.dat` at the origin); headwear goes on at the head's origin |
| Tool grips: the middle of the handle a hand holds | 3837, 3841 (0, 30, 0); 4332, 3836 (0, 20, 0); 95330, 3962b (0, 0, 0); 3959 (0, 10, 0); 3899 (0, 11, 20); 3852a (0, 11, 0); 55295, 55298, 55300 (0, 9, 0); 3849 (0, 8, 0); 3846 (0, 9, 0); 4499 (0, -6, 0) | the handle's cylinder (`4-4cyli.dat` with radius 4 LDU, the size of a Minifig bar) in each file |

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

## AI and MCP

Decided 2026-12-10 (#147). The MCP server ([MCP.md](MCP.md)) gives an AI client the LDraw parts library
(names, sizes, colours: CC BY 2.0 and CC BY 4.0, LDraw.org, credited in the app and in MCP.md) and the user's own models,
and nothing else. Rebrickable's Terms of Service §5.4 (read 2026-12-08) do not allow Rebrickable content to be
used for AI/ML training. Handing data to an AI client for one task is not training, but to stay clearly on
the safe side no Rebrickable content goes through the MCP server: not the id map (`public/data/id-map.json`),
not Rebrickable part or colour numbers. Its parts list export uses LDraw numbers; its BrickLink wanted list
uses LDraw part numbers and BrickLink colour numbers for twelve common colours, typed in by hand (public
facts, not taken from Rebrickable), and is a file for the user, nothing is sent to BrickLink. The AI client the
user connects decides what it sends to its model provider; the MCP server itself sends nothing anywhere.

The chat assistant (#148, [AI.md](AI.md)) is the one part of Studbench that sends data to an AI provider: the
provider, endpoint, model and key the user sets up (off by default). It follows the same rule: its tools are
the MCP server's, so a request holds the user's messages, the tools' descriptions and answers (LDraw parts
library data and the user's own model, pictures of it) and nothing from Rebrickable. The browser sends only
the message, the profile id and the open model's name. A unit test and a browser test check every request
to the (fake) provider for Rebrickable content, and the `-mcp` image's smoke test checks the requests that
reach a stand-in provider. The provider is the user's choice under the user's own account and terms;
Studbench fetches nothing from it but the answers to these requests.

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
