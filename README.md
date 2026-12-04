# Stern-To

A browser docking simulator with a 12 m four-outboard centre console tender, 50 m superyacht and 74 m megayacht. Practise three berths, sail the four-stop mission, Explore (free play round the whole harbour, no berth or clock), or try the Reef run (a short A-to-B game: from a circle in the lagoon heading west with the reef to port: one left turn into the marked pass, straight, then a hump to port and back round a coral knob marked red, then a small reef in mid-channel marked by east and west cardinals (pass either side), and out to a finishing circle about a minute at 15 kn clear of the reef, which turns green as she passes through; sign it off with Safe passage, against a tide and a building swell). Or sail the four-stop mission (it opens at night and dawn breaks on the way to the shipyard) with wind, swell, traffic, mooring lines, fenders and anchors. The tender is just for fun: it plays the three harbours, and the mission is for the yachts.

## Run the game

The committed files are ready for static hosting, including GitHub Pages. There is no build step for deployment.

For local play, serve the folder over HTTP:

```sh
python3 -m http.server 8080 --bind 127.0.0.1
```

Open `http://127.0.0.1:8080/` in a current browser with WebGL 2 enabled. The ES modules require HTTP or HTTPS; opening `index.html` directly with `file://` is not supported.

## Project map

| File | Purpose |
| --- | --- |
| `index.html` | Page structure, controls, menus and startup status |
| `assets/game.css` | Desktop, touch and responsive presentation |
| `src/main.js` | Loading, first-frame readiness and graphics recovery messages |
| `src/game.js` | Vessel data, simulation, scene construction, controls and mission flow |
| `src/physics.js` | Vessel forces, added mass, rudder response and contact impulses |
| `src/navigation.js` | Traffic encounters, collision avoidance and clear-water guidance |
| `src/water.js` | Shared wave sampling, shader surface maths, motion and detail budgets |
| `src/runtime.js` | Fixed timestep, adaptive quality and drawing-buffer budgets |
| `vendor/three.module.min.js` | Local, pinned Three.js r187 bundle with the exports the game uses |
| `vendor/manifest.json` | Engine version, package integrity and bundle checksum |
| `tests/` | Timing, simulation, controls, startup and whole-game integration checks |
| `docs/review-2026-11-23.md` | Review decisions, verification and remaining visual release check |
| `docs/simulation-review-2026-11-23.md` | Physics calibration, water and traffic changes, anchorage rules and validation |

The sea is a custom shader: summed waves with a middle cascade of wind chop and fine ripples on top, sunlight glowing turquoise through the thin tops of the waves, whitecaps where the surface folds over in a strong wind, and (on High graphics, or Auto on a capable screen) reflections of the yachts, quays and town rippled by the surface. A Graphics setting on the Controls page chooses Auto, High, Medium or Low. Shaders live in src/shaders.js and the vessels and harbours in src/levels.js.

The core simulation runs at 60 Hz. Vessel dynamics, water sampling and navigation are small modules that can be checked without a browser. The three hulls have distinct calibrated handling; the existing harbours and four-stop mission remain. The twin screws turn outward, so a propeller going astern walks the stern sideways and adds to a split-engine twist. The yachts heel outward in a hard turn and trim slightly by the stern near hull speed; the tender is an arcade-tuned hydrofoil with a deep-V hull that sweeps up into a fine bow: on its hull, chop and the hump make it labour, then at about 16 kn it leaps onto its foils with a bounce. Its ride height grows with speed, and the higher it flies the less drag and chop hold it back, so it climbs to about 2 m and up to about 41 kn. Extra punch at high throttle gets it over the hump even in a gale, while docking throttle feels the same; throws itself into deeply banked turns that dip the inside, and leaves a long white sheet from its rear strut. It settles back onto its hull below about 14 kn or after a hard knock. At speed white water piles up against each side of the stem and slopes away outward, growing smoothly with speed and bigger on the side pushing into the water. When the bow buries into a sea the wash swells up and out, and that surge rides aft along the hull at the speed of the passing water, shedding wind-blown mist from its crest. Under way the white water builds up gradually as she gathers way (easing in over several seconds, from about 3 to 13 kn), tight along the bow and widening towards the stern, where it blends into the wake: white water pushed off each side and bow shoulder, thin white Kelvin lines peeling off the bow shoulders and stern quarters at about 19.5 degrees, and a beam-wide wake that is white at the transom and thins into streaky lace astern. The wake and lines are drawn into the sea's own foam along the yacht's recent track, so they are lit and laced like the rest of the water, stay where they were left and curve through a turn. The foam field only records how much foam there is; every bit of its texture (white clumps, frayed edges, marbled veins and loose bubbles over pale turquoise bubbly water) is made at the water's own point, so it rides each passing wave and otherwise stays exactly where it was left: nothing in it runs on a clock or turns with the yacht, and the wake never shows a repeating tile. Streaks along the track are laid down with the foam, measured in metres run. Foam patches thrown off the hull get their own brief eddy, then settle on the water and only creep with the wind. White water climbs the bow in the shape of a breaking wave: a smooth face up the plating, a full rounded crest with a small lip curling outward, and a long easy back slope to the sea, solid at its root and soft only at its top edge. Each side breathes on its own slow rhythm and its crest swells softly along its length, so the two sheets are never quite equal; its crest ripples, the bumps riding aft with the water, its top edge frays into hair-fine streaks with clear water between them, and tiny droplets are torn continuously off the top all along it, thickest near the stem and with every surge. When the bow punches into a sea, a curtain of spray flies off the flare, white water bursts out across the surface from both shoulders, and a heavy plunge ships green water that runs back over the foredeck. Swell slapping the weather side bounces up the hull as spray. At idle or slow ahead a sea slapping the hull only throws little sporadic splashes right against the plating; the bigger bursts thrown well out need the yacht driving into the water. Fourteen probes ring the waterline from the stem to the transom corners and compare how fast the sea is rising there (following the hull, so driving into a rising face counts) with how fast the hull itself moves; where the water slams up against her, or she drops into a crest, it bursts up and out in proportion to the blow (launched just clear of the plating with the hull's own way on; no spray or droplet can pass through the plating or appear inside her, however the wind carries it). Spray is drawn the way real bow spray forms: torn sheets of water whose leading rim frays into fingers and droplets and which break up into droplet clusters as they fly, stretched along their path, plus a little ragged mist and a dense spray of thousands of fine droplets (drawn together in one pass, each kept to about a pixel at a distance), rather than round puffs. An everyday swell throws small, fine spray and the sides and stern throw less; at speed a fine fan of droplets peels off the stem where she cuts the water, growing with every surge, and when the bow drives down into a sea the spray is thrown forward ahead of her before it streams aft; harder the faster she is going, so at speed into a swell the bow punches through and the sea explodes outwards (an approach adapted from directed-ocean, MIT). The yachts move like heavy ships: a 50 m yacht rolls over about 7 s and the 74 m about 10 s, damped like a stabilised yacht, with slower pitch and heave. The yacht's turquoise underwater lights come on after dark. Driving the engines hard against little way makes the water boil up over the propellers, wider and whiter, before it settles into the wake. Underway, the water leaves the transom in a glassy hollow, with a thin white line hugging the waterline aft and peeling off each stern corner (flicking fine spray at speed); where the flows meet again behind her it tumbles white (the rooster tail), and the propellers leave a pale turquoise band of bubbly water marbled with white. Kicking the engines hard from slow lifts a mound of bubbly turquoise water over the screws, ringed with an uneven edge of foam and fine droplets that the wash carries aft; a burst on the bow thruster jets a plume of bubbly water out from the hull side, white at its head, with fine spray from the tunnel. Foam shapes are finely broken, never one smooth sheet. Every white on the water (wake, wash, whitecaps, reef surf, stern lines) shares one foam colour and lighting, so they read as one sea. Jets carry their water for a few seconds before settling, the thruster's jet surfaces a few metres off the hull as churned water, and churned water reads a darker, deeper blue-green. Only the first few metres behind the transom (the hollow, the peel lines, the screws' jet) are tied to the hull; everything further astern comes from what she actually left on the water, so it follows her track through a turn and fades where she has been. Seen from above at speed the stern wake takes the shape of a real one: two white walls thrown out from the quarters and spreading as a V, dark glassy channels inside them where the stern pressed the water flat, and a white stripe down the middle fading astern, all laid along her track. Her own wave pattern tied to the hull is short and shows only going straight with way on, so no fixed line swings off the quarter in a turn. Tiny splashes work along the waterline, wrapping round the bow and the stern corners. Behind her the wake is more water than foam: the waves she makes stand taller astern, the foam gathers on their crests and thins in the troughs, and the churned water inside the wake is lumpy, catching the light. The wake's crest spacing grows with speed.

## Controls

| Action | Keyboard |
| --- | --- |
| Port engine | W / S |
| Starboard engine | Up / Down |
| Synchronise engines | Q |
| Bow thruster | Hold A / D |
| Rudder / midships | Left / Right, C |
| Engines to neutral | Space |
| Mooring lines | 1–6 |
| Heave lines / slack lines / let lines go | Hold H / J, G |
| Choose anchors / drop or lock / bring in or stop | Z / X / B |
| Fenders | F |
| Top / chase camera | T / V |
| Pause / close equipment or open menu / restart | P / Escape / R |

Pointer and touch controls mirror these actions. Each engine slider and the rudder also support focused keyboard interaction. Momentary buttons accept held Enter or Space. The game pauses when its page becomes hidden; press Play when returning.

Anchors, Lines and Fenders share one skinny panel with three icons and start closed. Tap an icon to open its card, or tap it again to close; only one card opens at a time, and a green dot marks gear that is out. Each card shows the same small bow-up hull with plain circles: anchors at the bow, six lines around the hull (springs in the middle), and a fender on each side. Actions are symbols: down and up arrows drop and bring in the anchor, − and + adjust chain or heave and slack lines, and the hook arrow lets lines go. Names and states stay available to screen readers.

The equipment cards fit without an internal scroll area. On short landscape screens they use the space beside the helm, with the helm on the opposite side. A layout change releases momentary touches before controls move, while latched throttle stays set. Escape closes an open equipment card before opening the main menu.

The Anchors panel works like a real foredeck with three one-tap buttons. After Drop the anchor runs to the bottom and a hand on the brake keeps a few metres of slack out, letting the chain run with her as she falls back or backs in, until you press Lock, which holds her where she is; + and − adjust it a metre at a time, and + works while it is still paying out. The row is a Med moor: the arrow first leads to a dashed drop zone with an anchor mark about one and a half lengths off the berth; drop both anchors there, back in and the chain runs out with her, tap Lock to hold her off the quay, then get the stern lines ashore; lying stern-to, the quarter lines cross to bollards on the opposite sides. Two anchors holding ahead score best and none costs points. On any berth, once she is made fast a big green All secure button appears under the mooring panel: she stays on the berth for as long as you like to trim lines and anchors, and the clock stops when she was first made fast. Lines keep the bollard and the side they were thrown from; they are slim white rope, never thinner than about a pixel and a half on screen and never dipping through the quay, easing to amber under heavy load and red near breaking. A chain leading under the hull is harmless at working speeds, so swinging the stern into a row on the anchor is fine; driving hard on it marks her, and only sustained speed on a tight chain can end the run. Holding power depends on the anchor having set and on the scope: on a short chain it ploughs out. When an anchor drags, its button, the chain readout and the Anchors tab all turn red; under load the chain lifts and runs bar tight, shivering, with a splash where it snatches up. Tap the Port or Starboard anchor at the bow, or the pair for Both. The down arrow lets the anchor go, and the bosun then works the brake: enough chain to reach the bottom, then only as fast as the yacht moves away, so it never runs free. The down arrow pulses while chain is running. Tap the padlock to lock it off; it turns green when the chain is held. Tap the down arrow again to pay out more, or the up arrow to bring the anchor in (tap again to stop). The crew tell you when enough chain is out. The rendered chain and anchor shackle share the hull's anchor socket and remain connected through vessel movement, dropping and retrieval. The Lines panel has its own separate actions. All stop selects neutral; use astern thrust to brake the boat's momentum.

## Mission navigation and the final anchorage

Harbour detail: quays have a dark weed line and timber fenders, and a faint wash shows at the foot of a wall only when a wave crest reaches it. The town's buildings have windows that light up warm at night. Yachts show portholes at a real-world spacing, so bigger yachts show more, and moored yachts lie on bow and stern lines and two springs, real rope that sags and comes taut as they surge on the swell. The anchorage island sits well off, with a low hill behind its palm beach. Two ranges of hills ring the harbour, lit and shaded by the sun, with gullies, dark scrub low down, rock up high and a pale shore, under only a light haze. They leave a single way out to sea, to the south, and running onto that shore wrecks the yacht outright. A barrier reef chokes the approach to the exit: turquoise shallows, brown coral heads and boulders awash, with surf breaking along its edge (heavier on the ocean side). One winding channel, narrowing to under 60 m in places, runs through it with a tide running in or out along it (about 0.7 to 1.5 kn, different each run, strongest in the narrows), marked with red and green lateral buoys (IALA A: red to port coming in from sea) that light up at night. Touching the reef holes the yacht and stops her hard. Beyond the reef a long open-ocean swell runs in, about 210 m between crests and five to six metres from trough to crest, which never reaches the harbour. Quays carry lamp posts, a handful of trees stand in the town's open plots, buildings have small rooftop plant rooms, the moored yachts' windows and the quay lamps glow at night, and the channel marks flash like real IALA lights. Turquoise shallows and boulders ring the island, and soft cloud shadows drift across the sea. Yachts have a plumb explorer-style stem, rounded at the deck and fining into a sharp, knife-like entry at the waterline, a transom that leans slightly forward, teak that runs aft to an even white margin, a teak deck with fore-and-aft planks and a round-bilge hull below the waterline (plumb sides turning through a generous radius into a narrow keel, as on Lürssen or Abeking & Rasmussen displacement yachts). painted black antifoul below the waterline stripe, which shows as she rolls and pitches in a big sea Nothing hidden sits just under the teak, and the camera's near plane follows the zoom, so decks and trim don't flicker on GPUs with a coarse depth buffer. Bigger seas run longer, with crests that bend into arcs, and the mission's final-leg storm is capped at about 1.7 m and 30 kn. Each wave carries its own running phase, so as that storm builds and eases (and its crests stretch apart) the swell keeps passing at its natural speed, rather than racing or jumping late in a long mission. Each yacht is drawn with one mesh per material and the sea skips its wake-ring loop where no rings can reach, keeping frame rates steady. The amber arrow guides the boat around land to the next berth; only the final anchorage is marked on the water. Red and green lateral marks follow IALA region A: red to port and green to starboard on entry. East-cardinal cones point away from each other; safe passage is to their east. The game's harbour zones use a 6 kn advisory. Traffic predicts close approaches, slows or alters course when needed, and checks nearby hulls and quays before moving.

Shore service requires two actual fast shore lines. At the final anchorage, open Anchors to see the chain paid out, target and progress together:

| Tender | Superyacht | Megayacht |
| --- | --- | --- |
| 13 m | 18 m | 27 m |

Drop inside the marked circle, use + to reach at least the displayed target, release the control and settle for three seconds without dragging. The chain holds automatically. One secure anchor can complete the goal even when Both is selected. There is no hidden backing-distance condition. Completing the goal starts a short pan and zoom before the mission result. Keep playing restores the previous camera. Reduced-motion mode shows the result without the automatic camera move.

## Total games played

The Controls page shows one shared total across all players on the public GitHub Pages game. The existing server-side counter and its history are retained. Each successfully started game adds one, including a new Cast off, restart or retry. Page loads, menu visits, pause/resume and continuing a voyage do not add plays. This counts games, so one person can contribute more than one game.

The total sits at the top of the Controls page and refreshes when the menu opens, with a short cooldown and duplicate-read protection. Slow requests have up to 30 seconds to finish without blocking play. A failed read retries once; Retry and reconnection can request another read. Failed increments are never retried, because the service may already have counted them. Local development and preview URLs never contact the public counter. If the service cannot be reached, the menu shows an unavailable state or labels its last confirmed total as Last known; it does not invent a local total or silently reset the shared count.

## Development checks

Use Node.js 24.15 or later in the 24.x line, or Node.js 26+. Development dependencies do not load in the deployed game.

```sh
npm ci --ignore-scripts
npm run check
npm test
```

The integration harness executes the complete game with jsdom and the actual Three.js geometry, material and matrix classes. It replaces layout measurements, drawing, WebGL submission and the clock. It checks logic and resource ownership, but **does not compile GPU shaders, calculate CSS layout, measure device FPS or replace a browser play-test**.

GitHub Actions runs checks on pull requests and on `main`, and verifies that regenerating the engine produces the committed bundle.

## Update Three.js

Three.js and the bundler are pinned in `package.json` and `package-lock.json`. To make a deliberate dependency update, review the official migration guide, update the exact package version, then regenerate and test:

```sh
npm run vendor
npm run check
npm test
```

The vendor script selects the `T3.*` exports used in the game, preserves the MIT licence and writes an integrity manifest. Commit updated package files and `vendor/` together. Repeat a real WebGL 2 visual check before release. The same command is needed if new Three.js classes are added.

## External requests and saved preferences

The game engine loads from the same origin. Google Fonts is optional and falls back to system fonts. The shared public play counter runs only at `https://fourstripes.github.io/stern-to/` or its `index.html` URL, gives each request up to thirty seconds and cannot block play. Local development and preview origins do not increment it.

Panel placement, mirroring mode and best scores use local storage. Storage failure is tolerated. Best scores still share the existing berth-based key across vessels and weather settings.

## Licence

Stern-To is released under the [MIT Licence](LICENSE). The bundled Three.js engine keeps its own MIT licence in `vendor/THREE-LICENSE.txt`.


## The tender

The tender is an arcade sport centre console after a big Intrepid: a 15 m lofted deep-V navy hull (about 23 degrees aft) with a hard chine, a thin white boot stripe and a stainless rub rail; flared topsides with long dark hull-side windows forward; a straight, strongly raked stem rising from a rounded forefoot at the waterline to a high, fine bow; a smooth white foredeck with sun pads and a stainless bow rail; a big console whose wrap-around glass runs up into a broad hardtop with a radar dome and outriggers; three helm pods and a transom bench in light grey; and four tall, rounded white outboards with dark lower cowls on a hull-coloured bracket between two teak swim platforms. The outboards steer like a rudder: the props swing towards the turn. She idles gently (about 2 kn at a fifth of the throttle), banks into her turns, and her roll is well damped. She carries no anchor gear. No crew. She planes from about 10 kn and runs to the mid fifties. Driven hard up a swell she is thrown off the top and flies, nose up, with the outboards clear of the water, shedding spray and giving no thrust or grip, then slams back down with sheets of water bursting out from both chines, a cloud of spray and a ring of foam. At speed the four outboards throw a big billowing white plume and rooster tails behind her. Try it on the long ocean swell outside the reef.
