[![make.fun · best-gardening-game-20261201-2200](https://make.fun/badge/best-gardening-game-20261201-2200.svg)](https://make.fun/bounty/best-gardening-game-20261201-2200?utm_source=github&utm_medium=readme&utm_campaign=best-gardening-game-20261201-2200)
[![rank](https://make.fun/badge/best-gardening-game-20261201-2200/Alix974278/gardening-game/rank.svg)](https://make.fun/bounty/best-gardening-game-20261201-2200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-gardening-game-20261201-2200)
[![reward](https://make.fun/badge/best-gardening-game-20261201-2200/Alix974278/gardening-game/reward.svg)](https://make.fun/bounty/best-gardening-game-20261201-2200?utm_source=github&utm_medium=readme&utm_campaign=best-gardening-game-20261201-2200)

# Pocket Garden

A tiny Canvas 2D gardening game: plant seeds, water them, squash the bugs,
harvest glowing crops for coins — seven days, then your score.

Each day lasts about 75 seconds. Crops grow through visible stages
(seed → sprout → stem → mature) and watering pushes them along fast. A mature
crop glows gold: click it to harvest. Bugs crawl onto crops now and then —
click them before the crop withers. Coins buy more seeds. After Day 7 your
total score (coins + harvests) is tallied, and you can keep going in endless
mode.

## How to play

- **Click an empty plot** to plant the selected seed.
- **Click a planted plot** to water it (the can refills over time).
- **Click a glowing mature crop** to harvest it for coins.
- **Click bugs** to squash them before they ruin a crop.
- Press **1 / 2 / 3** or click a seed card to pick a seed:
  - 🥬 **Sprout Veg** — 5 coins, grows fast, sells for 12.
  - 🌸 **Flower** — 12 coins, steady, sells for 30.
  - 🎃 **Pumpkin** — 25 coins, slow, sells for 60.
- Buy more seeds with the **＋ Buy** button on each seed card.

## Run it

Open `game/index.html` in a desktop browser — no build step, no network
requests. All art is drawn on canvas at runtime and all sound is synthesized
with Web Audio.

## Screenshots

The three shots in `screenshots/` show the title screen, a mid-growth garden
with a bug on the loose, and the Day 7 score screen.
