# Onboarding assets

Source file: `ZsEC2JYsQynzgdq0AedatP`.

| File | Figma node | Usage |
| --- | --- | --- |
| welcome-logo.svg | 31:233 | Original white vector; root 282 × 106, including transparent margins |
| splash-logo.svg | 46:363 | Original splash vector; root 175 × 48, including stroke bounds outside the 171.16 × 47.74 Figma frame |
| brand-logo.svg | 18:1168 | Original black vector; 120 × 38 |
| back.svg | 34:266 | Back chevron; 24 × 24 |
| cafe.jpg | I2:206;2:1259 | Original JPEG image fill bytes for place card |
| beach.jpg | 2:1264 | Original JPEG image fill bytes for memories card |

SVG_STRING exports are saved without changing paths or root dimensions.
Photos were obtained through Figma's image-fill getBytesAsync API and are
displayed at the design's 106px height, cover crop, and 16px corner radius.
No full-screen reference screenshot is used as a UI implementation asset.

The Expo native splash plugin explicitly uses `../native-splash-transparent.png`
(1 × 1, alpha 0). This creates Android's required `splashscreen_logo` drawable
without showing a second logo before the React splash reveal. Omitting the
image can leave the splash theme referencing a missing drawable.
