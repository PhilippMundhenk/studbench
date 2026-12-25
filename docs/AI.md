# Design with AI: the chat assistant

*Design with AI* (#148) is a chat panel in Studbench: you write "build a small red house with a door" or
"make it two studs wider", and an AI builds it brick by brick while you watch the model in the app. It
uses the same tools as the [MCP server](MCP.md) (search parts, place, move, turn, remove, describe,
render, export), so it follows the app's snap and collision rules and builds in the shared model folder.

It is optional and off by default. The panel shows only when the app's container can reach the chat
of the `-mcp` image and the person is a grown-up (see [Kids profiles](#kids-profiles)).

## How it fits together

```text
browser ──api/ai-chat──▶ app container (lighttpd, CGI) ──/chat + token──▶ -mcp container ──▶ AI provider
   ▲                                                                         │
   └──────────── live reload of the open model (api/models) ◀── shared /data/models ◀┘
```

- The **browser** sends your message, the profile and the name of the model open in the app to
  `api/ai-chat` on the app's own address, and shows the answer as it streams in: the AI's words, each
  tool it uses with ✓ or ✗, and any error in plain words.
- The **app's container** (the small static image, no Node) passes the request on to the chat of the
  `-mcp` image with the MCP server's bearer token. It also checks the grown-ups' PIN for changes to the
  settings. The token never reaches the browser.
- The **`-mcp` container** calls the AI provider with the MCP tools as tool definitions, runs the tool
  calls against the open model and saves every change at once. It holds the provider's key.
- The **model** shows the changes by live reload (`ai.liveReload`); without live reload the app reads
  the model again when the answer is complete. A model the AI starts opens in the app by itself.

A chat keeps its messages and its open model for 30 minutes after the last message; *New chat* starts
over. *Stop* ends the current answer.

## Providers

| Provider | `chat.provider` | Endpoint (default) | Models | Key |
| --- | --- | --- | --- | --- |
| Anthropic Messages API | `anthropic` | `https://api.anthropic.com` | [Anthropic's list of models](https://platform.claude.com/docs/en/about-claude/models/overview) | needed (your API key) |
| OpenAI-compatible chat completions | `openai` | `https://api.openai.com/v1` | [OpenAI's list of models](https://platform.openai.com/docs/models), [Ollama's library](https://ollama.com/search), or your server's own list | only if the endpoint wants one |

Studbench names no model and has no default: set `chat.model` to a model of your provider that supports
tool use. Until a model is set, the panel says so and links the provider's list.

For a local model, run [Ollama](https://ollama.com/) (or any server with an OpenAI-compatible
`/v1/chat/completions` and tool calls) and set the endpoint to its `/v1` address, for example
`http://ollama:11434/v1`, and a model from [Ollama's library](https://ollama.com/search) that supports
tools. Small models build less reliably than large ones; the tools refuse impossible placements in plain words, so a
model can correct itself.

Anthropic requests use API version `2026-10-21` and the model's own thinking defaults; the answer is
passed back unchanged with every tool result, as the API requires. Pictures from the `render` tool go to Anthropic as images; OpenAI-compatible tool
messages carry text only, so a picture is left out there with a note.

## Setting it up

```yaml
services:
  studbench:
    image: ghcr.io/philippmundhenk/studbench:latest
    ports: ["8080:8080"]
    volumes: ["./data:/data"]
    environment:
      STUDBENCH_AI_LIVE_RELOAD: "true"                     # the model follows the AI's changes
      STUDBENCH_CHAT_SERVER: "http://studbench-mcp:8090"   # where this container reaches the chat
      STUDBENCH_MCP_TOKEN: "a-long-random-secret"          # the same token as below
  studbench-mcp:
    image: ghcr.io/philippmundhenk/studbench:latest-mcp
    volumes: ["./data:/data"]
    environment:
      STUDBENCH_MCP_TOKEN: "a-long-random-secret"
      # optional here: a grown-up can also set provider, model and key in the app
      # STUDBENCH_CHAT_MODEL: "a model from your provider's list"
      # STUDBENCH_CHAT_KEY: "your-api-key"
```

The `-mcp` container needs no published port for the chat: the app's container reaches it on the
compose network. Both read `/data/config.json`, so instead of the variables you can write the token
(`mcp.token`) and the chat's address (`chat.server`) there once.

Then open *Tools → Design with AI*. Until a provider is set up the panel opens its settings.

## Settings

The `chat` section of `/data/config.json`, then the environment (it wins). The page never gets this
section; it learns only whether a key is set.

| Variable | `config.json` key | Read by | Default | Meaning |
| --- | --- | --- | --- | --- |
| `STUDBENCH_CHAT_SERVER` | `chat.server` | app image | empty (chat off) | the address of the `-mcp` container as the app's container reaches it, e.g. `http://studbench-mcp:8090` |
| `STUDBENCH_MCP_TOKEN` | `mcp.token` | both | empty | the MCP server's bearer token; the app's container sends it with every chat request |
| `STUDBENCH_CHAT_PROVIDER` | `chat.provider` | `-mcp` image | `anthropic` | `anthropic` or `openai` (OpenAI-compatible) |
| `STUDBENCH_CHAT_ENDPOINT` | `chat.endpoint` | `-mcp` image | the provider's | the API's base address (`…/v1/messages` and `…/chat/completions` are added) |
| `STUDBENCH_CHAT_MODEL` | `chat.model` | `-mcp` image | empty (required) | the model, as the provider names it (see the provider's list of models above) |
| `STUDBENCH_CHAT_KEY` | `chat.key` | `-mcp` image | empty | the provider's API key; secret: never logged, never sent to the browser |
| `STUDBENCH_CHAT_MAX_STEPS` | `chat.maxSteps` | `-mcp` image | `25` | at most this many requests to the provider per message |
| `STUDBENCH_AI_KIDS` | `ai.kids` | app image | `false` | `true`: kids profiles get the chat too |

In the app, a grown-up can change provider, endpoint, model and key under *Settings* in the panel; with
a kids PIN set, saving needs the PIN (checked by the app's container). A setting that comes from the
environment is shown but cannot be changed there. The key field stays empty: a typed key replaces the
saved one, *Remove the saved key* deletes it. The `-mcp` container writes the changes into the `chat`
section of `/data/config.json` (mode 600, the rest of the file unchanged).

## Kids profiles

All AI features are for grown-ups (Philipp, 2026-12-10). In a kids profile the panel is not shown
unless `ai.kids` allows it; a grown-up can allow it for one browser in the menu (*AI changes show live
in kids profiles*, which needs the kids PIN when one is set and appears with `ai.liveReload`).
Changing the chat's settings always needs the PIN when one is set.

## What is sent where

- **Browser → app container → `-mcp` container:** your message, the profile's id and the name of the
  model open in the app. Nothing else from the browser.
- **`-mcp` container → AI provider:** your messages, the tools' descriptions, and what the tools give
  back: LDraw part numbers, names, sizes and colours (the LDraw parts library, CC BY 2.0 and CC BY 4.0),
  the parts list, and pictures of the model being built. The key goes only into the request's header.
- **Never sent:** anything from Rebrickable (no id map, no Rebrickable part or colour numbers; see
  [SOURCES.md](SOURCES.md#ai-and-mcp)), the kids PIN, the MCP token.
- **Written:** the model in `/data/models/<profile>/` (and exports there), the chat settings in
  `/data/config.json`.
- The provider's own terms and privacy rules apply to what it receives; a local model (Ollama) keeps
  everything in your network.

The panel says this in short; its settings say it in full.

## Safety

- The chat endpoints (`/chat/status`, `/chat/settings`, `/chat`) are on the `-mcp` container's port
  behind the same bearer token as `/mcp`; the browser only ever talks to `api/ai-chat` of the app's
  container. `api/ai-chat` needs the header `X-Studbench: ai-chat` for every write, so a form on another
  site cannot use it.
- Anyone who can open Studbench in your network can use the chat, which spends your provider's credit.
  Use a key with a spending limit, or a local model.
- A message is at most 4000 characters, a request at most 64 kB; at most 16 chats at once.
