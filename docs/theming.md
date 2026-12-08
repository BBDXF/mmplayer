# Theming / customisation

中文: [theming.zh-CN.md](theming.zh-CN.md)

All files live in the **data directory** (see [config.md](config.md); next to `config.json`). Every file is optional; a missing file does nothing, and an invalid file or rejected value is ignored with one warning line (run with `MMPLAYER_DEBUG=1` to see what was applied). Restart the app after editing.

| File | Purpose |
|---|---|
| `theme.json` | Token overrides on top of the selected theme (`dg_app_set_tokens`). Survives theme/light-dark switches. |
| `user.css` | Extra stylesheet, loaded last at the APP layer, so your rules win over the built-in look. |
| `themes/<name>/theme.json` | A full custom theme pack (may ship bitmap resources). Listed in Settings after the built-in themes; the choice is saved in `config.json`. |

## theme.json

Same shape as a drawgui theme: `base` (integer tokens: radius/space/size) and `variants` with **both** `light` and `dark` (colours as `#RRGGBBAA`). Only list what you change; unknown token names reject the whole file. `schema_version` is optional.

```json
{
  "base": { "radius.md": 12, "radius.control": 10 },
  "variants": {
    "light": { "color.primary": "#E91E63FF" },
    "dark":  { "color.primary": "#F48FB1FF" }
  }
}
```

Colour tokens apply immediately; integer tokens (radius / space / size) are read when widgets are created, so **restart** to fully apply them. Full token list: drawgui `themes/schema.toml`.

## user.css

```css
.accent-btn { border-radius: 8px; }
```

A sample of both files is in [`examples/theme/`](../examples/theme/).

## Stable class names (supported hooks)

| Class | Element |
|---|---|
| `.app-root`, `.main` | window root / main content area |
| `.sidebar`, `.nav-head`, `.nav-title`, `.nav-item` | left navigation |
| `.playerbar`, `.bar-sec`, `.bar-lyric`, `.time` | bottom player bar |
| `.btn`, `.ghost`, `.accent-btn`, `.chip` | buttons (normal / flat / accent / theme chip) |
| `.search` | search box |
| `.cover`, `.cover-click`, `.cover-note` | cover art (clickable → now playing) |
| `.row-box`, `.track-title`, `.track-sub` | song list rows |
| `.group-list`, `.group-row`, `.group-name`, `.group-sub` | artist/album groups |
| `.lyr-list`, `.lyr-row`, `.lyr-text`, `.lyr-tr` | lyrics |
| `.now-title`, `.now-artist` | now-playing page |
| `.page-head`, `.page-title`, `.page-sub`, `.section-title` | page headers |
| `.folder-list`, `.folder-row`, `.scan-status` | settings page |

Other classes are internal and may change between versions. State selectors such as `:hover`, `:selected` work as in drawgui.

## Custom theme packs

Put a drawgui theme (`theme.json`, same format as `app/themes/*/theme.json`, plus optional resources) in `<dataDir>/themes/<name>/`. It appears in Settings as `<name>`.
