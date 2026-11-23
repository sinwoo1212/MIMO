# Design assets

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
