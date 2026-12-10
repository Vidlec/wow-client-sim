// WoW: Forever, the 2026 client of the original game on today's engine: the Camelot game in the Mainline family.
import type { Flavour } from "./types.ts";

export const forever: Flavour = {
  id: "forever",
  name: "WoW: Forever",
  description: "The original game on today's client (1.60.1): the Camelot game in the Mainline family.",
  client: { version: "1.60.1", buildNumber: "71037", buildDate: "Nov 1 2026", interface: 16001, projectId: 1 },
  wagoBuild: "1.60.1.71037",
  product: "wowf",
  // Lines for either load, as the interface's Startup.lua conditions show
  gameTypes: ["mainline", "camelot"],
  family: "Mainline",
  game: "Camelot",
  // The client's game is Camelot: addons built for Forever ship a _Camelot TOC (MapUtils has only that one;
  // MinimapButtonButton's _Camelot TOC is 16001 where its _Vanilla is 11509, so _Camelot comes first)
  tocSuffixes: ["_Forever", "_Camelot", "_Vanilla", ""],
  interfaceTocSuffixes: ["_Camelot", "_Mainline", ""],
  wowlessProduct: "wowf",
  // (the keyring left of the reagent bag on the bag bar, as in the game)
  hasKeyring: true,
  wowlessRef: "c695caab195f06367aec63b9c7ac86241b1f390d",
  atlasVariant: "-c60",
  interfaceSource: { repository: "Gethe/wow-ui-source", branch: "forever" },
  installFolder: "_forever_",
  defaultAddons: [],
  db2Tables: [
    "UiMap",
    "UiMapAssignment",
    "AreaTable",
    "UiMapXMapArt",
    "UiMapArtTile",
    "UiMapArt",
    "UiMapArtStyleLayer",
    // The maps' explored areas (C_MapExplorationInfo: a map drawn wholly explored)
    "WorldMapOverlay",
    "WorldMapOverlayTile",
    "Item",
    "ItemSparse",
    "QuestSort",
    "GlobalColor",
    "GlobalStrings",
    "Map",
    "ChrClasses",
    "ItemXItemEffect",
    "ItemEffect",
    "SpellName",
    "SpellMisc",
    // Spells' descriptions (an aura's tooltip: lua/spelltext.lua)
    "Spell",
    "ItemClass",
    "ItemSubClass",
    "Achievement",
    "Achievement_Category",
    "CriteriaTree",
    "Criteria",
    "ModifierTree",
    // The battle simulator (lua/combat.lua): spells' cast times, ranges, costs, cooldowns, effects; creatures' sides
    "SpellCastTimes",
    "SpellRange",
    "SpellPower",
    "SpellCooldowns",
    "SpellEffect",
    "SpellDuration",
    "SpellLevels",
    "SpellCategories",
    "SpellAuraOptions",
    "SpellRadius",
    "FactionTemplate",
    // The spellbook (lua/spellbook.lua): the class's schools and the race's abilities, their spells, the talents left out
    "SkillLine",
    "SkillLineAbility",
    "Talent",
    // (the sounds of the game's windows: a sound kit's files, lua/sound.lua)
    "SoundKitEntry",
    // (the atlases' names, as the client looks them up: src/server/assets/atlases.ts)
    "UiTextureAtlasElement",
  ],
};
