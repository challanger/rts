# RTS Game (phase 1: economy)

An Age of Empires II–style RTS built with **Phaser 3 + TypeScript + Vite**, with levels authored in **Tiled**.
Phase 1 is the economy: harvest, train villagers, build houses and farms. The first fighting unit (the spearman) is in too.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # Jest unit tests for all game logic (src/core)
npm run build:preview   # rebuild preview/index.html (single-file canvas preview of the real game logic)
npm run typecheck
npm run build
```

## Controls

| | Mouse | Keyboard | Touch |
|---|---|---|---|
| Pan | middle-drag | WASD / arrows | one-finger drag |
| Zoom | wheel | Q / E | pinch |
| Select | click, drag a box; double-click a unit to select every unit of its kind on screen | Tab / Shift+Tab, `.` next idle villager | tap a villager or the town hall (double-tap a unit for all of its kind on screen), tap the idle counter |
| Command | right-click resource / farm / unfinished site / ground | | tap a resource / farm / unfinished site / ground with villagers selected |
| Train | select the town hall: **Villager** / **Spearman** buttons; select an archery range: **Archer**; select an armory: **Swordsman** (each button shows the unit's picture, its name, the cost as resource icons and an hourglass in the corner). A strip above the buttons shows the queue (5 places, one coloured picture per kind: villager blue with an axe, spearman amber with a spear, archer green with a bow, swordsman red with a sword and shield); click / tap a queued person to cancel it and get the cost back | `V` villager, `P` spearman (town hall selected), `B` archer (range selected), `Y` swordsman (armory selected) | select the building, button; tap a queued person to cancel |
| Soldiers | select spearmen / swordsmen / archers: **Guard** (default) or **Attack**; click an enemy person or building to attack it | `G` guard, `T` attack | tap a soldier, button; tap an enemy to attack |
| Build | select a villager, then a build button (a picture of the building, its name under it, the cost as resource icons, and a hammer in the corner): house / farm / archery range / armory / wall / gate / watch tower, click to position, then the ✓ over the site (✕ cancels) | `H` house, `F` farm, `R` archery range, `M` armory, `Z` wall, `N` gate (again to turn it), `K` watch tower (villager selected); with a wall ghost, press and drag out a straight row; it waits for the ✓ (✕ drops it) before anything is built, and placement stays on for the next row; arrows move ghost, Enter builds, Esc cancels | select a villager, button, tap to position, tap ✓ / ✕; with walls, drag a row with one finger (two fingers move the camera) |
| Demolish | select a villager, then the Demolish button; click, or drag a rectangle, over your own buildings, walls and gates (the town hall can't be pulled down); right-click or the button again stops | `X` (or Delete) toggles it, Esc stops | Demolish button, tap a building or sweep a finger over several |
| Rally point | select a town hall, archery range or armory: **Set rally point**, then click the ground (or a resource / your farm: new villagers go to work it); **Clear rally**; right-click with only the building selected does the same. A flag and line show it | | button, tap |
| Control groups | top-left buttons 1-6: tap to recall (double tap centres the view); with units selected tap an empty slot to store them, or **Set** then a number | `1`-`6` recall, `Ctrl`/`Alt`+`1`-`6` store | buttons |
| Menu | ☰ button top-left: Resume, **Surrender**, **Quit to main menu**, Credits (Surrender and Quit ask to confirm) | | button |
| Minimap | click / drag | Space centres on selection or town hall | tap / drag |

Press `/` or the `?` button for in-game help.

Players: the map screen has a Players choice of 2, 3 or 4 (you plus 1-3 computer players: blue, red, green, yellow), each on a different random starting point; it is free for all, so everyone else is your enemy and the last team standing wins. When you are defeated while others still fight, the stats table keeps updating; on a small screen it scrolls sideways with the first column and header row pinned.

Under attack: when an enemy hits one of your people or buildings its minimap dot flashes white with a red ring for a few seconds and a war horn sounds (at most once every 12 s). The horn is synthesized in `src/game/sound.ts`; browsers only allow sound after a first click or key press.

The in-game menu (☰) also has Credits (made by Aaron Salo).

## Rules implemented

- Top bar: wood, gold, stone, food, population (`used/cap`, queued villagers shown as `+n`).
- Population: town hall gives 5 (you start with 1 villager), each house +5, hard cap **50**. A house that would push the cap past 50 is refused. Queued villagers count against the cap.
- Town hall trains villagers for 50 food (6 s each, queue of 5).
- Villagers carry 10 units, drop off at the nearest town hall, then go back to the same node; when a node runs out (and is removed) they move to the node of the same kind that is closest to the town hall, among those within 8 tiles of the old one,, otherwise they deliver what they carry and wait. Idle villagers stand still until given an assignment; the starting villagers do the same.
- Capacities: tree 10 wood, gold 200, stone 200, berry bush 30 food, fish pod 30 food (a Tiled `amount` tile property overrides these). Depleted nodes are removed.
- Animations (`src/game/animation.ts`): the working arm and its tool are one piece that swings from the shoulder: axe for wood, pickaxe for stone/gold, rake for farming, a basket held out to pick berries, and for fishing the arm winds back, throws a net on a rope and hauls it in. Walking swings the arm too. Swing cycles are fast (about half a second for chopping). The builder swings a hammer. Villagers waiting for orders show a bobbing "!" bubble, and the top bar shows an icon per resource, population and the idle count (click the idle count to jump to the next idle villager, wrapping round). The net is drawn at two thirds of its original size. The minimap shows each villager as a dot in its team colour. A carried load is shown as an icon (log, gold, stone, berries, fish, wheat) over the villager's head on the way home.
- Construction: only villagers build. Select a villager, choose **Build house** or **Build farm**, position the ghost and press the ✓ that floats over it (✕ cancels). The wood is paid at once and a see-through construction site appears; the villager walks over and builds it (house 12 s, farm 15 s, several builders are faster) with a progress bar over the site. The house's +5 population only counts once it is finished. When a farm is finished its builder starts working it. A site whose builder was called away stays unfinished until a villager is sent to it (right-click or tap it). The town hall's only control is training villagers, and the control panel holds only buttons (no text). New villagers appear one tile clear of the town hall, on the side facing the camera.
- Combat: **spearmen** are trained at the town hall (50 food, 25 wood, 8 s) and count towards the population. 10 health, 3 damage per thrust (one thrust a second). **Guard** (default): holds its spot, attacks an enemy person that comes within 8 tiles (and calls idle guards within 12 tiles of it to join in), chases and breaks off (and walks back) when the enemy gets more than 12 tiles away or the chase has taken it 14 tiles from its post. **Attack**: attacks the person or building it was ordered to hit until that is destroyed (or it dies), and meanwhile any enemy person within 5 tiles; clicking an enemy with a spearman selected switches to attack mode. A spearman focuses on one target at a time and hits back when hit. Villagers have 10 health and run to the town hall when hit. Health: houses and farms 20, town hall 40; a health bar shows only once something is hurt, and at 0 or below a person dies and a building is destroyed. Spearmen do not gather or build.
- Archers: trained at the **archery range** (a 2x2 building, 100 wood, 20 s to build, 20 health; villagers build it), 40 food + 30 wood, 9 s. Same logic as the spearman (guard / attack, one target at a time, hits back, 10 health) but they shoot from 5 tiles (also at buildings) for 2 damage every 1.2 s; the arrow is only drawn flying, the damage lands when it is loosed. They guard a wider area than melee soldiers (10 tiles, break off at 14, leash 16; melee: 8 / 12 / 14) and notice enemies from 6 tiles in attack mode. Cancelling a queued person (town hall or archery range) refunds the whole cost.
- Swordsmen: trained at the **armory** (a 2x2 stone smithy, 120 wood + 40 stone, 25 s to build, 20 health; villagers build it), 50 food + 30 gold, 10 s. Same logic as the spearman, but tougher and harder-hitting: 15 health, 4 damage every 1.1 s, with a shorter reach (1.2 tiles). Guard / attack radii as the spearman. These numbers were chosen, not specified, and live in `SWORDSMAN` in `src/core/config.ts`.
- Wooden defences, all built by villagers (the numbers were chosen, not specified; see `BUILDINGS`, `GATE` and `TOWER` in `src/core/config.ts`):
  - **Wall** (1x1, 5 wood, 3 s, 20 health) blocks movement. It is built like the town hall's outer wall (a single row of upright pointed logs on two rails, with a thicker post in the middle of the tile) and joins up with the walls, towers and gates beside it. Drag with the wall ghost to mark a straight row; the ✓ and ✕ float over it and the row is built (all at once) only when you press ✓ (tiles that are blocked, or that you can't pay for, are skipped, and every other selected villager takes a share of the row); a single click and ✓ still puts up one tile, and placement stays on for the next. Once built, walls and gates cannot be clicked: clicks go through to whatever is behind them (use Demolish to target them). An unfinished wall or gate can be clicked, so a villager can be sent back to finish it; a builder that has finished a wall, gate or tower carries straight on with the nearest unfinished one (within 12 tiles) that nobody is working on.
  - **Gate** (2 wide x 1, 30 wood, 8 s, 20 health, no roof: a log post at each end, a lintel with the team pennant like the town hall's gate, and two log doors; press `N` again or tap ⟳ while placing to turn it along the other axis) stands open and walkable with its doors swung out. It shuts (doors drawn across, blocks everybody) while an enemy person is within 5 tiles, and opens again when none is. It never shuts on somebody standing in the gateway.
  - **Watch tower** (1x1; drawn as the town hall's corner tower, a third narrower than a tile and a third taller than before, 80 wood + 30 stone, 25 s, 30 health) shoots enemy people within 6.5 tiles (an archer reaches 5). Every 1.5 s it looses 2 arrows at once, each at a different enemy (nearest first), or both at one if only one is there; 2 damage each, landing when loosed. It ignores buildings.
  - **Demolish**: villagers pull down your own buildings, walls and gates (not the town hall). It takes half the build time (at least 1.5 s) for one villager, several villagers on one building are proportionally faster, and two thirds of the cost comes back, rounded down (wall 3 wood, gate 20, house 20, tower 53 wood + 20 stone); anything still queued in it is paid back in full, and unfinished sites give back two thirds too. A building being pulled down turns red and fades with a red progress bar; a tower stops shooting. A villager given several buildings works through its share one after another. Orders given in demolish mode are queued: they are added to what the selected villagers are already pulling down (orange outlines show the queue, red the pick under the pointer) rather than replacing it; a normal order or Esc-and-reselect starts afresh.
- Rows: after you place a building (other than a wall or town hall), the same one is suggested right beside it, carrying on in the direction of the row; the builder finishes them in turn. ✓ accepts, clicking or tapping elsewhere moves it, ✕ stops. While placing a gate, **Turn gate** in the bottom bar changes its orientation.
- Rally points: trained units walk to the building's rally point; a resource or farm there sends villagers straight to work. Builders (human team only) who finish a building start on the nearest unfinished site within 30 tiles that nobody is building; the computer keeps its defence-only chaining.
- Stats: each team counts units produced / killed / lost, buildings built / lost / destroyed, resources gathered (wood, gold, stone and food each, as delivered) and % of the map explored (100 with the fog off), plus time played. Surrender, victory or defeat ends the game and shows the table (Play again / Main menu).
- Fish are gathered from the shore (the pod sits on water tiles). Farms (60 wood, 300 food, one farmer, removed when empty) deliver to the town hall.
- `world.onVillagerAttacked(id)` makes a villager drop its task and run to the town hall (deliver load, then idle). Combat will call this (there is no on-screen control for it).

## Architecture

```
src/core/     Pure TypeScript simulation. No Phaser, no DOM. Everything unit-tested.
  World.ts        state + commands (trainVillager, placeBuilding, commandGather, commandMove, ...)
  villagers.ts    villager state machine (idle → toResource → gathering → returning → ...)
  pathfinding.ts  A* (8-way, no corner cutting, goal predicates)
  tiled.ts        Tiled JSON → GameMap, with clear errors for authoring mistakes
  controller.ts   TeamController interface for computer players
  combat.ts       soldier behaviour (guard / attack, chase, thrust); a guard that spots an enemy alerts idle guards within 12 tiles
  ai.ts           EconomyController: the red computer player (economy, builder crew and build order)
  aiMilitary.ts   the computer player's soldiers: sentries, explorers, attack parties
  config.ts       all costs / rates / caps in one place
src/game/     Phaser layer: renders the World and turns input into commands
  scenes/         Boot (loading), Game (world view + selection), UI (HUD + minimap)
  InputController.ts   mouse + keyboard + touch → actions
  iso.ts          isometric projection (tile ↔ world px, depth); unit tested
  isoArt.ts       medieval isometric art drawn with Canvas2D at start-up (ground, fort, houses, farms, trees, rocks, bushes, fish pods)
  villagerArt.ts  pixel-art villager body, working arm + tool (32 pre-drawn swing angles), net and load icons
  art.ts          SVG art for the Tiled editor palette only
tests/        Jest specs for src/core (run with SWC)
tools/        generate-level.ts (writes tiles.png + level1.json)
```

**Multiple teams:** every command takes a `teamId` and rejects other teams' units, each team has its own stockpile, population cap and drop-off buildings, and `world.setController(teamId, controller)` lets an AI call the *same* API the UI uses. The starter level has four starting points (one in each corner); each game deals every team a different one at random (`assignStartPoints` in `src/core/spawns.ts`, teams listed in `TEAM_IDS` in `src/game/config.ts`: you and one computer player). Team 1 (red) is played by `EconomyController` (`src/core/ai.ts`):

- opens with two villagers who each build a house and then a farm (a farm's builder then works it);
- **training order:** 2 townspeople, 2 spearmen (sentries: guard posts just in front of the town hall, towards the middle of the map), townspeople up to 6, 2 spearmen that explore the map on their own (a killed explorer is replaced until every reachable tile has been seen). The first 2 townspeople are the ones the computer trains, not the villager you start with;
- **builder crew:** once the opening houses and farms stand, 2 more townspeople become the crew. They build in this order: archery range, armory, 2 watch towers (inside the gate, one each side), a ring of wall round the base with a 2-wide gate (preferably facing the middle of the map, but only where there is a walkable way from the hall to the gate and from the gate to the middle of the map, so it never opens onto a dead end), (farms that run dry are rebuilt before anything else) then houses until the population limit can reach 50 (a house comes before everything else whenever the population hits its limit, even interrupting a builder), with an extra farm for every two houses (the builder of a farm stays on it as a farmer, and a new builder is trained). While the next project can't be paid for, a crew member gathers what is missing. Spearmen for sentries/explorers are paid for before projects;
- **population:** townspeople are capped at a third of the maximum (16 of 50), grown alongside the army; the rest is equal numbers of archers and swordsmen;
- **attacks:** once any enemy building has been seen, each time the army (archers and swordsmen) has grown to the next party size (6, then 10, 14 … up to 26) that party joins the attack and goes for the nearest enemy building (never walls), then any people it can see. If walls are in the way it attacks the nearest shut gate it can reach (a gate is shut to enemies); with no gate in reach it attacks only the wall pieces on the route (two side by side) to open a 2-tile gap;
- everyone else gathers wood, stone, gold and food, nearest to the town hall first, and only goes further once nothing is left within 14 tiles of it;
- a villager keeps its task until the resource is used up (then the next nearest node of the same kind), an idle villager is given a new task straight away, and when a resource runs low a worker from a plentiful one is moved over (not the same worker again within 15 s);
- tunables are in the `AI` object at the top of `ai.ts`.

## Editing levels in Tiled

Open `public/assets/maps/level1.json` in Tiled (the tileset is embedded; keep it embedded, and keep layer data as CSV). The map stays a plain **orthogonal grid** in Tiled, which is easy to edit; the game draws the same grid **isometrically** (tile (x, y) → diamond). `tiles.png` is only the editor palette, so changing the in-game look means editing `src/game/isoArt.ts`, not the tileset.

| Layer | Type | Contents |
|---|---|---|
| `terrain` | tile layer | tiles with custom property `terrain` = `grass` or `water` |
| `resources` | tile layer | tiles with `resource` = `tree` / `stone` / `gold` / `berries` / `fish`; optional int `amount` per tile type. Fish go on water, everything else on grass |
| `spawns` | object layer | **point** objects with a unique int property `team`, which is just the number of that starting point (the game assigns teams to points at random). The point is the town hall's centre; keep a 3×3 grass area clear. `npm run gen:level` makes the four corner starts equally well off: starts 2 and 3 are flipped copies of 0 and 1 (water, ore, berries and groves within 13 tiles) |

To add a resource type: add a tile to `tiles.png`, give it properties in the tileset, and add the kind to `RESOURCE_KINDS` in `src/core/config.ts`.
The parser throws a descriptive error (with tile coordinates) when a map breaks these rules, and `tests/tiled.test.ts` also checks that `level1.json` is fair and reachable.
`npm run gen:level` regenerates the starter map; you won't need it once you're editing in Tiled.

## Known simplifications (phase 1)

- Buildings appear instantly when placed (no builder villager / construction time).
- Farms deplete and disappear (no reseeding); farm food is dropped at the town hall (no mill).
- The computer player's build order, party sizes and defence/wall layout were chosen by me from your list and are untested against a real opponent; tune them in `AI` and `WAVE` (`aiMilitary.ts`).
- **Test start for blue (debug aid, off by default):** `VITE_TEST_BLUE_BASE=true` (`TEST_BLUE_BASE` in `tools/preview/main.ts`) gives you 15 townspeople, 15 archers, 15 swordsmen, an archery range, an armory, a walled ring with a gate, 2 watch towers, 8 houses and 8 farms (`src/core/testBase.ts`, stockpile untouched). Leave it unset for the normal start.
- **Town hall:** a new one can be built only while the team has none (one at a time). The computer rebuilds it with its nearest villager if it can pay 275 wood + 100 stone; you get a "Town hall" button in the build bar (it only appears while you have none; select a villager first). With no hall nobody can drop off resources, so a team that cannot afford one is stuck.
- **Defeat / victory:** `world.enableVictory()` turns it on (the game and preview do). A team is defeated when it has no finished town hall and no townspeople (soldiers don't count); its computer player then stops. The last team standing wins; a "Victory!" / "Defeated" banner shows (`src/game/gameOver.ts`).
- **Watching the computer player (debug aid, off by default):** `VITE_REVEAL_MAP=true` (`REVEAL_MAP` in `tools/preview/main.ts`) draws no fog and shows the whole map. A temporary debug box along the bottom (`src/game/debugBox.ts`, fed by `EconomyController.explain()`) shows the red team's stock, population and what it is deciding; remove the `addDebugBox` calls to drop it. Walls: wall tiles left open by trees are filled in once the trees are cut. Temporary 1x/2x/4x/8x/16x buttons sit at the top middle (`src/game/speedButtons.ts`; remove the `addSpeedButtons` calls to drop them); `\` also cycles the speed.
- Where villagers work from: a farmer stands on the farm (farmland is walkable, nothing else can be built on it); a berry picker stands beside the bush (left or right of it on screen), falling back to any touching tile if both sides are blocked; everyone else works from a touching tile.
- Art is placeholder, drawn in code: isometric world art in `src/game/isoArt.ts` (shared by the game and the preview), pixel-art villagers in `src/game/villagerArt.ts`. Swap in real sprites later by registering textures under the same keys (`tree-0`…`tree-6`, `townhall-<team>`, `house-<team>`, `farm-<team>`, `rocks-stone`, `rocks-gold`, `bush`, `fishpod`, `villager-<team>`, `net`, `carry-<icon>`; the arm frames are generated per swing angle).
- Terrain is baked into a few large images at start-up, so changing terrain at run time would need a re-bake. Dense forests block movement; leave gaps when painting them in Tiled.

## Fog of war
Both sides only know the ground they have been near (`src/core/vision.ts`, `World.enableFog`). Villagers see 7 tiles, spearmen and swordsmen 8, archers 9; a town hall or watch tower 12, houses, ranges and armories 6, farms 5, gates 4, walls 3, a building site 3. Ground you have never seen is black and hides everything on it (trees, ore, buildings); ground seen before but out of sight is veiled and still shows the land, resources and any enemy building you saw (remembered), but enemy people are drawn only while one of your people or buildings can see them. The minimap is fogged the same way. You can't click, or order soldiers to attack, what you can't see, and soldiers only notice enemies they can see.
The computer player is under the same rules: it only works resource nodes it has seen, and an idle villager with nothing known to harvest walks off to the nearest unexplored ground to explore. Tests that don't call `enableFog()` see the whole map as before; the game and the preview turn it on at start.

Selected units show where they are going: a line to the spot and a pulsing ring on it (white = walking, green = gathering, yellow = building, red = demolishing or attacking). Double-clicking or double-tapping one of your units selects all your units of the same kind that are on screen, so the next order goes to all of them. The minimap has a light frame round it, and a light outline round the ground you have explored. Target markers draw over the fog.

Fish pods are animated: every pod, on its own 4.5–7.5 s rhythm, has a fish leap out of the water in an arc with ripples where it leaves and lands (`src/game/fishJump.ts`, pure and tested; only drawn where you can see it).

People of different teams never push each other: a standing person is only nudged apart from its own team, and a walker that would come closer than 0.6 tiles to an enemy slides along its edge (keeping its progress, passing on one remembered side so two people meeting each take their own right), stops beside an enemy standing on its destination, waits if boxed in by a wall, and after a second of being stuck behind a line of enemies plans a new route that treats where they stand as blocked (`aroundEnemies`, `World.findPathAroundEnemies`, `ENEMY_CLEARANCE`). An enemy building's progress bars (building, training, pulling down) are hidden while it is in the fog. A fish pod is now only ripples on the water; the jumping fish is the only fish.

**Keeping route searches cheap:** a search that finds nothing walks the whole map, so nothing asks twice in a row. Villager scouting (`EconomyController.scout`) first flood-fills the ground it can really reach (`src/core/reach.ts`) and only picks targets there, tries at most 3, and waits 5 s when it finds none; builders in the opening wait 5 s after a failed site search; soldiers wait 2 s (`Villager.pathWait`) after a failed route and re-plan a march on a building every 2 s rather than every 0.4 s (buildings don't move). Tests: `tests/aiSearchCost.test.ts`.

**Attack parties that cannot get in:** if only a base's wall has been seen (never its town hall) the party breaks in at the nearest gate or wall piece (`Military.breakIn`); if the party is shut in by its own wall (a gate that opens on a pocket closed off by trees, say) it finds the own wall piece with the most open ground behind it (`findExit`) and a townsperson pulls it down (`EconomyController.openExit`); that tile is then left open. Tests in `tests/aiBuildOrder.test.ts`.

**Defeat for computer teams:** besides losing the hall and every townsperson, a computer-controlled team is also defeated when it has no townspeople, none in training, and not enough food to train one (`World.checkDefeats`; the human team is not affected). **No harvesting in enemy bases:** computer townspeople skip resource nodes within 18 tiles (`AI.enemyBaseRadius`) of an enemy town hall or tower they know of, unless nothing of that kind is left anywhere else (`EconomyController.nodesFor`). Tests in `tests/baseAndVictory.test.ts`.

**Game won = everything stops:** once `World.winner()` is set, `World.update` does nothing, so no one moves, fights or builds; the banner stays. **Gaps in its own wall:** a trapped townsperson pulls down one wall piece to get out and the piece is rebuilt once they have walked away (`reopen`, `closeReopened`); a gate is built only when the *soldiers* cannot reach where they want to go: the piece and its neighbour come down and a gate goes in the two-tile gap (`openWall`, `exitGates`), one at a time and at most one a minute. Tests in `tests/aiBuildOrder.test.ts` and `tests/baseAndVictory.test.ts`.


**Hit points while building:** a building or wall under construction has hit points in proportion to how much is built (50% built = half the hit points); progress adds `progress gained x max hit points`, so damage taken during construction stays taken (`World.advanceConstruction`). Test in `tests/buildings.test.ts`.

**Play again:** the Victory / Defeated banner has a "Play again" button (`src/game/gameOver.ts`; by default it reloads the page, which starts a fresh game). **Exit gates lie in line with the wall:** only a straight run of wall is opened (`wallRun`, `gateGap` in `src/core/aiRing.ts`), never a corner or an end, and the gate takes that piece and its straight neighbour. **Idle townspeople no longer search the whole map for work they cannot reach:** `sendToWork` flood-fills the ground the person can walk to, only tries nodes it can touch (at most 3 attempts per need) and waits 5 s when nothing works (this was the late-game freeze while waiting for a wave of 26).

**Health bars:** only shown for a building or unit that is damaged (or a building still going up); full health shows none. A finished building is snapped to exactly full hit points so rounding can't leave a bar showing.

**Ordering people to places they can't reach:** an enemy wall or gate can now be clicked and attacked (ours still can't be clicked, so clicks go through to what is behind them). A move order to open ground that can't be reached (inside a walled enclosure, across water) sends each person to the nearest tile they *can* reach (`World.moveNear`, `nearestReachable`), where they stop and wait; water and other blocked ground are still refused. A soldier ordered to attack a building it can't reach does the same, walking up as near as it can (`combat.ts`). Tests in `tests/commandNear.test.ts`.

**Orders to unexplored ground:** the move order to ground the player has never seen (the map is shown revealed, but the world still counts it as unexplored) tried the nearest tiles to the click and gave up with "No way through" when none could be reached, e.g. for people inside their own wall. It now falls back to the nearest reachable point like any other unreachable order (`World.commandMove`). The test base also no longer lets a house, tower or farm shut the way from the town hall to the gate, and only places people on ground connected to the hall (`giveTestBase`).


**Debug aids are off unless switched on by an environment variable** set to `true` (read by Vite at start-up or build time, `src/game/flags.ts`; locally put them in `.env.local`, see `.env.example`):

| Variable | Turns on |
|---|---|
| `VITE_SHOW_FPS` | the frame rate and timings panel |
| `VITE_REVEAL_MAP` | no fog, the whole map shown |
| `VITE_DEBUG_BOX` | the computer player's stock, population and decisions along the bottom |
| `VITE_TEST_BLUE_BASE` | a ready-made, larger blue base and army |
| `VITE_SPEED_BUTTONS` | the 1x-16x speed buttons and the `\` key |

The preview (`tools/preview/main.ts`) is not built by Vite and keeps its own constants for these.

**Twice the take, same pace:** a townsperson carries 20 per trip (`VILLAGER.carryCapacity`, was 10) and gathers twice as fast (every `gatherRate` in `src/core/config.ts` doubled), so a full load takes the same time as before and a day's income doubles. Every source also holds twice as much: tree 20, gold 400, stone 400, berries 60, fish 60, farm 600 (`defaultAmount`). Tests use the constants where they can; the CPU house-priority test holds back wood so the population limit is reached, because the faster economy now builds houses ahead of need.

**Unfinished structures:** a building or wall that is still going up can be walked *through* but not stopped on. Paths treat its tiles as passable (`World.isPassable`, used by the pathfinder grid and `stepPath`), while goals and move orders still need a tile somebody can stand on (`PathGrid.canStop` / `isWalkable`). Anybody left standing on a site is walked off it, and anybody caught inside when it is finished is set down on the nearest free tile (`World.evictFromSites`). **Health bars** show on a structure under construction only once it has taken damage (hp below `progress x max hp`). Tests in `tests/sitesPassable.test.ts`.

**Breaking through walls:** a soldier ordered to a spot, a person or a building it has no way to reach (walled in) now attacks the first enemy wall or gate on the way, using a route that ignores enemy defences (`World.breakThrough`), and carries on with the original order once the wall is down (`Villager.after`, `resumeAfterBreach`; ordered via `commandMove`, or from `combat.ts` when the route to an explicit target fails). Villagers cannot fight and still just walk as near as they can. Any new order clears the plan. Tests in `tests/commandNear.test.ts`.

**Nobody stands on top of anybody:** the sliding-apart rule (`World.separateVillagers`, `SEPARATION.distance`) now covers everyone who is standing still, which includes soldiers in the middle of a fight and people who have arrived and wait for a way to open, and it applies between teams too (before, only people of one team were pushed apart). People who are walking are still never pushed; they pass or go round. Tests in `tests/behaviour.test.ts` and `tests/enemyAvoidance.test.ts`.

**Attack mode and buildings:** a soldier in attack mode with no enemy people left in range goes for the nearest enemy building in range (never walls or gates) and drops it for any enemy person who shows up (`nearestEnemyBuilding` in `src/core/combat.ts`). Guards are unchanged. **The CPU replaces what it loses:** a new town hall when the only one falls, and archery, armory, towers, houses, farms and walls through its normal build order (tests in `tests/aiBuildOrder.test.ts`).

**Title screen, map selection and four maps:** the page opens on a title screen ("Kingdoms Rising", set in `src/game/maps.ts`), then a map screen with a thumbnail card per map (`src/game/menus.ts`, plain DOM shared by the game and the preview). The game over banner has "Play again" (same map) and "Main menu". Maps: `level1` Lakeside (original), `level2` Open Plains (48x48), `level3` River Fords, `level4` Deep Forest, the last three from `tools/generate-maps.ts` (four-way symmetric, four starts each). To add a map, drop a `levelN.json` in `public/assets/maps` and add it to `MAPS` (and `LEVELS` in `tools/preview/main.ts`). Tests in `tests/maps.test.ts`.
