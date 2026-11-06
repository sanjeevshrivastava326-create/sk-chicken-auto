# SK Chicken brand tokens

Source: `public/brand/sk-chicken-logo.jpg` (supplied by the owner; 512 × 382 JPEG on a cream background). Colours were measured by sampling every pixel and grouping similar colours, ignoring the background. The logo itself is never recoloured, stretched or redrawn.

## Measured brand colours

| Role in logo                         | Measured                       | Token (exact brand)     |
| ------------------------------------ | ------------------------------ | ----------------------- |
| SK monogram, rooster comb (primary)  | #B4482F (with #A84830 shading) | `--brand-red` #B4482F   |
| Monogram accent, feather (secondary) | #C0843C                        | `--brand-ochre` #C0843C |
| CHICKEN wordmark, arc text, ring     | #303024                        | `--brand-ink` #303024   |
| Background                           | #FCFCF0                        | `--brand-cream` #FCFCF0 |

Typeface: the wordmark is a heavy, slightly condensed hand-drawn display sans with rounded corners, and the arc text a light tracked sans. Neither is a standard web font; the UI uses a neutral sans (Geist) and leaves the display style to the logo.

## Accessible pairs (WCAG 2.2, computed)

| Use                               | Foreground | Background | Ratio | Result                                       |
| --------------------------------- | ---------- | ---------- | ----- | -------------------------------------------- |
| Accent text, light theme          | #B4482F    | #FFFFFF    | 5.37  | AA                                           |
| Accent text on cream              | #B4482F    | #FCFCF0    | 5.20  | AA                                           |
| Primary button, light             | #FFFFFF    | #B4482F    | 5.37  | AA                                           |
| Deeper accent (hover, small text) | #9C3A24    | #FFFFFF    | 6.90  | AA                                           |
| Ochre as text                     | #C0843C    | #FFFFFF    | 3.18  | **Fails**; decorative and large display only |
| Ochre-derived text                | #8A5A1F    | #FFFFFF    | 5.89  | AA                                           |
| Brand ink text                    | #303024    | #FCFCF0    | 12.91 | AAA                                          |
| Brand red on dark                 | #B4482F    | #12100D    | 3.54  | **Fails** for text; decorative only in dark  |
| Dark-theme accent (derived)       | #E0765C    | #12100D    | 6.25  | AA                                           |
| Dark-theme ochre (derived)        | #E9A55A    | #12100D    | 9.04  | AAA                                          |

Rules: brick red is the single accent (primary buttons, selected state, focus ring, key chart series). Ochre is a secondary chart and highlight colour, never text on light. Semantic success, warning, danger and info stay separate from the brand red so that "danger" is never confused with the brand: danger moves to a cooler crimson (#C0263A light / #FF6B7D dark), with icons and labels so colour is never the only signal.

## Logo usage

- One `Logo` component chooses the variant per theme.
- **Light theme:** the supplied badge on its own cream tile.
- **Dark theme:** the supplied file has a cream background and no dark or white variant; until one is supplied it is placed on a cream tile with clear space. A transparent PNG or SVG, a mark-only version and a white version are requested from the owner.
- Favicon and app icons (16, 32, 180, 192, 512 px) are generated from the supplied file by cropping the square badge, without redrawing.
