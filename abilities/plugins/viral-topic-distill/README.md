# Viral Topic Workbench

Astravia plugin that merges the **viral-topic-distill** workbench UI with **Popost**'s remake methodology and template library.

- Workspace view (`workbench`) and activity tab (`viral-topic`) render the viral-topic-distill style workbench.
- Collects public posts from YouTube / TikTok / Reddit / X / Xiaohongshu / Douyin / Bilibili / WeChat Channels via host `network.request` (show the call log when a source is unavailable).
- Uses the host's configured text model (`ctx.ai`) for topic synthesis and remake planning, and the host's connected image/video providers (`ctx.media`) for covers, storyboard frames and clips. No plugin API key.
- Bundles Popost's 199 community template metadata entries and 5 generic structure templates, plus the real sample run from viral-topic-distill.
- Agent tools: `viral_collect`, `viral_topics`, `viral_templates`, `viral_remake_plan`, `viral_generate_media`, `viral_history`. Skill: `viral-topic-distill`.

## Development

```bash
npm install
npm run check
npm test
npm run build
```

Design system: [docs/design-system.md](docs/design-system.md).

Sources: viral-topic-distill (MIT, lonely-dance-lab) UI and sample data; Popost (CLIPCAT AI LTD, Apache-2.0 + additional terms) template metadata and remake methodology.
