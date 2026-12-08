# 主题与自定义

English: [theming.md](theming.md)

所有文件放在**数据目录**（见 [config.zh-CN.md](config.zh-CN.md)，与 `config.json` 同目录）。均为可选：文件不存在则无影响；文件无效或值被拒绝时忽略并输出一行警告（用 `MMPLAYER_DEBUG=1` 启动可看到应用情况）。修改后需重启。

| 文件 | 作用 |
|---|---|
| `theme.json` | 在当前主题之上覆盖 token（`dg_app_set_tokens`），切换主题/深浅色后仍保留 |
| `user.css` | 额外样式表，APP 层最后加载，优先于内置样式 |
| `themes/<名称>/theme.json` | 完整自定义主题包（可带位图资源），在设置页内置主题之后列出，选择会保存到 `config.json` |

## theme.json

格式同 drawgui 主题：`base`（整数 token：radius/space/size）与 `variants`（必须同时含 `light` 和 `dark`，颜色用 `#RRGGBBAA`）。只写要改的项；出现未知 token 名会导致整个文件被拒绝。`schema_version` 可省略。

```json
{
  "base": { "radius.md": 12, "radius.control": 10 },
  "variants": {
    "light": { "color.primary": "#E91E63FF" },
    "dark":  { "color.primary": "#F48FB1FF" }
  }
}
```

颜色 token 立即生效；整数 token（圆角/间距/尺寸）在创建控件时读取，需**重启**才能完全生效。token 全表见 drawgui `themes/schema.toml`。

## user.css

```css
.accent-btn { border-radius: 8px; }
```

示例见 [`examples/theme/`](../examples/theme/)。

## 稳定的类名（受支持的自定义入口）

| 类名 | 元素 |
|---|---|
| `.app-root`、`.main` | 窗口根 / 主内容区 |
| `.sidebar`、`.nav-head`、`.nav-title`、`.nav-item` | 左侧导航 |
| `.playerbar`、`.bar-sec`、`.bar-lyric`、`.time` | 底部播放栏 |
| `.btn`、`.ghost`、`.accent-btn`、`.chip` | 按钮（普通/扁平/强调/主题芯片） |
| `.search` | 搜索框 |
| `.cover`、`.cover-click`、`.cover-note` | 封面（可点击进入正在播放） |
| `.row-box`、`.track-title`、`.track-sub` | 歌曲列表行 |
| `.group-list`、`.group-row`、`.group-name`、`.group-sub` | 歌手/专辑分组 |
| `.lyr-list`、`.lyr-row`、`.lyr-text`、`.lyr-tr` | 歌词 |
| `.now-title`、`.now-artist` | 正在播放页 |
| `.page-head`、`.page-title`、`.page-sub`、`.section-title` | 页面标题 |
| `.folder-list`、`.folder-row`、`.scan-status` | 设置页 |

其他类名属内部实现，版本间可能变化。`:hover`、`:selected` 等状态选择器用法同 drawgui。

## 自定义主题包

把 drawgui 主题（`theme.json`，格式同 `app/themes/*/theme.json`，可带资源）放入 `<数据目录>/themes/<名称>/`，设置页会以 `<名称>` 列出。
