// Heroes and taverns: a hero made (the map's settings, a starting army and kit), the taverns' weekly offers, the
// heroes in use, a hero at sea in its own boat; and the factions' names. Out of create.ts (2026-11-04) so the rules
// (rules.ts, visit.ts, combat.ts, scripts.ts) make heroes without importing the game's setup, and with it the test
// scenes, cases, strategy cases and the random map generator.
import { type H3Map, type HeroCustom } from "@heroes/formats";
import { HERO_CLASSES, HERO_INFO, mapPortrait } from "../heroData.ts";
import { SKILLS, skillId } from "../skills.ts";
import { HERO_SPELLS } from "../heroSpells.ts";
import { SPELL_ART } from "../spellArt.ts";
import { MACHINE_CREATURE, MACHINE_SLOT, SLOT, SPELLBOOK_ARTIFACT, equipArtifact, initEquipment } from "./artifacts.ts";
import { type HasRng, randInt } from "../rng.ts";
import { type AdventureState, type ArmySlot, type Hero, Obj, type Player, type TavernSlot } from "./types.ts";
import { maskTiles } from "./world.ts";
import type { GameData } from "./create.ts";

export const FACTIONS = ["castle", "rampart", "tower", "inferno", "necropolis", "dungeon", "stronghold", "fortress", "conflux", "cove", "factory", "bulwark"];

// Aggression per map disposition: compliant, friendly, aggressive, hostile, savage (VCMI's initObj).
const AGGRESSION: [number, number][] = [[-4, -4], [1, 7], [1, 10], [4, 10], [10, 10]];

/** A monster's aggression: the HotA map's own, else rolled by its disposition. */
export function rollAggression(s: HasRng, data: Record<string, unknown>): number {
  if (data.aggression !== undefined) return Number(data.aggression);
  const [lo, hi] = AGGRESSION[Math.min(4, Math.max(0, Number(data.character ?? 2)))];
  return randInt(s, lo, hi);
}

export function pick<T>(rng: HasRng, items: T[]): T {
  return items[randInt(rng, 0, items.length - 1)];
}

export function heroArmy(rng: HasRng, type: number): (ArmySlot | null)[] {
  const army: (ArmySlot | null)[] = Array(7).fill(null);
  const info = HERO_INFO[type];
  // War machines (145-149: catapult, ballista, tent, cart, tower) aren't army stacks; they come with M2's war machines.
  info?.army.filter(([creature]) => creature < 145 || creature > 149).forEach(([creature, min, max], i) => {
    // Like the original, the second and third stacks aren't always given.
    if (i === 0 || randInt(rng, 0, 1)) army[i] = { creature, count: randInt(rng, min, max) };
  });
  return army;
}

export function randomHeroOf(rng: HasRng & { unhirable?: number[]; heroPlayers?: Record<number, number> }, faction: string | undefined, taken: Set<number>, player?: number): number {
  // Never the campaign heroes (Mutare, Sir Mullich, HotA's own...), nor those this map leaves out
  // (for this player: Battle of the Sexes gives each side its own).
  const ids = Object.keys(HERO_INFO)
    .map(Number)
    .filter((id) => !HERO_INFO[id].special && !rng.unhirable?.includes(id) && !taken.has(id) && (!faction || HERO_CLASSES[HERO_INFO[id].heroClass]?.faction === faction) && heroFor(rng, id, player));
  if (ids.length) return pick(rng, ids);
  return faction ? randomHeroOf(rng, undefined, taken, player) : player !== undefined ? randomHeroOf(rng, undefined, taken) : 0;
}

/** May this player have this hero (the map's hero settings can name who may)? */
export const heroFor = (s: { heroPlayers?: Record<number, number> }, id: number, player?: number) => player === undefined || !!((s.heroPlayers?.[id] ?? 0xff) & (1 << player));

/** The map format's artifact slots (head ... misc 4, the four machines, spellbook, misc 5) as the hero's. */
const MAP_SLOT = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, SLOT.MACH1, SLOT.MACH2, SLOT.MACH3, SLOT.MACH4, SLOT.SPELLBOOK, SLOT.MISC5];

/**
 * What a map's author set for a hero, in order (its hero settings, then the hero or prisoner on the
 * map): name, portrait, gender, experience, secondary and primary skills, spells, artifacts. The levels
 * that experience brings come once the world is up (catchUpLevels).
 */
export function customizeHero(h: Hero, data: GameData, ...customs: (HeroCustom | Record<string, unknown> | undefined)[]) {
  for (const c of customs as HeroCustom[]) {
    if (!c) continue;
    if (c.name) h.name = c.name;
    const face = typeof c.portrait === "number" && c.portrait !== 0xff ? mapPortrait(c.portrait) : undefined;
    if (face) h.portrait = face;
    if (c.gender === 0 || c.gender === 1) h.female = c.gender === 1;
    if (typeof c.experience === "number" && c.experience > 0) h.experience = c.experience;
    if (Array.isArray(c.skills)) h.skills = c.skills.filter((x) => x.level > 0).map((x) => [x.skill, Math.min(3, x.level)] as [number, number]);
    if (Array.isArray(c.primary) && c.primary.length === 4) h.primary = [...c.primary];
    if (Array.isArray(c.spells)) h.spells = [...c.spells];
    if (c.artifacts) {
      // The author's artifacts instead of the hero's own (the spellbook stays: VCMI gives it back).
      h.equipped = undefined;
      initEquipment(h);
      const pack: number[] = [];
      c.artifacts.worn.forEach((id, i) => {
        if (id < 0 || MAP_SLOT[i] === undefined) return;
        if (id === SPELLBOOK_ARTIFACT) {
          h.spells ??= [];
          h.equipped![SLOT.SPELLBOOK] = SPELLBOOK_ARTIFACT;
        } else if (!equipArtifact(h, data.artifacts, id)) pack.push(id);
      });
      const carried = [...pack, ...c.artifacts.backpack.filter((id) => id >= 0)];
      if (carried.length) h.backpack = carried;
    }
  }
}

/** Heroes no tavern or prison may offer: those on the map, in any player's tavern or waiting in a prison (one pool, as VCMI's). */
export function heroesInUse(s: AdventureState): Set<number> {
  const prisoners = s.objects.filter((o) => o.type === Obj.PRISON && !o.removed && typeof o.data?.prisoner === "number").map((o) => o.data!.prisoner as number);
  return new Set([...s.heroes.filter((h) => !h.removed).map((h) => h.type), ...s.players.flatMap((p) => p.tavern ?? []), ...prisoners]);
}

/**
 * A hero for one of a player's tavern slots (VCMI's HeroPoolProcessor::pickHeroFor): a class first,
 * by the classes' odds in the player's (starting) faction's taverns, the own faction's for the left
 * slot, none the tavern already shows; then one of its heroes. HotA keeps out heroes who fell in
 * battle having gained levels, unless nobody else is left.
 */
export function pickTavernHero(s: AdventureState, player: number, native: boolean, odds?: Record<string, number>[]): number | undefined {
  const p = s.players[player];
  const taken = heroesInUse(s);
  // (A HotA map that forbids rehiring keeps out every hero beaten in battle, whatever their level.)
  const fallen = new Set(s.heroes.filter((h) => h.removed && !h.retired && (s.noRehiring || h.level > 1)).map((h) => h.type));
  const free = Object.keys(HERO_INFO)
    .map(Number)
    .filter((id) => !HERO_INFO[id].special && !s.unhirable?.includes(id) && !taken.has(id) && heroFor(s, id, player));
  // (Fallen heroes come back only when no one else is left; never on a HotA map that says so.)
  const pool = s.noRehiring || free.some((id) => !fallen.has(id)) ? free.filter((id) => !fallen.has(id)) : free;
  const weight = (cls: number) => (p.faction && odds?.[cls] ? (odds[cls][p.faction] ?? 0) : 1);
  const classes = [...new Set(pool.map((id) => HERO_INFO[id].heroClass))].filter((c) => weight(c) > 0);
  if (!classes.length) return undefined;
  const shown = new Set((p.tavern ?? []).map((id) => HERO_INFO[id]?.heroClass));
  let possible = classes.filter((c) => (!native || HERO_CLASSES[c]?.faction === p.faction) && !shown.has(c));
  if (!possible.length) possible = classes;
  let roll = randInt(s, 0, possible.reduce((a, c) => a + weight(c), 0) - 1);
  const cls = possible.find((c) => (roll -= weight(c)) < 0) ?? possible[possible.length - 1];
  return pick(s, pool.filter((id) => HERO_INFO[id].heroClass === cls));
}

/**
 * The two heroes a player's taverns offer: rolled on the first day and each new week (with their
 * armies), in state transitions only, so clients just read it.
 */
export function tavernOffer(s: AdventureState, player: number, odds?: Record<string, number>[]): number[] {
  const p = s.players[player];
  if (!p.tavern) newTavernWeek(s, player, odds);
  return p.tavern!;
}

/** A new week: both slots new heroes with their armies (but a hero who came back on the week's last day, in another's turn, stays). */
export function newTavernWeek(s: AdventureState, player: number, odds?: Record<string, number>[]) {
  const p = s.players[player];
  const roles = p.tavernRoles ?? [];
  const kept = [0, 1].map((i) => (roles[i]?.keep ? (p.tavern?.[i] ?? -1) : -1));
  p.tavern = [...kept];
  p.tavernRoles = kept.map((id, i) => ({ role: id >= 0 ? roles[i].role : "full" }));
  for (const slot of [0, 1]) if (kept[slot] < 0) p.tavern[slot] = pickTavernHero(s, player, slot === 0, odds) ?? -1;
  trimTavern(p);
  const old = p.tavernArmies ?? {};
  p.tavernArmies = {};
  p.tavern.forEach((type, slot) => {
    if (kept[slot] >= 0 && old[type]) p.tavernArmies![type] = old[type];
    else if (kept[slot] < 0) p.tavernArmies![type] = offeredArmy(s, type);
  });
}

/** Empty slots (nobody left to offer) drop out, the right one first. */
export function trimTavern(p: Player) {
  for (const slot of [1, 0])
    if ((p.tavern?.[slot] ?? -1) < 0) {
      p.tavern?.splice(slot, 1);
      p.tavernRoles?.splice(slot, 1);
    }
}

/** A hero hired from a slot: a new one takes its place at once, of any faction, with one creature. */
export function tavernHired(s: AdventureState, player: number, slot: number, odds?: Record<string, number>[]) {
  const p = s.players[player];
  tavernOffer(s, player, odds);
  p.tavernRoles ??= p.tavern!.map(() => ({ role: "full" }));
  const gone = p.tavern![slot];
  p.tavern![slot] = -1;
  p.tavern![slot] = pickTavernHero(s, player, false, odds) ?? -1;
  p.tavernRoles[slot] = { role: "single" };
  if (p.tavernArmies) delete p.tavernArmies[gone];
  const type = p.tavern![slot];
  if (type >= 0) (p.tavernArmies ??= {})[type] = oneOfFirst(offeredArmy(s, type));
  trimTavern(p);
}

/** A tavern hero's army, rolled on a side stream of the game's random numbers (the game's own goes on as it would without it). */
function offeredArmy(s: AdventureState, type: number): (ArmySlot | null)[] {
  return heroArmy({ rng: (s.rng ^ Math.imul(type + 1, 0x9e3779b1) ^ Math.imul(s.day + 7, 0x27d4eb2f)) | 0 }, type);
}

/** One creature of an army's first stack, the rest empty: a later hire's, or a returned hero's who kept no army. */
function oneOfFirst(army: (ArmySlot | null)[]): (ArmySlot | null)[] {
  const first = army.find((a) => a);
  return army.map((_, i) => (i === 0 && first ? { creature: first.creature, count: 1 } : null));
}

const SLOT_RANK: Record<TavernSlot["role"], number> = { single: 0, full: 1, retreated: 2, surrendered: 3 };

/**
 * A hero back from a battle (retreated or surrendered) waits in the player's tavern (VCMI's
 * selectSlotForRole): in an empty slot if there is one (HotA), else instead of the slot worth less
 * (a one-creature hire before a week's hero, either before a returned one), at random between equals.
 */
export function tavernReturn(s: AdventureState, player: number, type: number, role: "retreated" | "surrendered", attacked: boolean, odds?: Record<string, number>[]) {
  const p = s.players[player];
  tavernOffer(s, player, odds);
  const tavern = p.tavern!.filter((id) => id !== type);
  const roles = (p.tavernRoles ?? []).filter((_, i) => p.tavern![i] !== type);
  while (roles.length < tavern.length) roles.push({ role: "full" });
  let slot: number;
  if (tavern.length < 2) slot = tavern.length;
  else {
    const [l, r] = [SLOT_RANK[roles[0].role], SLOT_RANK[roles[1].role]];
    slot = l > r ? 1 : l < r ? 0 : randInt(s, 0, 1);
  }
  tavern[slot] = type;
  // Attacked on the week's last day (after the player's own turn) it outlasts the week's change.
  const keep = s.day % 7 === 0 && attacked;
  roles[slot] = keep ? { role, keep } : { role };
  p.tavern = tavern;
  p.tavernRoles = roles;
  // (A returned hero comes as they left: hireFromTavern; the hero it pushed out leaves with its army.)
  if (p.tavernArmies) for (const k of Object.keys(p.tavernArmies)) if (!tavern.includes(+k)) delete p.tavernArmies[+k];
}

/**
 * The army a tavern hero comes with, the same the tavern's preview shows: one who retreated, surrendered or was
 * dismissed as they left (one creature of their first stack if they kept no army), else the army rolled when
 * the hero took the slot (a week's hero its own, a later one a single creature of its first stack).
 */
export function tavernArmy(s: AdventureState, player: number, slot: number): (ArmySlot | null)[] {
  const type = s.players[player].tavern![slot];
  const back = s.heroes.find((x) => x.removed && x.retired && x.type === type);
  if (back) return back.army.every((a) => !a) ? oneOfFirst(heroArmy(s, type)) : back.army.map((a) => (a ? { ...a } : null));
  const kept = s.players[player].tavernArmies?.[type];
  // (The roll a hire used to make is still drawn, so the game's random numbers go on as before.)
  const rolled = heroArmy(s, type);
  if (kept) return kept.map((a) => (a ? { ...a } : null));
  // (A save from before the armies were kept: rolled now.)
  return s.players[player].tavernRoles?.[slot]?.role !== "single" ? rolled : oneOfFirst(rolled);
}

export const PLAYER_NAMES = ["Red", "Blue", "Tan", "Green", "Orange", "Purple", "Teal", "Pink"];

/** A hero's starting spellbook (classic heroes from VCMI, HotA heroes from the mod), or none. */
export function heroStartingSpells(type: number): number[] | undefined {
  if (HERO_SPELLS[type]) return [...HERO_SPELLS[type]];
  const keys = (HERO_INFO[type] as { spellbook?: string[] | null } | undefined)?.spellbook;
  if (!keys?.length) return undefined;
  return keys.map((k) => Number(Object.entries(SPELL_ART).find(([, a]) => a.key === k.split(":").pop())?.[0] ?? -1)).filter((id) => id >= 0);
}

/** A hero's starting secondary skills (HOTRAITS.TXT). */
export function startingSkills(type: number): [number, number][] {
  return (HERO_INFO[type]?.skills ?? []).map(([key, level]) => [skillId(key), level] as [number, number]).filter(([id]) => id >= 0);
}

/**
 * A new hero's kit: the spellbook (when it starts with spells), the catapult and the war machines of its starting army
 * (HOTRAITS: Christian's ballista, Rion's first aid tent), in the slots the map left empty. Every new hero gets it: at
 * the start, from a tavern and out of a prison
 * (a player and the owner, 2026-10-28/29: hired heroes came without them).
 */
export function startingKit(h: Hero) {
  initEquipment(h);
  for (const [creature] of HERO_INFO[h.type]?.army ?? []) {
    const art = Number(Object.entries(MACHINE_CREATURE).find(([, c]) => c === creature)?.[0] ?? -1);
    if (art >= 0 && h.equipped![MACHINE_SLOT[art]] < 0) h.equipped![MACHINE_SLOT[art]] = art;
  }
}

export function makeHero(s: AdventureState, data: GameData, type: number, owner: number, x: number, y: number, z: number, army: (ArmySlot | null)[], name?: string): Hero {
  const info = HERO_INFO[type];
  // New heroes come with a little experience already (heroes.thelazy.net/index.php/Experience); in HotA those
  // starting with Learning come with the level it grants due: 1000, resolved on the next experience gained (Learning).
  const little = randInt(s, 40, 90);
  const skills = startingSkills(type);
  return {
    id: s.heroes.length,
    type,
    name: name ?? data.heroNames[type] ?? info?.name ?? info?.key ?? `Hero ${type}`,
    owner,
    heroClass: info?.heroClass ?? 0,
    x,
    y,
    z,
    movement: 0,
    maxMovement: 0,
    army,
    primary: [...(data.classPrimary[info?.heroClass ?? 0] ?? [1, 1, 1, 1])] as Hero["primary"],
    experience: skills.some(([id]) => SKILLS[id] === "learning") ? 1000 : little,
    skills,
    spells: heroStartingSpells(type),
    level: 1,
    dir: 3,
  };
}

/** A hero put on the water (by the map, or freed from a sea prison) sits in a boat of its own. */
export function boatIfAtSea(s: AdventureState, data: GameData, map: H3Map, h: Hero) {
  const boat = data.templates.find((x) => x.id === Obj.BOAT);
  if (h.boat !== undefined || !boat || map.tiles[(h.z * map.size + h.y) * map.size + h.x]?.terrain !== 8) return;
  const v = maskTiles(boat.visitMask, 1)[0] ?? { dx: -1, dy: 0 };
  h.boat = s.objects.length;
  s.objects.push({ id: h.boat, type: Obj.BOAT, subid: boat.subid, def: boat.def, x: h.x - v.dx, y: h.y - v.dy, z: h.z, block: boat.blockMask, visit: boat.visitMask, flat: false, owner: -1, carriedBy: h.id });
}

