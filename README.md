# Villager Escape

A browser game that teaches **Dijkstra's shortest-path algorithm**. A villager runs home from a zombie across a map of trails. Each trail costs hearts (lava, cactus, skeletons, creepers) or gives some back (food). Reach home with the fewest hearts lost to earn 3 stars.

Sprites are built from a custom Minecraft-style texture pack.

## Play it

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
| Frontier hotbar | Priority queue |
| Gold footprints | Predecessor pointers |
| Signpost dropping | Edge relaxation |

### Levels

**Learning**

1. **The Meadow**: walk and add up costs.
2. **Lava Fields**: the greedy "cheapest next trail" choice loses.
3. **The Torch Trail**: you run Dijkstra by hand before walking. Picking the wrong spot explains why.
4. **Night of the Zombie**: every 2 moves the zombie pours lava on your cheapest route, so you re-plan.
5. **The Cursed Orchard**: a one-way rail with a negative weight breaks Dijkstra, and the game shows exactly where.

**Hard**

6. **The Labyrinth**: 10 spots, 20 trails, 9 hearts. The cheapest route takes 6 trails; the direct-looking routes cost almost double, and greedy walking loses 21 hearts.
7. **The Deep Mine**: a 14-spot maze you must plan by hand. The best route costs 9 and you have 11 hearts, so you can waste only one.
8. **Blood Moon**: the zombie pours lava after every move. Re-planning every step gets you home with 2 hearts left; sticking to your first plan always runs out.
9. **Nether Rails**: four one-way rails, two with negative weights. Dijkstra's answer is 3 hearts worse than the true best, which rides two rails.

The hard levels' item placements come from `tools/gen_levels.js`, which searches thousands of random maps and keeps only ones that pass strict difficulty rules (see below).

### Rules worth knowing

- **Stars** are judged per step. A step is perfect if it was the cheapest choice available at that moment. This stays fair when the zombie changes the map. Watching Dijkstra or using the spyglass caps you at 2 stars; planning by hand is free.
- **The zombie** follows one step behind. Stepping back onto the spot you just left gets you caught, and scoring takes this into account: "cheapest" always means cheapest without stepping straight back.
- **Zombie sabotage** pours lava on the next trail of your cheapest route from where you stand. Players who keep an old plan walk into it; players who re-plan can go around. It's deterministic, so heart budgets can be checked exactly.
- Repeated items on a trail stack in one slot with a count, like a Minecraft inventory.

## Files

- `index.html`, `style.css`: page and look
- `levels.js`: level maps, trail items and their heart values
- `graph.js`: graph logic shared by the game and the tools: edge weights, true best routes (Bellman-Ford), step-by-step Dijkstra, zombie-aware step costs, sabotage, label layout
- `game.js`: game loop, rendering, planner, animations
- `assets/`: sprites built from the texture pack
- `tools/build_assets.py`: rebuilds `assets/` from the texture pack in `_src/textures`
- `tools/check_levels.js`: checks every level's rules and layout
- `tools/gen_levels.js`: searches for hard levels
- `tools/sim.js`: plays zombie levels as a re-planning player and as one who never re-plans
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

```bash
python3 -m http.server 8765
```

```bash
node tools/playtest.js
```

With the site served on port 8765, the playtest checks star scoring, the planner, the zombie and its animation, both cursed levels, best play on every hard level, restarting mid-walk and the phone layout, and fails on any console error.

## Adding a level

Add an entry to `LEVELS` in `levels.js`:
- `nodes`: `x` 0–1000, `y` 0–600
- `edges`: `items` from `ITEMS`
- optional: `hearts` (starting hearts), `scoutRequired`, `night`, `sabotageEvery`, `cursed`
- trail labels place themselves; set `t` (0–1) on an edge to pin its label

Then run `node tools/check_levels.js`. Only one-way rails may have a negative total, or Dijkstra's guarantee (and the game's scoring) breaks.

To generate a hard level instead, add a map shape and a rule to `tools/gen_levels.js`, then:

```bash
node tools/gen_levels.js <rule-name>
```

It prints the hardest passing trails as JSON. When nothing passes, it lists why candidates were rejected.

## Rebuilding sprites

The texture pack isn't in the repository. Unzip it to `_src/textures`, then:

```bash
python3 tools/build_assets.py
```
