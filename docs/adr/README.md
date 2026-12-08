# Architecture decision records

| # | Decision |
| --- | --- |
| [0001](0001-static-app-three-ldraw.md) | Studbench is a static app with three.js and LDrawLoader; the LDraw library comes on demand |
| [0002](0002-ldraw-download-cgi.md) | The container downloads the parts library through two CGI shell scripts; the browser can open complete.zip instead |
| [0003](0003-instancing-cache-spatial-hash.md) | Large models: parts are drawn as instances per part and colour, the library is cached in IndexedDB, collisions use a spatial hash |

Template:

```markdown
# NNNN. <Title: the decision as a statement>

Date: YYYY-MM-DD · Status: accepted | superseded by NNNN

## Context
## Decision
## Consequences
```
