# Streetbusters R&D: Overtime

> **Campaign update:** The separate Overtime start proposed below was superseded. Both shifts now continue from Yokai into waves 11–19 with the current build. E1–E9 refer to those waves. The separate garage destination is Test Polygon. The original research, references and predictions follow.

**Can a better street save more homes than a stronger hose?** In Lockworks, you can lay foam across a crossing and leave to refill. In Exchange Yard, you can wait for a freight car to block a burst before crossing. In Spillway, you can bait a pump into opening its own inspection hatch. Each district asks the player to predict something different: where a pack will go, when a shot will get through, then where to stand to redirect it.

**Recommendation:** give Overtime its own garage entry, with three new levels, nine waves and one boss. Keep the original ten waves and Yokai intact. A fresh start lets the new hazards teach themselves without asking for another full shift first. This is a research proposal, not a patch or a balance report. Numbers are starting settings; impacts are predictions. The catalog is a pool of alternatives, not a single loot table.

| Decision                          | Open this section                                                                                                                    | First comparison                                                                                      |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------- |
| What should a run teach?          | [Three districts](#three-districts) · [The Receiver](#the-receiver)                                                                  | Walk the route with stock gear and an empty tank before adding any upgrades.                          |
| What earns a nozzle slot?         | [12 fittings](#new-hose-fittings) · [21 mutators](#fitting-mutators)                                                                 | Foam Loom vs Street Fan at a crossing; Needle Stitch vs Standard in a line and against a lone target. |
| What earns a draft pick?          | [18 gear and ability choices](#gear-and-ability-engines)                                                                             | Tow Spool vs ordinary Pulse on opposite sides of the same approach.                                   |
| What earns a place in a shipment? | [15 attackers](#attack-machines) · [15 support machines](#support-and-denial-machines)                                               | Teach one attack, add its district partner, then remove the partner at equal spend.                   |
| How will we know?                 | [Test range](#experimental-test-range) · [Performance measures](#how-to-measure-a-build) · [Paired experiments](#paired-experiments) | Replay a baseline against itself before attributing any difference to a change.                       |

**Reading the evidence.** IDs such as W01 identify designs; keys such as W-a point to a specific precedent and what to borrow. Diagrams describe proposed play. Linked screenshots, clips and illustrated guides show the reference games, not Streetbusters prototypes.

## What to test first

1. **Calibrate on shipped behavior.** Use the [garage lane](src/practice.ts) for reach, not damage. In live simulation, verify that Standard Needle stops at one hull, [Railgun](src/nozzles.ts) pierces two and stops on a third or a wall, and a dry refill trip costs time. A miscount here invalidates every subsequent comparison.
2. **Make one crossing worth defending.** Run Lockworks with Skater alone, then Silt Tender. Separately try W01, G01 and M01. For a combined build, lay foam, swap to Stitch and try to hold two slowed targets in line. Repeat with staggered arrivals. If the combined build wins equally on an empty straight road, investigate its single-target cost before adding more status effects.
3. **Prove the counters travel.** Take the same build to moving cover, then to the valves. Test both a player who never swaps and one who uses every trick. Neither should need a particular drop to finish. A feature that adds damage but never changes a route, target or firing decision is a poor use of a slot.

### Constraints from the game and the research

- **Show the consequence.** [Matthew Davis’s Into the Breach postmortem, slides 14–22 and 31–36](https://media.gdcvault.com/gdc2019/presentations/Into%20the%20Breach%20Postmortem%20Final.pdf#page=14) connects visible enemy intent with building defense and nonlethal moves. In real time, mark the threatened strip **and** the instant aim stops tracking. Ask players to point out a safe exit before showing them the result.
- **Spend pressure once.** [Valve’s pacing diagram, slides 81–82](https://cdn.cloudflare.steamstatic.com/apps/valve/2009/ai_systems_of_l4d_mike_booth.pdf#page=81) separates an active fight from relief. Streetbusters already [moves the next shipment](src/landing.ts). Do not also speed up a marked hazard. [Dispatch](src/fight.ts) expands leaders into packs: log actual bodies as well as budget, respect the [192-enemy ceiling](src/content.ts), and keep the new boss outside ordinary draws.
- **Keep the tell when the effects go away.** [Xbox Accessibility Guideline 103, with illustrated examples](https://learn.microsoft.com/en-us/xbox/accessibility/xbox-accessibility-guidelines/103) pairs cues across senses. Use a shape, a direction and a distinct sound for each commitment. Test muted, with reduced flashes and under a thumb. Never make a particular color or sound the only way to read a strike.

Use [the live rules](README.md), [two distinct fitting slots](src/nozzle-pair.ts), [Field Kit gates](src/survivors.ts) and [60 Hz simulation](src/game.ts) as the baseline. Keep new fittings on Standard while testing their base behavior. Start with one new offer in an eligible draft, not a larger hand. Measure existing recipe completion as well as how often players choose the new card. A comparison that silently displaces Rust Injector or a Bell fork is testing two changes.

## Three districts

The current campaign changes the streets around a familiar cluster of properties: Croatia’s promenade, Central Europe’s bridge crossings, Canada’s ice and breakable bypass. **Overtime** would change what the player watches. In Lockworks, read where a pack will end up. In Exchange Yard, read when the hose will have a clear shot. In Spillway, decide where to stand so the next shot works for you. The maps, timings and acceptance targets below are original proposals, not playtest results. ([L-a](#ref-l-a), [L-b](#ref-l-b), [L-c](#ref-l-c), [L-d](#ref-l-d), [L-e](#ref-l-e))

### Run rules and map key

Choose Overtime in the garage for a fresh E1–E9 run, separate from the existing campaign and ending. Keep at least one local property standing in each ordinary wave. Retain the timer or early shipment clear, two-arrival Map preview, prep repairs and Fitting Bench. Surviving defenses keep their HP within a district. After E3 and E6, leave buildings, deployables and loose salvage behind; carry equipment, banked picks, reserves, Civic Points and structural pressure forward. Spend on a field tap for three waves or save for repairs at the next stop. No terrain tolls or payouts. ([L-a](#ref-l-a), [L-c](#ref-l-c))

North is up. These are route diagrams, not tile grids. `P` property, `T` protected service tap, `t` ordinary tap, `+` junction, `#` solid barrier, `in` principal arrival. Keep the 300 L start and idle auto-refill; standing water never fills the tank. Movement keys or the left pad suffice for every terrain interaction. ([L-a](#ref-l-a), [L-b](#ref-l-b))

In prep, freeze machinery and show its full sweep. Reject builds on swept ground, valve exits or tap aprons, or if they close the last walkable route from spawn to `T` or from a landing to a surviving property. Check actual hull clearance. Reset machinery at wave end. Drive cues from 60 Hz combat ticks; pause freezes them. Retain outlines, numbers and direction marks with effects reduced. Short mode trims shipment counts and wave clocks, never warnings, escape windows or the opening demonstration. ([L-a](#ref-l-a), [L-b](#ref-l-b), [L-d](#ref-l-d))

### L1 · Lockworks — E1–E3

```text
          in             in
           |              |
   T-------P------+-------P----t   dry quay
   |              |            |
in +----->>>>>----+----->>>>>--+
   |              P            |
   +-----<<<<<----+-----<<<<<--+ in
   |              |            |
   +--------------+------------+   towpath
```

Two long sluices flank a lockkeeper’s cottage. The north quay connects two warehouses; three cross streets let players leave either channel. The southern towpath costs distance but never moves. Build at the mouths to catch displaced bots, or cover the cottage while refilling in the northwest. ([L-b](#ref-l-b), [L-f](#ref-l-f))

Every six seconds, alternate channels. Raised gate teeth count down for 1.5 s, then solid chevrons mark two seconds of flow. Add one tile/s along the arrows to the mech and grounded light bots, never to projectiles. Stop drift immediately at the bank; walls stop it without impact damage. Walk across the two-tile strip or ride it to cut off a pack. Unlike ice, the lane can move a stationary target. ([L-b](#ref-l-b), [L-f](#ref-l-f))

**E1** sends A01 Skater across the first current before introducing a second approach. **E2** puts S01 Silt Tender’s scrubbable seam on the preferred crossing: rinse it or take the next bridge. **E3** staggers opposite arrivals so riding east saves one warehouse but lengthens the return to `T`. ([L-a](#ref-l-a), [L-b](#ref-l-b))

**F8 target:** From rest at each channel centerline, walk perpendicular in both directions during peak flow. All four exits must take under one second without Glide, with zero drift on the first fully dry tick. ([L-f](#ref-l-f))

### L2 · Exchange Yard — E4–E6

```text
             in
          +---P---+
          |   t   |   north fan
   in ----+=======+---- in
          | [car] |   fenced siding
   in ----+=======+---- in
          |   T   |   south fan
          P---+---P
              in
```

A narrow freight siding separates a lone sorting office from two southern depots. Cross around either end, never across the rails. The fence passes shots; the freight car stops direct jets and bolts from either side. Its wheels stay behind the fence, eliminating crush traps. Unlike a fixed bridge, the shorter firing angle can disappear mid-burst. ([L-c](#ref-l-c), [L-d](#ref-l-d))

Park west initially. A striped destination board and bell give one second’s notice, then the car traverses in four seconds, dwells for two and warns before reversing. Resolve shots against the car’s position when they arrive. A committed burst still fires into steel. Follow its trailing edge to shoot back, or flank around a rail stop. Keep both end paths free of builds; put sprinklers just inside the fans instead. ([L-c](#ref-l-c), [L-d](#ref-l-d))

**E4** frames A02 Riveter across the siding so the first crossing interrupts its timed burst. **E5** introduces S02 Yard Marshal redirecting an escort around the other end. **E6** splits attacks between office and depots: refill safely behind the south wall or risk the forward tap to keep sight of the office. ([L-a](#ref-l-a), [L-c](#ref-l-c))

**F4 target:** Fire opposed test shots across the midpoint every tick for a full return trip. Require zero hits through the car and zero shots stopped by its previous position. ([L-c](#ref-l-c))

### L3 · Spillway — E7–E9

```text
                in
             P--1--+
            /   |   \
       in--2----H----3--in
          / \   |   / \
         P---+--T--+---P
             t     |
                   in
```

Three numbered valve pads sit between an outer service ring and a central pressure header `H`. Each has two clear sideways exits onto the ring. Properties sit outside the pressure spokes. Protect the southern service recess from pressure and construction; the southwest tap shortens the return to pad 2. ([L-a](#ref-l-a), [L-e](#ref-l-e))

Every eight seconds the header traces a narrow line toward the mech for 1.2 s, locks it with double rails, then fires one second later. Stand on a pad for **0.4 s (24 ticks)** to close its segmented ring. It stays primed while occupied and for **1.5 s (90 ticks)** after leaving. Bait the lock through the pad, then walk sideways. A hit consumes that pad’s charge and redirects the surge outward to shove bots off the approach. A miss vents at the rim; anyone still in the raw line risks knockback. No Use prompt, water spend or required fitting. ([L-a](#ref-l-a), [L-e](#ref-l-e))

**E7** demonstrates a single return before A03 Pile Driver marks its delayed ground impacts. **E8** lets S03 Bleeder temporarily divert one pad, never the last usable one; a crossed ring points to the alternatives. **E9** alternates threatened properties so the nearest valve is not always the useful one. After the last prep, **B1 The Receiver** takes over the header. Keep the numbers, lock cue and exits; the familiar return now exposes a manifold branch. ([L-a](#ref-l-a), [L-e](#ref-l-e))

**F7/F8 target:** At each pad, walk off at lock with an empty tank. Require three clean escapes and three single redirects; repeat with hits 91 ticks after departure and require none. ([L-e](#ref-l-e))

<img src="https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/590380/ss_4b985c7747c1ff0b7fbbf3eaf8ca5a1272f0dadb.600x338.jpg?t=1755610784" width="560" alt="Into the Breach shows projected hits with numbered tiles and arrows on a crowded grid.">

Subset Games, _Into the Breach_ ([L-a](#ref-l-a)). The numbered path stays legible among the units. Use that space for the Pile Driver’s four impacts.

### District sources

- <a id="ref-l-a"></a>**L-a** [Subset Games — Into the Breach, description and visual gallery](https://store.steampowered.com/app/590380/Into_the_Breach/) — threatened civilian buildings and telegraphed attacks; look at how little space separates a target from a counterplay position.
- <a id="ref-l-b"></a>**L-b** [GameFAQs — Detritus Conveyors](https://gamefaqs.gamespot.com/pc/205477-into-the-breach/faqs/76363/detritus-conveyors) — arrow-directed movement before enemy action can undo a push. Lockworks makes that timing visible in real time.
- <a id="ref-l-c"></a>**L-c** [Official TF2 Wiki — Community Payload strategy](https://wiki.teamfortress.com/wiki/Community_Payload_strategy) — the cart shields a crouching Scout and can obstruct sentry sight. Transfer the obstruction, not the escort objective.
- <a id="ref-l-d"></a>**L-d** [Official TF2 Wiki — Payload, visual: Gold Rush and Badwater checkpoints](https://wiki.teamfortress.com/wiki/Payload) — fixed tracks and marked rollback sections make movement predictable; the yard substitutes a timetable.
- <a id="ref-l-e"></a>**L-e** [Guild Wars 2 Wiki — Ascalonian Catacombs, Detha’s Plan](https://wiki.guildwars2.com/wiki/Ascalonian_Catacombs_%28explorable%29) — separate bait and chain-pulling teams coordinate spike traps. A lingering prime lets one pilot do both jobs.
- <a id="ref-l-f"></a>**L-f** [Official Factorio Wiki — Transport belt, visual and history](https://wiki.factorio.com/Transport_belt) — the 0.6.0 entry describes avoiding player entrapment at belt edges. Apply that lesson at the dry bank.

## The Receiver

### B1 · Make the pump open its own inspection hatches

Yokai demolishes Northbank’s buildings and hydrants, pursues the mech and punishes sustained frontal spray. **The Receiver** stays bolted to Spillway’s central sump. The player chooses which of three municipal pump branches to disable first by standing in precisely the wrong place, then leaving it. Borrow Knucklotec’s bait-and-escape rhythm ([B-a](#ref-b-a)), Scaldera’s separate strike on an exposed target ([B-b](#ref-b-b)) and Wako Tako’s reuse of a traversal skill in combat ([B-c](#ref-b-c)). Here, the skill is leading a pressure shot through a valve.

After E9, clear wave threats and temporary diversions. Keep surviving properties, defenses, damage, kit, water, reserves and funds for one last repair and refit prep. Preview the three pipe connections before combat. No demolition, fresh property grant, supply flights, reinforcements or victory by timeout. Keep at least one property and the mech alive. Short mode leaves B1 unchanged.

### Read one pipe at a time

Original sequence for branch 2. Match the stamped numbers at both ends of each pipe: 1 north, 2 west, 3 east. All timings and damage values below are proposals, not measured results.

```text
TRACK    [pump | 2 shut] - - - - - (2: mech)   dotted aim follows
LOCK     [pump | 2 shut] ========= (2: full)   double rails freeze
                                       ↓       walk out either side
IMPACT   [pump | 2 shut] >>>>>>>>> (2: trip)   shoe prints now clear
RETURN   [pump | 2 OPEN] <<<<<<<<< (2: spent)  follow pipe back; spray
```

Use the same three floor valves as E7–E9. Keep the mech’s center on a pad for 24 consecutive ticks (0.4 s); a toothed ring fills, then stays full while occupied. Leave early and it empties. Leave full and it remains primed through the first 90 ticks off the pad (1.5 s), expiring before tick 91. No Use input, aimed shot or water cost. A broken branch folds its plate flat and crosses out its number.

**Decide before lock:** take the nearest live valve, finish the partially damaged branch farther away, or skip a shot to refill. As in L3, freeze the heading from the header to the mech’s center at lock. The first live pad intersected by that centerline is the only candidate. Mark it with a linked-pipe symbol while primed. Walking away changes the charge timer, never the heading.

**Sample once**, after updating occupancy on the first discharge tick. A primed candidate routes the surge back to its matching hatch instead of outward into bots. Consume its charge; if still occupied, require an exit before the next 24-tick prime. Standing through impact still hurts. No candidate or an unprimed one means bypass: vent at the rim, leave every pad’s progress intact and apply the property penalty below. A late prime cannot rescue this shot.

### Fixed attack score

Use 60 simulation ticks per second. Read rows in order; opening and bypass are alternatives. Pause and Field Kit selection freeze all clocks.

| Beat      |    Ticks | Tell, response and consequence                                                                                      |
| --------- | -------: | ------------------------------------------------------------------------------------------------------------------- |
| Intake    |  78 + 72 | Gauge rises for 78 ticks, then L3’s dotted aim tracks for 72. Move onto a pad or toward the tap.                    |
| Lock      |       60 | Jaws clamp; solid edges stop turning. Walk sideways beyond the marked one-tile half-width, measured to mech center. |
| Discharge |       12 | The marked floor strip hits the mech at most once for 16 HP; a return stops the strip at the pad’s far edge.        |
| Opening   | 30 + 210 | Arrows reverse harmlessly for 30 ticks, then one hatch lifts for 3.5 s. Spray the exposed coupling.                 |
| Bypass    |       90 | On a miss, the relief gauge vents into the street main. The marked surviving property loses 5 HP once at vent end.  |
| Recovery  |       90 | All hatches shut. No attack; reposition or refill.                                                                  |

**Example, first cycle (ticks start at 1):** Intake runs 1–150. Stand on 2 for ticks 127–150 to finish the prime. Lock on that position before movement on 151. Even counting 151 as the first tick off the pad, the charge lasts through 240. Walk clear during 151–210. The strike on 211 samples just 61 ticks off the pad. Discharge ends on 222; arrows reverse on 223–252. Aim back along pipe 2 and hit the exposed coupling on 253–462. A continuous close-range Needle stream starting on 253 would break it on 372.

Mark the bypass recipient from intake onward: highest remaining property HP, ties by stable property ID. A successful return protects it even if the player spends the entire opening refilling. Check whether a low-HP survivor makes one learning mistake too costly before increasing the penalty.

### Three branches, one machine

Start each coupling at two seconds of close-range, unmodified Needle damage. Preserve partial damage. With three live branches, use the table alone. With two, precede each intake with a relief blast from the broken plate: hatch stripes fill for 72 ticks, then a two-tile-radius disk hits once for 10 HP over 12 ticks; allow 36 clear ticks. With one left, alternate the two spent plates in break order, **one blast per cycle**. Latch phase changes at recovery. The third break immediately shuts down the pump and ends the fight. There is no separate core HP pool.

Only an open coupling accepts damage. Count direct weapon hits, damaging splash, Pulse, damaging rams and automatic gear or defense hits that reach it during the opening. Use normal range, cover and falloff. Automatic targeting sees only the exposed part. Ignore control effects, including shove and stun. No spillover, stored hits through shutters, window extensions or attack resets from repeated taps. An early first or second break closes that hatch without advancing the next attack.

**Keep the southern recess usable.** Reserve both sideways exits per pad, the service ring, the southern access path and the tap apron from construction throughout L3. Lay out the ring and tap route beyond every relief disk with full hull clearance. A fixed pressure baffle shields the southern path and apron: aim still tracks the mech inside, but clip the preview, lock and discharge at the baffle’s near face. Never swivel toward a valve instead. Locking there forces bypass. The rest of the ring can still take a discharge. A dry mech can route pressure, walk to water and use normal idle refill.

A wipe ends the run; Restart begins fresh at E1. On victory, show the gauges falling to zero and list the properties still connected to water in the Overtime report. Leave Yokai’s ending and scores untouched.

### Acceptance probes

- **F7, three-branch header:** Compare held fire, rapid taps and layered damage. Require identical lock deadlines, one opening per return and exactly three permanent breaks. Sample on ticks 90 and 91 off a pad; expect a return then a bypass in separate trials. Check that the bypass consumes no other prime.
- **F6/F8, dry Spillway with one property:** Complete a return, refill and reach each pad without Glide. Lock on the southern apron and check that the strip stops at the baffle but the property still pays. Walk the service path during each relief blast. Repeat on touch with sound off and reduced effects; if the locked strip and return arrows blur together, change their silhouettes before adding effects.

<img src="https://static0.polygonimages.com/wordpress/wp-content/uploads/chorus/uploads/chorus_asset/file/22727066/Zelda_Skyward_Sword_Earth_Temple_30.jpg?q=50&amp;fit=crop&amp;w=825&amp;dpr=1.5" width="560" alt="Scaldera’s eye is exposed on the ramp after a counter.">

Nintendo via Polygon ([B-b](#ref-b-b)). Separate the moment the armor opens from the hit that exploits it. On the pump, a raised hatch should show the same opportunity without a flash.

### Boss sources

- <a id="ref-b-a"></a>**B-a** [NintendoSoup — Knucklotec guide](https://nintendosoup.com/guide-defeat-knucklotec-super-mario-odyssey-sand-kingdom/) — bait a fist onto ice, flee, then turn the stunned hand against its owner.
- <a id="ref-b-b"></a>**B-b** [Visual: Polygon — Scaldera’s ramp, inhalation and exposed eye](https://www.polygon.com/zelda-skyward-sword-hd-switch-guide-walkthough/22598507/scaldera-boss-fight-earth-temple) — arena supplies enable a counter; the exposed target still needs a separate attack.
- <a id="ref-b-c"></a>**B-c** [Tim Turi, PlayStation Blog — Astro Bot hands-on, “Robot octopus boss battle”](https://blog.playstation.com/2024/06/12/astro-bot-hands-on-report/) — the preview’s traversal gloves also break Wako Tako’s mask. Transfer the reuse of a learned action, not the gloves.

## New hose fittings

**Try W01 first.** A right-angle stripe across a Lockworks exit lets the player leave one approach briefly to defend another. That tests a different skill from keeping Needle on a moving target. W02–W12 are Bench alternatives, not another dozen slots. Keep the two prep choices, one mutator per slot and the usual swap.

These are original adaptations. All figures are starting guesses; the predictions compare against replacing that fitting with Needle (Street Fan if already carrying Needle) on the same route with the same partner. No playtest results are implied.

### How to read the shots

Aim by direction with mouse or touch. Hold to repeat unless release is specified. Costs are per launch; intervals are minimum times between launches, including across swaps. Use 60 Hz combat ticks. Without enough water, only the existing weak trickle fires. Each moving front stops at the first bot, solid cover or stated range unless noted. Check moving freight throughout flight; clip secondary effects independently against cover. No movement effect cancels committed attacks, moves B1 or operates a valve.

| Top view, firing east | Keep visible even with reduced effects                                  |
| --------------------- | ----------------------------------------------------------------------- |
| W01 `mech → ┃`        | Hatching across the road; erase from both ends as time runs out.        |
| W04 `mech → ○ → ┤`    | Moving release marker; two short side ticks show the actual crosscut.   |
| W08 `mech → ◇ ↗`     | Hollow supply line, solid discharge arrow. A broken line means no flow. |

### Buy time on a street

**W01 · Foam Loom ([W-a](#ref-w-a), [W-b](#ref-w-b)).** Aim **along** the incoming route, not across it. At first contact or five tiles, the shot lays a four-tile ground strip perpendicular to the shot, two tiles to each side of the endpoint. A direct hit also deals light damage. The strip stays put for 2.4 s from landing, even after a swap. Ground bots crossing lose 35% drive speed for 0.6 s; no stacking. Keep two lines, oldest replaced. **10 L every 0.8 s.** Swap to Needle for stragglers. A Skater already committed can coast through. **F5:** later first property contact, even after turning away.

**W02 · Washboard ([W-b](#ref-w-b), [W-c](#ref-w-c)).** Aim along a pursuit lane. A floor jet lays three raised water ridges at one-tile intervals, ending early on contact. Each collapses under the first wheel crossing it within 1.5 s, kicking that bot sideways toward the side you were strafing at launch (right if stationary). **9 L every 0.9 s.** Steer lights into a sprinkler; a lone leader can spend every ridge. **F3:** more seconds inside sprinkler reach.

**W03 · Safe Passage ([W-d](#ref-w-d)).** Shoot into a Riveter burst. A hollow rolling water drum swallows two hostile bolts over six tiles, then collapses; hitting a bot first spends the drum on a weak shove. **15 L every 1.2 s.** Keep Counterjet for a close leak. No reflection, no protection from ground strikes. **F6:** add a Riveter firing down the return lane; expect fewer bolt hits on the mech en route to the tap.

### Choose where the water opens

**W04 · Crosscut ([W-e](#ref-w-e)).** Hold to send a capsule down a gap; release within 0.7 s or reach seven tiles to fire two perpendicular two-tile jets, one hit per side. Early collision spends everything on a direct splash. **11 L every 0.9 s.** Follow with Trident. Excellent between parallel queues, poor into the leading hull. **F3:** more distinct flank hits per liter.

**W05 · Return Main ([W-f](#ref-w-f)).** Aim through a light escort. A water hoop grazes one bot outbound and turns at the second hull or eight tiles. A hull that triggers the turn takes the single solid return hit immediately. Otherwise the hoop cuts toward your position at turnaround, spending that hit on the first bot within eight tiles on the way back. Walls burst it either way. **12 L every 1 s.** Glide sideways to change an open return lane; glide too far and it misses. **F2:** line up the rear bot at tile six for more rear-target damage before the front bot falls.

**W06 · Cistern Charge ([W-e](#ref-w-e), [W-g](#ref-w-g)).** Fire at a convoy leader within five tiles. The first hull carries a swelling bladder. Release to rupture it, automatically after 1 s or on destruction, soaking and damaging up to three visible bots within 1.5 tiles. Misses drain away. **13 L every 1.2 s.** Swap to Chain Conductor after rupture. A fast leader can outrun its escort. **F5:** more successful chain links per convoy.

### Work around freight

**W07 · Gutter Runner ([W-b](#ref-w-b)).** Aim obliquely into a freight face within four tiles. The stream follows the face in the aim's tangential direction for up to three tiles, hitting the first bot alongside. It falls off at an edge or stops at another wall; square impacts and direct hits only splash. **7 L every 0.5 s.** Pair with Water Hammer for open streets. **F4:** less time exposed to hit a cover-hugging Riveter.

**W08 · Swivel Standpipe ([W-g](#ref-w-g)).** Hold toward an empty gap to plant a head four tiles out; early contact wastes the placement. Drag to turn its three-tile cutting jet parallel to your aim. Release, broken supply sightline or 1.5 s ends flow. **5 L to plant, then 12 L/s.** Guard your blind side with Pulse. Freight can sever the feed. **F4:** more damage from behind cover without shooting through it.

**W09 · Sluice Gate ([W-c](#ref-w-c), [W-d](#ref-w-d)).** Fire toward a doorway within four tiles. At impact or range, raise a two-tile transverse curtain for 0.8 s. The first hostile bolt caught or bot crossing bursts it **forward**, hitting one bot within two tiles. **12 L every 1.4 s.** Hold the exit with Street Fan. Side shots can waste the discharge. **F5:** with a Riveter covering the exit, expect fewer bolt hits on the retreating mech.

### Make movement count

**W10 · Slipway ([W-a](#ref-w-a)).** Paint a straight twelve-tile wet road up to first impact, lightly washing that target. **2 L every 1 s;** film lasts 2 s. Glide along it and ram with Momentum Plow. No extra discount: Glide drops from 19 to 15.2 L/s. On otherwise dry pavement, 32 wet Glide ticks pay for one primer; 30 ticks lose 0.1 L, 60 save 1.8 L. Even 120 ticks save at most 5.6 L net. **F6:** compare an open twelve-tile approach with a short, obstructed one. Count every primer and only credit Glide ticks the film turns from dry to wet.

**W11 · Drawstring ([W-b](#ref-w-b), [W-g](#ref-w-g)).** Tag a bot within four tiles. The next hit on a different bot within 1 s consumes both tags and stretches a hose between them for 0.8 s. Misses and repeat hits waste water without resetting the window. Expiry or target death clears the pending tag. Only one hose at a time; firing resumes when it breaks or expires. The first third bot crossing takes a cutting hit and snaps it. Cover, loss of either endpoint or six tiles of separation breaks it harmlessly. **4 L per tag, 0.3 s apart.** Pulse can drive a crossing. Weak against pairs. **F3:** more kills while disengaging.

**W12 · Rebate Reel ([W-f](#ref-w-f), [W-g](#ref-w-g)).** Aim within five tiles at an ordinary bot or an exposed B1 branch. The first damaging hit per shot ejects one water pouch two tiles back toward the firing position, even on a kill. Blocked shots pay nothing. Walk over the pouch within 1 s to reclaim 4 L, capped by actual spend and tank space; cover spills it. **10 L every 0.8 s.** Kickturn back for the catch or dodge a pressure lane instead. **F7:** fewer refill trips per exposure cycle, potentially more mech hits.

### Fitting sources

- <a id="ref-w-a"></a>**W-a** [PlayStation Blog — Foamstars guide and gameplay GIFs](https://blog.playstation.com/2023/09/14/foamstars-open-beta-party-launches-this-month-heres-everything-you-need-to-know/) — watch routes form under fire; friendly foam speeds travel, opposing foam slows it.
- <a id="ref-w-b"></a>**W-b** [Inkipedia — Angle Shooter](https://splatoonwiki.org/wiki/Angle_Shooter) — the lingering trail marks later crossings. Borrow the trail, not the rebound already covered by Bank Shot.
- <a id="ref-w-c"></a>**W-c** [Blizzard — Mei, Ice Wall and Endothermic Blaster](https://overwatch.blizzard.com/heroes/mei) — forward barrier placement and slowing spray; use permeable obstacles to preserve routes.
- <a id="ref-w-d"></a>**W-d** [Official TF2 Wiki — Short Circuit](https://wiki.teamfortress.com/wiki/Short_Circuit) — a traveling orb consumes metal to clear projectiles; limit catches here.
- <a id="ref-w-e"></a>**W-e** [Official TF2 Wiki — Detonator](https://wiki.teamfortress.com/wiki/Detonator) — detonate in flight; transfer timing to release rather than commandeering Counterjet.
- <a id="ref-w-f"></a>**W-f** [League of Legends Wiki — Sivir, Boomerang Blade](https://wiki.leagueoflegends.com/en-us/Sivir) — direction reversal creates a second opportunity; make the return path matter even for recovery.
- <a id="ref-w-g"></a>**W-g** [Riot Games — Orianna, Command: Protect](https://www.leagueoflegends.com/en-us/champions/orianna/) — a separate ball attaches to an ally and damages enemies in transit; separate the water's origin or destination from the mech.

## Fitting mutators

**Try M01 first.** Give the player two durable bots in a row, then stagger them. A good Needle Stitch user should step sideways to recover the second hit; someone defending against a lone heavy should want Standard back. That distinction matters more than a higher damage total. ([M-a](#ref-m-a), [M-f](#ref-m-f))

These are **Overtime Bench alternatives**, one mutator per slot, replacing rather than stacking with Standard, Bank Shot, Flow Saver or the Hammer options. The six bases and their current patterns come from `src/nozzles.ts` and the README. All changes and numbers below are proposals. The last column predicts a direction against the same unmodified fitting, with spawn order, kit and starting water held constant. No playtest results are implied.

**Common limits.** Keep hold-and-aim, including touch. Count combat ticks at 60 Hz. Keep normal travel, water draw while held (including pattern gaps), reach, cadence and first bot per lane unless specified. Clip every path against current cover. Count each hull once per tick across overlapping lanes; keep the stronger hit. Secondary hits cannot build Rust, trigger further effects or operate valves. Count B1 as one hull and respect exposure. No dry-trickle bonuses. Swapping cancels pending shots without refund; tapping or swapping cannot restart a cycle early. Show active lanes and gaps with solid and broken outlines even under reduced effects. ([M-a](#ref-m-a), [M-b](#ref-m-b), [M-c](#ref-m-c), [M-d](#ref-m-d))

### Needle

| Candidate                                                | What changes and what it costs                                                                                                                       | Expected difference                                                                   |
| -------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| **M01 Needle Stitch** ([M-a](#ref-m-a), [M-c](#ref-m-c)) | Spray 12 ticks, skip six. Hit the first bot at 120% damage and the second at 75%, then stop. Abrasive Jet applies only to the lead hit. No shrapnel. | F2 higher combined damage; F1 roughly 20% less sustained damage before travel losses. |
| **M02 Sight Glass** ([M-a](#ref-m-a))                    | After 24 ticks on one hull, gain 30% damage but halve jet width. Lose focus on a miss or release. Shove stays halved even before focus.              | F7 more damage per long opening, fewer hits on crossing escorts.                      |
| **M03 Pilot Hole** ([M-f](#ref-m-f))                     | Double damage to the first breakable street prop; lose 15% bot damage. The jet stops on the breaking tick. Exclude defenses and freight.             | F4 fewer liters to clear a firing lane.                                               |

### Trident

| Candidate                                           | What changes and what it costs                                                                                                                    | Expected difference                                                    |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| **M04 Crossroads** ([M-b](#ref-m-b))                | Outer jets bend inward after two tiles, crossing at four. Keep three lanes; crossing never triples damage. Lose both wide flanks beyond the bend. | F4 more bot contacts through narrow freight gaps.                      |
| **M05 Ratchet** ([M-b](#ref-m-b), [M-c](#ref-m-c))  | Fire only left, center, then right for eight ticks each at double strand pressure. Each lane goes silent for 16 ticks; no extra damage.           | F5 greater peak sideways displacement of an escort, lower pack damage. |
| **M06 Tailpipe** ([M-b](#ref-m-b), [M-e](#ref-m-e)) | Turn the right prong straight backwards at half reach. It shoves one pursuer without damage or Rust. Two forward jets remain.                     | F6 fewer rear hits on the run to a tap.                                |

### Street Fan

| Candidate                                              | What changes and what it costs                                                                                                            | Expected difference                                                                 |
| ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| **M07 Dustpan** ([M-e](#ref-m-e))                      | Redirect four side jets’ shove toward the centerline. Halve forward shove; stop lateral movement at the line. Never drag heavies.         | F3 more bots aligned for a Needle swap.                                             |
| **M08 Storm Grate** ([M-b](#ref-m-b), [M-d](#ref-m-d)) | Outer pair wets without damage at 40% extra reach. Inner three retain damage but lose wetting. No double application at overlaps.         | F3 more distant wet targets after a half-second sweep, fewer nearby chain starters. |
| **M09 Squeegee** ([M-e](#ref-m-e), [M-f](#ref-m-f))    | Centre lane scrubs one sludge tile at twice normal speed, stopping there until clean. Lose the two outermost lanes even on clean streets. | F8 lower time to reopen a fouled crossing.                                          |

### Twin Rotor

Keep two distinct targets and compute pressure from the actual spiral radius. A narrower orbit must not exceed muzzle pressure.

| Candidate                                           | What changes and what it costs                                                                                                                                                              | Expected difference                                                      |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ |
| **M10 Waist Ring** ([M-b](#ref-m-b))                | Halve radius between three and five tiles; widen it 40% elsewhere beyond the throat. Blend transitions over half a tile.                                                                    | F2 higher damage at midrange, less close control.                        |
| **M11 Governor** ([M-b](#ref-m-b), [M-c](#ref-m-c)) | Pause rotation for 12 ticks whenever strands are farthest apart three tiles out, then resume. Lose 20% reach. Frozen strands still clip terrain.                                            | F5 longer uninterrupted contact on parallel escorts, more center misses. |
| **M12 Flywheel** ([M-b](#ref-m-b), [M-e](#ref-m-e)) | While gliding, reverse rotation every 15 ticks to sweep the same sector repeatedly. Lose 25% damage while walking. Keep phase through dash and release so tapping cannot pick a new sector. | F8 more repeated contacts on Skaters crossing a current.                 |

### Water Hammer

Use one paid Standard beat as the damage and water unit, with one recoil event per cycle. No GAU ramp, Railgun penetration or Backstop bonus.

| Candidate                                             | What changes and what it costs                                                                                                                        | Expected difference                                                  |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| **M13 Double Knock** ([M-c](#ref-m-c))                | Split a beat into two 60% slugs 12 ticks apart, then wait 24 ticks. Lock both headings on launch; keep firing from the current muzzle.                | F4 more damage through brief openings, more misses against strafers. |
| **M14 Bell Mouth** ([M-b](#ref-m-b), [M-f](#ref-m-f)) | First bot takes 65%; splash hits up to two other visible bots within 1.5 tiles for 30% each. No splash from terrain or secondary kills.               | F3 higher damage per liter in tight groups.                          |
| **M15 Kerb Jack** ([M-e](#ref-m-e))                   | Replace forward shove with a perpendicular kick toward the nearer side of the aim lane, left on ties. One light per beat, half damage; no wall crush. | F5 fewer escort seconds blocking the convoy leader.                  |

### Chain Conductor

Require a wet starter. Keep the 24-tick recharge and spend at most one Capacitor Bank charge per successful discharge. Check visibility at each jump; break distance ties by stable spawn order.

| Candidate                                                  | What changes and what it costs                                                                                                                              | Expected difference                                |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| **M16 Busbar** ([M-d](#ref-m-d))                           | Fork from the starter to the three nearest eligible neighbors for five damage each. No onward jumps; sacrifice reach around corners.                        | F3 more simultaneous finishes among weakened bots. |
| **M17 Long Lead** ([M-d](#ref-m-d))                        | Jump once to the farthest eligible bot within 1.5× normal link range for 12 damage. Lose the remaining two links.                                           | F5 earlier damage to a trailing support bot.       |
| **M18 Circuit Breaker** ([M-d](#ref-m-d), [M-e](#ref-m-e)) | Spend the entire chain on one visible hostile bolt within two tiles of the starter. Erase it without reflection or charge gain. No bolt means no discharge. | F4 fewer Riveter hits, fewer escort kills.         |

### Cross-fitting options

Each fits any of the six Standard bases. Keep the original lane count, Hammer cadence and Conductor link limit. Apply bonuses only to direct spray.

| Candidate                                             | What changes and what it costs                                                                                                                                               | Expected difference                                            |
| ----------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| **M19 Outrigger** ([M-a](#ref-m-a), [M-e](#ref-m-e))  | After 30 stationary firing ticks gain 25% reach. Moving immediately cuts reach to 80% of Standard until braced again. Recoil counts as movement.                             | F4 more time hitting a distant shooter between freight passes. |
| **M20 Washdown** ([M-c](#ref-m-c), [M-f](#ref-m-f))   | Taking 40 L from a tap primes 60 firing ticks of double road-wetting width, clipped to open ground. Always lose 20% damage. One reserve of wetting; bottles cannot prime it. | F6 lower Glide water cost on the return trip.                  |
| **M21 Slipstream** ([M-d](#ref-m-d), [M-e](#ref-m-e)) | Hit two different bots within 30 ticks for 15% faster walking for 36 ticks. Lose 30% shove. No refresh during the boost, ram bonus or carried speed into Glide.              | F8 less time inside current lanes during pack fights.          |

### Mutator sources

- <a id="ref-m-a"></a>**M-a** Official TF2 Wiki, [Machina — visual: tracer and penetration demonstration](https://wiki.teamfortress.com/wiki/Machina#Demonstration). Full charge enables penetration through players but not buildings. Borrow the hard stop and commitment, not another charged rifle.
- <a id="ref-m-b"></a>**M-b** Official TF2 Wiki, [Panic Attack — visual: successive spread patterns](https://wiki.teamfortress.com/wiki/Panic_Attack#Demonstration). A fixed pellet grid widens with repeated fire. Predictable geometry can impose a range cost.
- <a id="ref-m-c"></a>**M-c** Official TF2 Wiki, [Beggar’s Bazooka — visual: loading and releasing a barrage](https://wiki.teamfortress.com/wiki/Beggar%27s_Bazooka#Demonstration). Up to three stored rockets trade preparation for burst output. Automatic cycles avoid another touch gesture.
- <a id="ref-m-d"></a>**M-d** Blizzard, [Winston — Tesla Cannon and perks](https://overwatch.blizzard.com/en-us/heroes/winston/). Chain Lightning caps extra targets at two; Electric Charge rewards distinct contacts with movement speed. Separate link count from mobility.
- <a id="ref-m-e"></a>**M-e** Blizzard, [Lúcio — Soundwave and Wall Ride](https://overwatch.blizzard.com/en-us/heroes/lucio/). Short-range displacement and movement-conditioned knockback suggest measuring space gained separately from kills.
- <a id="ref-m-f"></a>**M-f** Official Deep Rock Galactic Wiki, [Bulldog — Magic Bullets](https://deeprockgalactic.wiki.gg/wiki/%22Bulldog%22_Heavy_Revolver). Terrain ricochets and extra ammunition cost direct damage. Borrow the explicit damage price for utility; Needle already has Bank Shot.

## Gear and ability engines

**Try Tow Spool first.** A Pulse normally makes space. Now it can also peel one attacker off a property, at the risk of pulling it into your escape route. That decision takes one press, works on touch and matters even with the starting hose. Test it on the bank of a Lockworks current before adding any other card. ([G-a](#ref-g-a))

These are **Overtime candidates**, not one enormous draft pool. The source key records observed mechanics; the cards, numbers and predicted outcomes below are proposals. Compare each against spending the same pick on existing gear, with matching shipments and loadouts. Times are combat seconds; distances are tiles.

Use the F-series layouts with **free controls** instead of scripted inputs. In F3 omit the foam opener; in F4 extend the wall for a full second of parallel Glide before the corner and leave room to peek. In F6 arrive at least 60 L short, allow a full draw and include a return trip. Add a visible Dozer overlooking the tap for G03/G09; allow four paid casts before the G03 catch attempt.

### Passive triggers

G01–G10 are single-pick Field Kit cards from E2, like Return to Sender. Admit only the candidates under study to ordinary open slots. None takes a nozzle slot or requires a new input. ([G-i](#ref-g-i))

| Card                                    | Trigger → effect and cost                                                                                                                                                                      | Prediction → measure                                                                                                                            |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| **G01 Tow Spool** ([G-a](#ref-g-a))     | **Manual Pulse:** nearest visible surviving light in the blast moves up to 1.5 toward you **instead of** being pushed. Stop at contact; other targets resolve normally. Same 8 L and cooldown. | F5: fewer property strikes; check extra mech hits within 1 s of towing.                                                                         |
| **G02 Cross Thread** ([G-b](#ref-g-b))  | **Paid handoff:** hit the same bot with both equipped slots within 1.5 s. The second hit strips 6 additional HP once per 4 s; swapping alone earns nothing.                                    | F1 with two equipped weapons and a killable target tough enough to survive the opener: more deliberate swaps per kill; compare liters per kill. |
| **G03 Fourth Stroke** ([G-c](#ref-g-c)) | **Fourth paid manual Pulse or Counterjet:** leave a stationary 2-tile catch tray for 2 s. It collects the first hostile bolt as 6 L, lost at full tank. No advance credit.                     | F6: players time the fourth cast; count useful catches per four casts.                                                                          |
| **G04 Route Book** ([G-d](#ref-g-d))    | **Three XP pickups at least 3 apart consecutively within 6 s:** gain 25% walking speed for 2 s. Use original drop positions; reset the count on payout.                                        | F5 with three XP drops spaced 3 apart along the approach: longer collection routes without longer absences; time away from properties.          |

### Mobility and defense

| Card                                    | Trigger → effect and cost                                                                                                                                                                                                                                | Prediction → measure                                                                                                                                         |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **G05 Curb Runner** ([G-e](#ref-g-e))   | **Parallel Glide:** after 1 s alongside a fixed wall within 0.75, steer twice as sharply for 0.6 s. Once per glide; no extra speed or phasing.                                                                                                           | F4: fewer corner crashes per lap.                                                                                                                            |
| **G06 Ballast Shoes** ([G-e](#ref-g-e)) | **Brace:** leave directional input neutral and hold fire off for 0.5 s on a current. Forced drift still qualifies. Suppress drift for 1.5 s or until directional input resumes; firing is allowed once braced. 6 s recharge. No protection from impacts. | F8 current lane under Dozer fire: more aimed shots from lanes; compare time exposed to fire.                                                                 |
| **G07 Survey Peg** ([G-f](#ref-g-f))    | **Dash out, brake back:** countersteer within 0.5 s of dash end to retrace up to 2 tiles toward its start over 0.25 s. Costs 6 L; solid obstacles stop return. No ram or dodge credit.                                                                   | F4: safer peeks; measure return completion and water spent per peek.                                                                                         |
| **G08 False Cab** ([G-g](#ref-g-g))     | **Perfect Dodge:** leave a silhouette at the graze for 1.5 s. One visible Dozer within 5 may aim a new burst there. Require a clear sightline, full warning and an open dodge path; skip unsafe redirects. Never retarget committed fire. 8 s recharge.  | F3 with a flanking Dozer to graze and another 5 tiles out behind the first Clerk row: more Clerk hits from crossfire; check mech hits from redirected bolts. |
| **G09 Storm Shutter** ([G-h](#ref-g-h)) | **Finish a continuous 60 L tap draw:** erect a 2-wide screen toward the nearest visible shooter for 2 s. Stops one bolt in either direction, including returned fire. Once per tap visit.                                                                | F6: fewer interrupted long fills; track stationary damage.                                                                                                   |
| **G10 Crumple Zone** ([G-c](#ref-g-c))  | **First damaging hit during Glide:** absorb up to 10 damage by cutting thrust and halving speed. Must release to restart; 12 s recharge.                                                                                                                 | F3: smaller opening hits but more follow-up contacts; compare total 2 s damage.                                                                              |

### Automatic side tools for a solo defender

G11–G14 use three ranks in the ordinary combination pool from E2. Slashes show I/II/III. Return Coil accelerates their recharge; Pressure Gate scales damaging impacts only. Keep the opening Meter Wasp or Drain Bell offer. ([G-c](#ref-g-c), [G-i](#ref-g-i))

| Tool                                      | Trigger → effect and cost                                                                                                                                                                                                                                                  | Prediction → measure                                                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| **G11 Relief Cart** ([G-c](#ref-g-c))     | **Leave a tap after drawing 40 L this visit:** immediately deduct 12/18/24 L from the tank and park it on the departure tile for 10 s. Skip if that would empty the tank or a cart is active. Move 3 away, then cross to reclaim once, up to tank capacity. 12 s recharge. | F6: shorter return stops despite smaller outbound tanks; count expired liters.                                            |
| **G12 Signal Kite** ([G-g](#ref-g-g))     | **Light begins approaching a property within 4 of you:** lure it toward your last clear street tile for 1/1.5/2 s. One pursuit every 7 s; never interrupt an attack.                                                                                                       | F5: more time to intercept; measure seconds to first property hit.                                                        |
| **G13 Wreck Press** ([G-a](#ref-g-a))     | **Heavy falls within 5:** launch one plate along its final heading for 4, dealing 12/18/24 damage on first contact with a bot. Cover stops it; 5 s recharge.                                                                                                               | F2 with a killable heavy at depth 3 facing an escort at 6: compare plate hit rate against a heavy facing across the lane. |
| **G14 Claims Adjuster** ([G-f](#ref-g-f)) | **Nearby property loses HP:** after 2 s restore up to 4/6/8 of that hit if you stayed within 3 and the property survived. One claim every 15 s, two per wave.                                                                                                              | F5: more last stands; compare HP saved against damage elsewhere.                                                          |

### Evolution forks

From E4, spend a pick on **one evolution per base tool**, once its recipe is complete. Meter Wasp has three mutually exclusive choices: **Night Watch, Spotter Wasp or Wasp Fleet**. Relief Cart has two: **Rolling Depot or Fire Main**. Components stay equipped. Show every sibling, its requirements and the permanent lockout in Pause → Equipment before commitment. The choice should change what players do next, not just how quickly the same action repeats. ([G-i](#ref-g-i))

| Evolution and recipe                                                           | Trigger → replacement                                                                                                                                                                                                                               | Prediction → measure                                                                                                                                              |
| ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **G15 Night Watch** — Meter Wasp III + Salvage Reel I ([G-d](#ref-g-d))        | **Collect XP near a property:** station the Wasp there for 5 s instead of orbiting. One post within 3 of pickup; no relocation until expiry.                                                                                                        | F5 with an XP drop beside the property: more remote kills; compare damage taken by the unattended mech.                                                           |
| **G16 Spotter Wasp** — Meter Wasp III + Pressure Gate I ([G-b](#ref-g-b))      | **Drone volley:** replace damage with a 2 s sight mark. Your next paid direct hose hit consumes it for 14 extra damage. One mark total.                                                                                                             | F1 with a killable target in drone range: stronger focus fire; measure expired marks and time to kill.                                                            |
| **G17 Rolling Depot** — Relief Cart III + Turbine Bearings I ([G-e](#ref-g-e)) | **Cart departure:** instead of parking, the cart rolls 5 along your exit heading, stopping at cover. Same 24 L debit, expiry and 3-tile departure requirement; collect only once stopped.                                                           | F6: less backtracking; compare distance per recovered liter.                                                                                                      |
| **G18 Fire Main** — Relief Cart III + Return Coil I ([G-c](#ref-g-c))          | **Cart departure:** apply G11’s eligibility checks and deduct 24 L once on exit. Spend that deposit immediately to prime the nearest visible unprimed sprinkler within 5 once, leaving no cart. With no valid head, park the same deposit normally. | F5 with a tap, a 40 L draw and an unprimed sprinkler covering the approach within 5 of departure: more useful sprinkler hits; compare property HP saved per 24 L. |

**Locks and exploits.** Preserve Drain Bell pair priority, then rotate eligible singles through the existing queue. Show the locked-out siblings by name even when only one fits. Keep Rust’s third-pick introduction, Echo gates, banked pick order, Later and reroll behavior. Check for longer waits to see a complete recipe. ([G-i](#ref-g-i))

Resolve Pulse damage and Echo origins before towing; Catch Basin boosts outward pushes only. Never drag through freight, restart a committed attack or move a Receiver branch. Tie-break by distance then stable ID. A fixed chevron identifies the tow target even with flashes reduced. No automatic effect starts an Echo, Scrap Streak or another gear trigger. Count casts, not pellets or Stitch contacts. Cart transfers and sprinkler priming never trigger Last Drop, tap credit, refunds or other gear effects. Discard overflow and expired deposits; spent primings never return water. Clear temporary objects at wave end; freeze all timers during drafts. ([G-a](#ref-g-a), [G-c](#ref-g-c))

### Gear sources

- <a id="ref-g-a"></a>**G-a** [Digital Extremes — Mag](https://www.warframe.com/en/game/warframes/mag): Pull gathers enemies in front; Polarize creates useful debris. Borrow direction and wreck position.
- <a id="ref-g-b"></a>**G-b** [Riot — K’Sante](https://wildrift.leagueoflegends.com/en-us/champions/ksante): damaging abilities mark targets for a follow-up attack. Separate setup from payoff.
- <a id="ref-g-c"></a>**G-c** [Digital Extremes — Protea](https://www.warframe.com/en/game/warframes/protea): fourth-cast passive, breakable shield satellites and delayed supply drops. [Visual: TheKengineer’s Dispensary demonstration at 8:00](https://www.youtube.com/watch?v=oJNLGzRRt7I&t=480s).
- <a id="ref-g-d"></a>**G-d** [Visual: Riot — Bard, Traveler’s Call gameplay loop](https://www.leagueoflegends.com/en-us/champions/bard/): collectible chimes reward detours; companions assist attacks.
- <a id="ref-g-e"></a>**G-e** [Riot — Taliyah](https://wildrift.leagueoflegends.com/en-us/champions/taliyah): Rock Surfing rewards wall proximity; quarry terrain changes the next cast. Make location matter.
- <a id="ref-g-f"></a>**G-f** [Blizzard — Tracer](https://overwatch.blizzard.com/en-us/heroes/tracer): Recall restores location and health. Split those benefits and cap each separately.
- <a id="ref-g-g"></a>**G-g** [Digital Extremes — Loki](https://www.warframe.com/en/game/warframes/loki): Decoy draws fire. Redirect a single decision rather than disabling a crowd.
- <a id="ref-g-h"></a>**G-h** [Digital Extremes — Volt](https://www.warframe.com/en/game/warframes/volt): Electric Shield blocks incoming fire. Borrow directional protection without the damage bonus.
- <a id="ref-g-i"></a>**G-i** [Blizzard — Season 15 Perks](https://news.blizzard.com/en-gb/article/24175767/season-15-honour-glory-overwatch-2s-boldest-gameplay-evolution-yet): two minor and two major alternatives per hero at launch. Use distinct choices within Streetbusters’ existing recipe structure.

## Attack machines

The three debuts each teach one decision: **cross the lane, wait out the burst, step behind the impact**. A04–A15 are alternatives for comparison, not another dozen compulsory introductions. All machines, costs and timings below are proposals. The last column names an expected benefit and a measurement that could argue against it. Source keys identify borrowed principles, not identical enemies.

### District debuts

**A01 Skater · E1 Lockworks · cost 2** ([A-a](#ref-a-a), [A-b](#ref-a-b)). A low chassis spreads its two skate rails. A hooked stripe shows a crossing and a short sideways exit. After 0.8 s it cuts across the current in 0.5 s, then skids along the exit for 0.4 s. On pavement its angled wheels supply the same turn. One contact hit; no Roller-style pack crush or wall stun. Walk behind the bend and spray the broadside. First show it crossing an empty lane. In F8 compare second-pass hits on wet and dry roads: players should learn the hook, not fear every current.

**A02 Riveter · E4 Exchange Yard · cost 3** ([A-b](#ref-a-b), [A-c](#ref-a-c)). Three pins rise above a freight edge; a sidecar peeks out for 0.8 s, locks one ray, then fires three bolts 0.25 s apart. It stays exposed another second. Unlike a Dozer volley, the danger is crossing too soon. Wait for pin three, then advance spraying; moving freight intercepts shots, never redirects them. In F4 measure hits from the last bolt and bursts entirely wasted against cargo.

**A03 Pile Driver · E7 Spillway · cost 4** ([A-d](#ref-a-d), [A-e](#ref-a-e)). A tall square ram lifts; four numbered footprints appear along a valve approach. After 1 s the ram sends impacts down the line at 0.3 s intervals, stopping at solid cover. Each footprint expires immediately; one hit per victim per sequence. Step sideways or cross behind the first strike. Unlike the Roller, the chassis stays put. In F8 look for successful crossings between beats and time lost reaching the valve.

### Attack alternatives

| Machine · cost                                                  | Tell and attack                                                                                                                        | Stock answer                                                      | Placement, prediction and check                                                        |
| --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| **A04 Stapler · 2** ([A-e](#ref-a-e))                           | Two raised jaws mark parallel strips; both slam after 0.9 s, leaving the center open.                                                  | Hold the middle and spray through the jaws.                       | F3 plaza: reward standing still; count hits while centered.                            |
| **A05 Cable Car · 3** ([A-f](#ref-a-f))                         | A tug uncoils two sparking links for a 2 s pursuit. Only the trailing links hurt, once each.                                           | Turn around a corner and hose the exposed reel.                   | F6 outer loop: encourage wider turns; measure refill detours.                          |
| **A06 Manhole Jack · 2** ([A-d](#ref-a-d))                      | A drill folds under a traveling lid; after 1 s it erupts once at the marked stop, then rests for 1.2 s.                                | Walk past the stop, turn and spray.                               | F4 open flank: dislodge campers; count eruptions hidden by freight.                    |
| **A07 Tollgate · 3** ([A-a](#ref-a-a), [A-e](#ref-a-e))         | A hinged beam draws a quarter-circle. Crossing its trip stripe starts a 0.8 s delay before one swing.                                  | Trigger it, back out, attack the hinge during reset.              | F3 side street: invite baiting; count escorts caught by the beam.                      |
| **A08 Surveyor · 3** ([A-b](#ref-a-b))                          | Twin sight poles triangulate a point ahead of movement. After 0.7 s one bolt flies to that fixed point.                                | Brake or reverse as the sights meet.                              | F8 straightaway: challenge constant Glide; compare hits after braking versus cruising. |
| **A09 Angle Grinder · 3** ([A-g](#ref-a-g))                     | A tilted disk previews both legs of a bank shot for 1 s; one rebound off a fixed wall only.                                            | Step inside the angle or guard the bolt with Counterjet.          | F4 masonry corner: contest predictable cover; count hits outside preview.              |
| **A10 Seed Drill · 2** ([A-g](#ref-a-g))                        | A split hopper spits one toothed puck backward while retreating. It arms after 0.9 s and bursts on contact for 2 s, once.              | Stop chasing or spray the puck apart.                             | F3 fork: temper pursuit; measure pursuit hits and accidental route closures.           |
| **A11 Bellows · 3** ([A-d](#ref-a-d))                           | Accordion ribs compress for 0.8 s. A capsule travels three tiles and bursts in a narrow hollow ring, once.                             | Close inside the ring or back away beyond it.                     | F1 boulevard: reward approaching a shooter; count safe inward dodges.                  |
| **A12 Hot Cart · 3** ([A-b](#ref-a-b))                          | A tipping crucible marks a disk for 1 s, then pours a 1.5 s damaging pool. No slow, one burn per crossing.                             | Take the dry side or rinse the pool away.                         | F6 bypass: trade water for distance; compare liters spent with seconds saved.          |
| **A13 Bolt Cutter · 4** ([A-c](#ref-a-c))                       | Two long pincers clamp a property corner. After 2 s each intact jaw takes one bite, then releases.                                     | Spray one jaw off to halve the loss; finish the second up close.  | F5 exposed frontage: enable partial saves; record jaws left at impact.                 |
| **A14 Mail Mortar · 4** ([A-h](#ref-a-h))                       | A raised chute lobs one finned parcel over low cover. It ticks visibly beside a building for 1.5 s before exploding.                   | Hose the parcel away from the façade before chasing the launcher. | F5 walled lot: shift aim to ammunition; track successful diversions.                   |
| **A15 Demolition Dolly · 4** ([A-g](#ref-a-g), [A-e](#ref-a-e)) | A dump bed lowers for 1 s and releases one powered wheel down a fixed property lane. It detonates at first solid contact or after 3 s. | Spray the wheel apart at range or sacrifice a planter.            | F5 long avenue: create an interception race; measure warning-to-contact time.          |

### Dispatch limits

`src/content.ts` prices Courier, Clerk and Sludge at 1, Inspector at 3 and Dozer at 4. In `src/fight.ts`, a paid draw can also bring a bonus roster entry, and each roster entry gets three escorts. **Charge the proposed cost before expansion.** Replace paid draws only; never put these machines in free seats, replica batches or airdrops. A Riveter replaces one Inspector’s spend, not three escorts. Compare both total bodies and property damage at equal spend in F5. ([A-c](#ref-a-c), [A-f](#ref-a-f))

Start with one new attacker in its debut shipment, at most two active thereafter. Reserve one siege attack per property. Forbid a Skater exit through a sludge seam, a Riveter burst across a Roller escape lane, and a Pile Driver sequence across the only usable valve while a Bleeder diverts another. Never mine or pool the last tap. If no walking escape remains, delay the later windup, not the announced strike. Keep outlines and beat marks under reduced effects; resolve ties by spawn order at 60 Hz. ([A-b](#ref-a-b), [A-e](#ref-a-e), [A-f](#ref-a-f))

### Attack references

- <a id="ref-a-a"></a>**A-a** [Blizzard — Reinhardt: Charge and Earthshatter](https://overwatch.blizzard.com/en-us/heroes/Reinhardt) — forward commitment versus frontal ground impact; distinguish the moving body from the strike.
- <a id="ref-a-b"></a>**A-b** [Wube — Modern Spitter, animation and targeting clips](https://factorio.com/blog/post/fff-279) — firing posture, predictive aim and lingering splash; show when changing direction matters.
- <a id="ref-a-c"></a>**A-c** [Inkipedia — Flyfish, paired launchers](https://splatoonwiki.org/wiki/Flyfish) — opening pods signal volleys; losing one reduces offensive capacity.
- <a id="ref-a-d"></a>**A-d** [Blizzard — Venture, Burrow and Tectonic Shock](https://overwatch.blizzard.com/en-us/heroes/venture) — damaging emergence, short-range bursting charge and shockwaves suggest distinct safe distances.
- <a id="ref-a-e"></a>**A-e** [Inkipedia — Slammin’ Lid, underside and pilot](https://splatoonwiki.org/wiki/Slammin%27_Lid) — proximity triggers a slam that can hit allies; the recovery invites retaliation.
- <a id="ref-a-f"></a>**A-f** [Inkipedia — Steel Eel, articulated body](https://splatoonwiki.org/wiki/Steel_Eel) — pursuit obstructs routes and exposes a rear target; limit trail length for solo play.
- <a id="ref-a-g"></a>**A-g** [Blizzard — Junkrat, launcher, trap and tire](https://overwatch.blizzard.com/en-us/heroes/Junkrat) — bounce, contact trigger and mobile explosive give projectiles different interception rules.
- <a id="ref-a-h"></a>**A-h** [Inkipedia — Drizzler, umbrella and projectile](https://splatoonwiki.org/wiki/Drizzler) — shooting the incoming payload can turn it against its sender; here displacement alone can save a building.

## Support and denial machines

**Give the player a reason to spray somewhere other than the nearest hull.** These Overtime machines work behind an escort. None attacks the mech or a property directly. Unlike Inspectors, Developers and Replicators, they cannot switch off equipment, convert a building or print reinforcements. The first three are the proposed introductions; S04–S15 are alternatives to try **instead**, not additions to every wave. Costs and timings below are starting hypotheses, not measured balance.

### Three introductions

**S01 · Silt Tender — Lockworks E2 · cost 3 ([S-a](#ref-s-a), [S-b](#ref-s-b)).** A transverse rake unfolds across one upstream escort lane, clear of the Skater’s exit and the player’s escape from its hook. After 1 s it stamps a three-tile ribbed sludge seam for 4 s. The first light caught starts a 0.8 s countdown; a second can join it for a joint release behind the Skater. Spray a rib to release its occupant now and leave a clean gap that later lights cross without stopping. Cut early to stagger arrivals at a property, or leave the pair bunched for Pulse. In F3/F8, use a Skater and two trailing lights to compare clustered kills with surprise double hits on properties.

**S02 · Yard Marshal — Exchange Yard E5 · cost 3 ([S-c](#ref-s-c), [S-d](#ref-s-d)).** A forked semaphore points to one Clerk and draws a dashed turn around moving freight. After 1.2 s the Clerk takes that flank for up to 3 s, still walking toward the same property. One order; no teleport, speed bonus or retargeting a committed strike. Draw the Clerk’s outline, route and exit marker over freight. Require a fully visible Clerk for the entire attack windup or cancel the strike. Shove the Clerk off the painted turn or hose the Marshal before dispatch. With a Riveter watching the straight route, expect more lateral movement. In F4/F5 run freight across the flank and count sidesteps and hits without a visible windup (target: zero).

**S03 · Bleeder — Spillway E8 · cost 4 ([S-e](#ref-s-e)).** A bellows opens and a striped suction hose runs **out** of one unprimed floor pad toward a waste drum. After 1.5 s it diverts that pad for at most 2 s, once. Stand on the pad during warning to win the tie, spray the drum, or prime another pad. Never touch an occupied, priming, primed or committed choice. Cancel immediately if no other usable pad remains. Pair with Clerks before trying a Pile Driver. F8 should show route changes and **zero** lost commitments or all-pad lockouts. Omit from B1.

### Support alternatives

Each row describes an original machine. The last column pairs a prediction with the observation that could overturn it.

| Machine · cost · evidence                                     | Tell → intervention                                                                                             | Stock answer and pack fit                                                | Prediction / watch                                            |
| ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------ | ------------------------------------------------------------- |
| **S04 Patch Press** · 3 ([S-f](#ref-s-f))                     | A square stamp descends for 1.2 s; one wounded Clerk regains at most 6 HP once.                                 | Separate the pair with Pulse in L1.                                      | More focus fire; measure extra liters per kill.               |
| **S05 Ballast Jack** · 3 ([S-f](#ref-s-f), [S-g](#ref-s-g))   | Outriggers clamp one escort to the road for 2 s. It resists half the shove but cannot advance.                  | Hose the stationary escort at an L1 current exit.                        | Rewards steady aim; count failed displacement attempts.       |
| **S06 Pace Cart** · 3 ([S-g](#ref-s-g))                       | A drum shows two moving chevrons. Two nearby lights gain 15% walking speed for 2 s, never faster attacks.       | Push them outside the drum’s two-tile ring in L1.                        | Tighter arrivals; check minimum reaction time at homes.       |
| **S07 Wick Wagon** · 2 ([S-a](#ref-s-a), [S-e](#ref-s-e))     | A sponge roller dries two marked wet road tiles once, breaking a Switchbox route.                               | Rewet the gap behind it in L2; draw only near an active circuit.         | Encourages manual maintenance; count missed discharges.       |
| **S08 Tarpaulin** · 4 ([S-b](#ref-s-b), [S-h](#ref-s-h))      | Scissor arms stretch a one-tile curtain for 2 s. It catches jets and enemy bolts, never bodies.                 | Walk through or bait a Dozer into wasting fire in L2.                    | Turns cover against shooters; track hidden tells.             |
| **S09 Return Winch** · 3 ([S-c](#ref-s-c))                    | A hook latches for 1 s, then reels one wounded light back two clear tiles, still vulnerable.                    | Shoot along the cable in L2; freight crossing it breaks the pull.        | Creates lined shots; measure cleanup delay.                   |
| **S10 Toll Booth** · 3 ([S-d](#ref-s-d), [S-i](#ref-s-i))     | Twin ticket arches mark a shortcut across an open L2 apron for 1.5 s. One Clerk can skip two tiles.             | Spray either arch; exits must stay outside property attack range.        | Shifts interception forward; log unseen exits.                |
| **S11 Claim Surveyor** · 3 ([S-d](#ref-s-d), [S-e](#ref-s-e)) | A tripod projects a lot outline for 1.5 s. One idle Clerk favors that property for 3 s despite distant bait.    | Approach closely to reclaim aggro. L2, two surviving properties minimum. | Demands closer defense; compare damage concentration.         |
| **S12 Fuse Caddy** · 2 ([S-e](#ref-s-e), [S-h](#ref-s-h))     | A copper kite over one light grounds the next secondary electrical arc within 3 s, then cracks.                 | Hose the passenger directly in L3; only offer against arc builds.        | Changes target order; count wasted chain activations.         |
| **S13 Blotter** · 2 ([S-a](#ref-s-a), [S-f](#ref-s-f))        | A folding towel snaps shut after 1 s, removing wet status from two lights once without drying pavement.         | Re-soak the pair in L1.                                                  | Tests spray sequencing; measure repeat water spend.           |
| **S14 Parcel Magnet** · 2 ([S-c](#ref-s-c))                   | A horseshoe lifts up to three loose salvage pieces for 3 s without moving them.                                 | Spray the magnet for immediate release behind an L2 pack.                | Tempts a detour; check delayed kit picks and lost XP.         |
| **S15 Spill Sock** · 3 ([S-a](#ref-s-a), [S-b](#ref-s-b))     | A perforated boom spans one tile for 3 s, shielding one light from the next redirected floor jet, then tearing. | Hose the boom first in L3; leave valve operation untouched.              | Rewards setup; count pressure releases that feel ineffective. |

### Dispatch and escape rules

In `src/content.ts`, lights cost 1, an Inspector or Drone 3, a Dozer 4 and a Replicator 6. `src/fight.ts` expands each regular leader into a four-pack. Buy support **in the leader slot**, not as a free escort. For example, S02 replaces one Inspector at equal spend; keep the three ordinary escorts. Skip ineligible draws before spending.

Start with one live support district-wide and one intervention per hull. Only ordinary light escorts qualify. Each can receive just one beneficial buff per wave, including a repair; this limit does not exempt it from lane hazards. No support chains, resurrected units or new cargo. On destruction or wave end, cancel active effects and release captives and salvage. Never undo a spent one-shot such as a repair, a completed move or a dried tile.

After its intervention ends or fails, the machine folds up and takes the shortest open route to the map edge, vulnerable until it leaves. When the last threat falls and no spawns remain, dismiss any remaining support immediately and clear the wave without a chase.

Reserve a walkable refill circuit and a safe exit from every marked hazard. Exclude tap footprints and mandatory crossings; never interrupt automatic refill. Reject a combination if moving cover or a locked attack removes the remaining answer. In F6/F8 test with an empty tank and Pulse unavailable. On each 60 Hz tick, honor existing strike locks, then resolve player counters and pad claims before new support effects. A same-tick counter beats dispatch; it cannot redirect or erase a locked strike. Keep silhouettes, ground outlines and countdown notches visible on touch and reduced effects without relying on particles or sound.

### Support references

- <a id="ref-s-a"></a>**S-a** [Guild Wars 2 Wiki — Toxic Trail](https://wiki.guildwars2.com/wiki/Mistlock_Instability:_Toxic_Trail) — blocking a toxic trail attack absorbs it, cleanses poison and pulses Exposed to nearby enemies; borrow the reward for intervening.
- <a id="ref-s-b"></a>**S-b** [Blizzard — Mei, visual: Ice Wall](https://overwatch.blizzard.com/en-us/heroes/mei/) — placed terrain changes a lane; shrink the footprint.
- <a id="ref-s-c"></a>**S-c** [Blizzard — Lifeweaver, visual: Life Grip](https://overwatch.blizzard.com/en-gb/heroes/lifeweaver/) — pulls and protects an ally; borrow relocation without immunity.
- <a id="ref-s-d"></a>**S-d** [Official TF2 Wiki — Engineer Robot, visual: robot silhouette](https://wiki.teamfortress.com/wiki/Robot_engineer) — forward teleporter exits announce logistical pressure; mark the destination.
- <a id="ref-s-e"></a>**S-e** [Official TF2 Wiki — Sapper, visual: attachment silhouette and sapped Sentry](https://wiki.teamfortress.com/wiki/Sapper) — visible hardware identifies the affected asset; avoid indefinite shutdown.
- <a id="ref-s-f"></a>**S-f** [Official TF2 Wiki — Medic Robot, visual: wheeled support silhouette](https://wiki.teamfortress.com/wiki/Medic_Robot) — follows one patient; keep the pairing, cap the benefit.
- <a id="ref-s-g"></a>**S-g** [Blizzard — Lúcio, visual: Crossfade and Sound Barrier](https://overwatch.blizzard.com/en-us/heroes/lucio/) — nearby speed boosts and temporary protection suggest short escort windows.
- <a id="ref-s-h"></a>**S-h** [Blizzard — D.Va, visual: Defense Matrix](https://overwatch.blizzard.com/en-us/heroes/dva/) — frontal projectile interception suggests directional protection.
- <a id="ref-s-i"></a>**S-i** [Blizzard — Symmetra, visual: Teleporter](https://overwatch.blizzard.com/en-us/heroes/symmetra/) — paired temporary endpoints make a shortcut legible.

## Experimental test range

### Keep the quick preview. Add a street.

Today, selecting a garage nozzle fires a fixed demonstration. `src/practice.ts` holds most sprays for 1.44 seconds, allows longer Hammer variants, cancels chassis drift and restores water on release. The plates report coverage, reach and liters. A plate can light up without a bot losing a single HP. In combat, Railgun recoil changes the next shot, a living bot can screen another and refilling costs time. The existing `?yokai=1` shortcut offers a real duel with ten kit picks, not a way to repeat a particular parry. Keep both shortcuts. ([F-a](#ref-f-a), [F-b](#ref-f-b))

**Proposed: Garage → Test range → choose a fixture → Run.** Start paused. For example, pick F2, hold Needle on the front target, pin the result as A, then try M01 Needle Stitch as B. Watch _when the rear target loses HP_. A higher total alone would not demonstrate penetration. All layouts and timings below are proposed test settings, not measured results. ([F-a](#ref-f-a), [F-c](#ref-f-c))

```text
TEST RANGE    F2 · Line    Seed 41    00.00 / 30.00    Paused
Setup            | Street · tiles             | A: Needle  B: Stitch
2 fixed targets  |         ②  6              | DPS            A   B
Dry · no armor   |         ①  3              | Last 1 s       —   —
300 L · ready    |         ↑  0              | First 3 s      —   —
[Edit loadout]   |     normal cockpit        | Full 30 s      —   —
[Run] [¼×] [+1 tick] [Reset] [Record] [Pin A] [Replay B] [Export]
```

Keep WASD, mouse and combat bindings; Esc pauses, period steps once while paused. On touch, keep movement, drag-to-spray and ability controls in place. Collapse the panels to a top timer and selected meter; tap to pause and open the same labeled controls. Release captured touches before resuming. Number targets in hit order on the timeline, retain stable IDs on the street and use text for blocked hits even with reduced effects. ([F-a](#ref-f-a), [F-c](#ref-f-c), [F-d](#ref-f-d))

### Build a repeatable encounter

**Spawn** by clicking or tapping a tile, then confirming count, facing, spacing and arrival tick. Offer every live kind: Clerk, Courier, Sludge, Dozer, Inspector, Drone, Replicator, Developer, Permit Office, Property Fund and Housing Market. Include Road Roller, five-bot airdrop and transport arrivals separately. Add each admitted Overtime unit, including A01–A03 and S01–S03, by its actual role. Choose a fixed dummy, passive hull, controlled approach, recorded inputs or full AI. Preserve normal collision and status rules; reject overlapping starts. ([F-a](#ref-f-a), [F-b](#ref-f-b), [F-c](#ref-f-c))

A fixed dummy neither drives nor attacks and cannot be displaced. A passive hull takes normal pushes. **Controlled** units steer toward named waypoints or targets but keep normal speed, collision, attack range and recovery. **Recorded** units replay tick-stamped commands, not positions: a shove must still change the trip. **Full AI** chooses its own route and target, including chasing the mech instead of threatening property. Label the mode on each result; a prescribed approach measures interception, not how often the encounter happens.

**Setup** copies the player's pair into temporary slots. Edit both mutators, Field Kit ranks, evolutions, side gear, district upgrades, defenses, HP, water, bottles, cooldowns and starting speed. Set target HP, armor, wetness, corrosion, stun and attack commitment. Keep Pulse, Counterjet, Glide, Kickturn and Dash subject to normal costs and prerequisites. Flag impossible builds, unlimited water or forced cooldowns as **Sandbox**. ([F-a](#ref-f-a), [F-b](#ref-f-b))

### Eight starting fixtures

Use seed 41, dry level road, mech at `(0,0)` facing forward, coordinates in tiles `(right, forward)`. Start full at 300 L with abilities ready, no upgrades, reserves or unsolicited reinforcements. Unless specified, spawn at tick zero and aim forward. Fixed targets use Clerk geometry, no armor and 100,000 finite HP; live units use campaign stats. Start each property at 150/150 HP. Keep normal combat resolution. ([F-a](#ref-f-a), [F-b](#ref-f-b), [F-d](#ref-f-d))

| Fixture            | Setup and action                                                                                                                                                                                                                                                | What to look for                                                                                                                                  |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| F1 Single          | One fixed target at `(0,4)`; hold fire for 30 s.                                                                                                                                                                                                                | First impact, GAU ramp, Railgun recoil and dry trickle should be distinguishable. ([F-a](#ref-f-a))                                               |
| F2 Line            | Two fixed targets at depths 3 and 6; spray for 3 s.                                                                                                                                                                                                             | Standard Needle stops at one; M01 should leave gaps between rear hits. ([F-a](#ref-f-a))                                                          |
| F3 Pack            | Nine controlled Clerks at lateral −2, 0, 2 and depths 6, 8, 10. Drive down each column through depth 5, then pursue the mech. Fire W01 once at tick 0 down the clear center lane.                                                                               | Log each first crossing, first arrival at depth 3 and survivors at tick 300. Compare identical shots with slow off. ([F-b](#ref-f-b))             |
| F4 Cover           | One fixed target at `(0,6)`; hard wall across lateral −1 to 1 at depth 3. Fire Railgun for 3 s; reset without wall.                                                                                                                                             | No through-wall damage; the open control must connect. ([F-d](#ref-f-d))                                                                          |
| F5 Convoy/property | Property at `(0,−6)`, ramp at `(0,14)`. Send four Couriers from tick 0, four Clerks from tick 360, spaced 30 ticks apart within each group. Steer down the center through depth 5, then target the property. Move the mech left to `(−4,0)` to clear the route. | Time first property contact and first strike separately. Compare remaining HP at 30 s and use the close approach below for G01. ([F-c](#ref-f-c)) |
| F6 Refill          | One fixed target at `(0,4)`, active tap at `(−4,0)`, start with 40 L. Spray 5 s, walk to tap, idle 3 s in range, return and resume.                                                                                                                             | The meter should show travel, rising flow and lost firing time. ([F-b](#ref-f-b))                                                                 |
| F7 Boss            | One boss facing the mech eight tiles away; restore a phase at zero. Try frontal spray for 2 s, then repeat from a flank.                                                                                                                                        | Separate guard from damage to vulnerable parts. For B1 compare a missed valve with a successful redirect. ([F-e](#ref-f-e))                       |
| F8 Hazards         | Three separate runs: one A01, A02 or A03 at `(0,8)` in its district. Center one current lane, freight crossing or valve at `(0,4)`; start its warning at 2 s.                                                                                                   | Compare crossing, interrupted sightline or redirected pressure against the same street with the hazard off. ([F-d](#ref-f-d))                     |

**W01 crossing drill · F3/F5.** For F5’s strip trial, replace ramp arrivals with the F3 pack and keep the property as their target after the crossing. Fire once from `(0,0)` at tick 0. Forward puts the four-tile strip from `(−2,5)` to `(2,5)` at the five-tile limit; firing right puts it beside the route from `(5,−2)` to `(5,2)`. Move left from tick 1 to `(−4,0)` in both runs. Record actual deployment; an earlier hit changes the strip location and invalidates the clear-lane setup. Count a crossing when a moving ground hull first intersects the finite strip, including its ends, sweeping between ticks. Log passes before deployment or after the 144 active ticks as misses. Compare slow on/off at each aim; keep cost and direct damage unchanged. Measure delay downstream, not at the instant slow starts.

**G01 close approach · F5.** Replace the convoy with one full-health Clerk at `(0,2)` approaching a property whose near face is at depth 3.5. Keep the mech at `(0,0)` with clear sight. Target the property, not the mech. At tick 0 use manual Pulse once, then stand still without firing. Stock should shove the survivor toward the property; G01 should pull it toward the mech, away from the property. Record displacement, first strike and HP loss. Mirror the whole setup across depth zero and repeat both arms. For a bad-angle control, place the mech beyond the property; record any sightline block separately from a successful pull. Repeat under full AI and report actual targets.

**Fixture variants.** Save each substitution with the recipe. F1 can use a killable campaign-health Clerk; F2 a heavy Dozer in front or an offset rear hull. In F3 add a sprinkler beside the crossing or replace the rear row with full-AI shooters targeting by normal rules. For F6 put a Riveter at `(−4,6)` covering the refill lane. In F4 replace the wall with a breakable prop or a timed freight crossing and put a Riveter beside its far edge. In F8 pair the district assault unit with S01, S02 or S03 as appropriate, then remove only the support for comparison. Give support units their normal allies and objectives, including numbered valves for S03.

F7 should restore real encounter snapshots: Permit claim, Fund lock, Market shutters closed/open; Yokai demolition, armored hunt, guard, counter, draw, berserk, exposed cards and every attack windup/recovery. Preserve broken parts, supply flights and demolished taps. For B1 The Receiver, select coupling 1, 2 or 3 before routing, during exposure and after its loss. Keep the matching numbered valves in place. The three coupling HP pools are the entire fight; losing the last ends it without a separate core. ([F-b](#ref-f-b), [F-e](#ref-f-e))

### Compare and export

Run manually twice or replay the same tick-indexed movement, world aim and button inputs against B. Allow takeover from pause as a separately labeled manual attempt. Reset restores the initial snapshot, random streams, projectiles, surface state and timers, clearing meters but keeping pinned A. Restore terrain and actors together. If edited cover obstructs a start or required route, stay paused, highlight the conflict and require a corrected setup or the original snapshot. Never silently relocate a unit. Slow motion changes playback only. ([F-c](#ref-f-c), [F-d](#ref-f-d), [F-e](#ref-f-e))

Start on Run, not first damage. Run for 1,800 ticks at 60 Hz unless a terminal event ends the trial sooner. A 3 s spray means release at tick 180, not stop the clock. Keep resolving travel, attacks and lingering effects. Record the tick and reason for defeat, boss death or a configured clear after the last scheduled arrival. Show rolling 1 s, opening 3 s and whole 30 s DPS including refills. Mark incomplete windows; split actual HP loss by victim, part and source. Show blocked hits, overkill, water and property loss separately. Check identical replay against itself, fixed against pushable targets and slow against normal playback before trusting a difference. Export setup, build version, seed, inputs and tick events as JSON plus a CSV summary. Never write lab equipment, rewards, progression or scores to the profile. ([F-a](#ref-f-a), [F-b](#ref-f-b), [F-c](#ref-f-c), [F-d](#ref-f-d), [F-e](#ref-f-e))

<img src="https://game.capcom.com/manual/SF6/locale/page/86_1_1.jpg?t=202206301000" width="560" alt="Street Fighter 6 recording settings with one 202-frame recording and empty slots.">

Capcom, _Street Fighter 6_ ([F-c](#ref-f-c)). Show the recorded duration beside each slot. A player should know which tape will run before pressing Replay B.

### Range sources

- <a id="ref-f-a"></a>**F-a** [Respawn — Revelry, Firing Range Updates](https://forums.ea.com/blog/apex-legends-game-info-hub-en/revelry-patch-notes/9466007): adjustable dummy movement and shields, live stats; reserve unlimited supply for drills.
- <a id="ref-f-b"></a>**F-b** [Snow Crows — Guild Wars 2 golem setup](https://snowcrows.com/guides/arcdps/special-forces-area): separate player and target conditions, repeatable respawn and accidental early starts.
- <a id="ref-f-c"></a>**F-c** [Visual: Capcom — recording and replay screens](https://game.capcom.com/manual/SF6/en/ps4/page/8/6): selectable dummy recordings inspire reusable input sequences.
- <a id="ref-f-d"></a>**F-d** [Visual: Official Factorio Wiki — editor tool palette and Time mode](https://wiki.factorio.com/Map_editor): separate placement from play; pause, slow and advance one tick.
- <a id="ref-f-e"></a>**F-e** [Visual: Samuel Moreno, Kotaku — Street Fighter 6 Replay Review](https://kotaku.com/street-fighter-6-replay-review-how-to-use-1851667802): taking control mid-replay suggests retrying one boss decision.

## How to measure a build

**Did the build save a property, and what did it spend to do it?** A faster kill matters when it beats a Riveter’s burst. A Tow Spool pull can buy the same reprieve without dealing damage. Report objective results first, then explain them with the following proposed simulation measures. The references illustrate combat logs and role-specific reporting. The clock, windows, accounting rules and numerical examples are Streetbusters proposals, not findings from those sources or observed balance results. ([P-a](#ref-p-a), [P-b](#ref-p-b), [P-c](#ref-p-c))

### One clock for every source

Start tick 0 at the first controllable combat step, not the first hit. Stamp inputs, state transitions and impacts with trial ID, integer tick at 60 Hz and within-tick resolution order. Freeze all clocks during pause and kit selection; exclude prep but carry its costs and starting state. Use simulation time even when rendering skips frames. Count damage on arrival: a Pressure Echo still traveling at cutoff contributes nothing yet. Record pending effects separately. ([P-a](#ref-p-a), [P-d](#ref-p-d))

| Measure     | Common denominator for the whole build and each source ([P-a](#ref-p-a), [P-d](#ref-p-d))                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Rolling 1 s | Sum effective damage across each complete 60-tick window, advancing one tick. Give the peak and its start tick. Never add independently timed source peaks.   |
| Opening 3 s | Damage on ticks 0–179 divided by 3. Include windup, movement and missed shots.                                                                                |
| Sustained   | Total effective damage divided by the full trial duration, normally 1,800 ticks / 60 = 30 s. Include zero ticks, swaps, cooldowns, dry fire and refill trips. |

For fixed horizons, dead or cleared time contributes zeros. Flag termination and tick; judge finite encounters by success and time to clear, not padded DPS. Mark incomplete windows unavailable for shorter, event-ended trials. Record time to first impact, first kill and priority kill from tick 0; mark unresolved targets alive at cutoff. ([P-a](#ref-p-a), [P-d](#ref-p-d))

### Count each loss once

Log owner, immediate source, fitting/mutator and rank, activation ID, parent event, target instance, part, HP pool and phase. A Pulse kill can launch a ring whose kill launches another: each impact belongs to its own source, linked back to that manual Pulse. Sum individual impacts **or** group by root. Keep wetting, pulls and other enablers as links, not second damage awards. Keep enemy friendly fire, hazards and player-owned effects separate; preserve a returned bolt’s origin and new owner. ([P-a](#ref-p-a), [P-e](#ref-p-e))

For each hit, record attempted power after attacker bonuses, then actual mitigation and immunity. Define **raw** here as damage remaining after those defenses but before finite shield absorption and HP caps. Reconcile `raw = shield absorbed + effective HP loss + overkill`. Measure actual nonnegative HP removed from the live pool before the next event; separate healing, phase resets and despawns. Distinguish misses, cover hits, deflections and full absorbs. A reflected attack gets a new linked event. ([P-a](#ref-p-a), [P-b](#ref-p-b))

Report each independent HP pool once. If a parent bar mirrors several parts, never count its change again. In the F7 Receiver variant, track valves 1/2/3: time to expose each coupling, vulnerable ticks actually used, coupling HP lost per opening and failed redirects. The third coupling break ends B1. ([P-a](#ref-p-a), [P-c](#ref-p-c))

### What each choice buys

| Choice                    | Decision measures ([P-a](#ref-p-a), [P-b](#ref-p-b), [P-c](#ref-p-c), [P-d](#ref-p-d), [P-e](#ref-p-e))                                                                                                                                                                                                                                                                                                                  |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Weapon or mutator         | Compare F1 priority DPS with F2 second-target damage, F3 distinct enemies hit per activation and F4 cover losses. For M01 Needle Stitch, check whether added second hits repay first-target gaps before the first bot attacks.                                                                                                                                                                                           |
| Active ability            | Count requests, accepted uses, cancellations, rejection reasons, impacts and effective damage per accepted use. Log cooldown start, reductions and actual ready tick; split ready time into usable but idle, resource-starved and no valid opportunity.                                                                                                                                                                  |
| Passive or automatic gear | Count eligible triggers, activations, wasted triggers and useful uptime over eligible ticks. Measure a sprinkler’s unattended kills during refills separately from active streak kills. Price the displaced pick, slot or deployable.                                                                                                                                                                                    |
| Control and defense       | For W01 Foam Loom, count slowed enemy-seconds once per target per tick across overlapping strips. For G01, compare pulling the nearest visible surviving light toward the player with the ordinary outward manual Pulse shove. Measure signed displacement away from the threatened property and time until contact. Count delayed attacks separately from cancellations; intercepted bolts are not guaranteed HP saved. |
| Enemy or hazard           | Per spawn, log time alive, time targetable, tells, committed attacks, launches, hits and HP taken from mech, defenses and properties separately. For S03, add valve-seconds diverted and redirects lost. In F8 distinguish hazard exposure from direct enemy hits.                                                                                                                                                       |

**Water and exposure.** Reconcile tank plus cart: opening liters + accepted external inflows (tap, bottle, pickup, idle refill) − action debits − lost stock = closing liters. Record rejected overflow separately. In the F6 return-trip variant, a 40 L draw with 12 L parked in G11 Relief Cart adds 28 L to the tank and 12 L to the cart. Reclaiming transfers stock; expiration loses it. Neither parking nor reclaiming counts as action spend or another draw. ([P-a](#ref-p-a), [P-b](#ref-p-b))

In F6 show damage per liter spent, not per net tank drop; report zero spend as unavailable. Pair dry-trickle time, refill travel and stationary refill seconds with ticks inside live threat lanes. Track reserve and Civic Point spending, repair gains and remaining stock across waves.

**Outcome and opportunity cost.** In F5 report properties standing, HP lost before repairs, mech survival, breach times and clear versus timeout. Keep route, shift length, starting damage, ranks, spawn timing, input method and targeting policy visible. Early kills can change later arrivals; exposure differences can explain more than firing accuracy. Compare an empty slot to isolate contribution, then a legal equal-cost alternative to decide what to equip. ([P-c](#ref-p-c), [P-d](#ref-p-d), [P-e](#ref-p-e))

### Synthetic example: attribution versus added value

**One invented hit.** Trial A, player’s manual Pulse activation 7, first event at tick 12, bot 4’s body. No immunity. The shield and HP columns show balances before and after the hit.

| Attempted | Mitigated | Raw | Shield | HP     | Overkill | Effective credit |
| --------- | --------- | --- | ------ | ------ | -------- | ---------------- |
| 50        | 10        | 40  | 5 → 0  | 25 → 0 | 10       | 25               |

The hit balances: `50 − 10 = 40 = 5 + 25 + 10`. At tick 42 a linked Echo lands 12 effective on another bot. Nothing else hits. The Pulse family earns **37**, not 37 plus 12. The earliest peak is 37 DPS on ticks 0–59, opening DPS is 12.33 and sustained DPS is 1.23 over 30 s. At 8 L spent once by the parent activation, that is 4.625 effective HP/L. The Echo adds zero marginal liters; its standalone HP/L is undefined.

For a separate synthetic combo, replay the same starting state and policy. Property HP remaining is 50 with neither A nor B, 60 with A alone, 55 with B alone and 80 with both. Removing A costs 25 HP alongside B, versus 10 alone. Interaction is `80 − 60 − 55 + 50 = 15 HP`. Never sum both removal costs as independent gains. Pair the 25 HP gain with the **marginal cost** of adding A to B: subtract B-only spending from combined spending for liters, Civic Points and slots separately. Flag illegal combinations or changed prerequisites rather than silently substituting gear.

<img src="https://bnetcmsus-a.akamaihd.net/cms/content_entry_media/LREJH0NMS7OD1664233319575.jpg" width="560" alt="Overwatch 2 personal report for Ana showing enemies slept, saves and healing prevented alongside accuracy.">

Blizzard, _Overwatch 2_ ([P-c](#ref-p-c)). An ability gets its own outcome. For Tow Spool, show property strikes delayed beside the extra hits taken by the mech.

### Measurement sources

- <a id="ref-p-a"></a>**P-a** [Warcraft Wiki — COMBAT_LOG_EVENT; visual: parameter tables](https://warcraft.wiki.gg/wiki/Event:COMBAT_LOG_EVENT#Base_Parameters) — shows timestamp, source, destination and spell identifiers, plus distinct absorbed and overkill fields in the damage row.
- <a id="ref-p-b"></a>**P-b** [Blizzard — PvP Beta Week 1, New Scoreboard](https://overwatch.blizzard.com/en-us/news/23801625) — separates mitigation from damage and explains misleading relative medals.
- <a id="ref-p-c"></a>**P-c** [Blizzard — visual: Game Reports, match overview through hero breakdown](https://overwatch.blizzard.com/en-us/news/23857518/initializing-systems-updating-competitive-play-for-overwatch-2) — Ana’s sleeps and assists illustrate role-specific outcomes.
- <a id="ref-p-d"></a>**P-d** [Guild Wars 2 Wiki — Special Forces Training Area](https://wiki.guildwars2.com/wiki/Special_Forces_Training_Area) — configurable targets, effects and HP-based DPS checkpoints motivate explicit test conditions.
- <a id="ref-p-e"></a>**P-e** [The Balance — Becoming a Better Tank](https://www.thebalanceffxiv.com/guide/becoming-a-better-tank/) — the raid-buff discussion explains how rDPS credits extra damage to the buff provider rather than the attacker. Here we retain the attacker’s hit and estimate the enabler’s value separately by removal.

## Paired experiments

**Does the change reward the intended decision?** A faster clear alone cannot tell us whether Foam Loom rewards reading a crossing or simply deals too much damage. Compare the same encounter twice, then repeat where the proposed advantage should disappear. The protocols, sample plans and margins below are proposals, not measured Streetbusters results. ([X-a](#ref-x-a), [X-b](#ref-x-b))

### Freeze the comparison

Before looking at results, choose one primary outcome, its useful margin, a failure condition, a comparison population and a stopping count. Archive the build and an immutable recipe. Example for one pair, using the existing 60 Hz simulation step (`src/game.ts`); these are proposed experiment flags, not launch options. ([X-a](#ref-x-a), [X-b](#ref-x-b))

```text
pair=017  seed=74031  scenario=Overtime/L1/E1/F5  snapshot=west-crossing-v2
clock=60Hz  ticks=1800  timing=normal  arrivals=fixed-v1  inputs=cross-v3
slots=W01,Needle  mutators=Standard,Standard  otherCandidates=off
A: foamSlow=off    B: foamSlow=on    primary=propertyHPsaved
```

Restore both arms independently from the same pre-input snapshot: terrain, current phase, arrivals, target IDs, cooldowns, water, HP, structures, currency, kit offers, pressure, random state and pending inputs. Isolating slow keeps shot cost, damage and visuals identical; a separate comparison against Street Fan tests whether the **whole fitting** earns a slot. Never carry A’s purchases into B. ([X-a](#ref-x-a))

Draw independent scenario seeds from a declared distribution of lanes, offsets and arrival timings. Within each pair, separate map, shipment, targeting, loot, policy and cosmetic randomness. Key a drop by original shipment and cargo slot, not death order: an extra kill must not reroll the next convoy. Share opportunities, not outcomes. First replay A/A twice in reversed execution order; require identical gameplay state and stream positions every tick, including with effects reduced. Stop on the first mismatch. For A/B, locate the first causal divergence; don’t force later states back together. ([X-a](#ref-x-a))

### Three different questions

- **Scripted:** Replay identical tick-stamped movement, aim, holds and taps. This isolates physical effects; a tape that keeps firing at a dead target says little about tactics. ([X-a](#ref-x-a))
- **Reactive:** Freeze one policy, including perception delay and tie breaks, but let it retarget, retreat and refill from visible state. Separately compare strategies tailored to each arm under equal practice budgets. Label this second result as attainable performance, not the isolated effect. ([X-a](#ref-x-a))
- **Human:** Recruit novices and returning players on their usual devices. Give equal neutral practice on spare seeds. Randomly balance AB/BA within experience and input groups; keep settings fixed per player. Observe without coaching, then ask “What made you move?” Compare orders separately. A learned warning cannot be unlearned: for first recognition use fresh players randomized to one version only. Include touch, reduced effects and short timing; report each separately. ([X-c](#ref-x-c), [X-d](#ref-x-d))

### Tests that could disprove the idea

Each row predicts a contrast. Repeat its negative control on the same seeds; estimate the difference between the two paired effects rather than declaring success because only one reached significance. ([X-a](#ref-x-a), [X-b](#ref-x-b))

| Intervention                                                                                                                   | Expected result versus rival explanation                                                                                                | Guardrail                                                                                                          |
| ------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| **W01 · F3/F5/F6** Toggle slow; draw across the pack’s path versus beside it.                                                  | More property HP saved across the route. Equal gains beside it suggest a footprint error.                                               | Check liters spent, dry ticks and time to the tap; no permanent immobilization.                                    |
| **G01 · F5/F4** Replace manual Pulse push on one eligible light with pull; stand across the street versus behind the property. | Fewer property hits when pulling away; worse positioning should cost something. Universal safety suggests extra stun.                   | Preserve 8 L and five-second cooldown; no pull through cover, heavy displacement by tow or automatic Echo trigger. |
| **M01 · F2/F1/F4** Standard Needle versus Stitch; align, then offset target two.                                               | More second-target damage only in line; uninterrupted single-target superiority suggests the gaps are free.                             | Compare total water and first-target kill time; test release/repress during gaps and a wall between bots.          |
| **A01 · F8/E1** Same Skater and warning; compare tracking through the crossing with locking direction at commitment.           | Late sidesteps reduce hits after lock; standing still should remain risky. If both improve, inspect current speed and collision timing. | Require a reachable escape and tap, and a readable commitment cue without flashes or sound.                        |

### Count whole trials, including failures

Use **30 seconds of combat per trial** (1,800 ticks, excluding pauses), never the best burst. Keep early terminal states through the horizon without inventing extra hits or spending. Report clear, defeat and unresolved fractions over all starts. For time to clear, an ongoing fight is right-censored at 30 seconds; defeat precludes clearance and competes with it. Plot cumulative clears over all starts, not just winners’ mean times. List disconnects separately and bound their impact by treating missing outcomes as all wins versus all losses. ([X-e](#ref-x-e))

For W01, define retained HP as total surviving property HP at horizon, zero on defeat. Pilot 20 independent seed pairs to estimate the standard deviation _s_ of B−A. For a useful margin of 5 HP and an anticipated gain of 10, plan approximately `ceil((2.80 × s / 5)²)` fresh pairs for 80% power against that margin at two-sided 5%; _s_ = 15 implies 71 before small-sample adjustment. Refine with paired _t_ critical values; power binary outcomes separately using pilot discordant pairs. Count independent players for human inference, averaging repeats within player, never bullets or frames. ([X-b](#ref-x-b), [X-f](#ref-x-f))

Advance only if the paired 95% interval lies above +5 HP and all safety checks pass. Below the margin, reject the benefit claim; straddling it means inconclusive. A blocked tap or unavoidable attack vetoes advancement regardless of average. Confirm selected candidates on untouched seeds, not by repeatedly extending a favorable pilot. ([X-b](#ref-x-b), [X-f](#ref-x-f))

### Put feedback back in

Repeat with live pacing and purchases through complete runs, separate from timed trials. Cross candidate on/off with director fixed/live: did earlier clears just advance shipments? Compare arrivals, salvage, kit timing, CP after repairs, reserves and district carryover. Check all three maps, both timings and F7 Receiver branch exposures; no fitting should bypass valves. Replay ordinary routes with candidates disabled through Yokai’s distinct canister economy. Require unchanged baseline outcomes and both endings intact. ([X-a](#ref-x-a), [X-b](#ref-x-b))

### Experiment sources

- <a id="ref-x-a"></a>**X-a** [L’Ecuyer — Multiple simulation streams](https://informs-sim.org/wsc15papers/003.pdf) — synchronize draws by purpose across alternatives.
- <a id="ref-x-b"></a>**X-b** [NIST — Paired observations](https://www.itl.nist.gov/div898/handbook/prc/section3/prc311.htm) — analyze within-pair differences.
- <a id="ref-x-c"></a>**X-c** [Penn State — Crossover designs](https://online.stat.psu.edu/stat509/Lesson12) — sequence, period and carryover effects.
- <a id="ref-x-d"></a>**X-d** [Games User Research — Running a playtest](https://gamesuserresearch.com/how-to-run-a-games-user-research-playtest) — recruitment, observation and neutral probing.
- <a id="ref-x-e"></a>**X-e** [BMJ — Bias by censoring for competing events](https://www.bmj.com/content/378/bmj-2022-071349) — distinguish terminal alternatives from incomplete observation.
- <a id="ref-x-f"></a>**X-f** [NIST — Sample sizes required](https://www.itl.nist.gov/div898/handbook/prc/section2/prc222.htm) — power, detectable shifts and estimated variance.
