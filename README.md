<p align="center"><img src="docs/branding/icon.svg" width="96" alt="Studbench icon"></p>

<h1 align="center">Studbench</h1>

Build with bricks in 3D, in your browser. Studbench is a small, self-hosted editor for brick models:
pick parts from the LDraw parts library, put them on a baseplate, and save the model as an LDraw
file that LeoCAD, Studio and LDView open too. It runs on your own server, works offline and needs no
account. It is the sister project of [Studstash](https://github.com/PhilippMundhenk/studstash), the
collection manager: Studbench can limit the parts to the ones your house owns and hand a finished
model back to Studstash as a parts list.

> Studbench is an independent open-source project. It has no relation to the LEGO Group or
> LDraw.org and is neither endorsed nor supported by them. "LEGO" is a trademark of the LEGO Group
> and only says which bricks Studbench can describe. LDraw™ is a trademark owned and licensed by the
> Estate of James Jessiman. The [LDraw parts library](https://library.ldraw.org/) is the work of the
> LDraw.org contributors and is used, unchanged, under its licences:
> [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) and
> [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (each part file names its authors and its
> licence, see [CAreadme.txt](https://library.ldraw.org/library/official/CAreadme.txt)).

**Status:** early. The app shell, the container and the release pipeline are in place; the editor
itself is being built (see the [plan](https://github.com/PhilippMundhenk/studbench/issues/16)).

**Works with:** current Firefox, Chrome, Edge and Safari with WebGL 2, on desktop, tablet and phone;
LDraw files (`.ldr`, `.mpd`); Studstash's parts exports (planned).

## Getting started

1. Create a folder and put this `docker-compose.yml` into it:

   ```yaml
   services:
     studbench:
       image: ghcr.io/philippmundhenk/studbench:latest
       container_name: studbench
       restart: unless-stopped
       ports:
         - "8080:8080"
       volumes:
         # config.json and the LDraw parts library (ldraw/); owned by uid 1000
         - ./data:/data
       # environment:
         # address of your Studstash, shown as a link in the bar
         # STUDBENCH_STUDSTASH_URL: "http://studstash.local/"
   ```

2. Start it:

   ```sh
   mkdir -p data && sudo chown 1000:1000 data
   docker compose up -d
   ```

3. Open `http://<your server>:8080/`.

The container runs as uid 1000, so the `data` folder must belong to that user.

Plain `http://` on the home network is fine: everything works there. Only installing Studbench as an app
and keeping it for offline use need HTTPS (or `localhost`), because browsers allow service workers only
in a secure context.

### The LDraw parts library

## Models on every device

In the container your models and profiles are files in `data/models/<profile>/` (`.mpd` files, a
thumbnail and a small index), so every phone, tablet and PC that opens Studbench's address sees
the same ones. A model you opened or kept is marked as "being edited"; another device is told so in
plain words and gets a copy to work on, and the mark runs out after two minutes if a device
disappears. Models already in a browser move into the folder the first time that browser meets it;
nothing is deleted. Without a connection the models stay in the browser and are sent later. There
is no login: anyone who can reach the port can use the folder, so keep it on your home network, or set
`STUDBENCH_SHARED_MODELS=off`. See [ADR 0004](docs/adr/0004-shared-model-folder.md).

Studbench draws parts from the [LDraw parts library](https://library.ldraw.org/) (about 140 MB as
`complete.zip`, CC BY 2.0 and CC BY 4.0). It is never part of the image: you get it once, when you first open Studbench, in one of two ways:

- **Download to the server**: the button on the first-run panel makes the container download
  `complete.zip`, check it and unpack it into `data/ldraw/`, with progress. Every browser then uses
  it. Updating works the same way (menu, *Get the parts library…*). Set
  `STUDBENCH_LDRAW_AUTO_DOWNLOAD=true` to download it at the first start instead.
- **Open complete.zip**: if the server has no internet, download
  [complete.zip](https://library.ldraw.org/library/updates/complete.zip) yourself and open it in
  Studbench. It is kept in that browser only.

You can also unpack `complete.zip` into `data/` yourself (it contains the `ldraw/` folder).

### Building

Pick a colour and a part in the parts palette (left; below the view on phones). Search finds parts by
name or number with all words in any order (`brick 2x4`, `4 x 2 brick`, `3001`), *Category* narrows the
list, and the last used parts come first. Each part has a picture drawn from your parts library.
With the parts library loaded, the palette lists all of its parts (some 20,000; aliases, physical colours
and obsolete parts left out) with LDraw's categories, and draws more cards as you scroll; without it, a
built-in list of common parts. *Category* also offers picture groups (Bricks, Plates, Wheels and vehicles,
Windows and doors, Figures …).
Kids mode opens with big picture tiles of these groups instead of a list: a tap on a group shows its
parts (large groups first split into what a child recognises: Technic into beams, pins and axles,
gears, connectors and panels; Bricks into 1 × n, 2 × n, round and special …, at most 24 tiles each with
a ➕ for the rest), the common parts first; a house icon goes back, a magnifier opens the search, and
colour swatches choose the colour. Each kids profile has its own catalogue (menu, behind the grown-up
PIN): *Small*, about 300 hand-picked common parts (the default), *Medium* or *All*, and optionally
*Only parts the family owns* when Studstash's parts list is known. Stickers, printed variants, very large plates
and parts of other systems are left out unless `kidsAllParts` is on. Everything works with taps on
phones and tablets.
Picking a part starts placing it; *Add part* places the chosen part again. A see-through copy follows the
pointer: green where the part fits, red where it would overlap another part or hang over the
baseplate's edge. Click to put it down; it snaps to the studs and stands on the baseplate or on the
part under the pointer. Press `Esc` when you are done.

| Action | Mouse or touch | Keys |
| --- | --- | --- |
| place a part | pick it in the palette, then click | pick it, arrows, `Enter` |
| select a part (a part in a group selects the group) | click it | |
| select several parts | `Shift`+click, `Shift`+drag a box from an empty spot | `Ctrl+A` (all) |
| move them | drag one of them; touch: the arrows next to them (one stud, ↑ / ↓ one level) | arrows (one stud) |
| turn them by 90° (bend a hinge, swing a door) | *Turn* (touch: the turn button next to them shows the angle) | `R` |
| mirror them left to right | *Mirror* | `M` |
| paint them in another colour | *Paint* (build bar, *Tools* menu, touch bar), then a swatch | `P`, arrows, `Enter` (`Esc` closes) |
| delete them | *Delete* | `Delete` |
| copy, paste next to the originals | *Copy*, *Paste* | `Ctrl+C`, `Ctrl+V` |
| make them a group, undo a group | *Group*, *Ungroup* | `Ctrl+G`, `Ctrl+Shift+G` |
| undo, redo the last change | *Undo*, *Redo* | `Ctrl+Z`, `Ctrl+Shift+Z` or `Ctrl+Y` |
| stop placing, deselect | *Done* (touch), the part's tile again | `Esc` |
| turn, move, zoom the view | drag, right-drag, wheel (touch: one finger, two fingers, pinch) | arrows, `Shift`+arrows, `+` `-`, `Home` (nothing selected) |

**Other people's models** keep what their authors wrote: when you open a model somebody else made (from the
LDraw Official Model Repository, for example) and save it, its header lines (author, licence, history, every
other line) and the files embedded in an `.mpd` stay as they are. If you did not change the model, the file
is written exactly as it was read; if you did, one line is added: `0 !HISTORY <date> {<your author name>}
Modified with Studbench`. The menu shows the model's author and licence, and the PDF instructions print them.
Models you start in Studbench get Studbench's own header with your author name.

A group is saved as an LDraw submodel when you save as `.mpd` (an `.ldr` file has no groups), and
submodels of `.mpd` files from other editors open as groups. Mirroring turns parts and swaps their
places; it does not swap a left part for its right version.

**Turntable and looks:** *Spin and video…* spins the view around the model, or records one turn as a
short video (WebM, or MP4 where that is all your browser can record). Soft shadows and soft light
are on by default; the menu has a checkbox to switch them off if the view feels slow.

**Models from BrickLink Studio or LEGO Digital Designer:** export them as LDraw (Studio: *File, Export
As, LDraw (.ldr)*; Digital Designer: through an LXF to LDraw converter) and open the file in Studbench
(menu, drag and drop). Studbench smooths over their LDraw dialects (UTF-16 text, colours LDraw has no
code for get the nearest LDraw colour, extra META lines) and names every part it has to leave out in
plain words: those programs have parts of their own that the LDraw library does not have, and parts
turned in ways Studbench cannot show yet. Studio's own `.io` and Digital Designer's `.lxf` are never
read or written; opening one explains how to export LDraw instead.

*Check stability* lists, in plain words, the parts that float (no studs connect them to the baseplate,
directly or through other parts) and the weak joints (two parts held together by a single stud, where
something would come off if it let go), and frames them in the view: red for floating, amber for a
weak joint. Click an entry to select its part. The list follows your changes while it is open.

*Instructions* turns the model into building instructions. The steps come from the order you placed
the parts in (a new step for every level, at most six parts per step) and are saved with the model as
LDraw `0 STEP` lines, so other LDraw programs show them too; files with steps open with their steps.
The view shows the model as it is after the step, frames the step's parts and lists them with pictures.
*Previous step* and *Next step* page through; *Split off the selected parts*, *Merge with the next step*,
*Move step earlier* and *Move step later* change the steps (undo takes them back), *Automatic steps*
makes them again from the build order. *Save as PDF* makes a booklet in the browser: a cover, a page per
step with its parts, and the parts list.

*Build it yourself* (the hand in the build bar, shown for a model with steps, also in kids mode) lets a
child build the model step by step. The model is put aside and the view starts empty; the parts of the
next step show as see-through copies where they go, and the panel shows them as pictures with their count
(a tap takes that part in its colour, turned the right way). A part put where its copy is stays; a wrong
part, colour, place or turn goes away again with the ✗. A bar shows how far the building is, and a big ✓
the end. *Stop building* brings the model back as it was; the model kept in the browser is never touched
while building.

Technic parts and hinges connect where they really do: a pin or an axle goes into a Technic hole, a
Technic brick goes onto a pin that sticks out, and a hinge top onto a hinge base. Point at the hole (or
the pin) while placing: the ghost lines the part up, turns it if needed, and says "connects here".
The connections come from the LDraw files where they carry them, else from a small table of common
parts (see `public/js/connections.js`). Parts still turn only about the vertical axis.

Doors and windows go into their frames: choose a door and tap on (or point at) the door frame, and the
door hangs on the frame's hinge holes, on the side nearer to the finger; *Turn* then swings it open
(45°, 90°) and shut again, also later for a selected door. Window panes, shutters, sashes, glass and
garage doors work the same for the common frames (1 x 4 x 6 doors, 1 x 2 x 2, 1 x 2 x 3 and 1 x 4 x 3
windows, the garage door frame). A door without a frame is red and cannot be placed.
Wheels go together the same way: a rim goes onto a wheel holder's pin (or a Technic pin or axle), a tyre
onto its rim, and train wheels onto their bogie. Point at (or tap on) the pin or the rim while placing.
A wheel held by its pin no longer counts as floating in *Check stability*.

*Baseplate…* sets the model's plate: a size (16 x 16, 32 x 32, 48 x 48, 16 x 32, or any even width and
depth from 8 to 64 studs), its colour, or no baseplate at all (the model then stands on the ground; nothing
moves or is deleted). A real LDraw baseplate (3811, 3857, 4186) can be placed as a normal part instead.
The plate is saved with the model (`0 !STUDBENCH BASEPLATE` in the file); parts that are no longer on a
smaller plate are counted and can be selected. The generated plate is never a part: not in the parts list,
exports or instructions.

On a touch screen, pick a part (tap its tile, or drag the tile into the view), then put a finger on
the view: the see-through part shows right under the finger at once, green where it fits, and follows
the finger (while it moves, the part floats a little above the spot, with a stem and a shadow where it
lands); lifting the finger puts it down there (on a part's top it stacks, on a part's side it goes
next to that side). A quick tap places it at once. The studs it will cover glow, a ring shows where it connects (a pin, a hinge, a door frame: a tap anywhere in a doorway hangs the door), and parts in front of a hidden spot turn see-through; hold the finger still for a second to see through the part under it and reach the stud inside a wall. *Turn* on a door or hinge shows its angle. Slide off the view, or add a second finger, to put
nothing down. While placing, one finger never turns the view: turn it with two fingers (twist) or by
dragging the turn button that shows at the top right of the view while placing. Every lift
places one more; tap the big ✓ *Done* button (kids mode: the hand) or the part's tile again when you
have enough. Then a tap on a part selects it, and a bar next to it offers *Delete*, *Copy*,
*Paint* (in the chosen colour), *Select more* and *Done*. Round buttons right beside it move it without
covering it: four arrows move it one stud left, right, back or forward as you see it, ↑ and ↓ one level
(down lands on what is below), *Turn* turns it (its icon says whether it turns, bends a hinge or swings
a door, and it shows the angle) and *Tip* tips it over; "…" has *Mirror*, *Group* and *Ungroup*. Each tap
is one step you can undo; hold an arrow to keep going. Drag a selected part to move it (it floats over where it lands; drag it back to where it was to leave it); a drag
anywhere else turns the view, so nothing moves by accident. Small parts are easy to hit: a tap just
beside one still finds it. To select several, tap *Select more* and tap the parts (a tap on a selected
one takes it away), or hold a finger on a part for half a second; with *Select more* on, a finger on
empty space draws a box. After a delete an *Undo* button waits right there for a few seconds. Pinch to
zoom, move two fingers together to move the view, twist two fingers to turn it, and double-tap a part
to zoom to it; *Reset view* shows the model big enough for a finger. The view follows the build: when a part goes down near the edge, it glides to show the model again; a pan or zoom pauses that until *Reset view* (it shows a dot then). A second finger cancels a placing
or dragging gesture. Where
the device can, a short vibration confirms a tap; the menu switches it off. The build buttons sit at
the bottom of the screen.

## Connect to Studstash

Set `studstashUrl` (for example `http://192.168.1.20:8080/`) and Studbench talks to your
[Studstash](https://github.com/PhilippMundhenk/studstash) by address:

* **Used vs. owned** and **Only what we have** load the parts in your house from Studstash when the panel opens
  (button *Load from Studstash* to refresh, with the time of the last load and an optional Studstash tag, for
  example `location=Kids room`).
* **Send to Studstash** (bar) saves the model's parts list there as a new MOC.
* In Studstash, open Settings and add the address you open Studbench with (for example `http://192.168.1.30:8123`)
  to *Addresses that may use Studstash*; to send a MOC also set an *Integration token* there and enter the same
  token in the *Studstash connection* box of the Used vs. owned panel (the token stays in this browser only).
* If anything is wrong the page says in plain words what to change. The file import (*Import Studstash export*) and
  the CSV download always work without a connection.
* The address is edited in the *Studstash address* box at the top of the Used vs. owned panel (grown-ups; the PIN when
  one is set), with *Test connection*. The container saves it in `/data/config.json` and updates the page's
  Content-Security-Policy at once; reload the page to use it. When `STUDBENCH_STUDSTASH_URL` is set the box shows the
  address read-only. It does not exist in the service mode or on a plain static host.
* Plain `http` on the home network works. A page on `https` cannot reach a Studstash on `http` (the browser blocks it).
* **Open in Studbench** on a set's 3D model in Studstash opens that model here (`/?open=<address of the file>`):
  official set models from the LDraw OMR that you imported in Studstash, with their submodels as groups and their
  `0 STEP` lines as the steps of *Instructions* and *Build it yourself*. The model's author and licence from its
  header show after opening and in the menu, with links to the licence text and to where it came from; saving keeps
  its header (and says when you changed it). Parts your parts library does not have are listed, with a button to get
  the library. If you are building something that is not kept in the browser, Studbench asks first. In Studstash
  set *Open in Studbench* to this Studbench's address; here the Studstash address (`studstashUrl`, or the one saved in the
  *Used vs. owned* panel) must be that Studstash, because the page only loads models from its own address and from
  that Studstash (the Content-Security-Policy allows nothing else).
  If the model cannot be loaded (Studstash not running, this address not allowed there, an https page and an http
  Studstash) the page says so in plain words.
* The container allows requests to the origin of `studstashUrl` in the page's Content-Security-Policy (also after you changed it in the page); on a plain static
  host add it to `connect-src` in `index.html` yourself. With `studstashUrl` empty (or in the service mode) none of this is
  shown and no request is made.

## Build with an AI (MCP)

An AI client (Claude Code, Claude Desktop or any other [MCP](https://modelcontextprotocol.io/) client) can
build in Studbench through its MCP server: search parts in six languages, place them on the baseplate or on
top of other parts (by stud, no coordinates), move, turn and remove them, check what floats, look at a
picture of the model and export it (LDraw, parts list, BrickLink wanted list, PDF instructions). The models
are the ones in the shared folder, so with `ai.liveReload` on you watch the AI build in the app.

* Locally: `node tools/studbench-mcp.js --models data/models --library data/ldraw` (stdio).
* In the container: the `-mcp` image next to the app, on the same `/data`, with a token
  (`STUDBENCH_MCP_TOKEN`), streamable HTTP on port 8090.
* All AI features are for grown-ups: kids profiles do not follow AI changes unless `ai.kids` allows it
  (a grown-up can switch it per browser in the menu; with a kids PIN this needs the PIN).
* Only LDraw data (CC BY 2.0 and CC BY 4.0) and your own models go to the AI client, never Rebrickable content
  ([docs/SOURCES.md](docs/SOURCES.md)). The server writes only inside the models folder and makes no
  network requests.

Client set-up and every setting: [docs/MCP.md](docs/MCP.md).

### Design with AI (chat)

*Tools → Design with AI* (#148) is a chat in the app: write "build a small red house with a door" and an AI
builds it with the same tools while you watch. It runs in the `-mcp` image, which calls the provider you
choose: the Anthropic API or any OpenAI-compatible endpoint (a local model through Ollama, for example).
Provider, endpoint, model and key are settings; the key stays on the server and never reaches the browser.
Off by default: set `STUDBENCH_CHAT_SERVER` (and the MCP token) on the app's container. Grown-ups only
unless `ai.kids` allows it; changing the settings in the app needs the kids PIN when one is set. What is
sent where, and every setting: [docs/AI.md](docs/AI.md).

## Languages

Studbench speaks English, German (Deutsch), Spanish (Español), French (Français), Hindi (हिन्दी) and
Chinese (中文), like Studstash. It follows the browser's language; *Language* in the menu sets
another one for the current profile, so a child can build in their own language. Part and colour
names are shown in that language too, with the English name below: LDraw names parts in English only,
so a word table translates their common words (brick, plate, tile, slope, round, window, door …) and
leaves a word it does not know in English. The search understands those words, also with plural
endings, without accents or umlauts, and Chinese without spaces (`Steine 2x4`, `brique 2 x 4`,
`砖块2x4`); English always works. The Hindi and Chinese words are machine-assisted and wait for a
native speaker's review; see [docs/TRANSLATIONS.md](docs/TRANSLATIONS.md).

## Settings

Every setting has a default; set them in `data/config.json` or as environment variables (these win).

| Variable | `config.json` key | Default | Meaning |
| --- | --- | --- | --- |
| `STUDBENCH_MODE` | `mode` | `home` | `service`: a public, stateless deployment, see [docs/SERVICE.md](docs/SERVICE.md) (use the `-service` image) |
| `STUDBENCH_STUDSTASH_URL` | `studstashUrl` | empty | address of your Studstash, shown as a link in the bar; also switches on the connection below. Without the variable it is edited in the *Studstash address* box of the Used vs. owned panel (saved in `/data/config.json`; with the variable the box shows it read-only) |
| `STUDBENCH_LDRAW_LIBRARY_URL` | `ldrawLibraryUrl` | `ldraw/` | where the browser loads the parts library from |
| `STUDBENCH_KIDS_PIN` | `kids.pin` (only in `/data/config.json`; the page is told just "set") | empty | a PIN for leaving kids mode, removing profiles and similar grown-up actions, also enforced for the shared folder's profile list; secret: never logged or served |
| `STUDBENCH_BASEPLATE` | `baseplate` | `32x32` | the baseplate of new models: width x depth in studs (even, 8 to 64), or `none`; each model keeps its own |
| `STUDBENCH_BASEPLATE_COLOUR` | `baseplateColour` | `71` | its LDraw colour code (71 Light Bluish Grey, 2 Green, 1 Blue, 19 Tan) |
| `STUDBENCH_KIDS_ALL_PARTS` | `kidsAllParts` | `false` | `true`: kids mode's picture palette offers every part; by default it leaves out stickers, printed variants, very large plates and parts of other systems (Duplo …) |
| `STUDBENCH_PICTURE_WARMUP` | `pictureWarmup` | `kids` | part pictures drawn ahead in the background while the page is idle (the kids groups and the most used parts), paused while you build: `kids` (in kids mode), `always` or `off` |
| `STUDBENCH_AI_LIVE_RELOAD` | `ai.liveReload` | `false` | `true`: the model open in the app shows changes made elsewhere by itself, above all an AI building through the MCP server ([docs/MCP.md](docs/MCP.md)); needs the shared folder |
| `STUDBENCH_AI_KIDS` | `ai.kids` | `false` | `true`: kids profiles follow AI changes live and get *Design with AI* too (all AI features are for grown-ups by default); a grown-up can change it per browser in the menu, with the kids PIN when one is set |
| `STUDBENCH_AI_POLL_SECONDS` | `ai.pollSeconds` | `3` | how often (seconds) the app looks for changes to the open model |
| `STUDBENCH_CHAT_SERVER` | `chat.server` | empty | the AI chat (#148): the address of the `-mcp` container as this container reaches it (e.g. `http://studbench-mcp:8090`); with `STUDBENCH_MCP_TOKEN` / `mcp.token` it shows *Design with AI*. Provider, model and key are set on the `-mcp` container or in the app: [docs/AI.md](docs/AI.md) |
| `STUDBENCH_SHARED_MODELS` | `sharedModels` | `on` | `off`: models and profiles stay in each browser; on: they are files in `/data/models`, shared by every device that opens this address |
| `STUDBENCH_LOCK_TIMEOUT` | | `120` | seconds after which another device may take over a model that is "being edited" |
| `STUDBENCH_MODELS_MAX_MB` | | `500` | size limit of `/data/models` |
| `STUDBENCH_LDRAW_AUTO_DOWNLOAD` | | `false` | `true`: download the parts library at the first start |
| `STUDBENCH_LDRAW_DOWNLOAD` | | `on` | `off`: the app's download button is refused (open `complete.zip` instead) |
| `STUDBENCH_LDRAW_SOURCE` | | library.ldraw.org's `complete.zip` | where the container downloads the parts library from (a mirror) |
| `PORT` | | `8080` | port inside the container |

Image tags: `:latest` (newest release), `:X.Y` / `:X.Y.Z` to pin a version, `:edge` (main branch); the same with the suffix `-service` for the [public service image](docs/SERVICE.md) (no CGI, nothing written, everything in the visitor's browser).

## Screenshots

![Studbench on a desktop, light](docs/screenshots/desktop-light.png)

| Phone, light | Phone, dark |
| --- | --- |
| <img src="docs/screenshots/phone-light.png" width="240" alt="Studbench on a phone, light"> | <img src="docs/screenshots/phone-dark.png" width="240" alt="Studbench on a phone, dark"> |

More in [docs/screenshots.md](docs/screenshots.md).

## Documentation

* [docs/DESIGN.md](docs/DESIGN.md): what Studbench is, how it works, and the open questions
* [docs/SERVICE.md](docs/SERVICE.md): run Studbench as a public service (stateless, read-only)
* [docs/MCP.md](docs/MCP.md): the MCP server for AI clients (tools, set-up, settings, safety)
* [docs/AI.md](docs/AI.md): *Design with AI*, the chat assistant (providers, settings, what is sent where)
* [docs/UX.md](docs/UX.md): how the app behaves (shared rules with Studstash)
* [docs/BRANDING.md](docs/BRANDING.md): names, colours, icon
* [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md): building, tests and coverage, CI, releases
* [docs/ID-MAPPING.md](docs/ID-MAPPING.md), [docs/SOURCES.md](docs/SOURCES.md): part and colour numbers, data sources and their terms
* [docs/adr/](docs/adr/README.md): decisions
* [CHANGELOG.md](CHANGELOG.md), [SECURITY.md](SECURITY.md), [CONTRIBUTING.md](CONTRIBUTING.md)

Questions and problems: [GitHub issues](https://github.com/PhilippMundhenk/studbench/issues).
Licence: [MIT](LICENSE). three.js and jsPDF are MIT, the Lucide icons ISC (some MIT), the LDraw
parts library [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/) and
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) (per part file). In the app, the footer and the
About panel (ⓘ) show the disclaimer, the trademark notices and the parts library's licences. The part names
and the list of parts come from the LDraw library; the names in other languages were translated by Studbench.
What Studbench reads from whom, and under which terms: [docs/SOURCES.md](docs/SOURCES.md).
