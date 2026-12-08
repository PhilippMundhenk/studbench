# jsPDF (vendored)

[jsPDF](https://github.com/parallax/jsPDF) 4.2.1 (npm package `jspdf`, MIT, see `LICENSE`). It makes
the PDF of the building instructions (#44) in the browser and is served from here, never from a CDN.

File: `jspdf.umd.min.js` from `dist/`, unchanged. The UMD build bundles its dependencies and sets
`globalThis.jspdf`; `instructions-pdf.js` loads it as a classic script only when a PDF is made.

Update with `sh tools/vendor-jspdf.sh <version>` (see `docs/DEVELOPMENT.md`).
