# SF+ 2026.4.858 recipes read from the mod files

Source: the installed mods zip, SF+ `SatisfactoryPlus.uplugin` VersionName 2026.4.858. Recipes read directly from the mod paks (tagged properties, no mappings needed) with the SatisfactoryPlus DataForge and KPatchwork YAML patches applied on top.

- Machine recipes in the mod files: **578** (25 tagged `KMods.PlannerExclude` by SF+, left out below)
- Matched to a `game_data.json` recipe: **472**; identical: **470**; different: **2** (one is a false match, see below; the dataset changes only Washed Tin)
- In the mod files but not matched to the dataset: **81** (see `not-in-dataset-2026.4.858.json`). On 2026.4.651 these were recipes disabled or absent in game (Refined Power, Ficsit Farming plots, Trigon repaints), T10 decor, and recipes nothing unlocks. One that is in the game goes into the dataset by hand, with its in-game check.
- Dataset recipes with no recipe asset in the mods: **675** (vanilla recipes SF+ leaves alone, miners, generators/heaters and other entries the wiki builds from building data). These are copied unchanged.

## What this covers

- Every recipe asset of the 9 mods in the zip (AwesomeSinkStorage, ExtendedGameModes, KAPI, KBFL, KDataForge, KLib, KPrivateCodeLib, KUI, SatisfactoryPlus), with SF+ DataForge and KPatchwork YAML patches applied (`target:` patches). Recipes of a mod that is not in the zip are copied from the dataset unchanged.
- `game_data-2026.4.858.json` is `game_data.json` with the "Changed recipes" below replaced by the mod-file values (in-game per-batch amounts and batch time, dataset part names). Everything else (Parts, Machines, Tier, Alternate, power, miners, heaters) is copied unchanged.
- Not covered: base-game recipes SF+ does not patch (not in the mod files; dataset values kept), runtime Blueprint patches (packaging, see the Packaging section), 7 query-style YAML patches (they add the A.I. Fluid Packer as a second machine for Packager recipes and similar; no rate changes), variable power, and new tiers or unlocks.

Rates are per minute at 100% clock. Fluids in m³.

Flags: **[U]** no unlock for this recipe was found in the mod schematics; it may be unlocked another way (building recipe lists, research) or be unused.

## Changed recipes

| Recipe     | Machine    | Batch (s) | Old /min                                                       | New /min                                                       |
| ---------- | ---------- | --------- | -------------------------------------------------------------- | -------------------------------------------------------------- |
| Washed Tin | Wet Washer | 8         | Siterite Ore 60, Water 30 → Crushed Tin 45, Tailings Slurry 15 | Siterite Ore 60, Water 30 → Crushed Tin 45, Tailings Slurry 30 |

## Added recipe

| Recipe           | Machine    | Batch (s) | Tier | Per batch                                                        |
| ---------------- | ---------- | --------- | ---- | ---------------------------------------------------------------- |
| [???] Somersloop | Wet Washer | 120       | 10-1 | Somersloop 5, Mercer Sphere 4, Universal Paint 50 → Somersloop 6 |

Its milestone unlocks it at 10-1. Charles confirmed it counts as a T10 recipe (2027-01-01).

## Not changed: Iodine-Infused Filter (false match)

The mod files hold two Iodine-Infused Filter recipes with the same inputs (Gas Filter 4, Quickwire 8, Aluminum Casing 1 per 12 s, Manufacturer): the base-game `Recipe_FilterHazmat` patched by SF+ `filter_hazmat.cdo.yml` (1 per batch, 5/min, as the dataset has it) and SF+'s own `Recipe_Equipment_HazmatFilter` (2 per batch, 10/min). Both were in 2026.4.842 too, unchanged; in 858 the second one's product name now resolves, so the matcher picked it. The dataset keeps 5/min until Charles checks in game which one the Manufacturer offers.

## Packaging recipes: dataset kept (36)

SF+ rewrites packaging recipes while the game loads (`CDORequirement_Packager`), so the files are not authoritative for them. Several gas recipes show twice the fluid in the files, but in game Packaged and Unpackage Air run at the dataset rate (Charles, 2026-11-05), so every packaging recipe keeps its dataset values.

Packaged Air, Packaged Algal Mass, Packaged Chlorine Gas, Packaged Energized Slug Slime, Packaged Ethylene Gas, Packaged Hydrogen, Packaged Natural Gas, Packaged Purified Crude Oil, Packaged Raw Sludge, Packaged Slug Slime, Packaged Sour Gas, Packaged Spent Slug Slime, Packaged Steam, Packaged Toxic Air, Packaged Universal Paint, Packaged Wastewater, Unpacked Air, Unpacked Algal Mass, Unpacked Caustic Soda, Unpacked Chlorine Gas, Unpacked Coolant, Unpacked Energized Slug Slime, Unpacked Ethylene Gas, Unpacked Flue Gas, Unpacked Hydrogen, Unpacked Muriatic Acid, Unpacked Natural Gas, Unpacked Purified Crude Oil, Unpacked Raw Sludge, Unpacked Slug Slime, Unpacked Sour Gas, Unpacked Spent Slug Slime, Unpacked TiCl Gas, Unpacked Toxic Air, Unpacked Universal Paint, Unpacked Wastewater

## Same rates, different batch size (no effect on plans; dataset keeps its batch)

- AI Expansion Server (Quantum Encoder): 15 s in the dataset, 30 s in the mod files
- Brass Belt Drive (Reformer): 30 s in the dataset, 15 s in the mod files
- Condensed Graphene (Refinery): 8 s in the dataset, 12 s in the mod files
- Dark Matter Condensate (Particle Accelerator): 8 s in the dataset, 12 s in the mod files
- Energetic Dark Matter (Converter): 4.8 s in the dataset, 12 s in the mod files
- Excited Photonic Matter (Converter): 6 s in the dataset, 12 s in the mod files
- Heavy Modular Frame (Manufacturer): 48 s in the dataset, 24 s in the mod files
- Instant Titanium Plate (Blender): 12 s in the dataset, 4 s in the mod files
- Magnitide Billet (Foundry): 24 s in the dataset, 12 s in the mod files
- Nitro Rocket Fuel (Blender): 6 s in the dataset, 2.4 s in the mod files
- TiCl Gas (Refinery): 16 s in the dataset, 4 s in the mod files
- Titanium Plates (Blender): 10 s in the dataset, 5 s in the mod files
- Turbo Thermoplastic (Reformer): 20 s in the dataset, 8 s in the mod files

## Name differences (in-game name vs dataset name, matched by machine and parts)

- AI Limiter (Assembler): in game "A.I. Limiter"
- Brass Belt Drive (Reformer): in game "Cast Brass Belt Drive"
- Brass Pipes (Assembler): in game "Brass Pipe"
- Brass Plates (Constructor): in game "Brass Plate"
- Bronze Plates (Constructor): in game "Bronze Plate"
- Carrot (enriched) (Farming Platform (Crop Plot / Fluid)): in game "Carrot (Watered)"
- Carrot (fertilized) (Farming Platform (Crop Plot / Fluid)): in game "Fertilized Carrots"
- Cast Steel Pipe (Foundry): in game "Steel Pipe"
- Cobalt Plates (Constructor): in game "Cobalt Plate"
- Corn (enriched) (Farming Platform (Crop Plot / Fluid)): in game "Corn (Watered)"
- Corn (fertilized) (Farming Platform (Crop Plot / Fluid)): in game "Fertilized Corn"
- Fan Blades (Assembler): in game "Fan Blade"
- Fused Alloy Quickwire (Reformer): in game "Alternate: Fused Quickwire"
- Iodine-Infused Filter (Manufacturer): in game "Hazmat Filter"
- Iron Plate (Constructor): in game "Iron Plate: 2"
- MOX Uranium Cells (Particle Accelerator): in game "Alternate: MOX Uranium Cell"
- Mycelia (enriched) (Farming Platform (Mycelia Plot / Fluid)): in game "Enriched Mycelia"
- Mycelia (fertilized) (Farming Platform (Mycelia Plot / Fluid)): in game "Fertilized Mycelia"
- Plastic Smart Plating (Assembler): in game "Alternate: Plastic Plating"
- Polyethylene Plastic & Rubber (Reformer): in game "Polyethylene"
- Potato (enriched) (Farming Platform (Crop Plot / Fluid)): in game "Potato (Watered)"
- Potato (fertilized) (Farming Platform (Crop Plot / Fluid)): in game "Fertilized Potato"
- Radiator (Refinery): in game "Aluminum Radiator"
- Residual Magnesium (Constructor): in game "Residual Magnesium Granules"
- Screws (Constructor): in game "Iron Screw"
- Silica (Larrussite) (Sorter): in game "Silica (Larrusite)"
- Silicon High-speed Interface (Quantum Encoder): in game "Alternate: Silicon High-Speed Interface"
- Sloppy Glass (Smelter): in game "Impure Glass"
- Synthetic Diamond (Particle Accelerator): in game "Synthetic Diamonds"
- Synthetic Protein (Cooking Hub): in game "Artificial Protein"
- Tin Sheet (Assembler): in game "Tinned Sheet"
- Titanium Plates (Blender): in game "Titanium Plate"
- Turbo Motor (Manufacturer): in game "Turbomotor"
- Unpacked Air (A.I. Fluid Packer): in game "Unpackage Air"
- Unpacked Algal Mass (A.I. Fluid Packer): in game "Unpackage Algal Mass"
- Unpacked Caustic Soda (A.I. Fluid Packer): in game "Unpackage Caustic Soda"
- Unpacked Chlorine Gas (A.I. Fluid Packer): in game "Unpackage Chlorine Gas"
- Unpacked Coolant (A.I. Fluid Packer): in game "Unpackage Coolant"
- Unpacked Energized Slug Slime (A.I. Fluid Packer): in game "Unpackage Energized Slug Slime"
- Unpacked Ethylene Gas (A.I. Fluid Packer): in game "Unpackage Ethylene Gas"
- Unpacked Flue Gas (A.I. Fluid Packer): in game "Unpackage Flue Gas"
- Unpacked Hydrogen (A.I. Fluid Packer): in game "Unpackage Hydrogen"
- Unpacked Muriatic Acid (A.I. Fluid Packer): in game "Unpackage Muriatic Acid"
- Unpacked Natural Gas (A.I. Fluid Packer): in game "Unpackage Natural Gas"
- Unpacked Purified Crude Oil (A.I. Fluid Packer): in game "Unpackage Purified Crude Oil"
- Unpacked Raw Sludge (A.I. Fluid Packer): in game "Unpackage Raw Sludge"
- Unpacked Slug Slime (A.I. Fluid Packer): in game "Unpackage Slug Slime"
- Unpacked Sour Gas (A.I. Fluid Packer): in game "Unpackage Sour Gas"
- Unpacked Spent Slug Slime (A.I. Fluid Packer): in game "Unpackage Spent Slug Slime"
- Unpacked TiCl Gas (A.I. Fluid Packer): in game "Unpackage TiCl Gas"
- Unpacked Toxic Air (A.I. Fluid Packer): in game "Unpackage Toxic Air"
- Unpacked Universal Paint (A.I. Fluid Packer): in game "Unpackage Universal Paint"
- Unpacked Wastewater (A.I. Fluid Packer): in game "Unpackage Wastewater"
- Wheat (enriched) (Farming Platform (Crop Plot / Fluid)): in game "Wheat (Watered)"
- Wheat (fertilized) (Farming Platform (Crop Plot / Fluid)): in game "Fertilized Wheat"
- Wire (Constructor): in game "Copper Wire"
- Zinc Plates (Constructor): in game "Zinc Coil"

## Fields copied from the older dataset

Building power and costs, unlocks and miner rows are copied from the base dataset, then checked against the mod files by `tooling/mod-extract/fields.py` (A115).

| Field                       | Compared | Differ from the dataset | Corrected | Still differ | Not in the files |
| --------------------------- | -------- | ----------------------- | --------- | ------------ | ---------------- |
| Building power (MW)         | 8        | 0                       | 0         | 0            | 66               |
| Build costs                 | 20       | 13                      | 12        | 1            | 50               |
| Recipe tiers (major)        | 316      | 56                      | 56        | 0            | 0                |
| Alternate unlocks           | 41       | 0                       | 0         | 0            | 86               |
| Miner rows                  | 112      | 0                       | 0         | 0            | 3                |
| Filtrator and turbine rates | 15       | 2                       | 2         | 0            | 0                |

Tiers Charles kept (A83) are left out: AI Limiter, Crushed Tin, Distilled Silica, Magnetic Field Generator, Reanimated SAM.

Fuel-Powered Generator has no milestone: only the hard drive "Alternate: Fuel Generator" unlocks it. The planner keeps the dataset's tier.

Another 45 recipes have the right tier but a different milestone number inside it. Max tier picks whole tiers, so they stay as they are.

Building power (MW), not in the files: A.I. Fluid Packer, Alien Power Augmenter, Assembler, Biomass Burner, Blender, Coal-Powered Generator, Composter, Constructor, Cooking Hub, Doggo House, FICSMAS Gift Tree, Ficsit Farming Platform (Harvester), Ficsit Farming Platform (Harvester+Greenhouse), Ficsit Farming Platform (Harvester+Greenhouse+Irrigation), Ficsit Farming Platform (Harvester+Irrigation), Ficsit Farming Platform Mycelia (Harvester), Ficsit Farming Platform Mycelia (Harvester+Greenhouse), Ficsit Farming Platform Mycelia (Harvester+Greenhouse+Irrigation), Ficsit Farming Platform Mycelia (Harvester+Irrigation), Ficsit Farming Platform Tree (Harvester), Flue Gas Stack (MP), Foundry, Fuel-Powered Generator, Manufacturer, Mini Water Extractor, Modular Miner Mk.1, Modular Miner Mk.1 (Crusher Module), Modular Miner Mk.1 (Fluid Module), Modular Miner Mk.1 (Fluid-Crusher Module), Modular Miner Mk.1 (Smelter Module), Modular Miner Mk.2, Modular Miner Mk.2 (Crusher Module), Modular Miner Mk.2 (Fluid Module), Modular Miner Mk.2 (Fluid-Crusher Module), Modular Miner Mk.2 (Smelter Module), Modular Miner Mk.3, Modular Miner Mk.3 (Crusher Module), Modular Miner Mk.3 (Fluid Module), Modular Miner Mk.3 (Fluid-Crusher Module), Modular Miner Mk.3 (Smelter Module), Nuclear Heater Mk.1 (MP), Nuclear Heater Mk.2 (MP), Nuclear Power Plant, Oil Extractor, Refinery, Resource Well Extractor, Resource Well Pressurizer, Seed Extractor, Slug Hatchery, Slug Terrarium, Smelter, Solid Biomass Heater Mk.1 (MP), Solid Biomass Heater Mk.2 (MP), Solid Fuel Heater Mk.1 (MP), Solid Fuel Heater Mk.2 (MP), Solution Heater Mk.1 (MP), Solution Heater Mk.2 (MP), Sorter, Space Elevator, Steam Stack (MP), Turbine Generator Super HV (MP), Turbine Mk.1 - HV Generator (MP), Turbine Mk.1 - MV Generator (MP), Turbine Mk.2 - HV Generator (MP), Turbine Mk.2 - MV Generator (MP), Water Extractor.

### Build costs: still different

| Name           | Planner                                                    | Mod files                                                            |
| -------------- | ---------------------------------------------------------- | -------------------------------------------------------------------- |
| Slug Terrarium | Bronze Frame 10, Dirt 75, Glass 30, Iron Rod 40, Screws 50 | Bronze Frame 10, Desc_FF_Dirt_C 75, Glass 30, Iron Rod 40, Screws 50 |

Build costs, not in the files: A.I. Fluid Packer, Alien Power Augmenter, Assembler, Biomass Burner, Blender, Coal-Powered Generator, Constructor, Converter, Cooking Hub, Doggo House, FICSMAS Gift Tree, Ficsit Farming Crop Plot, Ficsit Farming Greenhouse Module, Ficsit Farming Harvester Module, Ficsit Farming Irrigation Module, Ficsit Farming Mycelia Plot, Ficsit Farming Platform Mk.1, Ficsit Farming Tree Plot, Foundry, Fuel-Powered Generator, Manufacturer, Mini Water Extractor, Modular Power Boiler Mk.1, Modular Power Boiler Mk.2, Modular Power Boiler Platform, Modular Power Converter Platform, Modular Power Cooling Platform, Modular Power Flue Gas Stack, Modular Power Nuclear Heater, Modular Power Solid Biomass Heater, Modular Power Solid Fuel Heater, Modular Power Solution Heater, Modular Power Steam Stack, Modular Power Super Conductor Platform, Modular Power Super HV Generator, Modular Power Super HV Turbine, Modular Power Turbine Mk.1, Modular Power Turbine Mk.2, Nuclear Power Plant, Oil Extractor, Particle Accelerator, Quantum Encoder, Refinery, Resource Well Extractor, Resource Well Pressurizer, Seed Extractor, Slug Hatchery, Smelter, Space Elevator, Water Extractor.

Alternate unlocks, not in the files: Adaptive Command Unit, Alclad Bronze Plate, Alternator, Aluminum Brass Casing, Aluminum Fluid Tank, Aluminum Rod, Automated Portable Miner, Brass Heatsink, Brazed Busbar, Brazing Rod, Brazing Wire, Cast Iron Screw, Cast Iron Wire, Cast Tin Plate, Caterium Circuit Board, Caterium Computer, Compact Biomass, Compacted Iron Plate, Cooling Device, Crystal Resonator, Dark Matter Condensate, Dark Matter Trap, Dark-Kerr Crystal, Desalted Crude Oil, Detonation Diamonds, Diamond Simulant, Direct Steel, Distilled Oil Residue, EMF Generator, Electric Motor, Electronic Control Rod, Encased Industrial Pipe, Encoded Crystal Computer, Fastened Frame, Fertile Uranium, Flexible Framework, Forged Steel Bolt, Fused Alloy Quickwire, Fused Wire, Fusion Welded Frame, Gravity Cell, Heat Exchanger, Heavy Welded Frame, Holographic Kerr Crystal, Hydro Diamonds, Instant Titanium Plate, Insulated Cryo Tank, Integrated Silicon Circuit, MOX Uranium Cells, Modular Steel Frame, Modular Turbo Engine, Modular Welded Frame, Nickel-Aluminum Coil, Nickel-Aluminum Ingot, Nitrate Coolant, OC Supercomputer, Photovoltaic Cell, Plastic Smart Plating, Plutonium Fuel Unit, Proto-Ficsonium, Pure Coolant Oil, Pure Steel Beam, Pure Steel Pipe, Pure Time Crystal, Pure Tin Wire, RF Connection Unit, Radio Control System, Recycled Caustic Soda, Recycled Muriatic Acid, Resonance Crystal, Rolled Tin Sheet, SAM Regulator, Salty Slag, Silicon High-speed Interface, Solid Brass Ingot, Super-state Computer, TITAN Rocket System, Tempered Steel Rod, Titanium Stator, Transformer Core, Turbofuel, Turbofuel Engine, Uranium Fuel Unit, Water-cooled Radiator, Welded Bronze Frame, Welded Iron Plate.

Miner rows, not in the files: Dirt, Dirt_Fert, Dirt_Wet.
