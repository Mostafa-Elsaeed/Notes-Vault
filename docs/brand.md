# Quanta: identity

![Quanta](quanta.svg)

**Quanta** *The networked note architecture.* Self-hosted, connected, extensible.

| | Colour | Use |
| --- | --- | --- |
| Cyan | `#00F0FF` | Start of the gradient. Never for text. |
| Indigo | `#5C7CFA` | Middle of the gradient, lines between notes |
| Violet | `#8B5CF6` | End of the gradient, buttons and links (each user can choose another accent colour) |
| Night | `#10131B` | Background of the dark theme; panels `#181C27`, borders `#2A3040` |
| Day | `#FFFFFF` | Background of the light theme; panels `#F4F6FB`, borders `#DDE2EE` |

- **Mark:** a hexagon of six interlaced ribbons, and the tail of the Q. Use it as it is: not in one colour (but for Android's themed icons), not turned.
- **App icon:** the mark on a dark tile.
- **Motif:** connected dots on a grid, for empty screens and the pages before signing in, never behind a note.
- **Headings** of the sign-in, sign-up and setup pages: Wix Madefor Display (`frontend/src/fonts`, SIL Open Font License). Everything else uses the system's font.
- **In the app:** the gradient marks the active tab; the mark is on the sign-in, loading and empty screens, next to the vault's name, and at the end of public notes.

All pictures come from one drawing: `python3 docs/logo.py` writes the SVG files and the Android icon. The PNG files and
`favicon.ico` are renderings of `icon.svg` and `app-icon.svg`.
