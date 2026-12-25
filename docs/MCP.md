# Building with an AI: the Studbench MCP server

Studbench has an [MCP](https://modelcontextprotocol.io/) server (#147): an AI client such as Claude
Code, Claude Desktop or any other MCP client can search parts, build a model brick by brick, look at
it and export it. It works on the same shared model folder as the app (`/data/models`), so the model
shows up in Studbench on every device, and a browser that has it open shows each change as it
happens (live reload).

The server is optional and runs apart from the app: the small app image stays as it is. The AI client
brings its own model; the MCP server talks to no AI service and needs no API key. The one exception is
the chat in the app (*Design with AI*, #148): the `-mcp` image also serves it, with a provider and key
you set up; see [AI.md](AI.md).

## Tools

| Tool | What it does |
| --- | --- |
| `search_parts` | finds LDraw parts by name, number or category in English, German, Spanish, French, Hindi or Chinese ("brick 2x4", "Platte 2 x 2", "3001"); gives part numbers, names, studs and height |
| `list_colours` | the LDraw colours (code, name, RGB): the palette's common ones, or every colour of the library |
| `list_models` | the profiles and the models of a profile in the shared folder |
| `new_model`, `open_model` | start a model (with the default or a chosen baseplate, or none) or open one; the open model belongs to the session |
| `place_part` | adds a part: `on_baseplate` (column and row of its corner stud, 0,0 is the back left corner), `on_top_of` (a part number and the stud of that part where the new part's corner goes) or `position` (LDraw units); `rotation` in quarter turns. The part snaps to the studs with the app's own rules; it is refused with a plain reason ("Cannot go there: it overlaps part 7") unless `force` |
| `move_part` | by whole studs (`dx`, `dz`) and plates (`dy`, up is positive), or to a position |
| `turn_part` | quarter turns around the vertical axis, around the part's middle |
| `remove_part` | removes a part and says which parts now float |
| `describe_model` | every part (number, part, colour, corner stud, top and bottom), the counts per part and colour, the bounding box in studs, bricks and plates, floating parts and one-stud joints (the app's stability check) |
| `render` | a PNG picture of the model as Studbench draws it (the app itself in headless Chromium), from a named view (`front`, `back`, `left`, `right`, `top`, `home`) or an angle, light or dark |
| `export` | `ldr` or `mpd` (LDraw), `csv` (parts list with LDraw part numbers and colour codes), `bricklink` (a wanted list to upload on bricklink.com) or `pdf` (the app's building instructions); written to `/data/models/<profile>/exports/` and returned (a PDF as a link to the file) |

Placing works by studs. Doors in frames (#153) and wheels on axles (#160) connect by pins and axles in
the app; through MCP they are placed by studs or position like any part, and a part turned by 45 degrees
(an opened door) keeps that turn when it is moved or turned. A model somebody else made keeps its header
and licence lines and gets a dated `0 !HISTORY … Modified with Studbench` line (#149).

Every change is saved at once. The file is the truth: if someone changes the model in the app in the
meantime, the server reads it again, and the answer says that the part numbers were read again.

## Running it

### In the container (streamable HTTP)

The `-mcp` image (`ghcr.io/philippmundhenk/studbench:<version>-mcp`, amd64 and arm64) holds Node,
the server and headless Chromium. Run it next to the app on the same data folder; HTTP needs a bearer
token:

```yaml
services:
  studbench:
    image: ghcr.io/philippmundhenk/studbench:latest
    ports: ["8080:8080"]
    volumes: ["./data:/data"]
    environment:
      STUDBENCH_AI_LIVE_RELOAD: "true"   # the open model follows the AI's changes
  studbench-mcp:
    image: ghcr.io/philippmundhenk/studbench:latest-mcp
    ports: ["8090:8090"]
    volumes: ["./data:/data"]
    environment:
      STUDBENCH_MCP_TOKEN: "a-long-random-secret"
```

The endpoint is `http://<host>:8090/mcp`; `GET /health` answers `ok` without a token. Put it behind
HTTPS (a reverse proxy) if it leaves your home network.

### On your computer (stdio)

From a checkout (Node 22 or newer, `npm ci`; for pictures and PDFs also
`npx playwright-core install --with-deps chromium`):

```sh
node tools/studbench-mcp.js --models /path/to/data/models --library /path/to/data/ldraw
```

`--models` is the shared model folder (a copy of the container's `/data/models`, or any folder),
`--library` an unpacked LDraw parts library (the container's `/data/ldraw`, or `complete.zip`
unpacked). Log lines go to stderr; stdout is the protocol.

## Client configuration

### Claude Code

stdio, from the checkout:

```sh
claude mcp add studbench -- node /path/to/studbench/tools/studbench-mcp.js --models /path/to/data/models --library /path/to/data/ldraw
```

or the container over HTTP:

```sh
claude mcp add --transport http studbench http://studbench.local:8090/mcp --header "Authorization: Bearer a-long-random-secret"
```

### Claude Desktop

In `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "studbench": {
      "command": "node",
      "args": ["/path/to/studbench/tools/studbench-mcp.js", "--models", "/path/to/data/models", "--library", "/path/to/data/ldraw"]
    }
  }
}
```

### Any other client (streamable HTTP)

URL `http://<host>:8090/mcp`, header `Authorization: Bearer <token>`. The server keeps one session
(and one open model) per client session (`Mcp-Session-Id`); a session ends with `DELETE /mcp`.

## Settings

The `mcp` section of `/data/config.json` (the page never gets this section), then environment
variables, then command line options:

| Variable | Option | `config.json` key | Default | Meaning |
| --- | --- | --- | --- | --- |
| `STUDBENCH_MCP_TRANSPORT` | `--transport` | `mcp.transport` | `stdio` (`http` in the `-mcp` image) | `stdio` or `http` |
| `STUDBENCH_MCP_HOST` | `--host` | `mcp.host` | `127.0.0.1` (`0.0.0.0` in the image) | address HTTP listens on |
| `STUDBENCH_MCP_PORT` | `--port` | `mcp.port` | `8090` | HTTP port |
| `STUDBENCH_MCP_TOKEN` | `--token` | `mcp.token` | empty | the bearer token; HTTP does not start without one; secret: never logged |
| `STUDBENCH_MCP_MODELS` | `--models` | `mcp.models` | `<data>/models` | the shared model folder |
| `STUDBENCH_MCP_LIBRARY` | `--library` | `mcp.library` | `<data>/ldraw` | the LDraw parts library |
| `STUDBENCH_MCP_PROFILE` | `--profile` | `mcp.profile` | `main` | the profile models belong to unless a tool names another |
| `STUDBENCH_MCP_AUTHOR` | `--author` | `mcp.author` | empty | the author written into the models |
| `STUDBENCH_MCP_RENDER` | `--render` | `mcp.render` | `true` | `false`: no `render` tool and no PDF (no Chromium needed) |
| `STUDBENCH_MCP_CHROMIUM` | | | Playwright's | path of a Chromium to use for rendering |
| `STUDBENCH_DATA` | | | `/data` | the data folder (`config.json`, `models/`, `ldraw/`) |
| | `--config` | | `<data>/config.json` | another settings file (also `STUDBENCH_CONFIG`) |

The baseplate of new models follows the app's `baseplate` and `baseplateColour`
(`STUDBENCH_BASEPLATE`, `STUDBENCH_BASEPLATE_COLOUR`).

The app's side (`ai` in `config.json`, see the README's settings): `ai.liveReload` (off by default)
lets the open model follow changes made elsewhere, checking every `ai.pollSeconds`. **All AI features
are for grown-ups**: in a kids profile nothing is live-loaded unless `ai.kids` allows it. A grown-up can
change that for one browser in the menu (*AI changes show live in kids profiles*); with a kids PIN set,
that change needs the PIN.

## Safety and data

- The server writes only inside the models folder (models, `index.json`, `exports/`), with the same
  rules for names and the same atomic writes and folder lock as the container's `api/models`. It
  reads only the models folder and the parts library.
- No network access: pictures and PDFs come from the app running in headless Chromium, and every
  request of that page is answered from disk; anything else is refused.
- **Only LDraw data and your own models.** The tools expose the LDraw parts library (CC BY 2.0 and CC BY 4.0, per part file,
  LDraw.org) and the models in the folder, nothing from Rebrickable: no id map, no Rebrickable part or
  colour numbers. Rebrickable's terms (§5.4) keep its content away from AI/ML use; sending it to an AI
  is not training, but Studbench stays clearly on the safe side. See [SOURCES.md](SOURCES.md).
- The BrickLink wanted list is a file for you to upload; the server never contacts BrickLink. It uses
  LDraw part numbers (the same as BrickLink's for most common parts) and BrickLink colour numbers for
  the palette's twelve colours; other colours are left out and named in the answer.
- The AI client decides what it sends to its model provider: the part names, the model's parts list
  and the pictures of your model.
