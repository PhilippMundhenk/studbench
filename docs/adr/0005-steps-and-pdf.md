# 0005. Building steps are a step number per part, saved as `0 STEP`; the instructions PDF is made in the browser with jsPDF

Date: 2026-12-08 · Status: accepted

## Context

Building instructions (#44) need steps that survive saving and opening, that other LDraw programs
(LDView, LeoCAD, LPub3D) understand, and that the user can change. They also need printable pages.
The app has no build step and no server code beyond two CGI scripts (ADR 0001, 0002), and GPL tools
such as LPub3D may inspire the layout but not lend code.

## Decision

- **A step number per part** (`step` in model.js, optional). Changing steps is an ordinary model change,
  so undo, autosave and the scene need nothing new. Parts without a number (a file without steps, parts
  placed later) follow in automatic steps from the build order (`steps.js`: a new step per level, at most
  six parts). Opening the instructions writes the numbers into the model (one undo step).
- **`0 STEP` in files.** A model with steps is written step by step with `0 STEP` between the steps. In
  an `.mpd` the groups are submodels in their own files, so plain `0 STEP` lines there cannot say where
  their steps belong in the whole model; every step block is marked `0 !STUDBENCH STEP n`, a meta line
  other programs ignore. Reading counts `0 STEP` and `0 ROTSTEP` (and uses the marks when there are
  any); a file with one step gives parts without numbers.
- **The PDF in the browser with jsPDF** (MIT, 4.2.1, vendored, about 420 KB, loaded as a classic script
  only when a PDF is made). The pictures are captures of the view per step (scene.js `capture`) and the
  palette's part pictures. pdf-lib (MIT) was the alternative; jsPDF draws text and images with less code
  and has a single-file build that needs no import map.

## Consequences

- Steps go wherever the model goes (files, the browser's copy, undo) without a second data structure.
- A step is a set of parts, not a camera angle or a callout: the booklet uses one view of the whole model.
  Rotation steps (`ROTSTEP`) are read as plain steps.
- Submodels from other editors keep their steps in reading order; they are not built as separate
  sub-assemblies with their own pages.
- The PDF holds PNG pictures of the view size; a model of many steps makes a file of a few MB.
