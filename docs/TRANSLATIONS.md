# Part and colour names in other languages

LDraw names its parts in English only, and none of the sources Studbench may use (see
[SOURCES.md](SOURCES.md)) offers translated part names: LEGO, BrickLink and Rebrickable pages are never
fetched or scraped. Studbench therefore translates the *common words* of part names with its own word
table and leaves the rest in English (#98).

## Files

- `public/i18n/parts/<language>.json` (de, es, fr, hi, zh), plain JSON, one entry per line:
  - `words`: English word of LDraw descriptions (lower case) → translation. A plain text, or an object:
    `t` the text, `g` the gender of a noun (`m`/`f`, French and Spanish), `f` the feminine form of an
    adjective, `adj` marks an adjective, `post` a postposition (Hindi), `alt` more forms for the search.
  - `phrases`: a few English phrases translated as a whole (`steering wheel` → *Lenkrad*,
    `on one side` → *auf einer Seite*).
  - `colours`: the palette's LDraw colour names (`Red` → *Rot*).
  - `order: "adjective-noun"` (Hindi, Chinese): an adjective after a noun moves before it (*Plate Round*
    → *गोल प्लेट*, *圆形板*); Hindi postpositions move after their noun (*with Hole* → *छेद के साथ*).
    `spaces: false` (Chinese) drops the spaces between Chinese words; `capitalise: false` keeps the first
    letter as it is.
- English needs no table. The names of the picture groups and the other interface texts are in
  `public/i18n/<language>/palette.json` like every interface text (#99).
- `npm run lint` (`tools/check-i18n.mjs`) checks that every table has the same words, phrases and colours,
  no empty translation and every colour of the palette.

## How a name is translated (`public/js/part-names.js`)

1. Spaces are tidied (`Brick  2 x  4` → `Brick 2 x 4`); the angle of a slope gets a degree sign
   (`Slope 45 2 x 2` → `Dachstein 45° 2 x 2`).
2. Each word is looked up, the longest phrase first; numbers, sizes (`2 x 4`), units (`11mm`, `D.`) and
   punctuation stay as they are. A colour name in a description uses the colour table.
3. A word the table does not know **stays English** (never a guess); the name is then incomplete.
4. Adjectives agree with the last noun (French, Spanish); word order is changed for Hindi and Chinese.
5. The palette card shows the translated name and, below it and as tooltip, the English name. Kids mode
   shows pictures only; the name is the card's accessible name.

## Search

Every word of a query stands for itself and for the English words whose translation it matches: the
beginning of a form (`dach` → *Dachstein* → slope), or a form with an ending of up to three letters
(*Steine*, *Platten*, *briques*, *ladrillos*), compared without case, accents or umlauts (`Räder` and
`rader` alike). Chinese text without spaces is cut into the table's words, longest
first (`砖块2x4` → 砖块, 2, x, 4). English words and plurals always work. Every word must then begin a word
of the part's English name, number or category, as before.

## Coverage

`node tools/part-names-report.mjs` prints the share of fully translated names per language for the
descriptions in `tests/fixtures/part-names.txt` (typical LDraw descriptions, a few deliberately with rare
words) and the words missing most often. CI writes it to the lint job's summary; it is a report, not a
gate. On the whole LDraw library the share is lower: many descriptions carry rare words (*Hoodie*,
*Towball*), which then stay English.

## Sources and method

Read 2026-12-09.

- The words are **own translations** of common vocabulary. Single words such as *Stein*, *brique* or
  *ईंट* are not protected by copyright; no text was copied from any source.
- They were checked against the Wiktionary entries for *brick*, *hinge*, *axle* and *gear*
  (en.wiktionary.org, CC BY-SA 4.0 and GFDL). Only the meaning was compared; no definitions or other text
  were taken, so no attribution or share-alike applies to the table. If entries are ever copied from
  Wiktionary, they must be credited there and in [SOURCES.md](SOURCES.md) under CC BY-SA 4.0.
- The category words follow the terms Studstash already uses for its bins (*Steine, Platten, Fliesen,
  Dachsteine*; *ladrillos, placas, baldosas, pendientes*; *briques, plaques, tuiles, pentes*;
  *ईंटें, प्लेटें, टाइलें, ढलान*; *砖块、板、平滑砖、斜面、机械组、人仔*), so both apps use the same words.
- German, Spanish and French were written by hand from general knowledge of the languages and the
  builders' usual terms (*Dachstein* for slope, *Noppe* for stud, *tenon* in French, *espiga* in
  Spanish).
- **Hindi and Chinese are machine-assisted** (written with an AI assistant, checked against Wiktionary
  where listed) and have not been reviewed by a native speaker yet. Their files say so in `_about`.

## Open questions

- Hindi and Chinese: review by native speakers, especially the builders' terms (stud *स्टड* / *凸点*,
  tile *टाइल* / *平滑砖*, slope *ढलान* / *斜面*, Technic *टेक्निक* / *机械组*) and the word order of longer
  names (*स्टड के साथ एक तरफ़ पर*).
- French and Spanish: adjectives agree in gender but not in number; after a plural noun they keep the
  singular form (rare in LDraw names).
- More phrases where word-by-word is clumsy (*Minifig Hips and Legs*), and more words as the coverage
  report shows them.
