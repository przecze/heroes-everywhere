// The Kingdom Overview's numbers and lists, for both its drawings (ui/kingdom.ts on big screens, ui/mobileKingdom.ts on
// phones): whose heroes and towns, the mines, each town's dwellings, the owned objects column. No drawing here;
// test/kingdomModel.test.ts checks it.
import { type AdvObject, type AdventureState, type CreatureStats, type Hero, TOWNS, type World, dwellingId } from "@heroes/core";

export interface KingdomOptions {
  state: () => AdventureState;
  player: number;
  creatures: CreatureStats[];
  artifacts: { name: string; description?: string }[];
  openHero: (id: number) => void;
  openTown: (id: number) => void;
  /** The world: the towns' weekly growth, the visiting heroes, the income. */
  world: () => World;
  /** Morale and luck as the battle would count them. */
  moraleLuck: (h: Hero) => { morale: number; luck: number };
}

/** The player's heroes (ids, in the game's order): the Heroes tab's rows. */
export function kingdomHeroes(s: AdventureState, player: number): number[] {
  return s.heroes.filter((h) => !h.removed && h.owner === player).map((h) => h.id);
}

/** The player's towns (object ids, in the map's order): the Towns tab's rows. */
export function kingdomTowns(s: AdventureState, player: number): number[] {
  return s.objects.filter((t) => t.town && !t.removed && t.owner === player).map((t) => t.id);
}

/** How many mines of each resource (wood ... gems) the player owns. */
export function minesOwned(s: AdventureState, player: number): number[] {
  const mines = [0, 0, 0, 0, 0, 0, 0];
  for (const t of s.objects) if (!t.removed && t.owner === player && t.type === 53 && t.subid < 7) mines[t.subid]++;
  return mines;
}

/** A town's seven dwellings: the creature each recruits (the upgraded one once its dwelling is), null where none is built. */
export function townDwellings(t: AdvObject): (number | null)[] {
  const town = t.town!;
  const info = TOWNS[t.subid];
  return Array.from({ length: 7 }, (_, lvl) => {
    const pair = info?.creatures[lvl];
    if (!pair || !town.built.includes(dwellingId(lvl))) return null;
    return town.built.includes(dwellingId(lvl, true)) ? pair[1] : pair[0];
  });
}

/** The owned-objects column (VCMI's generateObjectsList): FLAGPORT frame, how many, and the name (`nameOf` the object's).
 * Dwellings by creature, then the garrisons (anti-magic too), the lighthouse and the harbour. */
export function ownedObjects(s: AdventureState, player: number, nameOf: (o: AdvObject) => string): [number, { n: number; name: string }][] {
  const owned = new Map<number, { n: number; name: string }>();
  const add = (key: number, o: AdvObject) => owned.set(key, { n: (owned.get(key)?.n ?? 0) + 1, name: owned.get(key)?.name ?? nameOf(o) });
  for (const t of s.objects) {
    if (t.removed || t.owner !== player) continue;
    if (t.type === 17) add(t.subid, t);
    else if (t.type === 33 || t.type === 219) add(t.subid === 1 ? 84 : 83, t);
    else if (t.type === 42) add(82, t);
    else if (t.type === 87) add(87, t);
  }
  return [...owned].sort((a, b) => a[0] - b[0]);
}
