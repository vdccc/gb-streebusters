# Streetbusters

![Streetbusters logo: a municipal hose nozzle blasting across a wet street](streetbusters-logo.svg)

🚧 🦺 🚿 **PUBLIC WORKS DISPATCH** 💦 🏘️ 🧹　( •̀ᴗ•́ )و

You have a municipal hose, a small repair budget and 19 waves to defend six districts. Beat Yokai after wave 10 and The Receiver after wave 19. Even a successful run ends in eviction: your score measures how much you saved.

## Run locally

🧰 Requires Bun and a browser with WebGL 2. Play with keyboard and mouse or with touch controls. (ง •̀ᴗ•́)ง

```sh
bun install
bun run dev
```

Open the URL Vite prints (usually `http://127.0.0.1:5173`). **Start game** and **Short shift** follow the same route. Short compresses wave timers and reduces shipment budgets. Append `?short=1` to launch it directly. The two modes have separate local records. Settings shows legacy ten-wave records separately; practice and Polygon runs never count.

The garage language menu switches between **English** and **Русский**. Streetbusters starts in the first supported language in your browser’s preferences, or English if neither matches. A manual choice takes priority on future visits in the same browser.

Keep a marked property standing in each district. Survive the timer or clear all shipments and announced airdrops to finish a numbered wave early. Neither boss has a survival timer.

```sh
bun run build         # type-check and emit an unminified debug dist/ with sourcemaps
bun run release       # type-check and emit a minified release dist/
bun run preview       # serve dist/ locally
bun test              # deterministic game simulation tests
bun run format:check  # check formatting
```

`make deploy` builds the release bundle, cleans `../vdccc.github.io/` except for `.git`, `.jj`, and `.nojekyll`, then copies the contents of `dist/` into it. It does not commit or push.

## Custom soundtrack

Drop Ogg Opus tracks into the repo's `music/` directory, then build:

- `music/calm_*.opus` plays in menus, prep, and between waves.
- `music/game_*.opus` plays in active combat.

The build automatically emits matching tracks as fingerprinted files in `dist/assets/`. Publish the whole `dist/` directory, not just `index.html`. Each playlist resumes the same track where it left off when you switch between menus and combat. The calm and combat playlists shuffle independently. Each playable track plays once before that playlist reshuffles, without an immediate repeat unless it only has one track. Unplayable tracks are skipped; a missing or unplayable playlist uses the built-in score. The browser enables music after the first click, tap, or key press. The repo ships without audio files.

## Agent checks

🧪 Run `bun run qa` after `bun install --frozen-lockfile`. It runs the deterministic unit tests ✅, checks formatting 📐, and builds the game 📦. It does not need a browser.

🔬 Run `bun run qa:browser` for those checks plus headless Chromium. It tests the production build with real keyboard and mouse input, including placement 🪴, movement 👟, the terminal 💬, spraying 💦, refilling 🚰, pausing ⏸️, and retired bookmarks. A separate dev-server check advances the normal simulation at fixed steps ⏩ to test both campaign endings and clean restarts 🔄. No real-time campaign playthrough is needed. After building, `bun scripts/qa-charge.ts` checks Counterjet with mouse and touch. Run `bun scripts/qa-dashboard.ts` to check the live cockpit controls and layout. (⌐■_■)

🌐 The browser check uses an installed Chromium/Chrome. If none is available, run `bunx playwright-core install chromium` once, or point `CHROMIUM_PATH` at a compatible executable.

## Yokai

Use `?music=0` to disable background music for this session without changing sound effects or saved settings. Combine it with other options, for example `?yokai=1&music=0`.

Append `?yokai=1` to the game URL to practice the boss directly with your saved nozzles and ten unspent field kit picks. Press **F** or tap the upgrade counter to choose each one during prep or combat. Use `?yokai=1&short=1` for the short-shift version. Restart repeats the duel. Practice scores do not count toward your best.

After wave ten, repair and refit in Northbank before facing **Yokai**, a sword-wielding excavator. The clock now counts up: waiting won't win the fight.

- The opening ground strike destroys the buildings and hydrants, including field taps. You only need to keep the mech alive. Pass within two tiles of a purple canister dropped by a quadcopter to automatically refill 80 L, up to tank capacity. Full tanks leave the canister on the ground. Drops speed up below 80 L.
- Yokai turns to follow frontal spray. After 1.2 seconds of deflection, it immediately counterthrusts. Break contact until the parry ends to reset the charge. Flank Yokai or use your Pulse to damage the arm. Breaking the arm stops deflection and halves sword damage. Tracks control normal rolling, not attack lunges or charges.
- Yokai rolls forward during the windup. Expect a slash up close, a quick thrust at midrange and the same sword lunge to close longer gaps. Sidestep the marked lane or back out of the slash arc. On either flank or behind Yokai, watch for three full sweeps with an 11.5-tile radius. Each turn is faster than the last. Spray the rear case until it breaks, or corrode it with Rust Injector. The case comes off, but the machine keeps fighting.
- When Yokai pulls the spare sword from the mask’s mouth, the mask ignites and becomes vulnerable. Its one-second flame burst follows you with a delay. A berserk thrust leads straight into two slashes, one in each direction. Spray into the fire or destroy the mask to stop the flamethrower. Destroy the exposed green graphics cards to enter Lockworks with your remaining water and health.

## The Pier Run

Use **Map** to preview two arrivals. Island ships, canyon carriers and diagonal catapults use eight approaches. If a ramp stalls, the remaining crew can divert. In normal waves 2–10, quiet streets can bring the next regular convoy forward, while sustained pressure earns a breather. Neither change adds cargo.

🏘️ Wider avenues connect the plazas and the promenade without moving the objectives. Residents stay in their buildings; there are no resident side quests. Central Europe adds a freight apron and two bridge crossings. Canada adds long icy bypasses and a breakable lumber-yard route.

The municipal mech starts with a choice of 13 fittings for its right-arm pressure cannon and a left-side pulse unit. Shift powers twin jets, not the hose. Countersteer to brake, or release Shift to coast smoothly back into walking. Small ground packs fan out across open approaches, fold through narrow gaps, and spread again outside them.

⚡ Active kills and full-speed rams share the Scrap Streak. Extra sparks at 3×, electrical arcs at 10×, and core bursts at 20× are visual, not bonus damage. Graphics presets and Reduce shake and flashes still cap or simplify the effects.

## District shifts

A run visits six districts on one of six island/canyon itineraries. Check the route in Pause. Restart keeps it; starting from the garage rolls another. Append `?route=1` through `?route=6` to pin it.

| Waves | District      | What to watch                                     |
| ----- | ------------- | ------------------------------------------------- |
| 1–3   | Luka          | Keep a route to the taps.                         |
| 4–6   | Tram Quarter  | Cover the bridges and freight apron.              |
| 7–10  | Northbank     | Open a path through the lumber yard before Yokai. |
| 11–13 | Lockworks     | Refill beside either warehouse.                   |
| 14–16 | Exchange Yard | Shoot through the fence. Walk around either end.  |
| 17–19 | Spillway      | Use the ring road to get around the pump housing. |

Open **Fitting Bench** in the garage or during prep to equip two distinct nozzles and their compatible mutators. The seven special fittings, including **Swivel Standpipe**, use Standard only. **Gutter Runner**, **Sluice Gate**, **Slipway**, **Drawstring** and **Rebate Reel** are available only in **Test Polygon**.

Collect scrap to level up your Field Kit: gadgets enter the draft at KIT 3 and the new tools at KIT 5. Evolutions depend on the parts you've collected, not the wave. **Equipment** lists recipes, mutually exclusive alternatives and enemy tells.

### The Receiver

After wave 19, repair the surviving properties on the same street. Stand on a numbered pad for 24 ticks, keep the dotted aim over it until the line locks, then sidestep. Shoot the corresponding open hatch. Closed hatches take no damage. Missed returns put a property at risk. Break all three couplings in any order while keeping the mech and at least one property alive.

## Test Polygon

Choose **Test Polygon** in the garage. It opens paused on F2 Line, seed 41. Run the Needle script, **Pin A**, select **Needle Stitch** for slot 1 and **Replay B**. Compare the first hit on the rear target, gaps and water use in Report. Use the timeline to inspect a tick. **Esc** pauses; **.** advances a single paused tick. Quarter speed changes playback, not the simulation step.

Use Setup to change fixtures, actors, equipment and rules. F1–F6 cover targets, lines, packs, cover, convoys and refills; F7 and F8 cover bosses and hazards. A live edit changes the recorded run; use current edits as starting settings to begin a controlled comparison. Export JSON to reproduce the recipe and inputs or CSV for analysis. Sandbox and manually edited traces are not evidence of campaign balance.

The Lockworks currents, moving freight car and automatic Spillway jets are available in hazard drills only. In the campaign, the numbered pads appear when you prepare to fight the Receiver after wave 19.

```sh
bun scripts/balance.ts --suite anchors --mode paired --out /tmp/anchors
bun scripts/balance.ts --spec trial.json --mode aa --out /tmp/repeat
```

Run A/A before comparing builds. Scripted and reactive runs answer different questions; neither measures human recognition or preference.

Waves dispatch about four times as many machines, not four times the health. Enemies break into loose panels, wheels and motors. The actual hose jets can push those pieces around before they fade. Starting in wave two, a drone sweeps overhead before dropping five small bots at your last position. Move or glide out of the landing zone; the impact leaves cracks, dust and bouncing chunks.

Watch the amber lanes: a heavy bot tracks you during a short charge, then locks its aim just before firing. Its charge is half as long and its projectiles travel twice as fast as before. Step or glide between the lanes, duck behind cover, or take it out before it fires. Knocking it back won’t cancel the charge. Bots will break crates, drums and other light obstacles in their way; a reinforced barricade buys you more time. The purple hauler stops at range, marks its aim, then sends a widening plume of fire that turns to smoke. Sidestep, duck behind cover, or spray the flames back with a water jet. It leaves no burning spill when destroyed.

Dodge a locked Dozer volley to let it hit an escort. In waves 4, 7 and 9, look for a striped **Road Roller**. Step out of its marked lane after it locks. It can flatten a pack and stun itself against a wall or a heavy.

**Abrasive Jet** gives pressurized Needle spray +10/20/30/40% bot damage and bypasses the same share of armor reduction. Field Kit ranks become available from KIT levels 3, 5, 7 and 9. Other nozzles, the dry trickle, and Counterjet are unchanged.

- **Salvaged Impeller:** The first qualifying heavy wreck in Northbank (wave 7 onward) drops one orange part. Pick it up in combat or prep, then choose a permanent Bench fitting. **Booster Pump** reaches the same maximum faucet flow in 1.2 s instead of 2 s. **Ram Clutch** halves momentum loss on the first hard heavy impact of each continuous glide.
- **Grinding Paste:** With Rust Injector and Abrasive Jet, take the evolution on a subsequent Field Kit pick. Pressurized Needle builds rust 50% faster on heavy hulls. When the overhead bar turns gold, you've got a 1.2 s window off the hose to hit it at 9 tiles/s or faster. A clear hit finishes it, even through the Housing Market's armor. A slow slide or partial rust doesn't qualify; the hit still costs momentum.
- **Return to Sender:** Counterjet's existing guard can reverse up to three incoming bolts along their original paths. Returned bolts can hit bots, but not the mech or buildings.
- **Breakaway Planter:** An enemy that destroys your planter during combat triggers a one-time splash that clears hostile bolts within 2.5 tiles. It neither damages enemies nor clears returned bolts.

**Pressure Echo** is optional on every island. Rank I can appear at KIT 2 (8 XP); II requires KIT 6, and III requires KIT 8. Manual Pulse (Space or tap Pulse) is a 2.7 m close-range blast. Kills within its inner 1.8 m launch a visible traveling Echo. It deals damage when the front arrives, not when it launches. A bot can take one Echo hit and emit one ring per Pulse; simultaneous arrivals use the strongest one. Cover blocks hits, and the hose, Counterjet, ram and automatic gear cannot start or extend the chain.

Heavy wrecks send out larger, stronger fronts. A wreck killed by an Echo can relay it up to five hops in total, losing at least 35% of the previous hit's power on each hop. The first three hops stun survivors for 0.3 seconds without stacking. Charged attacks resume afterward; launched shots keep flying.

**Momentum Plow** is a three-rank Field Kit upgrade, with new ranks available from KIT levels 3, 6 and 8. A hard ram costs 1.25 tiles/s against a light bot or 3 tiles/s against a heavy before upgrades. Slow glides scatter bots outward without damage; damage climbs steeply with contact speed, and a fast hit shoves and briefly staggers heavies. Each rank reduces the normal impact penalty without removing it, so even a fully upgraded glide can bog down in a dense pack.

String together three or more hose, pulse, or glide takedowns to start a **Scrap Streak** at the top center of the screen. Keep the chain alive for score bonuses. Unattended sprinkler and side-gear takedowns don't extend it.

### Hose fittings

Open **Fitting Bench** above the Pulse gauge during preparation to equip two fittings and set a mutator on each slot. The bench is locked during combat, including in Pause. Press **Q** or tap the nozzle switch on the dashboard to swap between the two equipped fittings:

- **Needle**: a long, precise jet for targets lined up down a street.
- **Trident**: three diverging jets to cover an approach.
- **Street Fan**: a short, wide sheet for packs on your doorstep.
- **Twin Rotor**: two widening spirals sweep the street. Fit **Quad Rotor** for four strands or **Octo Rotor** for eight. Both are exclusive to Twin Rotor and take its one mutator slot. Close hits deal more damage and shove harder. Land four strands on one bot at once to match Needle damage at any range. Extra strands can cover more bots but can’t raise that cap.
- **Water Hammer**: **GAU** spins up from 4 to 18 small 30 mm water rounds per second over two seconds (0.8 L each). **Railgun** charges for one second, fires a narrow 80-damage jet (18 L), then cools for one second. The shot kicks your mech backward even at rest. The jet pierces and knocks back enemies but stops at walls. Release early to cancel the charge. With the standard fitting, each paid beat kicks you backward while gliding. **Backstop** trades 15% reach for 40% extra damage against targets within 0.75 tile of a hard face behind them.
- **Splash**: with water in the tank, hitting a bot can send droplets toward up to three dry, visible ground bots within eight tiles. Droplets fly at 16 tiles per second and soak targets without dealing damage or pushing them back. Holding the stream on a bot triggers a splash at most once every 0.6 seconds.
- **Chain Conductor**: sweep a group with **Street Fan**, swap to **Chain Conductor**, then hit a wet bot. The shock jumps up to three times between wet bots, up to eight tiles per jump. The first bot and visible targets within three tiles of it take 12 damage each. Farther jumps deal 9/6/3 damage according to jump order. Recharge: 0.4 seconds. **Capacitor Bank** stores up to three intercepted shots. Each discharge spends one stored charge for +3 damage to each bot it shocks.

Lead moving bots: aim where they’ll be when the water arrives. Turning the hose steers the next part of the stream, not the water already in flight. Heavier, faster shots carry more momentum and shove light bots farther than heavy ones. The charged **Railgun** hits instantly, but debris from a kill takes time to reach the next target.

A standard jet stops at terrain or the first living clanker in its lane. **Bank Shot** trades direct reach for one readable rebound off hard terrain on the Needle, and still stops at the first living bot it hits. **Flow Saver** fits the six original nozzles and uses 20% less water for 30% less shove. **Standard** leaves the nozzle unchanged.

### Field kit

Pick up salvage from defeated machines to queue three-choice upgrades without interrupting combat. You can still collect loose salvage during prep until you move to another district. The yellow triangle above Pulse counts the picks you have banked. Press **F** or tap the triangle during combat or prep to pause and choose one. **Esc** or **Later** keeps the same offers for later. Unspent picks carry into the next wave. The first pick costs eight salvage XP, and wave one still spaces out earned picks. Equip a **Meter Wasp** drone or a **Drain Bell** for automatic support. The third Field Kit pick offers **Rust Injector**. Keep the primary hose on a bot for 0.7 seconds to turn its hull copper and slow its drive, reaching full corrosion at 1.7 seconds. Ranks I–III slow by up to 36%, 42% and 48%. Advanced ranks need KIT 6 / 8 / 10 respectively. At rank IV, full corrosion also stuns for 0.5 seconds, once until all corrosion wears off. The effect holds for half a second after spraying and then fades. A rank-III tool paired with its matching part can evolve into **Wasp Fleet**, **Gutter Surge**, or **Catch Basin**. Drain Bell III plus Salvage Reel unlocks Catch Basin instead of Gutter Surge: a manual radial Pulse pulls in salvage and shoves soaked bots harder, without an extra damage ring. Magnet drops pull in loose salvage; bosses drop richer caches. Each wave gives you one reroll.

## Controls

Select any nozzle in the garage to test it immediately. Starting either shift goes straight to prep. Open **Field controls** in the garage or **Pause → Controls** during a shift for the animated guide.

On a touchscreen, use the left pad to move. The camera follows you, and Map switches to the whole district. During prep, select a deployable to see nearby valid tiles, then tap a tile to preview. Tap the same tile again to build. In a fight, hold and drag on the map to aim and spray; Counterjet, Pulse and Glide are on the right. Tap Counterjet to fire immediately; the button shows its cooldown. Hold Glide to use the thrusters. Tap Use to interact. Stop spraying and coasting beside a working tap to auto-refill.

- **Q:** Swap between your two equipped hose fittings. The nozzle indicator does the same on touch. Edit slots and mutators at the Fitting Bench before a wave.
- 👟 **WASD / arrows:** Move. 🎯 **Mouse:** Aim. ᕕ( ᐛ )ᕗ
- 🚿 **Hold LMB:** Spray, clean, and soak machines. 💥 **Press RMB:** Fire Counterjet (19 L). Its wide mouth catches close flanks. Inside 3 tiles it damages and shoves; from 3 to 5 tiles it only shoves. The central guard deflects up to three incoming bolts. Catch one within 1.5 tiles in the first 0.08 s for half a second off Pulse. During Glide, fire forward to brake or backward to accelerate. It fires on press, takes 1.25 seconds of combat time to recover, and never repeats on hold. The cooldown freezes while paused or choosing Field Kit gear. ( •̀\_•́)ง💦
- 🌀 **Space:** Fires radial Pulse (8 L, 5-second cooldown). The compact blast deals more damage and knockback up close. Pulse primes the nearest visible sprinkler within 5.2 tiles. With Pressure Echo equipped, close kills send out traveling rings. ヽ(•̀ω•́ )ゝ
- 🚰 **Active blue taps:** Stand in range with the hose and thrusters idle to refill your 300 L starting tank automatically. Stay at the same tap for two seconds to double the flow from 48 to 96 L/s. Leaving or using the hose or thrusters resets the flow. A weak trickle is still available when empty.
- **Emergency tanks:** Buy a reserve in prep for 12 CP. Buy all fills as many open slots as you can afford. Carry five at first, then choose **Reserve Rack** in a wave report to add one slot per rank (maximum eight). Press **R** or tap **+40 L** to add up to 40 L. You won’t spend a bottle while the gauge reads full. Bottles carry to the next wave.
- **Mech repairs:** Spend 12 CP to restore up to 25 HP on the between-wave upgrade screen or with **Repair** above the health gauge during prep. Repairs are unavailable in combat and don't change building health.
- **Hold Shift / Glide:** Launch quickly in your movement direction (or along your aim from rest). The thrusters use 19 L per second (15.2 on clean wet roads), carry momentum through turns, and let you ram robots at speed. Slow glide contact only nudges them. A fast glide can smash through street props and keep going; fixed walls and your own defenses still stop you. Press against your direction of travel to brake harder. Releasing Shift or running dry cuts thrust and smoothly blends into responsive walking. **Kickturn:** release Glide at speed and steer back within 150 ms to redirect momentum for 4 L. You start with one turn per continuous glide. One optional Field Kit pick unlocks unlimited turns from KIT 3. Re-engage the thrusters before another release and fresh countersteer. Even unlimited turns need speed and 4 L each. The water dial shows remaining turns (∞ for unlimited). **Near Miss:** glide past a hostile bolt to knock a small, capped amount off Pulse's remaining recharge.
- **Dash:** Glide at 6.5 tiles/s or faster, then double-tap the same WASD or arrow key within 250 ms to dash in that direction. On touch, tap Dash. Spend 12 L for a 0.2 s dash. A lethal light ram earns one more paid dash during that glide. Walls and heavy hulls stop the chain. Graze a bolt in the first 0.12 s for a Perfect Dodge. Direct hits still hurt.
- 🔧 **Press E near an interactable:** Ask Coolcode about local hazards 🤖, collect a pickup 📦, or pay for a repair during prep.
- 🪴 **1–5, then click a tile during prep:** Place a planter, barricade 🚧, sprinkler ⛲, field tap 🚰, or Switchbox. Place a sprinkler and Switchbox for 32 CP. The box hits up to three bots across connected wet tiles, then recharges for two seconds. During prep, Repair restores up to 65 HP to a property. Repair all pays for every repair needed by the surviving properties. Surviving defenses keep their remaining HP between waves in the same district. During the upgrade report, **1–3** choose an upgrade ⬆️.
- ⏩ **Enter:** Start the wave during prep. Choosing equipment after a wave takes you straight to the next prep. ⏸️ **Esc:** Pause or close the Clanker terminal. (￣o￣) zzZ

The tank dial rocks and throws a fan of spray under pressure, without costing water. The bottom-center cockpit puts water, your two nozzles and reserve tanks on the left, Pulse in the center, and health, Civic Points and up to eight acquired mech upgrades on the right. Side gear and its evolutions take priority, followed by passive gear and hose or tank fittings. The small numbers show ranks. Open **Pause → Equipment** for the complete list and evolution requirements. Field Works stays in its own prep toolbar. Pulse shows its live cooldown. Narrow and touch screens tuck earned upgrades beneath Pulse.

⛲ A sprinkler buys time to refill, but bots can dismantle it if you leave it exposed. Spread sprinklers across approaches: nearby heads share water pressure, and overlapping spray doesn't deal extra damage. Bots pour off the transports in packs, speed up on straightaways, and carry momentum into turns. Catch the group with a wide nozzle, or ram the edge of a pack to open an escape lane.

🚚 District moves leave local buildings and deployables behind but carry your equipment 🧰, civic points 🏅, and structural pressure forward. ⚙️ Settings let you adjust volume 🔊 and aim sensitivity 🎯, reduce shake and flashes, and turn dialogue subtitles off without hiding policy warnings ⚠️.

### Graphics quality

Open **Settings → Graphics quality**. **Auto** starts with full effects and lowers the render resolution and secondary effects if frame times drop; it gradually tries higher detail again once frames are steady. **Ultra** locks the sharpest image and the most spray and debris, **Balanced** caps pixel density, and **Performance** lowers the 3D resolution and effects budget further. HUD resolution, aiming, water coverage and enemy behavior are the same in every mode.

Only some street props can break. Spray them until they give way or catch several in a pulse to clear room. Nearby machines leave the buildings to chase you; they return to the properties once you get well clear. Red-pennant Couriers chase farther than the rest.

Run `bun run build` then `CHROMIUM_PATH=/path/to/chromium bun scripts/qa-graphics.ts` to smoke-test the presets, their persistence, and water spray and to sample frame times. Set `QA_SCREENSHOTS` to an output directory to capture the spray and wet street. Run `bun run release` followed by `bun scripts/qa-island-horde.ts` to check the island overview, nozzle controls, and firing the original six fittings in Chromium against the release build. Headless results vary by renderer and are not a hardware FPS guarantee.

🎨 The game uses procedural art and synthesized audio 🔉. An original metal score 🎶 layers in heavier percussion and lead guitar as hordes grow; the volume slider controls both music and effects. ♪(┌・。・)┌
