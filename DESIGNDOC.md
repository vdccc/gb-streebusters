# STREETBUSTERS — Implementation Brief

## 1. Goal

Build a playable single-player 2.5D arcade survival / territory-defense roguelite in Rust using Bevy. Think Vampire Survivors meets PowerWash Simulator, with absurd municipal bureaucracy, AI slop, housing-market satire and a guaranteed eviction ending.

The player is an underfunded street maintenance worker armed with a water hose, attempting to keep a neighborhood functional while increasingly ridiculous machines and institutions take it over. Winning individual waves makes the neighborhood more desirable, accelerating its eventual redevelopment.

Keep the tone chaotic, irreverent, deadpan and occasionally fourth-wall-breaking. Hostile units are fictional robots, sludge creatures and corporate machinery, not ethnic groups. Human residents (including Indian residents, if depicted) can be background characters, neighbors or helpful NPCs, with no nationality-based combat rules.

**Deliver a working game, not a framework or a design-only repository.** Make sensible implementation decisions independently. Prioritize game feel and a complete run over content quantity.

## 2. Technical direction

- threejs; use a stable, internally compatible dependency set and follow any existing repository conventions.
- 3D rendering, fixed orthographic camera at roughly 45–60 degrees, movement constrained to the XZ plane. No camera rotation needed.
- Desktop-first, keyboard and mouse; simple in-game menus and HUD.
- Generate models from cuboids, spheres, capsules and cylinders. Reuse meshes/materials. No external art, rigging, Blender, online AI calls or paid assets required.
- Use ECS plugins/systems for player, enemies, combat, navigation, waves, map, upgrades, dialogue, audio and UI. Avoid overengineering.
- Use fixed-step gameplay, simple planar collisions, spatial hashing if needed, and shared grid navigation or cheap steering. Visual water particles must not each be physics bodies.
- Provide a README with build/run instructions. Run formatting, checks and relevant tests before handing off.

## 3. Core run loop

One run is approximately 20 minutes: ten waves, each consisting of 20 seconds of preparation, 90 seconds of combat and 10 seconds of resolution (including upgrade selection). Pause timers while upgrade menus are open. End earlier if the player is incapacitated or the last protected objective falls.

1. **Prep:** spend civic points on planters, barriers, sprinklers, taps and repairs. Place objects on valid grid cells; preserve at least one path to objectives. Pick an upgrade when available. Allow skipping prep.
2. **Combat:** enemies enter from map edges and attempt to contaminate tiles, disable utilities or claim buildings. Hose them away, clear contamination, refill water and protect neighborhood objectives. Gain points from clean tiles, disabled machines and objectives saved.
3. **Resolution:** reward performance, remove remaining temporary enemies, repair only what the player pays for, offer one of three upgrades and increase structural pressure. Permanent map changes persist.
4. **Escalation:** higher pressure increases enemy budgets, closes utilities and converts tiles to construction zones. Good performance increases desirability and therefore pressure as well as income.
5. **Finale:** wave ten ends with a scripted rezoning and eviction. Better performance affects score, residents helped and unlocks, not the inevitable outcome.

A successful run should feel like a sequence of real local victories, not ten minutes of helplessness. The player can survive every normal wave. Do not fake random hits or silently invalidate upgrades to force the ending.

## 4. Player and combat

| Input | Action |
|---|---|
| WASD | Move on the ground plane |
| Mouse | Aim independently of movement |
| LMB | Continuous water stream |
| RMB | Expensive high-pressure burst |
| Space | Short cooldown radial water pulse / knockback |
| E | Refill at a tap or interact with helper |
| 1–3 | Select/place owned deployables during prep |
| Esc | Pause / settings |

Water is the primary resource. Start with about 100 units; spraying costs 8–12 units/sec, with taps allowing quick refills. Treat those numbers as tuning defaults. No ammunition pickups required. Keep at least one refill option accessible until the final scripted sequence; an emergency low-flow trickle prevents a hard softlock.

Hose gameplay uses a swept line or cone, applying saturation, cleaning and knockback to valid targets. Saturated robots short-circuit and scatter into scrap. Heavy units resist displacement. Enemies telegraph their actions. Contact or hazards can damage the player; human NPCs are not combat targets.

Make the hose feel good: visible pressure changes, spray particles, wet tiles, splashes, satisfying robot shutdown sounds, mild screen shake and readable hit feedback. Keep camera movement restrained and offer a reduced-effects option.

Upgrades: wider spray, longer stream, stronger knockback, larger tank, faster refills, water recycling, automatic sprinklers, better barriers, helper cooldown reduction. Offer three distinct choices per wave, with stackable but bounded effects.

## 5. World and enemy behavior

Use a compact tile grid (e.g. 32×24) with roads, sidewalks, buildings, water taps, objectives, obstacles and spawn gates. Track cleanliness and ownership per tile. Protect several residential buildings and a central public square. Contamination and claimed tiles interfere with movement or infrastructure; claimed territory reduces usable space.

The enemy director uses a per-wave spawn budget and weighted unit costs. Avoid spawning inside the player's immediate area. Cap active units to a sensible performance limit and queue additional spawns. Use silhouettes and colors to communicate enemy roles.

| Unit | Behavior | Model |
|---|---|---|
| Clerkbot | Moves toward objectives and files permits to claim them | Box body/head, paper plate |
| Sludge Hauler | Leaves dirty tiles; attracted to unclean areas | Compact tracked chassis with a grime tank |
| Inspector | Disables barricades or sprinklers after a visible windup | Tall capsule + clipboard |
| Bulldozer | Slowly pushes through light barriers | Cuboids + tracks |
| Delivery Drone | Flies over obstacles and drops sludge packets | Sphere + cylinders |
| Replicator | Periodically spawns cheap Clerk bots | Large glowing cube |
| Developer | Converts damaged buildings into construction sites | Large box robot + crane arm |

Only Clerkbot, Sludge Hauler and Bulldozer are required in the first playable build. Robot movement is procedural; no skeletal animation is necessary.

## 6. Economy and inevitable defeat

Track two distinct values:

- **Civic points:** spendable currency earned from cleanliness, defense and helping neighbors.
- **Structural pressure:** monotonically increasing run difficulty. Advances every wave regardless of performance; extra desirability adds modest pressure, with a cap so good play is still rewarding.

Starting spawn budget: approximately `12 * 1.35^(wave - 1)`, interpreted as unit-cost points, not necessarily simultaneous enemies. Increase unit diversity rather than relying exclusively on count or health. Reserve boss budgets separately.

Suggested permanent events:

- Wave 3: water surcharge.
- Wave 5: one refill station closes; another remains accessible.
- Wave 7: part of the arena becomes a construction zone.
- Wave 9: barricade permit revoked; existing defenses degrade rather than vanish instantly.
- Wave 10: final boss. Survive its attacks and hold remaining objectives until the clock expires. An enormous REZONED stamp lands, control ends, buildings become condos, and the player leaves in a moving van.

Score rewards waves completed, clean tile-seconds, objectives preserved, neighbors helped and resource efficiency. Show the breakdown. Early defeat gets its own short evacuation ending; full-run eviction earns a completion distinction. No normal victory ending, but there is a clear high-score objective.

## 7. Campaign and secret level

Implement Croatia first, then reuse the systems for map variants. A standard full run has three districts with carried-over upgrades, score and structural pressure. Load/transition between districts at wave boundaries; do not make each district a separate 20-minute run.

- **Croatia (waves 1–3):** Adriatic stone streets, terracotta roofs, courtyards, fountains. Narrow lanes. Mini-boss: Permit Office.
- **Central Europe (waves 4–6):** tram tracks, larger squares, more entrances. Mini-boss: Property Fund.
- **Canada (waves 7–10):** condos, snow piles, frozen taps and wide roads. Final boss: The Housing Market, a giant municipal building with stamping machinery.
- **Bonglandia (secret challenge):** rainy fictional UK-inspired district, terraced houses, broken drains. Reverse the roles: play a defective council robot trying to clear a maintenance-ticket quota while automatic sprinklers and rival machines disrupt you. Unlock after a completed run or through a debug shortcut. Optional; don't block the MVP on this mode.

Map themes affect architecture, weather and mechanics, not the ethnicity of enemies or residents.

## 8. AGI helpers and stupid AI jokes

Use entirely local, scripted dialogue and simple rule-based helpers. No actual model integration. Keep banter short, subtitles optional, and repeated lines on cooldown. Each helper must do something useful beyond being a joke.

| Helper | Mechanical purpose | Sample dialogue |
|---|---|---|
| AGI / the Clanker | Interactable terminal; explains mechanics, forecasts next wave, occasionally offers a free utility upgrade | "I have achieved general intelligence. Unfortunately, your tap requires administrator privileges." |
| Neon | Tactical hint voice; warns about incoming enemies, low water and exposed objectives | "Your left flank has entered its enterprise era." |
| Hydrogen | Systems hint voice; explains economy, pressure and map events | "Technically, you increased the value of the property you are being evicted from." |
| Claude Code Fragrance | Collectible cosmetic/perk: small temporary civic-point bonus or helper cooldown reduction | "Top notes of context window. Base notes of unresolved merge conflicts." |

Add an **Ask a Clanker** interaction: a small menu of contextual questions such as "How does this shit work?", "Why is my water gone?", "Why are there more bots?", "Can I win?" and "Fix my build." Replies should give correct gameplay information first, then an absurd aside. Example: "Refill at a blue tap by pressing E. I have rewritten this answer in Rust for performance."

Other pickup / upgrade names: Prompt Injection (extra sprinkler pulse), Context Window (larger water tank), Hallucinated Permit (one discounted repair), Token Economy (bonus civic points), Technical Debt (cheap temporary barrier), and AGI Soon™ (helper boost).

Ambient UI jokes: "Compiling municipal policy…", "Your eviction has been optimized.", "The clanker is thinking (allegedly).", "No bugs found. Four new laws generated." Make humor data-driven so more lines can be added without touching gameplay systems. Never use a joke in place of a necessary tutorial instruction.

## 9. Presentation and UX

- Chunky, readable low-poly shapes; warm buildings, blue water, high-contrast machine silhouettes. Avoid expensive effects and photorealism.
- HUD: wave/timer, water tank, health, points, pressure, neighborhood integrity and objective markers. Show warnings before structural events.
- Main menu, pause, upgrade selection, run summary, restart and basic settings (volume, sensitivity, screen shake/flash intensity).
- Use simple synthesized or procedurally generated sound effects if assets are missing. No copyrighted audio or official brand assets required.
- End screen: "YOU HAVE BEEN EVICTED" with score breakdown, waves completed, residents helped, robots disabled and liters consumed. Make restart immediate.

## 10. Implementation order and definition of done

1. Create Bevy app, arena, procedural models, camera, mouse aiming and movement.
2. Implement hose, water resource, refill stations, particles and one functioning enemy with collisions.
3. Add objectives, contamination, remaining enemy types, waves, economy and upgrade selection.
4. Add pressure events, final boss behavior, scripted eviction and score screen.
5. Add helper terminal, contextual Neon/Hydrogen hints and fragrance pickup. Polish feedback, menus, pause and restart.
6. Add district variants and secret challenge only after a full run works. Persist local scores/unlocks if feasible.

MVP acceptance: `cargo run` launches a playable game; a player can move, aim, spray, refill, defend objectives, buy upgrades, complete ten escalating waves and see the eviction/score screen. Both early loss and full-run endings can restart cleanly. Include a debug short-wave option for rapid testing. If time or complexity forces a choice, cut extra maps and cosmetic content before cutting the core loop.

Test wave transitions, finite water values, legal placements, persistent pressure, nonnegative currency, blocked-path recovery, guaranteed final resolution, and complete reset of run state. Report what actually works and any known gaps; do not claim untested features are complete.
