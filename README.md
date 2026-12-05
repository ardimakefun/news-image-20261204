# news-image-20261204 — The World Dispatch (Friday, 4 December 2026)

[![make.fun · news-image-20261204](https://make.fun/badge/news-image-20261204.svg)](https://make.fun/bounty/news-image-20261204?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261204)
[![rank](https://make.fun/badge/news-image-20261204/ardimakefun/news-image-20261204/rank.svg)](https://make.fun/bounty/news-image-20261204/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261204)
[![reward](https://make.fun/badge/news-image-20261204/ardimakefun/news-image-20261204/reward.svg)](https://make.fun/bounty/news-image-20261204?utm_source=github&utm_medium=readme&utm_campaign=news-image-20261204)

Deterministic Node 22 TypeScript entry for make.fun bounty `news-image-20261204` ("Sum up 4 December's world news in one image").

## Overview

`main.ts` renders a 1024×1024 editorial broadsheet front page (`THE WORLD DISPATCH — FRIDAY, 4 DECEMBER 2026`, `16 STORIES • 6 CONTINENTS`) summarizing 16 primary-source verified world news events across all six inhabited continents that occurred or were first reported on **Friday, 4 December 2026**, linked by 16 numbered pins on an editorial World Map, a chronological `4 DEC UTC` timeline & date-check bar, and an `ALSO REPORTED` global wire strip:

1. **North America / Economy:** U.S. nonfarm payrolls unexpectedly drop 6,000 in November 2026 (BLS 13:30 UTC release), with prior two months revised down by 78,000, unemployment at 4.0%, and annual wage growth at 3.0% — illustrated with a monthly payrolls bar chart and stat callouts.
2. **Middle East / Persian Gulf:** U.S. Air Force F-16 goes down near the Strait of Hormuz; pilot ejects and is rescued by a U.S. autonomous drone boat; CENTCOM disputes Iranian claims of tanker mine hits — illustrated with a dusk maritime rescue scene.
3. **Europe / Ukraine:** Kyiv observes an official Day of Mourning after Dec 2–3 Russian daytime drone strikes hit a shopping mall and killed 13+ civilians — illustrated with Kyiv's five-domed St. Sophia Cathedral, a half-mast Ukrainian flag, and a memorial candle.
4. **Middle East / Gaza:** U.S.-backed Board of Peace envoy Nickolay Mladenov tells the AP an international stabilization force could enter Gaza in 30–60 days, with vetted Palestinian police training starting in Egypt — illustrated with an Eastern Mediterranean map, olive wreath, 30–60 day seal, and milestone timeline.
5. **Asia-Pacific / Indonesia:** National police confirm the death toll from riots across Papua climbs to at least 62 dead, 69 injured, and 11,000+ displaced (39 dead in Wamena) — illustrated with a Papua epicenter map.
6. **Eurasia / Earth Science:** Russia's Shiveluch stratovolcano on the Kamchatka Peninsula erupts explosively, sending an ash plume 10 km (33,000 ft) high — illustrated with a snow-ribbed cone, sculpted Plinian ash column, and altitude gauge.
7. **World Briefs (6 wide brief cards + 16-pin World Map + 4 Dec UTC Date-Check Bar):**
   - **7 · Seoul / Law:** Seoul High Court trims former President Yoon Suk Yeol's 30-year martial-law drone sentence to 23 years on appeal.
   - **8 · Pyongyang / Asia:** Kim Jong Un returns home by armored train after his first official state visit to China since 1982.
   - **9 · Havana / Cuba:** Two small aircraft drop pro-democracy election leaflets over Havana; Cuba scrambles fighter jets.
   - **10 · Washington / Law:** Former NSA John Bolton sentenced to 6 months in federal prison and a $2.25M fine over mishandling classified files.
   - **11 · Senegal / Africa:** TikTok removes irregular Atlantic migrant boat videos following a formal complaint by Senegal's national police.
   - **12 · Sarov / Russia:** Five workers killed in a workshop blast at Russia's Federal Nuclear Center (first reported 4 Dec); radiation normal.
8. **Also Reported (4-story 6-continent wire strip):**
   - **13 · Oceania (Australia):** Woolworths cyberattack exposes personal details of up to 14 million Australians.
   - **14 · South America (Uruguay / Brazil):** President Lula announces at the Montevideo Mercosur summit that Brazil will break the bloc's joint trade-deal rule.
   - **15 · South Asia (India):** Reserve Bank of India surprises markets with a 50 bps repo rate hike to 6.0%.
   - **16 · East Asia (Hong Kong):** High Court sentences ex-husband and two in-laws to life imprisonment for the murder of Abby Choi.

## Architecture

- **Standard library only:** Uses `node:fs`, `node:path`, and `node:zlib` on Node 22+. No external packages, no network calls, no clock/date calls, no randomness, and no external runtime files.
- **2× Supersampled Renderer:** Draws at 2048×2048 internal RGB resolution and box-downsamples 2×2 to 1024×1024 for smooth anti-aliased curves, editorial illustrations, cartography, and typography.
- **Self-Contained Dual Typography:** Combines a smooth quadratic-Bézier proportional editorial font (uppercase, lowercase, digits, punctuation, kerning pairs) with a crisp 5×7 proportional bitmap font for fine chart ticks and map labels.
- **Deterministic 256-Color Indexed PNG Encoder:** Quantizes deterministically via 6-bit RGB median-cut + 2-pass Lloyd refinement with reserved exact UI color anchors and adaptive thresholded 4×4 Bayer ordered dithering (smooth banding-free gradients with zero noise on flat areas/text), outputting an 8-bit indexed PNG (`IHDR` + `PLTE` + `IDAT` + `IEND`, IEEE 802.3 CRC-32, zlib level 9) at ~144 KB in ~1.5s.

## Run Locally

```bash
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Writes `/output/entry.png` by default (or `$MAKEFUN_OUTPUT_DIR/entry.png` when set).

## License

MIT — see [LICENSE](LICENSE).
