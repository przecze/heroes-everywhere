// Campaign play: heroes carried from scenario to scenario (by the scenario's travel options),
// hero placeholders filled with them, and the start bonus the player picked. After VCMI's
// CGameStateCampaign.
import { offerCreatures } from "./offer.ts";
import { type CampaignBonus, type CampaignScenario, type H3Map, parseH3c, parseH3m } from "@heroes/formats";
import { CAMPAIGN_REGIONS } from "../campaignRegions.ts";
import { COMBOS, LOCKED, giveArtifact, giveScroll, initEquipment } from "./artifacts.ts";
import { maxMana } from "./magic.ts";
import { townInfo } from "./buildings.ts";
import { buildingsFromBits, withUpgraded } from "./town.ts";
import type { AdventureState, AdvObject, ArmySlot, Hero } from "./types.ts";
import type { World } from "./world.ts";

/** A hero as it leaves a won scenario. */
export interface CarriedHero {
  type: number;
  name: string;
  experience: number;
  level: number;
  /** Carried primary skills, or undefined to reset to the hero's class defaults (primary not kept). */
  primary?: [number, number, number, number];
  /** Carried secondary skills, or undefined to reset to the hero's starting skills (secondary not kept). */
  skills?: [number, number][];
  spells?: number[];
  equipped?: number[];
  backpack?: number[];
  /** The worn combinations (Hero.combos): which locked slots each one holds. */
  combos?: Hero["combos"];
  army: (ArmySlot | null)[];
  /** Artifacts that go on to the next scenario even if this hero doesn't (to the player's first hero; VCMI's transferMissingArtifacts). */
  transfer?: number[];
}

export interface CampaignStart {
  /** Heroes from the scenario the heroes come from (the last one won, or the bonus's), strongest first: for placeholders by strength. */
  carried?: CarriedHero[];
  /** Every hero carried so far, as last seen: for placeholders asking for a hero by name. */
  byType?: CarriedHero[];
  bonus?: CampaignBonus;
  /** HotA's script variables the scenarios before handed on, by name. */
  vars?: Record<string, number>;
  /** Set pieces the scenario hands on whole (`setPiecesBefore`): those no hero brings go to the hero meant for them. */
  setPieces?: SetPiece[];
}

/** "campaign:<file>#<scenario>" names a map inside a campaign. */
export function campaignMapRef(file: string, scenario: number): string {
  return `campaign:${file}#${scenario}`;
}

export function parseCampaignRef(ref: string): { file: string; scenario: number } | null {
  const m = /^campaign:([^#]+)#(\d+)$/.exec(ref);
  return m ? { file: m[1], scenario: Number(m[2]) } : null;
}

/** Reads a campaign file (the .h3c bytes from the archives). */
export function readCampaign(bytes: Uint8Array) {
  return parseH3c(bytes, (id) => CAMPAIGN_REGIONS[id]?.desc.length ?? 0);
}

/** The map of one scenario of a campaign. */
export function campaignScenarioMap(bytes: Uint8Array, scenario: number): H3Map {
  const c = readCampaign(bytes);
  const m = c.maps[scenario];
  if (!m) throw new Error(`campaign scenario ${scenario} has no map`);
  return parseH3m(m);
}

const CAMP_STRONGEST = -3;

/** Yog as Birth of a Barbarian's Wizard (Solmyr's slot), and Gem in New Beginning and Unholy Alliance. */
export const YOG_WIZARD = 45;
const GEM = 27;

/** Birth of a Barbarian's Yog: a level brings only Attack or Defense (the original's hard-coded case, VCMI's isCampaignYog). */
export const isCampaignYog = (s: AdventureState, h: Hero) => h.type === YOG_WIZARD && parseCampaignRef(s.mapFile)?.file === "yog";

/** Gem in New Beginning and Unholy Alliance is called a Sorceress (GENRLTXT 735; VCMI's isCampaignGem). */
export function campaignClassText(s: AdventureState, h: Hero): number | undefined {
  const file = parseCampaignRef(s.mapFile)?.file;
  return h.type === GEM && (file === "gem" || file === "final") ? 735 : undefined;
}

/** How strong a hero counts for "strongest hero" (level first, then experience). */
/**
 * Which of two heroes is stronger, for "strongest" placeholders and carried heroes (heroes.thelazy.net Power rating):
 * level + all primary skills, then the level, then experience, then the higher reference id. (Negative: a first.)
 */
const stronger = (a: { id: number; level: number; experience: number; primary: number[] }, b: typeof a) => {
  const strength = (h: typeof a) => h.level + h.primary.reduce((x, y) => x + y, 0);
  return strength(b) - strength(a) || b.level - a.level || b.experience - a.experience || b.id - a.id;
};

/**
 * The player's heroes as they leave a won scenario, whole (VCMI's setCurrentMapAsConquered): what
 * the next one lets them keep is decided as it starts (`trimCarried`, by that scenario's options).
 */
export function carryOver(s: AdventureState, player: number): CarriedHero[] {
  return s.heroes
    .filter((h) => !h.removed && h.owner === player)
    .sort(stronger)
    .map((h) => ({
      type: h.type,
      name: h.name,
      experience: h.experience,
      level: h.level,
      primary: [...h.primary] as [number, number, number, number],
      skills: (h.skills ?? []).map(([k, l]) => [k, l] as [number, number]),
      spells: h.spells && [...h.spells],
      equipped: [...(h.equipped ?? [])],
      backpack: [...(h.backpack ?? [])],
      ...(h.combos ? { combos: structuredClone(h.combos) } : {}),
      army: h.army.map((a) => (a ? { ...a } : null)),
    }));
}

/**
 * Heroes as a scenario takes them in, by its travel options (VCMI's trimCrossoverHeroesParameters):
 * what isn't kept goes back to the hero's own (experience, primary and secondary skills) or goes
 * (spells, artifacts but the ones named, creatures but the ones named). The named artifacts of a
 * hero who doesn't come along go to the player's first hero (`transfer`). `slayerThird`: Dragon
 * Slayer's third scenario, where no creatures come along (VCMI's special case).
 */
export function trimCarried(carried: CarriedHero[], next: CampaignScenario | undefined, slayerThird = false): CarriedHero[] {
  const keeps = next?.keeps ?? { experience: true, primary: true, secondary: true, spells: true, artifacts: true };
  const named = new Set(next?.keptArtifacts ?? []);
  const creatures = new Set(next?.keptCreatures ?? []);
  return carried.map((c) => {
    const kept = (a: number) => keeps.artifacts || named.has(a);
    const transfer = keeps.artifacts ? [] : [...(c.equipped ?? []), ...(c.backpack ?? [])].filter((a) => a >= 0 && named.has(a));
    const equipped = (c.equipped ?? []).map((a) => (a >= 0 && kept(a) ? a : a === LOCKED ? LOCKED : -1));
    // A combination left behind frees the slots it locked (Sandro's scenarios C and D dropped the Cloak but
    // kept its 5 locks). Without the record of which combination holds which lock (a hero carried before it
    // was kept), as many locks stay as the kept combinations need.
    const combos = Object.fromEntries(Object.entries(c.combos ?? {}).filter(([sl, k]) => equipped[Number(sl)] === k.combo));
    const held = new Set(Object.values(combos).flatMap((k) => k.locked));
    let room = c.combos ? 0 : equipped.reduce((n, a) => n + (COMBOS[a] ? COMBOS[a].length - 1 : 0), 0);
    equipped.forEach((a, sl) => {
      if (a === LOCKED && !held.has(sl) && room-- <= 0) equipped[sl] = -1;
    });
    return {
      ...c,
      experience: keeps.experience ? c.experience : 0,
      level: keeps.experience ? c.level : 1,
      primary: keeps.primary ? c.primary : undefined,
      skills: keeps.secondary ? c.skills : undefined,
      spells: keeps.spells ? c.spells : c.spells && [],
      equipped,
      ...(c.combos ? { combos } : {}),
      backpack: (c.backpack ?? []).filter(kept),
      army: c.army.map((a) => (a && !slayerThird && creatures.has(a.creature) ? { ...a } : null)),
      ...(transfer.length ? { transfer } : {}),
    };
  });
}

/**
 * The pieces of every combination scenario `i` keeps whole (its kept artifacts name all the parts) that lay on the maps
 * of the scenarios it follows: Union's Angelic Alliance, found in To Strive, To Seek and Barbarian Brothers. A piece
 * left there (a scenario won by conquest before it was picked up: a player's note 2026-11-24T20-56-00-854Z, Union began
 * two pieces short) comes all the same (2026-11-25: "inject these artifacts in next scenario"); create.ts gives
 * what no hero brings to the hero meant for it (else the human's first hero).
 */
/** A set piece to hand on: the heroes it is meant for, first choice first (the one whose guard kept it, then that scenario's own). */
export interface SetPiece {
  artifact: number;
  heroes: number[];
}

export function setPiecesBefore(c: { scenarios: CampaignScenario[]; maps: (Uint8Array | undefined)[] }, i: number): SetPiece[] {
  const sc = c.scenarios[i];
  const kept = new Set(sc?.keptArtifacts ?? []);
  const parts = new Set(Object.values(COMBOS).filter((p) => p.length && p.every((a) => kept.has(a))).flat());
  if (!parts.size) return [];
  const out = new Map<number, SetPiece>();
  for (const r of sc.requires) {
    const bytes = c.maps[r];
    if (!bytes) continue;
    const map = parseH3m(bytes);
    const human = map.players.findIndex((p) => p?.canHuman);
    // That scenario's own heroes (its placeholders by name), the human's.
    const own = map.objects.filter((o) => o.id === 214 && typeof o.data.hero === "number" && o.data.owner === human).map((o) => o.data.hero as number);
    // Quest guards only one of them passes (To Strive, To Seek: Gelu's to the Helm and the Necklace, Gem's to the Sandals).
    const guards = map.objects.filter((o) => o.id === 215 && o.data.mission === 8 && own.includes(o.data.hero as number));
    for (const o of map.objects) {
      if (o.id !== 5 || !parts.has(o.subid) || out.has(o.subid)) continue;
      const near = guards
        .filter((g) => g.z === o.z)
        .sort((a, b) => Math.hypot(a.x - o.x, a.y - o.y) - Math.hypot(b.x - o.x, b.y - o.y))[0];
      const meant = near && Math.hypot(near.x - o.x, near.y - o.y) <= 12 ? [near.data.hero as number] : [];
      out.set(o.subid, { artifact: o.subid, heroes: [...new Set([...meant, ...own])] });
    }
  }
  return [...out.values()].sort((a, b) => a.artifact - b.artifact);
}

/** Turns a placeholder into a carried hero (its type, or the n-th strongest). */
export function heroFromCarried(base: Hero, c: CarriedHero): Hero {
  const h: Hero = {
    ...base,
    type: c.type,
    name: c.name,
    experience: c.experience,
    level: c.level,
    primary: c.primary ? [...c.primary] : [...base.primary],
    skills: c.skills ? c.skills.map(([k, l]) => [k, l]) : base.skills,
    spells: c.spells ? [...c.spells] : base.spells,
    equipped: c.equipped ? [...c.equipped] : base.equipped,
    backpack: c.backpack ? [...c.backpack] : base.backpack,
    combos: c.equipped ? c.combos && structuredClone(c.combos) : base.combos,
    // Creatures that came along join; with none, the placeholder's starting army stays.
    army: c.army.some((a) => a) ? c.army.map((a) => (a ? { ...a } : null)) : base.army,
  };
  h.mana = maxMana(h);
  return h;
}

/**
 * Picks the carried hero a placeholder asks for: a hero by name from every hero carried so far
 * (`byType`), or the n-th strongest of the source scenario's heroes, for a human player only (VCMI:
 * Spoils of War's Greed has the computer's placeholders by strength, which stay empty).
 */
export function carriedFor(start: CampaignStart, used: Set<number>, data: Record<string, unknown>, human: boolean): CarriedHero | undefined {
  const type = typeof data.hero === "number" ? data.hero : -1;
  if (type >= 0) {
    const c = [...(start.byType ?? []), ...(start.carried ?? [])].find((x) => x.type === type && !used.has(x.type));
    if (c) used.add(c.type);
    return c;
  }
  if (!human) return undefined;
  const rank = Number(data.power ?? 0);
  const left = (start.carried ?? []).filter((x) => !used.has(x.type));
  const c = left[rank] ?? left[0];
  if (c) used.add(c.type);
  return c;
}

/**
 * A starting-building bonus as the campaign screen shows it, before the game exists: the human player's main town's
 * faction (the town at the map's main town, else one the player owns, else the first faction allowed) and the town's
 * building id for the bonus's map-format bit (VCMI's CBonusSelection getBuildingID). Undefined when it can't be told.
 */
export function campaignBonusBuilding(map: H3Map, bonus: CampaignBonus): { subid: number; id: number } | undefined {
  if (bonus.type !== "building") return undefined;
  const color = map.players.findIndex((p) => p?.canHuman);
  const p = map.players[color];
  if (!p) return undefined;
  const towns = map.objects.filter((o) => (o.id === 98 || o.id === 77) && o.data.owner === color);
  const mt = p.mainTown;
  const town = (mt && towns.find((o) => o.z === mt.z && o.y === mt.y && Math.abs(o.x - mt.x) <= 3)) || towns[0];
  let subid = town?.id === 98 ? town.subid : -1;
  if (subid < 0) for (let f = 0; f < 16 && subid < 0; f++) if ((p.allowedFactions ?? 0) & (1 << f)) subid = f;
  if (subid < 0) return undefined;
  const id = buildingsFromBits({ type: 98, subid } as AdvObject, [bonus.building])[0];
  return id === undefined ? undefined : { subid, id };
}

/** The start bonus the player chose for this scenario. */
export function applyCampaignBonus(s: AdventureState, w: World, player: number, bonus: CampaignBonus) {
  const p = s.players[player];
  if (!p) return;
  const heroes = s.heroes.filter((h) => !h.removed && h.owner === player);
  const target = (id: number) => (id === CAMP_STRONGEST || id < 0 ? [...heroes].sort(stronger)[0] : heroes.find((h) => h.type === id));
  switch (bonus.type) {
    case "resource": {
      // 0xFD: wood and ore; 0xFE: mercury, sulfur, crystal and gems.
      const ids = bonus.resource === 0xfd ? [0, 2] : bonus.resource === 0xfe ? [1, 3, 4, 5] : [bonus.resource];
      for (const r of ids) if (r >= 0 && r < 7) p.resources[r] += bonus.amount;
      return;
    }
    case "building": {
      // The campaign names the building by the map format's building bit (VCMI's remapBuilding, the same table as a
      // map's starting buildings), not by the town's building id: Rise of the Necromancer 4's bit 4, the Citadel,
      // was put up as Mage Guild 5 (2026-11-19). It goes to the main town (VCMI's posOfMainTown), with
      // what it upgrades.
      const mt = w.map.players[player]?.mainTown;
      const owned = s.objects.filter((o) => o.town && !o.removed && o.owner === player);
      const town = (mt && owned.find((o) => w.visitBy[w.index(mt.x, mt.y, mt.z)] === o.id + 1)) || owned[0];
      if (!town?.town) return;
      const built = withUpgraded(townInfo(town), new Set([...town.town.built, ...buildingsFromBits(town, [bonus.building])]));
      town.town.built = [...built].sort((a, b) => a - b);
      return;
    }
  }
  if (bonus.type === "previousHeroes" || bonus.type === "hero") return;
  const h = target(bonus.hero);
  if (!h) return;
  switch (bonus.type) {
    case "spell":
    case "scroll":
      if (bonus.type === "scroll") giveScroll(h, w.data.artifacts, bonus.spell);
      else if (h.spells && !h.spells.includes(bonus.spell)) h.spells.push(bonus.spell);
      return;
    case "creatures":
      // (No room: the garrison window as the map opens, offer.ts.)
      offerCreatures(s, w, h, bonus.creature, bonus.amount);
      return;
    case "artifact":
      initEquipment(h);
      giveArtifact(h, w.data.artifacts, bonus.artifact);
      return;
    case "primary":
      bonus.amounts.forEach((n, i) => (h.primary[i] += n));
      h.mana = maxMana(h);
      return;
    case "secondary": {
      const skills = (h.skills ??= []);
      const have = skills.find(([k]) => k === bonus.skill);
      if (have) have[1] = Math.max(have[1], bonus.mastery);
      else if (skills.length < 8) skills.push([bonus.skill, bonus.mastery]);
      return;
    }
  }
}
