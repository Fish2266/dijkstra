# Villager Escape

A browser game that teaches **Dijkstra's shortest-path algorithm**. A villager runs home from a zombie across a map of trails. Each trail costs hearts (lava, cactus, creepers, wardens) or gives some back (food). Reach home with the fewest hearts lost to earn 3 stars.

Sprites and the font are built from a custom Minecraft-style resource pack.

**Play it:** https://fish2266.github.io/dijkstra/

## Print it

[`villager-escape-printable.pdf`](villager-escape-printable.pdf) is the board game version: 41 pages, US Letter landscape, one double-sided sheet per level, then a one-page how-to-play sheet. Print the level sheets double-sided, flipping on the **short edge**, so each board has its own notebook on the back, and the last page on its own.

- **Front:** an inventory-style header (level number, name, starting hearts, and the hearts lost for 3, 2 and 1 stars), and the board filling the rest of the page, with a blank signpost on every spot, START marked, and the zombie lurking in a corner. 3 stars is the best possible score, found by searching every walk (on lava levels it can beat re-planning move by move). To fill the page, the sheet pulls spots together sideways and spreads them apart vertically, re-laying out the labels.
- **Back:** planning with Dijkstra: the five steps, then a notebook with big cells for dry-erase markers on a laminated sheet (two side-by-side tables on bigger levels), and an upside-down answer key (torch order, the cheapest route, and the best walk where it differs).

Pieces aren't printed. Play uses a villager, a zombie, heart tokens, a torch for every spot, and lava tokens on lava levels.

To rebuild it after changing levels, serve the folder on port 8765, then:

```bash
node tools/make_pdf.js
```

The script reports any sheet whose text still overflows and exits with an error. You can also open `print.html` in a browser and print it directly.

## Run it locally

It's a static site with no build step. Serve the folder and open it:

```bash
python3 -m http.server 8000
```

Then visit http://localhost:8000. Any static host works (GitHub Pages, Netlify, school web space).

## How it teaches

| Game | Algorithm |
|---|---|
| Spot on the map | Node |
| Trail | Edge |
| Hearts a trail costs | Edge weight |
| Signpost number | Tentative distance |
| Lit torch | Finalized node |
| Hotbar in Dijkstra's notebook | Priority queue |
| Gold footprints | Predecessor pointers |
| Signpost dropping | Edge relaxation |

### Walk and Plan

Two tabs decide what clicking the map does, and a strip above the map always says which one is on.

- **Walk**: click a glowing spot to walk the trail to it. The spyglass shows the best next step (limits you to 2 stars). When the zombie changes the map, the Walk card says your plan is out of date and offers **Re-plan from here**.
- **Plan with Dijkstra**: click spots to light torches, Dijkstra's way. The plan card tells you exactly which spot to light next, shows progress, and explains the rules under "How Dijkstra plans". **Light the next torch for me** and **Finish the plan for me** do it for you (limits you to 2 stars). Once the house is lit, the game switches back to Walk with gold footprints on the cheapest route.

Levels that teach planning open on the Plan tab, but Walk is never locked: you can switch and walk at any time.

### Levels

| # | Level | What's new |
|---|---|---|
| 1 | The Meadow | Walk and add up costs |
| 2 | Lava Fields | The cheapest next trail is a trap (greedy loses) |
| 3 | The Torch Trail | Plan by hand before walking |
| 4 | Night of the Zombie | Lava every 2 moves: re-plan |
| 5 | The Cursed Orchard | A negative rail breaks Dijkstra |
| 6 | The Labyrinth | 20 trails, 9 hearts, greedy loses 21 |
| 7 | The Deep Mine | 14-spot maze, plan by hand, 1 heart to spare |
| 8 | Blood Moon | Lava after every move |
| 9 | Nether Rails | Several negative rails |
| 10 | Frozen Peaks | Short routes cost twice the best |
| 11 | Desert Temple | Plan 14 spots; greedy costs more hearts than you have |
| 12 | Mangrove Swamp | Witches, slime and the zombie |
| 13 | Badlands Rails | Dijkstra fooled 3 times |
| 14 | Ocean Monument | 8-trail best route; greedy costs 24 |
| 15 | Mushroom Fields | Lava every move on a 14-spot map |
| 16 | Ancient City | 10 signpost corrections, 1 heart to spare, wardens |
| 17 | Crimson Forest | Dijkstra's route costs 7 more than the best |
| 18 | Warped Forest | Plan, then re-plan every move, 1 heart to spare |
| 19 | The End | Negative rails and the zombie together |
| 20 | The Final Escape | Everything at once; one wasted heart ends it |

Each level has its own ground, trails and theme (snow, desert, swamp, ocean, deep dark, Nether, End). Levels 4 and 6–20 come from `tools/gen_levels.js`, which searches thousands of random maps and keeps only ones that pass strict difficulty rules, getting stricter level by level.

### Rules worth knowing

- **Stars** are judged per step. A step is perfect if it was the cheapest choice available at that moment. This stays fair when the zombie changes the map.
- **The zombie** follows one step behind. Stepping back onto the spot you just left gets you caught, and scoring takes this into account: "cheapest" always means cheapest without stepping straight back.
- **Zombie sabotage** pours lava on the next trail of your cheapest route from where you stand. Players who keep an old plan walk into it; players who re-plan can go around. It's deterministic, so heart budgets are checked exactly.
- **Rails** are one-way and free to ride. Food on a rail can make its weight negative; only rails may be negative, so there are no loops that give hearts forever.
- Repeated items on a trail stack in one slot with a count, like a Minecraft inventory.

## Files

- `index.html`, `style.css`: page and look
- `levels.js`: level maps, trail items and their heart values, level options
- `graph.js`: graph logic shared by the game and the tools: edge weights, true best routes (Bellman-Ford), step-by-step Dijkstra, zombie-aware step costs, sabotage, label layout
- `game.js`: game loop, rendering, Walk/Plan modes, animations
- `assets/`: sprites; `assets/fonts/`: the pack's font as web fonts
- `tools/build_assets.py`: rebuilds the sprites from the resource pack's textures
- `tools/build_font.py`: turns the pack's bitmap font into web fonts (regular and bold)
- `tools/check_levels.js`: checks every level's rules and layout
- `tools/gen_levels.js`: searches for hard levels
- `tools/sim.js`: plays zombie levels as a re-planning player and as one who never re-plans
- `print.html`, `print.css`, `print.js`: the printable version, one double-sided sheet per level
- `tools/make_pdf.js`: builds `villager-escape-printable.pdf` from `print.html`
- `tools/playtest.js`: plays every level in a headless browser and saves screenshots (needs Playwright)

## Checking your work

```bash
node tools/check_levels.js
```

This fails if:
- a level has a negative two-way trail, or a negative trail outside a cursed level
- a trail label overlaps another label, a spot, a signpost or the house
- a trail runs under a spot it doesn't connect to, or anything is off the board
- on a zombie level, a re-planning player runs out of hearts, or never re-planning does no worse

It also prints the best route, Dijkstra's answer and the greedy route for each level.

With the site served on port 8765:

```bash
python3 -m http.server 8765
```

```bash
node tools/playtest.js
```

The playtest plays best strategy on every level from 6 to 20 (each must earn 3 stars), and checks star scoring, the Walk/Plan controls, plan help, stale plans, the zombie and its animation, both cursed tutorial levels, the pack font, phone and tablet layouts, and console errors.

## Adding a level

Add an entry to `LEVELS` in `levels.js`:
- `nodes`: `x` 0–1000, `y` 0–600
- `edges`: `items` from `ITEMS`
- optional: `hearts`, `scoutRequired`, `sabotageEvery`, `cursed`, `ground`, `path`, `tint` (documented at the top of `levels.js`)
- trail labels place themselves; set `t` (0–1) on an edge to pin its label

Then run `node tools/check_levels.js`. Only one-way rails may have a negative total, or Dijkstra's guarantee (and the game's scoring) breaks.

To generate a hard level instead, add a rule to `tools/gen_levels.js` (the `spec({...})` format documents every option), then:

```bash
node tools/gen_levels.js <rule-name>
```

It prints the hardest passing map's measurements and trails as JSON. When nothing passes, it lists why candidates were rejected.

## Rebuilding sprites and the font

The resource pack isn't in the repository. Unzip its `textures` folder to `_src/textures` and its `font` folder to `_src/font`, then:

```bash
pip install pillow fonttools brotli
```

```bash
python3 tools/build_assets.py
```

```bash
python3 tools/build_font.py
```
