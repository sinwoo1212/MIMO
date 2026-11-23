# Design assets

## App icon

Source: Figma node `23:213`, 1024 × 1024.
`figma/app-icon-original.png` preserves the original reference render.
`app-icon.png` preserves the wordmark's pixels, proportions and position, with
the canvas outside the rounded tile filled black for an opaque square icon.
The operating system applies the final corner mask.
`adaptive-icon.png` contains the same white wordmark on transparency, scaled
uniformly to 71.875% and centered on a 1024 × 1024 canvas to keep it within
Android adaptive-icon mask bounds. Its background is configured as black.

The top-level, iOS and legacy Android icon paths plus the Android adaptive
foreground/background are registered in `app.json`. A new native build and
installation are needed to update the home-screen icon; Metro refresh alone
does not replace an installed application's launcher icon.

## Home screen

`figma/*.svg` are unmodified SVG_STRING exports from the mimo. Figma file
`ZsEC2JYsQynzgdq0AedatP`, home node `2:7`.

| Asset | Original node | Dimensions |
| --- | --- | --- |
| logo.svg | 17:223 | 313 × 38 (artwork occupies x=0…116) |
| bell.svg | 2:231 | 22 × 22 |
| search.svg | 2:258 | 21 × 21 |
| plus.svg | 2:277 | 24 × 24 |
| home.svg | I2:233;2:105 | 24 × 24 |
| search-tab.svg | I2:233;2:109 | 24 × 24 |
| save.svg | I2:233;2:114 | 23 × 23 |
| chat.svg | I2:233;2:118 | 24 × 24 |
| user.svg | I2:233;2:122 | 24 × 24 |

The logo is rendered at its native 313 × 38 size inside a 117 × 38 wrapper.
Only the unused transparent part of the header slot is clipped. No paths,
strokes, proportions, or visible artwork are changed. Tab icons use tintColor
to express the required selected state; source files remain unchanged.

Pretendard OTFs are bundled for offline use, copied from the installed
Pretendard font distribution. Pretendard is licensed under SIL OFL 1.1;
see `fonts/OFL.txt`. Upstream: https://github.com/orioncactus/pretendard

Sample photos, profiles, content thumbnails, status bar artwork, and home
indicator are intentionally omitted per the empty-state/safe-area requirements.
