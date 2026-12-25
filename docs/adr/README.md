# Architecture decision records

| # | Decision |
| --- | --- |
| [0001](0001-static-app-three-ldraw.md) | Studbench is a static app with three.js and LDrawLoader; the LDraw library comes on demand |
| [0002](0002-ldraw-download-cgi.md) | The container downloads the parts library through two CGI shell scripts; the browser can open complete.zip instead |
| [0004](0004-shared-model-folder.md) | Models and profiles are files in the data folder, written through one CGI script with fixed operations and simple locks |
| [0005](0005-kids-pin.md) | The kids mode PIN is a secret that stays on the server; the browser only learns whether one is set |
| [0003](0003-instancing-cache-spatial-hash.md) | Large models: parts are drawn as instances per part and colour, the library is cached in IndexedDB, collisions use a spatial hash |
| [0005](0005-steps-and-pdf.md) | Building steps are a step number per part, saved as `0 STEP`; the instructions PDF is made in the browser with jsPDF |
| [0007](0007-studstash-by-address.md) | Studstash by address: plain fetch from the browser, the origin in the page's CSP, the token only in the browser, one switch to turn it off |
| [0008](0008-public-service-mode.md) | A public service mode: a second image without CGI, everything in the browser, the library from a read-only volume |
| [0009](0009-orientations.md) | A part's orientation is a turn about the vertical axis times one of six tilts |
| [0006](0006-connections.md) | Connections (pins, axles, holes, hinges) come from LDraw data where present, else from a curated table; stud snapping stays as it is |

Template:

```markdown
# NNNN. <Title: the decision as a statement>

Date: YYYY-MM-DD · Status: accepted | superseded by NNNN

## Context
## Decision
## Consequences
```
