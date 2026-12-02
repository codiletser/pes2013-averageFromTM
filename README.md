# pes2013-averageFromTM

**Overall Pro Evolution Soccer** is a Tampermonkey userscript that adds a **PES** column to Transfermarkt with an estimated *overall* rating for each player, meant for older PES games (PES 2013 in particular). It uses only the player's **market value** and **age**.

Author: codiletser · License: see [`LICENSE`](LICENSE)

---

## What is it for?

When you build updated squads for an older PES game (editing players, option files, etc.) you need a reference for how good each player is **today**. Transfermarkt does not publish an overall rating, but it does publish market values, which correlate strongly with real-world level. This script turns that value (plus age) into a number on the PES scale, right on the page, so you can:

- see the reference rating of a whole squad or national team at a glance;
- sort the table by that rating (click the **PES** header);
- use the number as a target when adjusting a player's attributes in the game (raise or lower skills until the in-game OVA matches).

It is an **estimate**, not official data from Konami or EA. The typical error is about 2 rating points (see [Accuracy and limits](#accuracy-and-limits)).

## Installation

1. Install the [Tampermonkey](https://www.tampermonkey.net/) extension in your browser. In recent versions of Chrome you also have to turn on **"Allow user scripts"** in the extension's details page.
2. Open this link and click *Install*:
   **https://raw.githubusercontent.com/codiletser/pes2013-averageFromTM/main/pes2013-overall.user.js**
3. Browse Transfermarkt. The script updates itself whenever a new version is published here.

If you had version 1.3 installed, this version replaces it (same script name and namespace).

## What it shows

| Transfermarkt page | Result |
|---|---|
| Club squad (normal and detailed view) | **PES** column at the end of the table |
| National team squad (normal and detailed view) | **PES** column |
| Advanced player search | **PES** column |
| Single player profile | **PES xx** badge next to the market value |

- **Sorting:** click the *PES* header. The first click sorts high to low (▼) and later clicks toggle (▲). It only sorts the rows currently shown (for example, the 25 results on one page of the search).
- **Tooltip:** hover over a number to see the estimated EA OVR, the value and the age that were used.
- **Player with no market value:** shows **50** in grey italics (that is the floor, not real data).
- **Colours:** ≥ 95 red · 90–94 orange · 85–89 dark yellow · 80–84 yellow · 75–79 yellow-green · 70–74 light green · 65–69 faint green · < 65 no colour.
- If Transfermarkt reloads the table (filters, sorting by its own columns), the column is inserted again automatically.
- It works on any `www.transfermarkt.*` domain and reads columns by their header text, not by position.

## The formula

Let $V$ be the market value in euros and $E$ the age in years. Three helper variables are computed:

$$
lv = \log_{10}(V) - 6, \qquad a = \frac{E - 25}{5}, \qquad h = \max(0,\; lv - 1.5)
$$

The estimated **EA-scale OVR** is:

$$
\begin{aligned}
\widehat{OVR} = {} & 66.913 + 7.822\,lv + 0.436\,lv^{2} \\
& + 3.042\,a + 0.272\,a^{2} + 0.780\,lv\cdot a \\
& + 5.445\,h - 4.231\,h\cdot a
\end{aligned}
$$

It is converted to the **PES scale** with:

$$
PES = \operatorname{round}\!\left(\frac{\widehat{OVR} - 45}{50}\cdot 49 + 50\right)
$$

This maps OVR 45 to 50 and OVR 95 to 99. The result is **not capped at 99** on purpose, because in PES 2013 some players go above it.

<details>
<summary>Same formula as plain text (in case your viewer does not render LaTeX)</summary>

```text
lv  = log10(V) - 6
a   = (E - 25) / 5
h   = max(0, lv - 1.5)

OVR = 66.913 + 7.822*lv + 0.436*lv^2
    + 3.042*a + 0.272*a^2 + 0.780*lv*a
    + 5.445*h - 4.231*h*a

PES = round((OVR - 45) / 50 * 49 + 50)
```

</details>

**Limits applied before calculating:** minimum value 25,000 € (anything lower is treated as 25,000), age clamped to 16–42, minimum OVR 45. A player with no market value gets OVR 45 (PES 50).

### Examples

| Value | Age | Estimated EA OVR | PES |
|---:|---:|---:|---:|
| €25k | 25 | 55.5 | 60 |
| €300k | 30 | 65.8 | 70 |
| €1m | 22 | 65.2 | 70 |
| €5m | 19 | 68.7 | 73 |
| €15m | 34 | 84.7 | 89 |
| €30m | 21 | 76.2 | 81 |
| €100m | 24 | 86.5 | 91 |
| €200m | 27 | 92.2 | 96 |
| €220m | 19 | 91.0 | 95 |

## How it was built

**Starting point (v1.3).** The first version used a 6,820-row lookup table (position × age × OVR → minimum value) taken from a scrape of a FIFA website that no longer exists. It worked, but it was a black box: it could not be updated or audited, and position was reduced to four classes.

**Data for v2.**

- *Reference OVR:* EA SPORTS FC 26, snapshot of 2025-09-21 (Kaggle dataset `rovnez/fc-26-fifa-26-player-data`, 18,405 players).
- *Market value and date of birth:* Transfermarkt (Kaggle dataset `davidcariboo/player-scores`: `players.csv` and `player_valuations.csv`, which include the value history by date).
- So that rating and value come from the same period, each player gets **the last Transfermarkt valuation up to 2025-09-21**, and valuations older than 365 days are discarded. Age is computed at that same date.

**Matching.** FC 26 players were matched to Transfermarkt players by exact **date of birth** and **name similarity** (minimum 0.6). After keeping ages 16 to 42, **10,297 players** remain for fitting.

**Model.** A direct regression of $OVR$ on $\log_{10}$ of the value and on age (not inverted, to avoid biasing the extremes). Value enters as a logarithm because market value grows almost exponentially with level. Age enters as a quadratic (the curve rises, then flattens) and with an interaction with value, because at the same value a young player usually has a lower OVR than a veteran: the young player's value includes potential.

**What was tried and dropped.**

- *Position:* it does not improve the error (MAE 2.015 with 4 classes, 2.014 with Transfermarkt's fine-grained sub-positions, 2.011 with a separate formula per class), so the formula **does not use position**.
- *More complex models:* a cubic polynomial and monotonic decision trees barely lower the MAE (1.99 and 1.97 versus 2.02), not enough to justify losing a simple, transparent formula.
- *Training on EA's own value* instead of Transfermarkt's: it gave a very low validation error, but only because it learned EA's internal formula; applied to Transfermarkt values the error rose to 3.9–4.2 points with an age bias.

**Correction for young stars (v2.1).** The base formula underestimated very expensive young players: for example, Lamine Yamal (OVR 89 in FC 26, €200m, age 18) came out at 82.3. Above roughly €32m the EA OVR flattens (88–92) while the value keeps rising, and a young player's value includes potential. The term $h = \max(0, lv - 1.5)$ was added, together with its interaction with age. Thresholds from €10m to €126m and other variants were compared with cross-validation; the best threshold was about €32m, and anything between €20m and €32m performs almost the same, so it is not fragile. Result: for players worth €50m or more, the error drops from **1.80 to 1.25** points and the bias disappears, without hurting the rest (overall MAE 2.02 → 2.015).

## Accuracy and limits

Cross-validated mean absolute error (MAE): **about 2.0 OVR points**. On the fitting sample, the error varies like this:

| Age | ≤ 19 | 20–21 | 22–24 | 25–28 | 29–32 | ≥ 33 |
|---|---:|---:|---:|---:|---:|---:|
| MAE | 2.68 | 2.30 | 2.02 | 1.70 | 1.92 | 2.29 |

| Value | < €100k | €100–300k | €0.3–1m | €1–5m | €5–20m | €20–50m | €50–100m |
|---|---:|---:|---:|---:|---:|---:|---:|
| MAE | 3.20 | 2.51 | 1.93 | 1.83 | 1.69 | 1.47 | 1.29 |

Known limitations:

- **Current players only.** There is no correction for historical inflation: a classic player from 2002 will come out low.
- **Little data at the top:** the correction was calibrated with about 85 players worth €50m or more. The highest value in the sample is €200m, so above that the formula extrapolates.
- **"Cult" veterans** (low value for their fame) are overestimated.
- **No league adjustment:** EA tends to rate players in LaLiga higher than expected (+1.9 on average) and players in the MLS lower (−1.8).
- **Date gap:** the calibration ratings are from September 2025 while the script uses today's values; for young players, whose value rises quickly, the error can be larger.
- **Players with little data** (under €100k) have more error (about 3 points).
- Pages were tested with the Spanish layout (.pe); the value parser was also tested with English, German, French, Portuguese and Italian formats. If Transfermarkt changes its layout, adjustments may be needed.

## Version history

- **2.2.0** — Click the *PES* header to sort the table.
- **2.1.0** — Correction for young stars worth more than about €32m (the error for players worth €50m or more drops from 1.80 to 1.25).
- **2.0.0** — Rewrite: the 6,820-row table is replaced by a formula; support for national teams, advanced search and profiles; works on any Transfermarkt domain; the column no longer disappears when filtering or sorting; auto-update; fixes the v1.3 bugs (empty value, last row ignored, out-of-range ages).
- **1.3** — Original version with a lookup table, only for `transfermarkt.com`.
