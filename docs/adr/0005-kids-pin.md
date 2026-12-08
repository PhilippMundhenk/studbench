# 0005. The kids mode PIN is a secret that stays on the server; the browser only learns whether one is set

Date: 2026-12-08 · Status: accepted (extends [ADR 0004](0004-shared-model-folder.md))

## Context

Kids mode (#37) is no lock: a grown-up turns it off in the menu, and so can a child. Philipp asked on
#83 for an optional PIN, like Studstash's admin PIN, configurable as `kids.pin` in `config.json` with the
environment override `STUDBENCH_KIDS_PIN`. `config.json` is served to every browser, so a PIN written
there would be readable by anyone, including the child it is meant to hold back. The shared model folder
(ADR 0004) has server writes that a browser-only check would not cover.

## Decision

- **Where the PIN lives.** `kids.pin` in the data folder's `config.json` (never served: only the
  generated `/config.json` is) or `STUDBENCH_KIDS_PIN` (wins, also when empty). The entrypoint writes only a
  salted SHA-256 to `/tmp/studbench/kids.env` (mode 600, read by the CGI scripts), logs nothing, and the
  `/config.json` the browser gets says `"kids": {"pin": "set"}` or `""`. Empty means no PIN: today's behaviour.
- **Checking.** `POST api/kids-pin` (header `X-Studbench: kids-pin`, body `{"pin": "..."}`) answers `200` or `403`.
  After three wrong tries in a row each answer waits one more second (up to five); a right PIN clears the
  count. The browser keeps a typed PIN in memory for five minutes, so a grown-up changing several things is
  asked once; it is never put in storage.
- **What asks for it in the page.** Turning kids mode off, removing a profile, and, from a kids profile,
  switching to a grown-up profile or adding a profile. The question is a small panel with a password field
  and plain words ("That PIN is not right. Try again.").
- **Server writes.** With a PIN set, `api/models` accepts a change of the profile list only with the right
  PIN in the header `X-Studbench-Pin` when it removes a profile, turns kids mode off for one, or adds a profile
  that is not a kids profile. Adding kids profiles and renaming stay free. Models themselves are not
  PIN-protected: a child works in a kids profile and must keep its models.

## Consequences

- A PIN stops a child using the page and anyone using the page's own requests; it is not strong security
  against someone on the network who can guess a short PIN (the delay slows that down, nothing locks out).
  It is a house rule with teeth, like Studstash's, not an access control for the data.
- The PIN is only as private as the container's environment and `/data/config.json`; the latter should not
  be readable by the children's devices (it is not served).
- Without the container (static host) there is no server to check it: the page shows no PIN question
  because `config.json` has no PIN.
