# SK Chicken brand (Emerald & Yolk, 29 Nov 2026)

The owner asked for a new, premium identity ("logo and colours as you wish").

## Mark
`public/brand/sk-mark.svg`: an emerald egg-shaped hen head, red comb, yolk
beak and wattle, with a hand-drawn "SK" monogram. Icons in
`public/brand/icons/` (16/32/180/192/512 and maskable-512) and
`public/brand/sk-mark-512.png` (bill picture, PDFs) are generated from it.
`src/ui/animated-mark.tsx` is the same mark, animated on Sign in.

## Colours
| Token | Hex | Use |
| --- | --- | --- |
| Emerald | #0E5A43 | primary buttons, active states, totals |
| Forest | #0A2E24 | sidebar, Today card, sign-in, bill bands |
| Yolk | #F4B126 | highlights on dark only (labels, total amount) |
| Comb red | #C8402B | dues and warnings only |
| Shell | #F2F4EF | page background |
| Ink | #14211B | text |

Emerald on white is 7.9:1 (AAA). Yolk is never text on light backgrounds.

## Type
Anek Latin (Ek Type), heavy and narrow, for headings and every rupee figure;
Geist for body text.

## Motion
Today: the card rises and the sales figure rolls in digit by digit (CSS only).
Sign in: the mark draws itself. Screens ease in on open; buttons press in;
the bottom tab pill slides. All of it is off with "reduce motion".
