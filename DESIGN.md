# XHRScribe design contract

XHRScribe is a tool people keep open beside the page they are testing. It should read like an instrument: quiet, dense, legible, with one obvious next step.

`src/designTokens.ts` holds every raw value. `src/theme.ts` and `src/themeComponents.ts` turn those values into the MUI theme. Components use theme keys or import from the tokens file; they never contain hex colours or one-off pixel sizes.

## Colour

The palette is a green-tinted neutral base with one teal accent. Light and dark are separate designs, and the panel follows the system setting.

| Token | Light | Dark | Use |
|---|---|---|---|
| `canvas` | `#F5F8F7` | `#0F1615` | Page background |
| `surface` | `#FFFFFF` | `#17201F` | Bars, menus, dialogs |
| `raised` | `#EBF1EF` | `#202B2A` | Code, grouped notes |
| `ink` | `#15211F` | `#E4ECEA` | Text |
| `inkMuted` | `#4C5F5B` | `#A3B4B0` | Secondary text |
| `controlLine` | `#768985` | `#768985` | Input and checkbox borders |
| `accent` | `#1C6B69` | `#62BFBA` | Primary action, selection, focus |
| `success` | `#1B6B45` | `#6FC698` | Passed, 2xx |
| `warning` | `#7F4F00` | `#E5B45E` | Needs attention, 4xx |
| `error` | `#AE332B` | `#F1968D` | Failed, 5xx, recording, destructive |
| `info` | `#28617F` | `#82BDD8` | Neutral notice |

- The accent marks the primary action, the current selection and focus. It is not used on labels or decoration.
- Status is always written in words or numbers too. Colour only supports it.
- Text holds 4.5:1 and control boundaries hold 3:1 on every surface. `src/__tests__/designTokens.test.ts` measures both.
- `hairline` separates rows. It is too faint to be the only edge of a control.

## Type

The interface uses the system sans font, and the system mono font for code, URLs and methods. No font is downloaded.

The scale is 11, 13, 16, 19, 23 and 28px (13px base, ratio 1.2). Weights are 400 and 600. Body line height is 1.5, large headings tighten to between -0.02em and -0.03em, and numbers in lists and timers use tabular figures.

## Space, shape and depth

- Spacing is in steps of 8px, with 4px inside a component.
- Radius is 4px for small parts, 8px for controls and 12px for dialogs.
- Click targets are at least 32px, main actions are 40px and the in-page button is 44px.
- Prose stops at 440px, about 70 characters.
- Rows and sections are separated by space and hairlines. Only overlays cast a shadow, and it is tinted.
- Breakpoints are 480, 768, 1024 and 1440px. Everything must work at 320px.

## Motion

Transitions take 200ms and only explain a change of state. Nothing loops except a progress indicator. `prefers-reduced-motion` turns transitions off.

## Patterns

| Job | Use |
|---|---|
| Main action | One contained button per view, in the sticky bottom bar where the view scrolls |
| Nothing to show | `EmptyState`: what belongs here and how to add it |
| Loading a list | Skeleton rows in the final layout |
| Optional detail | `Disclosure` |
| Destructive or costly step | `useConfirm`, with a button that names the action |
| Code | `CodePane` or `CodeBlock` |
| Method and status | `MethodLabel` and `StatusCode` |
| One of a long or loaded list | `Autocomplete`, so it can be searched |
| One of a few | Radio buttons |
| Any of several | Checkboxes. No switches: settings are saved explicitly |
| Invalid input | Message directly under the field, saying how to fix it |

Icons are MUI outlined icons. An icon-only button always has a tooltip and an accessible name.

## Not allowed

- Gradients, glows, glass, or coloured stripes on the edge of a box
- Emoji, sparkle, robot or rocket icons
- Pill labels above headings, or dots and badges that carry no state
- Blinking or pulsing indicators
- Rows of equal cards, or cards inside cards
- Figures the tool did not measure
- "Empower", "Unlock", "Supercharge", "Seamless", "Elevate"

## Accepted deviations

- Section gaps inside the panel are 24 to 32px, not 48px or more. At 580px wide, larger gaps push the main action out of view. The user guide and privacy page use 48px.
- The mobile thumb-zone rule doesn't apply: Chrome extensions run on desktop. Main actions still sit at the bottom of the panel.
