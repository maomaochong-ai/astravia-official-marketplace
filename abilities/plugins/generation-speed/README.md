# Reply Enhancement

One line under the latest reply: how fast it is writing (tok/s) and which pages this turn read.
Click the line for a details panel with the live trend, first-token latency, call and turn averages,
token counts and a copyable source list. Click a site icon to open that page in your browser.

No account, no key, no configuration. The plugin asks for four permissions and nothing else:
`ui.slot.turn-card` (the footer card), `agent.session.read` (conversation events),
`shell.openExternal` (opening a source) and `network.fetch` (site icons).

## Where the numbers come from

Upstream Vetta's build reads a host-side metrics feed (`useGenerationMetrics`, plugin API `2.12`)
that reports real token counts and live sampling every 250 ms. **Astravia Desktop does not expose
that feed** — neither the vendored SDK `0.3.13` nor the shipped 0.6.29 bundle contains
`GenerationMetricsSnapshot` — so this port derives the same readings from the events the host does
emit, and says so on every number:

| Reading | Source | Honesty |
| --- | --- | --- |
| Live speed | `message-updated` deltas in a rolling 2 s window | estimate, shown with `≈` |
| Output tokens | streamed characters ÷ 4 | estimate, shown with `≈` |
| First-token latency | `turn-start` → first delta / tool-argument token (falls back to the first delta when the host sends no `turn-start`) | measured |
| Generation time | sampled while the phase is generating | excludes tool time |
| Model calls | the first delta, plus each resume after `tool-call-end` | inferred from the event flow |
| Token breakdown (input / cache / output) | not reported by the host | section states it is unavailable |

`src/domain/generation-metrics.ts` is the whole derivation and it is a pure reducer, so the numbers
are tested against event sequences rather than against the UI (`src/test/generation-metrics.test.ts`).
When a future host starts reporting real usage, the snapshot already has `call.usage` and
`estimated` fields to carry it; today `usage` is always `null`.

## When the line does not appear

0.1.0 shipped with a hard dependency on `turn-start`: every `message-updated` was dropped until that
event arrived, so on a host that does not deliver it the card stayed empty forever. 0.1.1 opens a
turn on the first delta instead, and falling back further to `useActiveConversation()` for the
session identity. If the line is still missing, check in this order:

1. The renderer console for `[reply-enhancement] turn card registered` — printed at activation.
   Absent means `ui.slot.turn-card` was not granted (Settings → Abilities → Plugins).
2. Whether an element with `data-astravia-plugin-turn-card` exists below the message list. Absent
   means the host did not mount the card (conversation scenario unknown, or a view that disables
   plugin tabs).
3. The line itself is hidden on purpose while there is no generation yet; it appears from the first
   streamed character, and shows `Waiting…` between send and the first token.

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
