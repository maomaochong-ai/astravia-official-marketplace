# Astravia Theme Pack

Color themes, backgrounds and an ornament for Astravia, shipped as manifest data. The package carries
no code: `plugin.json` declares `themes[]` / `backgrounds[]` / `ornaments[]`, the host reads the JSON
files and images directly, and nothing goes through `activate`.

Included palettes:

| Theme id | Label | Sides |
| --- | --- | --- |
| `github` | GitHub | light + dark |
| `nord` | Nord | light + dark |
| `ayu` | Ayu | light + dark |
| `tokyo-night` | Tokyo Night | light + dark |
| `dracula` | Dracula | light + dark |
| `one-dark-pro` | One Dark Pro | light + dark |
| `monokai` | Monokai | light + dark |
| `gruvbox` | Gruvbox | light + dark |
| `high-contrast` | High Contrast | light + dark |
| `christmas` | Winter Christmas | light + dark |

Winter Christmas comes with scenery. The theme, the two backgrounds and the Snow Globe ornament are
all picked separately in Settings → Appearance:

| Id | Label | Kind |
| --- | --- | --- |
| `christmas-eve` | Christmas Eve | cover background for the new-session page, light + dark |
| `christmas-sweater` | Christmas Sweater | tiled texture for the chat page, light + dark |
| `snow-globe` | Snow Globe | ornament |

## Layout

```text
plugin.json      # identity + themes[] / backgrounds[] / ornaments[] (no entry, no moduleFederation)
themes/*.json    # light / dark token subsets
images/          # background and ornament images
art/             # procedural canvas sources that render images/*.webp (not packed), see art/build.mjs
locales/         # %plugin.name%, %plugin.description%, theme/background/ornament labels
ability.json     # marketplace card and detail entry
presentation/    # detail page (English + zh) and its banner image
assets/icon.png  # card and plugin-list icon
```

`presentation/` is the directory `astravia-plugin pack` ships alongside `ability.json`, so a locally
installed build renders the same detail page as the marketplace listing.

## Commands

```bash
npm install
npx astravia-plugin validate   # manifest + theme token check
npx astravia-plugin pack       # release/astravia-theme-pack-<version>.astraviapkg
```

There is no build step and no `dist/`: `npm run build` runs the same validation `pack` does.
Installing a local build: `npx astravia-plugin pack && npx astravia-plugin-cli add .`.

## Theme file rules

- Each file needs at least one of `light` / `dark`; a missing side falls back to Astravia's default palette.
- Tokens follow the host design tokens: `background`, `foreground`, `card`, `cardForeground`, `popover`,
  `popoverForeground`, `primary`, `primaryForeground`, `secondary`, `secondaryForeground`, `muted`,
  `mutedForeground`, `accent`, `accentForeground`, `destructive`, `destructiveForeground`, `border`,
  `input`, `inputBarBg`, `panel`, `ring`, `chart1`…`chart5`, plus `radius` and the `shadow2xs`…`shadow2xl` set.
- Colors must be hex or comma-form `rgb()` / `rgba()`. `oklch()`, `hsl()` and color names are rejected —
  the terminal and the charts parse these values themselves.
- A theme that sets `background` but skips `panel` / `inputBarBg` leaves two visibly unchanged regions.
- In `christmas`, `primary` is red, so `destructive` is orange to keep the two apart.
- `id` is recorded as `<plugin id>/<theme id>` in the user's selection. Renaming an existing id drops
  that user back to the default theme, so ids are stable contract.
- Backgrounds accept `fit: "cover" | "tile"` with optional `tileSize` / `opacity` / `surfaces`; ornaments
  accept `width` and `overlap`. Image paths are packaged relative to the plugin root.

## Limits

Fonts, terminal 16 colors, syntax highlighting and any component replacement are not part of this format.

Only hosts with Plugin API 2.20.0 (Astravia 0.6.50 and later) can install a plugin that has no `entry`
or that ships `backgrounds` / `ornaments`.
