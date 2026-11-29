# Reply Enhancement

One line under the latest reply: how fast it is writing (tok/s) and which pages this turn read.
Click the line for a details panel with the live trend, first-token latency, call and turn averages,
token counts and a copyable source list. Click a site icon to open that page in your browser.

No account, no key, no configuration. The plugin asks for four permissions and nothing else:
`ui.slot.turn-card` (the footer card), `agent.session.read` (conversation events),
`shell.openExternal` (opening a source) and `network.fetch` (site icons).

## Where the numbers come from

The numbers come from Astravia's own session event stream. `window.astravia.session.subscribe(sessionId, …)`
delivers the same `SessionEvent`s the renderer uses, including `usage.update` (input / output / cacheRead /
cacheWrite and the exact model), `model.request.started` (turnId + modelCallIndex), `conversation.turn.*`
and `tool.end`. The plugin subscribes to that stream directly, so what it shows are provider-reported
counts, not estimates:

| Reading | Source | Honesty |
| --- | --- | --- |
| Token breakdown (input / cache read / cache write / output) | provider `usage`, taken from the first carrier that arrives: `usage.update`, the committed assistant `conversation.message.appended`, or the model stream's `done` | provider-reported, real |
| Output tokens, turn total | sum of each call's `usage.output` | real |
| Model calls | `model.request.started.modelCallIndex` | real turn identity |
| First-token latency | turn start → first `thinking_delta` / `text_delta` | measured |
| Generation time | sampled while the phase is generating | excludes tool time |
| Live speed (last 2 s) | `text_delta` characters ÷ 4 in a rolling window | estimate, shown with `≈` |

Which carrier arrives depends on the host build and on the conversation shape: `usage.update` is a telemetry
summary that some sessions never emit, while the committed assistant message and the `done` event are
needed by the renderer itself, so they are always in the stream. All three are normalized into one
`usage` input (`session-feed.ts`), so the breakdown fills in whichever one shows up first.

Two further fallbacks keep the line alive where that IPC is unavailable at all: the plugin SDK's
conversation events (phase and boundaries only) and, last, the growing reply text. Anything derived from
an estimate is marked `estimated` and rendered with `≈`; the moment a real `usage` arrives the estimates
are replaced and the dialog stops showing the estimate note.

`src/features/turn-summary/services/session-feed.ts` normalizes the host events;
`src/features/turn-summary/services/generation-metrics.ts` is the pure reducer, tested against event
sequences (`src/test/generation-metrics.test.ts`, `src/test/session-feed.test.ts`).
`src/domain/` holds only what is host-agnostic: the readout state machine and link extraction.

A turn ends from whichever signal arrives first: the host's own boundary (`conversation.turn.*` /
`turn-end`), the next user message, or an idle timeout. Two windows, because the phases differ:
**2 s** while the reply/thinking is streaming (`SETTLE_AFTER_MS`) and **3 min** in the tool phases
(`TOOL_IDLE_SETTLE_MS`) — a tool may legitimately run long, but a `tool-call-start` whose `end` the
host never sends must not leave the row saying `Running tools` forever.

Two implementation details are load-bearing and easy to regress:

- **Re-observing an unchanged reply is not activity.** The footer re-renders on every delta and the
  plugin reads the reply text each time; refreshing the idle clock there means the turn never settles
  and the row stays on `Waiting…` permanently.
- **A running turn always carries a `call`.** Upstream's host hands the plugin a call object from the
  start of the turn (empty fields, filled later), which is why its dialog always has structure. This
  port now does the same, so the dialog shows tiles with `—` instead of an empty box.

When the card mounts mid-turn (plugin reload, switching back into a live reply), the text that already
exists is counted once as produced tokens (`countExisting`), so the row appears immediately instead of
waiting for the next chunk.
host never closed.

## When the line does not appear

Two defects were fixed on the way to 0.2.0, both about the line vanishing:

- Once a turn was running, the row required a finished `call` object; during long thinking phases (and
  in turns where the host sends no `turn-start`) there was none, so the row disappeared. It now renders
  for the whole turn — `Waiting…`, the phase, then the numbers — and keeps the settled numbers after
  the turn ends.
- Closing and reopening a conversation cleared the reading. The store now survives the card being
  remounted (it lives in module scope, the host mounts the card per turn).

If the line is still missing, check in this order:

1. The renderer console for `[reply-enhancement] turn card registered` — printed at activation.
   Absent means `ui.slot.turn-card` was not granted (Settings → Abilities → Plugins).
2. Whether an element with `data-astravia-plugin-turn-card` exists below the message list. Absent
   means the host did not mount the card (conversation scenario unknown, or a view that disables it).
3. Which source is live: `usage.update` (real numbers), SDK events, or the reply-text fallback. All
   three end in the same readout; if none arrives the line stays on `Waiting…` for that turn.

Speed never reads your prompts: it counts the text the model streams back. Sources come from links
in that reply plus URLs the turn's tools opened.

## Files

```text
src/
  index.tsx                          activation: turn card + conversation events
  domain/
    generation-metrics.ts            pure reducer: events → snapshot
    generation-metrics-store.ts      store + 250 ms clock while a turn runs
    speed-readout.ts                 snapshot → one readout state
    turn-sources.ts                  link extraction and merge
  features/
    turn-summary/                    the HUD line and its speed history
    speed-details/                   the dialog's speed tab
    turn-sources/                    source chips, list, favicon resolver
    hud-details/                     the dialog shell (host UI kit)
  shared/                            formatters, site favicon
```

## Development

```bash
npm install
npm run check     # tsc --noEmit
npm run test      # vitest
npm run build     # vite build → release/*.astraviapkg
```

The packaged artifact is produced by CI; `dist/` and `release/` stay out of Git.

## Not carried over

- Real token accounting and the cache-hit split — the host does not report them.
- The upstream "team conversations are hidden" rule: this port keys on whether a conversation is
  active, so it appears wherever the host fires turn events.
