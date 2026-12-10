# Building vessels for Stern-To

## Establish the hull and deck proportions

1. Set the model to metres and register the side, plan and available body-section drawings to the same stations, centreline and design waterline. Record length overall, beam, draft and working-deck heights. In the game, +X is toward the bow, +Y is up and the design waterline is at Y=0. Blender uses Z-up. Write down each source model's axes and origin and convert them once at export or import.
2. Fair the hull with separate curves for waterline breadth, deck breadth, sheer and keel rocker. Use shared station positions and check the intersections in all three views. Mirror the shell, glazing and hardware unless the references show an intentional asymmetry. Keep stem rake, flare and the section transition into the bow continuous. Use a narrow, submerged, centreline bulb where the drawing calls for one.
3. Reuse station spacing, deck outline tools, window modules and material roles across a family. Adjust hull fullness, deck insets, tier placement and freeboard to the vessel. Set human-scale features such as doors, railings, stairs and cleats from drawings or measurements. Each higher deck normally steps inward, and its aft corners can turn in plan while retaining a defined fascia edge and a tight bevel. Check that the glazing, fascia and coaming actually meet in section.

For new yachts, start with the **Shared Yacht Details** source on the design server. Its Blender module builds a common two-rail guard, rounded capping section and satin paint response. Both Gow-zilla and Luminance use it. Draw the deck-level paths from each vessel's layout and compensate any delivery scale in the guard builder so the rail sections and post spacing match in the game.

| Hull family | Where to vary the geometry and finish |
| --- | --- |
| Displacement yacht | Fair a long entry into the midbody and give bow flare room to develop. Use tailored aft terraces, distinct fascia edges and recessed side glazing. |
| Planing or sport yacht | Give the running surface defined chines, a broader transom and suitable aft deadrise. A compact deckhouse and more exposed cockpit can carry the silhouette. |
| Expedition yacht, workboat or ferry | Let the working deck, wheelhouse, rubbing strakes and railings define the vessel. Use upright glazing or taller bulwarks where needed and use painted non-slip decks for working areas. |

## Separate finishes and light

- Use distinct named slots for painted hull, superstructure, underwater coating, smoked glazing, polished fittings, exposed timber and matte non-slip surfaces. Give enamel and painted metal restrained clearcoat and use subtle differences in roughness to distinguish glazing, paint and trim. Model real window reveals and use opaque smoked panes with dark backing across wide bands. Reserve transparency for features such as freestanding windbreaks.
- Place teak on the actual exposed walking surfaces and leave a narrow margin inside the painted edge. Run boards fore and aft at a consistent scale with fine caulking, staggered seams and subtle grain. Use a color texture, a matte roughness map and a shallow tangent-space normal. Tuck the inlay flush or slightly below its border to keep the edge crisp.
- Use the shared outdoor material reflections in [yacht-lighting.js](../src/yacht-lighting.js). The probe supplies broad highlights on polished paint, glass and metal, fading with night settings. Keep timber, rubber, anti-fouling and non-slip materials matte. Keep shadow work local to the player vessel and respect the game’s quality settings. If deck junctions still need depth, test a small baked occlusion map before adding more live lights or shadow passes. The water reflection is a separate pass.

## Hand off and check in game

- Save an editable `.blend`, the build source where applicable, and the exact game `.glb` in the vessel's design folder. Export from a clean collection with transforms applied, a closed named hull and authored split normals preserved. Include actual working deck surfaces and stable hardware empties. Match the loader’s naming, such as `Port_hawse_seat`, `Starboard_hawse_seat`, `Masthead_light_mount`, and paired bow/stern thruster outlets and propeller hubs. Number multi-outlet banks consistently. Verify their position and side after import.
- Render the same low fore-quarter, side, stern and overhead views from the exported model and in the game. Check the stem and bulb head-on, fascia and glass seams at grazing light, and teak boundaries from above. Test day and night, a steep phone angle and a lower graphics setting. In the game, confirm waterline, crew routing, anchor stowage and line and wash origins against the visible model.
- Measure the exported file, triangles and mesh draws after loading, including how the water reflection affects a frame on higher settings. The shared-detail builds load at roughly 149k triangles and 33 meshes for Gow-zilla and 167k triangles and 47 meshes for Luminance. Use these as comparison points and keep everyday traffic on the simpler fleet geometry. Group stable finishes where possible and spend geometry on visible silhouettes and working fittings.

On the design server, Gow-zilla’s **Long Bow Taper** is a reference for fair bow plating and recessed hull glazing. Luminance’s **Upper Deck Correction** shows fitted teak terraces and a continuous painted shoulder at the upper glazing. **Procedural Motor Yacht** provides reusable station, tier and lines-plan tools.
