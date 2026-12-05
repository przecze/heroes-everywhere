// The kingdom's campaign (docs/ai/charter.md section 4: WIN -> ELIMINATE each rival -> TAKE its towns, REACH them, FIND
// them): each day, for every rival, the odds our main army takes its towns (played out against what we know defends
// them), the days to get there (walked, or to find them when none is seen), and what eliminating it is worth (its
// towns and armies off the board, ours to keep). The rival with the most worth per day of the campaign is the plan.
// The owner, 2026-11-06: a good AI sends a strong army out to conquer even when no rival town shows in the fog; ours sat at
// home with 343,000 (random 108, seed 3, Green) on about 40% of the days it was the strongest on the map.
// This is the planner's view, shown in the diary; the heroes don't act on it yet.
import type { AdventureState, AdvObject, ArmySlot, Hero } from "../types.ts";
import { Obj } from "../types.ts";
import { Terrain, type World, heroSight, visitTile } from "../world.ts";
import { findPaths } from "../movement.ts";
import { routesOf } from "./unlock.ts";
import { setWar, warOf } from "./armies.ts";
import { locked } from "../aiMap.ts";
import { allied, heroesOf, mapHeroesOf } from "../rules.ts";
import { army, power } from "../aiThreat.ts";
import { dangerOf, townHolds, wallsOf } from "./danger.ts";
import { ATTACK_BAR, type Outcome, armyGold, bandedOutcomes, monsterOutcomes, rivalOutcomes, siegeStacks, townOutcomes } from "./fight.ts";
import { damageWorth, heroPrize, isLastTown, kingdomArmies, townPrize } from "./rivals.ts";
import { ABLE } from "./unlock.ts";
import { type Mind, env, knows, mindOf, note, seatOn } from "./mind.ts";
import { RACE, raceOf } from "./race.ts";
import { perGame } from "./memo.ts";
import { darkAreas, wayTiles } from "./unlock.ts";
import { arrivalDay, homeDefender } from "./defenders.ts";
import { FIELD_BRING, fieldGain } from "./war.ts";
import { type Delta, WIN, beatsDelta, both, fightWorth, oddsWorth, takeDelta, winOf } from "../kingdom/win.ts";
import { holds, takes, warRival } from "../kingdom/strategy.ts";

/** Black land too small for a town (PL_AREA tiles): searched only when nothing bigger is left. */
const AREA = Number(env("PL_AREA") ?? 9);
/** How much likelier a black area within PL_SIGHTED tiles of the rival's last sighting is to hold it. */
const SIGHTED = Number(env("PL_SIGHTED") ?? 3);
const SIGHTED_TILES = Number(env("PL_SIGHTEDTILES") ?? 8);
/** PL_SEARCHKEEP: the black area a search set out for is kept until another is this many times as good (0: picked afresh
 * each time). Shadow Valleys seed 4 at Hard, 2026-11-12, days 82-87: Red's main army of 166,000, searching for Orange's
 * last town, turned on five mornings between an area three days north and one seven days south-west as Orange's heroes
 * came into sight near one, then the other; the town, in the nearer one, was seen on day 90. */
const SEARCH_KEEP = Number(env("PL_SEARCHKEEP") ?? 1.5);
const SEARCH_SWEEP = env("PL_SEARCHSWEEP") === "1";

/** The black areas' land (tiles that aren't water or rock) and whether each lies near where the rival was last seen. */
function darkLand(s: AdventureState, w: World, player: number, last?: { x: number; y: number; z: number }) {
  const d = darkAreas(s, w, player);
  const land: Record<number, number> = {};
  const near: Record<number, boolean> = {};
  const N = w.size, A = N * N;
  for (let i = 0; i < d.label.length; i++) {
    const l = d.label[i];
    if (!l) continue;
    const t = w.map.tiles[i]?.terrain;
    if (t === Terrain.WATER || t === Terrain.ROCK) continue;
    land[l] = (land[l] ?? 0) + 1;
    if (last && !near[l] && Math.floor(i / A) === last.z && Math.max(Math.abs((i % N) - last.x), Math.abs(Math.floor((i % A) / N) - last.y)) <= SIGHTED_TILES) near[l] = true;
  }
  // (The black water's way to the black land: for each black water tile, the tiles of black water between it and the
  // nearest black land, found once when a search at sea asks.)
  let toLand: Int32Array | undefined;
  const seaToLand = () => {
    if (toLand) return toLand;
    toLand = new Int32Array(d.label.length).fill(-1);
    let edge: number[] = [];
    for (let i = 0; i < d.label.length; i++) {
      const t = w.map.tiles[i]?.terrain;
      if (d.label[i] && t !== Terrain.WATER && t !== Terrain.ROCK) ((toLand[i] = 0), edge.push(i));
    }
    for (let dist = 1; edge.length; dist++) {
      const next: number[] = [];
      for (const i of edge) {
        const z = Math.floor(i / A), y = Math.floor((i % A) / N), x = i % N;
        for (let dy = -1; dy <= 1; dy++)
          for (let dx = -1; dx <= 1; dx++) {
            if (x + dx < 0 || y + dy < 0 || x + dx >= N || y + dy >= N) continue;
            const j = z * A + (y + dy) * N + x + dx;
            if (toLand[j] >= 0 || !d.label[j] || w.map.tiles[j]?.terrain !== Terrain.WATER) continue;
            toLand[j] = dist;
            next.push(j);
          }
      }
      edge = next;
    }
    return toLand;
  };
  return { label: d.label, land, near, seaToLand };
}

const share = (outs: Outcome[]) => outs.filter((x) => x.win).length / Math.max(1, outs.length);
const FLAG = Number(env("FR_RIVALTOWN") ?? 40000);
const KILL = Number(env("FR_KILL") ?? 0);

export interface Front {
  rival: number;
  /** Its towns we've seen (the ones a campaign can walk to). */
  towns: number[];
  /** A search: how likely the black area it goes to holds the rival (its land among all the areas we can walk into). */
  share?: number;
  /** The town to take first: the soonest our main army wins. */
  target?: number;
  /** The odds of taking it (the share of playouts won), 0 with no town seen. */
  odds: number;
  /** Days for the main army to stand at its gate (or, with none seen, to find one). */
  days: number;
  /** What the target is worth: the town's prize and the army beaten with it (the rival's whole worth, its towns and
   * armies, only for its last town: the siege that eliminates it). */
  worth: number;
  /** Worth by odds, per day of the campaign. */
  rate: number;
  /** With no town seen: the nearest tile at the edge of what we've seen, where the search goes on. */
  via?: number;
  /** Where the main army walks: the target's gate, else the edge of what we've seen (via) or the first guard. */
  to?: number;
  /** The first guard on the way (its tile): where the walk stops for the fight. */
  gate?: number;
  /** The odds for another army of ours led there (the same defence, played out the same way). */
  oddsWith: (h: Hero) => number;
  /** The way there (tiles, the main hero's start first): the walk follows it as far as the hero's own routes go. */
  way?: number[];
  /** A lock on the way we hold no key for: its Keymaster's Tent (the tile), where the walk goes first. */
  tent?: number;
  /** A town's siege as the predictor reads it for the main army as it stands, and the garrison's worth (the diary's line for a siege not started). */
  foreseen?: number;
  against?: number;
}

const LOST_TOWN = env("PL_LOSTTOWN") !== "0";
/** Where each rival was last seen, kept from day to day: its heroes in sight, its towns in sight. */
export function noteSeen(s: AdventureState, w: World, player: number, mind: Mind) {
  const seen = (mind.seen ??= {});
  const mark = (owner: number, x: number, y: number, z: number) => {
    if (owner < 0 || owner === player || allied(s, owner, player)) return;
    const m = seen[owner];
    if (!m || m.day <= s.day) seen[owner] = { x, y, z, day: s.day };
  };
  for (const h of s.heroes) if (!h.removed && !h.unseen) mark(h.owner, h.x, h.y, h.z);
  for (const o of s.objects) if (o.type === Obj.TOWN && !o.removed && o.town && knows(s, player, visitTile(w, o))) mark(o.owner, o.x, o.y, o.z);
  const towns = (mind.towns ??= {});
  for (const o of s.objects) {
    if (o.type !== Obj.TOWN || o.removed || !o.town || !knows(s, player, visitTile(w, o))) continue;
    if (o.owner < 0 || o.owner === player || allied(s, o.owner, player)) delete towns[o.id];
    else towns[o.id] = { owner: o.owner, x: o.x, y: o.y, z: o.z, day: s.day, worth: townPrize(s, w, player, o, FLAG), stacks: o.town.garrison.filter((x): x is ArmySlot => !!x && x.count > 0).map((x) => ({ ...x })) };
  }
  for (const [key, m] of Object.entries(towns)) if (!s.players[m.owner]?.alive) delete towns[Number(key)];
  const foes = (mind.foes ??= {});
  for (const h of s.heroes) {
    if (h.removed || h.owner < 0 || h.owner === player || allied(s, h.owner, player)) continue;
    // (Out of sight: the view's memory of it (aiView.ts remember, aiAgo days old) when fresher than ours: a battle we
    // fought it to the end updates that memory, and the raider that beat our main army is reckoned at what it has left.)
    const day = h.unseen ? (h.aiAgo !== undefined ? s.day - h.aiAgo : -1) : s.day;
    if (day < 0 || (h.unseen && foes[h.id] && foes[h.id].day >= day)) continue;
    foes[h.id] = { owner: h.owner, x: h.x, y: h.y, z: h.z, day, power: power(w, h) };
  }
  // (Seen beaten, its player out, or a month gone: forgotten.)
  for (const [key, m] of Object.entries(foes)) {
    const h = s.heroes[Number(key)];
    if (!h || (h.removed && !h.unseen) || h.owner !== m.owner || !s.players[m.owner]?.alive || s.day - m.day > FOE_DAYS) delete foes[Number(key)];
  }
  // (A town of ours a rival took is a town of that rival's we know: where it stands, what it is worth, who took it,
  // as the game tells its owner. Out of sight at once when it is a Necropolis (Cover of Darkness), it was never "seen"
  // as the rival's and so never a front. Shadow Valleys seed 4 at Hard, 2026-11-12: Red, 1,100,000 strong against
  // Green's 156,000, searched the black edges from day 99 to 120 for Green's last towns, both Necropolises Red had
  // held and lost. PL_LOSTTOWN=0: forgotten as before.)
  if (!LOST_TOWN) return;
  const held = (mind.held ??= {});
  for (const [key, m] of Object.entries(held)) {
    const o = s.objects[Number(key)];
    if (o?.town && o.owner === player && !o.removed) continue;
    delete held[Number(key)];
    if (!o?.town || towns[o.id] || o.owner < 0 || o.owner === player || allied(s, o.owner, player) || !s.players[o.owner]?.alive) continue;
    towns[o.id] = { owner: o.owner, x: m.x, y: m.y, z: m.z, day: s.day, worth: m.worth, stacks: [] };
  }
  for (const o of s.objects) if (o.type === Obj.TOWN && !o.removed && o.town && o.owner === player) held[o.id] = { x: o.x, y: o.y, z: o.z, worth: townPrize(s, w, player, o, FLAG) };
}
/** What a rival never seen is reckoned to hold: our own kingdom's power, behind walls. */
const MIRROR_WALLS = Number(env("PL_MIRRORWALLS") ?? 1.3);
/**
 * PL_SEARCHFIT (0: the mirror above): the chance a rival never seen can be beaten once found, as recorded games had it.
 * In 31 games at Hard (14,600 kingdom pairs from day 8), a kingdom's main army against the stronger of a rival's main
 * army and its town's garrison behind walls beat it at odds of 0.42 on average when the main held 0.4 or more of its
 * own kingdom's strength, and less in proportion below that (0.30 at 0.3, 0.17 at 0.2, 0.06 at 0.1); the mirror said
 * 0.00 on every one of those days. The owner's Province seat, seed 1, 2026-11-12: the main army broke out on day 20 and
 * picked up chests until day 27 with three rivals of 2,000 each three days off, their searches at odds 0.01.
 */
const SEARCH_FIT = env("PL_SEARCHFIT") !== "0";
const FOUND = 0.42;
const FOUND_SHARE = 0.4;
const MIRROR_MAIN = env("PL_MIRRORMAIN") === "1";
const MIRROR_SEEN = env("PL_MIRRORSEEN") === "1";
/** PL_TOWNMIRROR=1: a search's odds against at least a town held as ours is (campaign.ts). */
const TOWN_MIRROR = env("PL_TOWNMIRROR") === "1";
/** PL_SEARCHSTEP=0: the campaign's search for an unseen rival planned once a day, its entry once reached claimed for the
 * rest of the day (before 2026-11-09). On: the entry reached, the search is planned again from there (frontsOf, frontOf).
 * Paired replays from day 85 of Shadow Valleys seeds 1-4 at Hard, three reseeds each: 6 wins (days 99, 99, 99, 108, 116,
 * 118) against 3 (102, 108, 115). Re-planned after every step instead (2026-11-08), a scout met at noon turned the
 * day's errands into a hunt: ai:uses lost 20 checks; planned again only at the entry, ai:uses 978 right against 971. */
const SEARCH_STEP = env("PL_SEARCHSTEP") !== "0";
/** The mean over the rivals we know a hero of (but `except`) of each one's strongest hero remembered. */
function seenStrongest(s: AdventureState, mind: Mind, player: number, except: number): number {
  const best: Record<number, number> = {};
  for (const m of Object.values(mind.foes ?? {})) if (m.owner !== except && m.owner !== player && s.players[m.owner]?.alive) best[m.owner] = Math.max(best[m.owner] ?? 0, m.power);
  const v = Object.values(best);
  return v.length ? v.reduce((a, b) => a + b, 0) / v.length : 0;
}
/** PL_SEARCHALL=0: a search priced by the first black area's share of the prize over its own days (as before 2026-11-07). */
const SEARCH_ALL = env("PL_SEARCHALL") !== "0";
/** PL_SEARCHSUM=1: searches for several rivals at one tile priced as their sum (tried, off: see frontsOf). */
const SEARCH_SUM = env("PL_SEARCHSUM") === "1";
/** PL_SEARCHSTAKE=1: a search for a rival stakes the main army on the odds of beating it (as before 2026-11-07). */
const SEARCH_STAKE = env("PL_SEARCHSTAKE") === "1";
/** PL_FIELDFRONT=0: a rival town's odds without the rival's field army beside it (as before 2026-11-07). */
const FIELD_FRONT = env("PL_FIELDFRONT") !== "0";
/** PL_GAINALL=0: troops for the main hero priced on today's front only (as before 2026-11-07). */
const GAIN_ALL = env("PL_GAINALL") !== "0";
/** The kingdom's power: its heroes' and its garrisons'. */
function kingdomPower(s: AdventureState, w: World, player: number): number {
  let v = 0;
  for (const h of s.heroes) if (!h.removed && h.owner === player) v += power(w, h);
  for (const o of s.objects) if (o.town && !o.removed && o.owner === player) v += army(w, o.town.garrison);
  return v;
}

/** A rival with no town left dies in a week: the main hero holds the town it stands in (one the rival could take back
 * with a hero it still has) rather than walk on. `finishHold` says so; the days are the rival's, not ours.
 * (Not when the rival's hero can take another town of ours within the week instead (the race): the hold finishes
 * nobody. Golems Aplenty seed 8, 2026-11-07: Red took Tan's last town on day 50 and its main army held it; Tan's main,
 * 136,000, at odds 0.60 against Red's capital two days off, took that on day 52 and lived on.) */
export function finishHold(s: AdventureState, w: World, player: number, h: Hero, o: AdvObject): number | undefined {
  if (!o.town || o.owner !== player) return undefined;
  const foes = mindOf(s, player).foes ?? {};
  const holds = townHolds(s, w, o, true);
  const race = RACE ? raceOf(s, w, player) : undefined;
  for (const p of s.players) {
    if (!p.alive || p.color === player || allied(s, p.color, player) || p.townlessSince === undefined) continue;
    const strongest = Math.max(0, ...heroesOf(s, p.color).filter((e) => !e.removed).map((e) => power(w, e)), ...Object.values(foes).filter((m) => m.owner === p.color).map((m) => m.power));
    if (!(strongest > holds && strongest < power(w, h) + holds)) continue;
    const elsewhere = race && [...race.at].some(([id, list]) => id !== o.id && list.some((t) => t.hero.owner === p.color && t.turn < 7 && power(w, t.hero) > townHolds(s, w, s.objects[id], true)));
    if (elsewhere) {
      if (env("FR_DEBUG")) note(s, player, `  ${h.name} holding ${o.id} finishes nobody: rival ${p.color} can take another town of ours this week`);
      continue;
    }
    return p.color;
  }
  return undefined;
}

/** How long a rival hero seen is reckoned with where it was (days). */
const FOE_DAYS = Number(env("PL_FOEDAYS") ?? 28);
const FRONT_GARRISON = env("PL_FRONTGARRISON") !== "0";
const TOWNLESS_FRONT = env("PL_TOWNLESSFRONT") !== "0";
const FRONT_KEYS = env("PL_FRONTKEYS") !== "0";
/** PL_KEYENTRY (0: off): a search's entry at a locked border guard goes by its Keymaster's Tent; an airship's is never an object's entrance. */
const KEY_ENTRY = env("PL_KEYENTRY") === "1";
/** PL_SEALAND=0: a search's entry counts the black water in sight too (the coast-hugging of 2026-11-07). */
const SEA_LAND = env("PL_SEALAND") !== "0";
const SEA_SEARCH = env("PL_SEASEARCH") !== "0";
/** PL_KEYWAYS=0: a border guard or gate we hold no key for closes the campaign's ways, whatever tents we have seen. */
const KEY_WAYS = env("PL_KEYWAYS") !== "0";

/** The fronts, best first. `main`: our main hero. */
export function campaign(s: AdventureState, w: World, player: number, main: Hero): Front[] {
  const out: Front[] = [];
  const day = Math.max(1, main.maxMovement);
  // (Through every guard: a guard on the way is part of the campaign, its odds in the campaign's odds. Darwin's Prize,
  // seed 2, 2026-11-06: each corner's way out is guarded; with only the guards it beat today counted, the main armies
  // saw nothing to walk to for 150 days and no one grew to break out.)
  // (And across the sea, by a boat or a yard of ours: a rival on another island is a front with its days (unlock.ts voyage).)
  // (But not through a border guard or gate we hold no key for, nor a quest gate not done (aiMap.ts locked): Faeries seed 1
  // at Hard, 2026-11-08, Red's search for Pink ran through a border guard of a colour it had no key for; from day 31 to 60
  // its main army walked up to it every morning, was turned back, and spent the day around it. PL_FRONTKEYS=0: through.)
  // (PL_KEYWAYS: but through one whose Keymaster's Tent a walk reaches: the way is the tent first, then the guard. A lock
  // on the only way to a rival closed the campaign altogether, and the tent was priced by the land behind its guard
  // alone. Twins seed 1 at Hard, the census of 2026-11-22: Red's rival lies behind three colours in a row (the tent of
  // one behind the guard of the last); "no black area in 473 tiles" every morning, the first tent worth 8,900 two days
  // off against creature banks at 15,000, and Red's 108,000 stood at home to day 28. Of 568 border guards on the
  // bundled maps 10 were opened in 228 games, and on 62 maps a kingdom saw a tent and its guard and never took the key.
  // The colours are opened in the order a walk comes to their tents, so a chain of them is one way.)
  const shut = (i: number) => {
    const o = FRONT_KEYS && w.visitBy[i] ? s.objects[w.visitBy[i] - 1] : undefined;
    return o && locked(s, w, main, o) ? o : undefined;
  };
  /** The tents to fetch: a key's colour, its tent's tile. */
  const tents = new Map<number, number>();
  const open = (i: number) => {
    const o = shut(i);
    return !o || (o.subid < 1000 && tents.has(o.subid));
  };
  let paths = routesOf(s, w, main, open).paths;
  for (let n = 0; KEY_WAYS && n < 8; n++) {
    const found = new Map<number, number>();
    for (const t of s.objects) {
      if (t.type !== 10 || t.removed || tents.has(t.subid) || s.players[player].keys?.includes(t.subid)) continue;
      const i = visitTile(w, t);
      const c = knows(s, player, i) ? paths.get(i)?.cost : undefined;
      if (c !== undefined && c < (paths.get(found.get(t.subid) ?? -1)?.cost ?? Infinity)) found.set(t.subid, i);
    }
    if (!found.size) break;
    for (const [c, i] of found) tents.set(c, i);
    paths = routesOf(s, w, main, open).paths;
  }
  const start = w.index(main.x, main.y, main.z);
  /** The tent to go to first for a way to tile i: that of the first lock on it (and of the lock before that tent). */
  const tentFor = (i: number, deep = 0): number | undefined => {
    let first: AdvObject | undefined;
    for (let k = i; k >= 0 && k !== start; k = paths.get(k)?.prev ?? -1) first = shut(k) ?? first;
    const t = first && tents.get(first.subid);
    return t === undefined || deep > 8 ? undefined : (tentFor(t, deep + 1) ?? t);
  };
  const wayTo = (i: number): number[] => {
    const out: number[] = [];
    for (let k = i; k >= 0 && k !== start; k = paths.get(k)?.prev ?? -1) out.unshift(k);
    out.unshift(start);
    return out;
  };
  const mind = mindOf(s, player);
  const seen = mind.seen ?? {};
  const foes = mind.foes ?? {};
  /** The guards on the way to tile i, nearest first. */
  const guardsTo = (i: number): AdvObject[] => {
    const out: AdvObject[] = [];
    for (let k = i; k >= 0; k = paths.get(k)?.prev ?? -1) {
      const g = w.guardedBy[k] ? s.objects[w.guardedBy[k] - 1] : w.visitable(s, k)?.type === Obj.MONSTER ? w.visitable(s, k) : undefined;
      if (g && g.type === Obj.MONSTER && !out.includes(g)) out.unshift(g);
      // (And a garrison not ours with troops in it: the walk takes it or goes round (describe.ts garrisonToll), the
      // campaign's way went through it unpriced. Sands of Blood seed 1 at Hard, 2026-11-08: Blue's main army read Tan's
      // town at odds 1.00 two days off through a neutral garrison of 75 elementals; the walk went round it, nine days,
      // and from day 30 to day 50 the army zig-zagged between the two ways and never arrived. PL_FRONTGARRISON=0: off.)
      const r = FRONT_GARRISON && w.visitBy[k] ? s.objects[w.visitBy[k] - 1] : undefined;
      if (r && (r.type === Obj.GARRISON || r.type === Obj.GARRISON2) && r.owner !== player && !allied(s, r.owner, player) && (r.army ?? []).some((x) => x && x.count > 0) && !out.includes(r)) out.unshift(r);
    }
    return out;
  };
  /** The odds an army gets through the guards (and garrisons) on the way to tile i. */
  const pass = (h: Hero, g: AdvObject) => (g.type === Obj.MONSTER ? monsterOutcomes(s, w, h, g) : bandedOutcomes(s, w, h, (g.army ?? []).filter((x): x is ArmySlot => !!x && x.count > 0), g.id));
  const through = (h: Hero, guards: AdvObject[]) => guards.reduce((a, g) => (a > 0 ? a * share(pass(h, g)) : 0), 1);
  const known = new Set<number>();
  const ours = s.objects.filter((o) => o.type === Obj.TOWN && !o.removed && o.town && o.owner === player);
  const guess = ours.length ? ours.reduce((a, o) => a + townPrize(s, w, player, o, FLAG), 0) / ours.length : FLAG;
  for (const p of s.players) {
    if (!p.alive || p.color === player || allied(s, p.color, player)) continue;
    const towns = s.objects.filter((o) => o.type === Obj.TOWN && !o.removed && o.town && o.owner === p.color && knows(s, player, visitTile(w, o)));
    towns.forEach((o) => known.add(o.id));
    // (A town of its seen once and out of view since: a Necropolis's Cover of Darkness takes the land around it out of
    // the view every morning, objects and all. The mind's copy is a front still, walked to by the route that ends
    // nearest. Darwin's Prize, seed 2, 2026-11-06: Red saw Orange's town on day 147, lost it the next morning, and its
    // main army of 195,000 searched the black edges for sixty days, the town seven tiles from a hero of its.)
    const hidden = Object.entries(mind.towns ?? {}).map(([k, m]) => ({ id: Number(k), ...m })).filter((m) => m.owner === p.color && !towns.some((o) => o.id === m.id) && s.objects[m.id]?.town);
    const heroes = mapHeroesOf(s, p.color);
    // (A rival still in has a town; none seen, it counts as one of ours. Darwin's Prize, seed 1, 2026-11-06: every rival
    // unseen until day 78 was worth a flag, 40,000, and its search lost to every errand.)
    const unseen = towns.length || hidden.length ? 0 : 1;
    // (A rival with no town left has none to find: its armies are met in the field or at our towns (heroes.ts, PL_HUNT).
    // Shadow Valleys 2 at Hard, day 89 (sim-data jobs/RP43 case 4): Red's campaign and its scouts searched the black land
    // for the townless Blue's town, "1 unseen (search at 425) ... worth 310696". PL_TOWNLESSFRONT=0: as before.)
    if (unseen && TOWNLESS_FRONT && p.townlessSince !== undefined) continue;
    const worth = towns.reduce((a, o) => a + townPrize(s, w, player, o, FLAG), 0) + hidden.reduce((a, m) => a + m.worth, 0) + unseen * guess + heroes.reduce((a, e) => a + heroPrize(s, w, player, e, KILL), 0);
    // (A siege is worth its town and the army beaten in it, the rival's whole worth only when it is the last town; and
    // the campaign's rate is the expected gain, our army lost when the siege is lost. Darwin's Prize seed 1 day 109,
    // 2026-11-06 (sim records): Red's main army of 148,000 besieged Orange's first town at odds 0.25 for Orange's whole
    // worth of 549,000 and died to the 75%; the same odds at the town's own 100,000 less the army would have sent it
    // to Green's town at odds 1.00 seven days off.)
    const last = isLastTown(s, player, p.color);
    const prize = (o: AdvObject, keeper?: Hero) => (last ? worth : townPrize(s, w, player, o, FLAG) + (keeper ? heroPrize(s, w, player, keeper, KILL) : 0));
    const gain = (odds: number, v: number) => odds * v - (1 - odds) * armyGold(w, main.army);
    // (And what the siege strips from the defender, won or lost: the owner, 2026-11-06, AI53.)
    const damage = damageWorth(s, w, player, main);
    // (Over the siege's outcomes, on the kingdom's scale, as a hero prices its fights (graph.ts expected): a quarter's
    // chance at a prize twice the army is no bet for the kingdom's only army. Darwin's Prize seed 1 day 109, 2026-11-06,
    // sim records: at the plain mean Red's main army of 148,000 besieged a town at odds 0.25 for a prize of 549,000
    // over a sure one of 275,000 seven days off, and came out with 16,000.)
    const wealth = kingdomArmies(s, w, player) + s.players[player].resources[6];
    // (PL_WIN: the siege by the chance of winning the game it moves, kingdom/win.ts: the town's income ours and no
    // longer the rival's, the rival gone with its last town, our army gone with a loss; after the days of walking, over
    // what those days alone leave: the kingdom behind in income loses chance by waiting, and rushes.)
    const win = WIN ? winOf(s, w, player) : undefined;
    const winRate = (o: AdvObject, keeper: Hero | undefined, played: Outcome[] | undefined, odds: number, days: number) => {
      const d = keeper ? both(takeDelta(s, w, player, o), beatsDelta(s, w, player, keeper)) : takeDelta(s, w, player, o);
      const army = armyGold(w, main.army);
      return { rate: (played ? fightWorth(win!, played, d, army, days) : oddsWorth(win!, odds, d, army, days)) / (days + 1), worth: (win!.after(d) - win!.after({ army: -army })) / win!.dArmy };
    };
    const riskGain = (outs: Outcome[], v: number) => {
      const army = armyGold(w, main.army);
      const W = Math.max(wealth, army * 1.05);
      const u = outs.reduce((a, x) => a + Math.log(Math.max(0.01, 1 + ((x.win ? v : -army) + (x.dealt ?? 0) * damage) / W)), 0) / Math.max(1, outs.length);
      return W * (Math.exp(u) - 1);
    };
    const danger = FIELD_FRONT ? dangerOf(s, w, player) : undefined;
    /** The strongest army of rival `color` that can stand on or strike tile `to` within two days, other than `keeper`. */
    const strikerAt = (to: number, color: number, keeper: Hero | undefined) =>
      (danger?.rivals ?? []).filter((e) => e.owner === color && e.id !== keeper?.id && danger!.reach.get(e.id)?.has(to)).sort((a, b) => power(w, b) - power(w, a))[0];
    let best: Front | undefined;
    for (const o of towns) {
      const c = paths.get(visitTile(w, o))?.cost;
      if (c === undefined) continue;
      const days = Math.max(1, Math.ceil(c / day));
      // (Its defender: a hero in the town, up in the garrison too (Darwin's Prize, seed 1, 2026-11-06: Orange's main army
      // of 23,000 besieged a town at odds 1.00 against its empty garrison and died to the 21,000 with the hero up in it),
      // else a rival army that walks home before ours stands at the gate, defenders.ts.)
      const keeper = homeDefender(s, w, o, arrivalDay(main, c), player);
      const stacks = siegeStacks(s, w, o, keeper);
      const guards = guardsTo(visitTile(w, o));
      let played: Outcome[] | undefined;
      let wayMain = 1;
      // (PL_FIELDFRONT: and the rival's strongest army that can strike at the gate within two days, not in the town: our
      // army must beat it too, played out as a field battle. Golems Aplenty seed 1 day 57 at Hard,
      // 2026-11-07: Tan's front read odds 1.00 on Green's town 295, the walk was cut to a tenth by Grindan's 125,000
      // beside it, and Tan's 280,000 stayed split over three heroes: troops for the main hero added nothing to odds 1.)
      const striker = FIELD_FRONT ? strikerAt(visitTile(w, o), p.color, keeper) : undefined;
      const field = (h: Hero) => (striker ? share(rivalOutcomes(s, w, h, striker.army.filter((x): x is ArmySlot => !!x && x.count > 0), -1, { hero: striker, owner: striker.owner }, ATTACK_BAR)) : 1);
      const oddsWith = (h: Hero) => {
        const way = through(h, guards) * field(h);
        if (!stacks.length || way <= 0) return way;
        const outs = townOutcomes(s, w, h, o, keeper, h === main ? ATTACK_BAR : 0); // (the bar for the army as it stands; with more troops, by the chance itself: what bringing them is worth)
        if (h === main) (played = outs), (wayMain = way);
        return way * share(outs);
      };
      const odds = oddsWith(main);
      const v = prize(o, keeper);
      const f: Front = { rival: p.color, towns: towns.map((x) => x.id), target: o.id, odds, days, worth: v, rate: (played ? wayMain * riskGain(played, v) : gain(odds, v)) / (days + 1), oddsWith, gate: guards[0] && visitTile(w, guards[0]), to: visitTile(w, o), way: wayTo(visitTile(w, o)), foreseen: (played as Outcome[] | undefined)?.[0]?.p, against: armyGold(w, stacks) };
      // (Beside a rival army that can strike, the siege's playouts are not the whole fight: the odds, field army included.)
      if (win) Object.assign(f, winRate(o, keeper, field(main) < 1 ? undefined : played, odds, days));
      if (!best || f.rate > best.rate) best = f;
    }
    for (const m of hidden) {
      const o = s.objects[m.id];
      const t = visitTile(w, o);
      const N = w.size, A = N * N;
      const dist = (i: number) => Math.max(Math.abs((i % N) - (t % N)), Math.abs(Math.floor((i % A) / N) - Math.floor((t % A) / N))) + (Math.floor(i / A) === Math.floor(t / A) ? 0 : 20);
      let near: [number, number] | undefined;
      if (paths.has(t)) near = [t, paths.get(t)!.cost];
      else for (const [i, n] of paths) if (!near || dist(i) < dist(near[0]) || (dist(i) === dist(near[0]) && n.cost < near[1])) near = [i, n.cost];
      if (!near) continue;
      const days = Math.max(1, Math.ceil(near[1] / day)) + Math.ceil(dist(near[0]) / Math.max(1, day / 100));
      const guards = guardsTo(near[0]);
      let played: Outcome[] | undefined;
      let wayMain = 1;
      const oddsWith = (h: Hero) => {
        const way = through(h, guards);
        if (!m.stacks.length || way <= 0) return way;
        const outs = rivalOutcomes(s, w, h, m.stacks, o.id, { owner: m.owner, town: o }, h === main ? ATTACK_BAR : 0);
        if (h === main) (played = outs), (wayMain = way);
        return way * share(outs);
      };
      const odds = oddsWith(main);
      const v = last ? worth : m.worth;
      const f: Front = { rival: p.color, towns: [...towns.map((x) => x.id), ...hidden.map((x) => x.id)], target: o.id, odds, days, worth: v, rate: (played ? wayMain * riskGain(played, v) : gain(odds, v)) / (days + 1), oddsWith, gate: guards[0] && visitTile(w, guards[0]), to: near[0], way: wayTo(near[0]) };
      if (win) Object.assign(f, winRate(o, undefined, played, odds, days));
      if (!best || f.rate > best.rate) best = f;
    }
    // (None seen, or none in reach: the days to find one, as far as the fog we can walk into is wide.)
    if (!best) {
      // The edge of what we've seen: reachable tiles with an unseen neighbour (paths don't enter the fog).
      const N = w.size, A = N * N;
      // (Unseen land: the map's terrain is known under the shroud, as a player sees it; a coast whose fog lies over the
      // water is no edge to search from. Darwin's Prize, seed 2, 2026-11-06: Red's main army stood at a shore for ninety
      // days, the fog across the water three tiles off and the rival's town reachable by land the other way.)
      const unseen = (x: number, y: number, z: number) => {
        if (x < 0 || y < 0 || x >= N || y >= N) return -1;
        const i = z * A + y * N + x;
        const t = w.map.tiles[i]?.terrain;
        return t !== Terrain.WATER && t !== Terrain.ROCK && !knows(s, player, i) ? i : -1;
      };
      // (Where the rival is: in one of the black areas (unlock.ts darkAreas) big enough to hold a town, each as likely as
      // its land is wide, three times so near the rival's last sighting; the search goes to the nearest edge of the
      // likeliest per day of walking. Darwin's Prize, seed 1, 2026-11-06: Red's main army of 176,000 nibbled for thirty
      // days at the fog nearest its last sighting, a few tiles of its own corner a day, while Blue's three towns stood in
      // the one black quarter of the map; a way nobody has seen the far end of (a gate, a monolith) is an area too.)
      const last = seen[p.color];
      const tiles = Math.max(1, day / 100);
      const areas = darkLand(s, w, player, last);
      // (Each area's entry: the edge tile where the hero's sight uncovers the most of it per day of walking, not the
      // nearest edge. Darwin's Prize, seed 3, 2026-11-06: Blue's main army of 150,000 walked every other day to the thin
      // northern sliver of the one black zone, nearest by a few points, and back to its wide southern edge the next.)
      const r = heroSight(main);
      // (Each tile of an area within SIGHTED_TILES of the rival's last sighting weighs SIGHTED: the entry goes where the
      // rival was seen, not where the area is widest. Darwin's Prize, seed 2, 2026-11-06: Orange's heroes stood in
      // sight at its town's gate, 7 tiles from a hero of ours; Red's main army of 195,000 walked the far western edge of
      // the same black area for sixty days, where the most of it came into view.)
      const heavy = (x: number, y: number, z: number) => (last && z === last.z && Math.max(Math.abs(x - last.x), Math.abs(y - last.y)) <= SIGHTED_TILES ? SIGHTED : 1);
      // (The area's land in sight, not its water: from a boat the coast's edge uncovers the most black tiles, all of them
      // sea, so the search hugged the coast for weeks and never landed. Emerald Isles seed 1 days 34-50, 2026-11-07:
      // Red's main army sailed the whole map's shore, Purple's town five tiles inland from its first landing.)
      const seesOf = (i: number, l: number) => {
        const z = Math.floor(i / A), y = Math.floor((i % A) / N), x = i % N;
        let n = 0;
        for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) if (dx * dx + dy * dy <= r * r + r && x + dx >= 0 && y + dy >= 0 && x + dx < N && y + dy < N && areas.label[z * A + (y + dy) * N + x + dx] === l && (!SEA_LAND || unseen(x + dx, y + dy, z) >= 0)) n += heavy(x + dx, y + dy, z);
        return n;
      };
      const entry = new Map<number, [number, number]>();
      const inside = new Map<number, number[]>(); // (each area's black tiles at the edge we can walk to)
      const far2 = (j: number) => (Math.floor(j / A) === main.z ? 0 : 1e6) + ((j % N) - main.x) ** 2 + (Math.floor((j % A) / N) - main.y) ** 2;
      const gainOf = new Map<number, number>();
      /** The nearest Keymaster's Tent of a colour that the walk reaches. */
      const keyTent = (colour: number) => s.objects.filter((t) => t.type === 10 && !t.removed && t.subid === colour && paths.has(visitTile(w, t))).sort((a, b) => paths.get(visitTile(w, a))!.cost - paths.get(visitTile(w, b))!.cost)[0];
      for (const [i0, n0] of paths) {
        // (PL_KEYENTRY: an edge at a border guard we hold no key for is no place to stand: the search of the land behind
        // it goes by its Keymaster's Tent, when a walk reaches one (else that edge is none). The census of 2026-11-14
        // (sim-data jobs/RP61, loop 97): Twins seed 1, Red's campaign read "unseen (search at 1691) odds 1.00 in 2d"
        // every morning from day 14 to 60, tile 1691 a border guard; its main hero and its scouts walked up to it, were
        // refused ("move: no path", 61 times) and turned back, the tent priced 8,775 against the search's 71,918. Nor
        // does an airship's search end on an object's entrance: nothing is entered from the air ([HotA] Air Tyrants,
        // "no path" 185 times in 60 days).)
        const at = KEY_ENTRY && w.visitBy[i0] ? s.objects[w.visitBy[i0] - 1] : undefined;
        if (at && main.airship) continue;
        const tent = at && locked(s, w, main, at) ? keyTent(at.subid) : undefined;
        if (at && locked(s, w, main, at) && !tent) continue;
        const [i, n] = tent ? [visitTile(w, tent), { ...n0, cost: Math.max(n0.cost, paths.get(visitTile(w, tent))!.cost) }] : [i0, n0];
        const z = Math.floor(i0 / A), y = Math.floor((i0 % A) / N), x = i0 % N;
        const seen = new Set<number>();
        // (Afloat at the edge of black water: the search sails on for the black land beyond it, the nearest by water,
        // its days the sail there. The land alone was an edge (PL_SEALAND, against a search that nibbled at the black
        // sea along its own coast), so a rival across a strait wider than a hero's sight was never searched for:
        // [HotA] Strait of Storms seed 1 at Hard, 2026-11-21, Red's main army "no black area in 545 tiles" from day 24
        // on, its shipyard beside it, the two players a strait apart all game. PL_SEASEARCH=0: off.)
        if (SEA_SEARCH && w.map.tiles[i0]?.terrain === Terrain.WATER && !n0.passOnly)
          for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
            if (x + dx < 0 || y + dy < 0 || x + dx >= N || y + dy >= N) continue;
            const j = z * A + (y + dy) * N + x + dx;
            const l = areas.label[j];
            // (The areas are labelled once a day: a tile seen since is no edge.)
            if (!l || !areas.land[l] || w.map.tiles[j]?.terrain !== Terrain.WATER || seen.has(l) || knows(s, player, j)) continue;
            const d = areas.seaToLand()[j];
            if (d < 0) continue;
            seen.add(l);
            inside.set(l, [...(inside.get(l) ?? []), j]);
            const cost = n.cost + d * 100;
            const gain = (r * (2 * r + 1)) / (cost / day + 1);
            if (!gainOf.has(l) || gain > gainOf.get(l)!) gainOf.set(l, gain), entry.set(l, [i, cost]);
          }
        for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]] as const) {
          const j = unseen(x + dx, y + dy, z);
          if (j < 0) continue;
          const l = areas.label[j];
          if (areas.land[l]) inside.set(l, [...(inside.get(l) ?? []), j]);
          if (!areas.land[l] || seen.has(l)) continue;
          seen.add(l);
          const gain = seesOf(i0, l) / (n.cost / day + 1);
          if (!gainOf.has(l) || gain > gainOf.get(l)!) gainOf.set(l, gain), entry.set(l, [i, n.cost]);
        }
        const o = tent ? undefined : w.visitable(s, i);
        const way = o ? wayTiles(s, w, main, o) : 0;
        if (way > 0) entry.set(-i - 1, [i, n.cost]), (areas.land[-i - 1] = way), (areas.near[-i - 1] = false);
      }
      // (An area too small for a town (its walls and gate alone take nine tiles) only when nothing bigger is left.)
      const roomy = [...entry.keys()].filter((l) => areas.land[l] >= AREA);
      const pool = roomy.length ? roomy : [...entry.keys()];
      const weight = (l: number) => areas.land[l] * (areas.near[l] ? SIGHTED : 1);
      const total = pool.reduce((a, l) => a + weight(l), 0);
      // (The days a black area takes: the walk to its edge and half the sweep of it, the hero's sight wide (2r + 1 tiles a
      // tile walked): on average the town is found halfway through. Before, half the area's width (the square root of its
      // land) at walking speed, as if one crossing showed all of it. Shadow Valleys seed 1 at Hard, 2026-11-12: Red's search
      // of 3,158 black tiles was priced at "3 days" every morning from day 50 (175,000 a day, above every other errand of
      // the main army) and uncovered some 130 tiles a day: Orange's town came into sight on day 100. And the Mac's census
      // of 202 rival towns taken (sim-data jobs/RP43): 61% lost again within two weeks, the taker's campaign naming an
      // unseen rival's search first in 39 of 70 of those lost within one. OFF: the Mac's pairs (sim-data jobs/RP44: 12 from day 29 to 120, 24 from day 8 to 60) show no difference over the whole game (wins 7 against 7) and the first rival town three days later; rivals' home towns are not seen sooner. PL_SEARCHSWEEP=1: on.)
      const daysTo = (l: number) => Math.max(1, Math.ceil(entry.get(l)![1] / day)) + Math.ceil(SEARCH_SWEEP ? areas.land[l] / ((2 * r + 1) * tiles) / 2 : Math.sqrt(areas.land[l]) / tiles / 2);
      const score = (l: number) => weight(l) / (daysTo(l) + 1);
      const fresh = pool.reduce<number | undefined>((a, l) => (a === undefined || score(l) > score(a) ? l : a), undefined);
      // (The area set out for (a tile of it remembered: the areas are numbered anew each time), or what is left of it within a sight's walk.)
      const at = SEARCH_KEEP > 0 && main.id === mind.main ? mind.search?.[p.color] : undefined;
      const off = (l: number) => (at === undefined ? Infinity : inside.get(l)!.reduce((a, j) => Math.min(a, Math.floor(j / A) === Math.floor(at / A) ? Math.max(Math.abs((j % N) - (at % N)), Math.abs(Math.floor((j % A) / N) - Math.floor((at % A) / N))) : Infinity), Infinity));
      const kept = at === undefined ? undefined : pool.filter((l) => l >= 0).reduce<number | undefined>((a, l) => (off(l) <= SIGHTED_TILES && (a === undefined || off(l) < off(a)) ? l : a), undefined);
      const pick = kept !== undefined && fresh !== undefined && score(fresh) <= SEARCH_KEEP * score(kept) ? kept : fresh;
      if (SEARCH_KEEP > 0 && main.id === mind.main && pick !== undefined && pick >= 0) (mind.search ??= {})[p.color] = pick === kept && off(pick) === 0 ? at! : inside.get(pick)!.reduce((a, j) => (far2(j) > far2(a) ? j : a));
      // (No black area to walk to (all the land we can reach is seen; the rival's is beyond its garrison, or over the
      // water): the tile nearest where it was last seen, and the way's own stops do the rest. Darwin's Prize, seed 1,
      // 2026-11-06: from inside its corner Red saw no fog edge every other day and its campaign turned each time.)
      const far = (i: number) => (last ? Math.max(Math.abs((i % N) - last.x), Math.abs(Math.floor((i % A) / N) - last.y)) + (Math.floor(i / A) === last.z ? 0 : 20) : 0);
      const fallback = pick === undefined && last ? [...paths.entries()].reduce<[number, number] | undefined>((a, [i, n]) => (!a || far(i) < far(a[0]) ? [i, n.cost] : a), undefined) : undefined;
      // (PL_KEYENTRY: and that tile a border guard we hold no key for: the way on is its Keymaster's Tent.)
      const shut = KEY_ENTRY && fallback && w.visitBy[fallback[0]] ? s.objects[w.visitBy[fallback[0]] - 1] : undefined;
      const key = shut && locked(s, w, main, shut) ? keyTent(shut.subid) : undefined;
      const nearest = pick !== undefined ? entry.get(pick)! : key ? ([visitTile(w, key), paths.get(visitTile(w, key))!.cost] as [number, number]) : fallback;
      if (env("FR_DEBUG") && pool.length) note(s, player, `  search for ${p.color}: ${[...pool].sort((a, b) => weight(b) / (daysTo(b) + 1) - weight(a) / (daysTo(a) + 1)).slice(0, Number(env("PL_SEARCHTOP") ?? 4)).map((l) => `${l < 0 ? "way" : "area " + l + ":"} ${areas.land[l]}${areas.near[l] ? "*" : ""} at ${entry.get(l)![0]} cost ${Math.round(entry.get(l)![1])} days ${daysTo(l)}`).join("; ")}`);
      const near = nearest ? nearest[1] : Infinity;
      const share = pick !== undefined && total > 0 ? weight(pick) / total : 1;
      // (The search is a campaign over every black area, nearest first, not one area's share of the prize: the prize
      // whole over the days it takes on average to come to the area that holds the rival. Before, the first area's
      // share alone, and on a big map a search worth 180,000 at odds 1 came to 3,000 a day, less than a Learning
      // Stone; Tale of two lands seed 1, 2026-11-07, Green's main army of 156,000 ran errands from day 40 to 60.
      // PL_SEARCHALL=0: the first area's share over its own days, as before.)
      let [cum, expected] = [0, 0];
      for (const l of [...pool].sort((a, b) => daysTo(a) - daysTo(b))) expected += (total > 0 ? weight(l) / total : 1 / pool.length) * (cum += daysTo(l));
      const over = SEARCH_ALL && pick !== undefined ? { share: 1, days: expected } : { share, days: 0 };
      if (!nearest && env("FR_DEBUG")) note(s, player, `  search for ${p.color}: no black area in ${paths.size} tiles from ${main.x},${main.y},${main.z}${main.boat !== undefined ? " (boat)" : ""}; plain ${findPaths(w, s, main, false, undefined, true).size}, movement ${main.movement}/${main.maxMovement}`);
      // (What the search would find: the rival's strongest hero as last seen (a month), else the strongest thing on
      // the map we know of, unlock.ts ABLE: none of it at half that, all of it at twice. Darwin's Prize, seed 1,
      // 2026-11-06: with no rival seen the search was at odds 1 on day 10, and Red's main hero of 5,000 walked to the
      // fog instead of its guards and mines: no Capitol, out on day 77.)
      // (Nothing of the rival seen yet: it is our equal, behind walls (the mirror prior). Darwin's Prize, seed 2,
      // 2026-11-06: Red's main hero of 1,200 searched for a rival from day 1, reckoned against the little it had seen,
      // and died on day 3 to a guard on the way.)
      const strongest = Math.max(0, ...heroes.map((e) => power(w, e)), ...Object.values(foes).filter((m) => m.owner === p.color).map((m) => m.power));
      // (PL_MIRRORMAIN=1: the mirror of the main army alone, not of the whole kingdom against our main. Tried on Tale of two
      // lands seed 1, 2026-11-07 (Red's searches at odds 0.00 for sixty days, its main hero 25,000 of a kingdom of
      // 140,000) and left off: Race for Ardintinny seed 1 lost both its rival towns (days 35, 37 -> none), Chasing a
      // Dream seed 1 one town on day 52 instead of two on 35 and 42; the bolder search sends the main army out too soon.)
      // (PL_MIRRORSEEN=1: a rival never seen is reckoned like the rivals we have seen, the mean of each one's strongest
      // hero; the mirror of our own kingdom only while no rival hero is known. Carpe Diem seed 1 at Hard, day 64,
      // 2026-11-08: Red, the strongest kingdom on the map (195,000 against Blue's 115,000), searched for three rivals
      // unseen since day 1 at odds 0.00 (its main of 89,700 against its own kingdom behind walls) for weeks.)
      const seenFoe = MIRROR_SEEN ? seenStrongest(s, mind, player, p.color) : 0;
      // (PL_TOWNMIRROR=1: what the search must beat in the end is the rival's town, its garrison unseen: as strong as our
      // best-held town (walls counted), however weak the heroes of its we've met. A scenario scene, 2026-11-08: the
      // computer's main hero met the rival's lone scout and its search went from odds 0.10 to 1.00 that afternoon.)
      const townFoe = TOWN_MIRROR ? Math.max(0, ...s.objects.filter((o) => o.town && !o.removed && o.owner === player).map((o) => townHolds(s, w, o, true))) : 0;
      const foe = Math.max(townFoe, strongest > 0 ? strongest : seenFoe > 0 ? seenFoe : MIRROR_WALLS * (MIRROR_MAIN ? power(w, main) : kingdomPower(s, w, player)));
      const guards = nearest ? guardsTo(nearest[0]) : [];
      const blind = SEARCH_FIT && townFoe <= 0 && strongest <= 0 && seenFoe <= 0;
      const kingdom = blind ? kingdomPower(s, w, player) : 0;
      const oddsWith = (h: Hero) => through(h, guards) * (blind ? FOUND * Math.min(1, power(w, h) / Math.max(1, kingdom) / FOUND_SHARE) : foe > 0 ? Math.min(1, Math.max(0, (power(w, h) / foe - ABLE) / (2 - ABLE))) : 1);
      const odds = oddsWith(main);
      const days = pick !== undefined ? daysTo(pick) : Number.isFinite(near) ? Math.max(1, Math.ceil(near / day)) + Math.ceil(far(nearest![0]) / tiles) : 99;
      best = { rival: p.color, towns: towns.map((x) => x.id), odds, days, worth, share, rate: Number.isFinite(near) ? (odds * worth * over.share) / ((over.days || days) + 1) : 0, oddsWith, via: nearest?.[0], gate: guards[0] && visitTile(w, guards[0]), to: nearest?.[0], way: nearest ? wayTo(nearest[0]) : undefined };
      // (PL_WIN: what finding and beating the rival is worth: the rival gone, by the odds and the area's share.)
      if (win) {
        const gone: Delta = { rival: p.color, gone: true };
        best.worth = (win.after(gone) - win.after({ army: -armyGold(w, main.army) })) / win.dArmy;
        // (The army is staked on the guards on the way, which the search fights, not on the rival it finds: found, the
        // rival's town is a front priced by its own odds, and the danger map keeps the army out of its heroes' reach
        // meanwhile. The Five Rings seed 1, 2026-11-07: Teal's main hero of 39,000 ran skill errands worth 300-450 a
        // day for five weeks while the search for a rival never seen, six days off, was priced at odds 0.00 and the
        // whole army's loss. PL_SEARCHSTAKE=1: the army staked on the odds, as before.)
        const pass = SEARCH_STAKE ? 1 : through(main, guards);
        const found = SEARCH_STAKE ? odds : pass > 0 ? odds / pass : 0;
        const base = win.after({ days });
        best.rate = Number.isFinite(near) ? (over.share * (pass * found * (win.after({ ...gone, days }) - base) + (1 - pass) * (win.after({ army: -armyGold(w, main.army), days }) - base))) / win.dArmy / ((over.days || days) + 1) : 0;
      }
    }
    // (A lock on the way: the front stands, its walk goes to the tent, its days the tent's too.)
    const tent = best.to !== undefined ? tentFor(best.to) : undefined;
    if (tent !== undefined) {
      const days = best.days + Math.max(1, Math.ceil(paths.get(tent)!.cost / day));
      const guards = guardsTo(tent);
      best = { ...best, days, rate: best.rate > 0 ? (best.rate * (best.days + 1)) / (days + 1) : best.rate, to: tent, via: best.via !== undefined ? tent : undefined, gate: guards[0] && visitTile(w, guards[0]), way: wayTo(tent), tent };
      if (env("FR_DEBUG")) note(s, player, `  the way to rival ${p.color} is locked: the tent at ${tent} first, ${days} days`);
    }
    out.push(best);
  }
  // (PL_SEARCHSUM=1: one walk finds whichever rival the area holds, so searches that go to the same tile are worth
  // their sum, each. Tried on Tale of two lands seed 1, 2026-11-07 (three rivals' searches at one tile, 3,100 + 1,400 +
  // 1,400 a day, each alone less than a treasure chest's 4,000; Green's main army of 156,000 picked up chests from day
  // 40 to 60) and left off: Fly A/B on Golems + Chasing, 16 games each, 0 wins against 3, army crashes 27 against 19,
  // towns lost with the army elsewhere 24 against 19. The summed search sends the main army out and the towns fall.)
  if (SEARCH_SUM) {
    const sum = new Map<number, number>();
    for (const f of out) if (f.via !== undefined && f.to !== undefined) sum.set(f.to, (sum.get(f.to) ?? 0) + Math.max(0, f.rate));
    for (const f of out) if (f.via !== undefined && f.to !== undefined && f.rate > 0) f.rate = sum.get(f.to)!;
  }
  return out.sort((a, b) => b.rate - a.rate);
}

/** PL_FRONT=0: the main hero's walk is its own errands' only; on (the default), the campaign's front is a target of its
 * own (heroes.ts bestTarget), and troops joining the main army are worth the odds they add to it, by its worth. */
export const FRONT = env("PL_FRONT") !== "0";

/** How much better (by rate) another rival's front must be to turn the campaign from the rival it is on. */
const KEEP_WAR = Number(env("PL_KEEPWAR") ?? 1.5);

/**
 * PL_WARDAYS (0: off, the trial of 2026-11-27): the days the rival the campaign is on stays its rival while no front
 * against it has a rate. The rival was kept only against another front (KEEP_WAR); on a day its own front had no rate
 * (its main army home, ours short after a fight) the campaign turned to whatever front was left, and back the next
 * morning. A Viking We Shall Go, six computers at Hard, seed 1, replayed from day 62 (2026-11-27): Italy's campaign
 * turned from Britain to Norway every morning of days 78 to 87 ("78,884 a day against 40,742") and from Norway to
 * Britain every afternoon ("7,148 a day against 0"), 21 turns in 60 days, Norway's 15, Spain's 18; its main army of
 * 140,000 to 250,000 stood in a square of twenty tiles for twelve days. With it, such a day has no front (the main army
 * gathers and does what lies near) unless another rival's front is KEEP_WAR times the rate the kept one last had.
 * By the seat: PL_OFF_WARDAYS.
 */
const WAR_DAYS = Number(env("PL_WARDAYS") ?? 0);

/** Today's front (the best), computed once a day for the main hero. */
/** The day's campaign, every rival's front (campaign), once a day. */
/** The towns' hands today: a memo made before a town changed hands is stale (Golems Aplenty seed 8 day 50,
 * 2026-11-07: the main army took a town and, asked whether to hold it, read the morning's campaign, whose front was
 * taking that very town at 136,000 a day, left it for the "campaign" and set off home; the next day it came back). */
const townHands = (s: AdventureState) => s.objects.reduce((a, o) => (o.town && !o.removed ? a + o.owner + 2 : a), "");
/** PL_FRONTARMY=0: the day's campaign stands whatever becomes of the main army that day (as before 2026-11-26). */
const FRONT_ARMY = env("PL_FRONTARMY") !== "0";
/**
 * And the main army as it stands: a memo made before a battle is stale too. Carpe Diem, 2026-11-26: Green's main army
 * of 5,265 beat the hero in a town's gate at a foreseen 0.70, came out with 2,140, and walked on into the walls on the
 * morning's front, its odds those of the army it had been (the fight itself foreseen at 0.05); so three more that
 * week and two armies of over 20,000 on Strife in the Woods.
 */
const hands = (s: AdventureState, w: World, main: Hero) => townHands(s) + (seatOn(FRONT_ARMY, main.owner, "FRONTARMY") ? `|${Math.round(armyGold(w, main.army))}` : "");

export function frontsOf(s: AdventureState, w: World, player: number, main: Hero): Front[] {
  const memo = perGame(w, "fronts", () => new Map<number, { day: number; main: number; hands: string; fronts: Front[]; reached?: number }>());
  const known = memo.get(player * 4096 + main.id);
  const now = hands(s, w, main);
  // (A search's entry reached, the fog's edge is further on: the search walked afresh from there, once (SEARCH_STEP).)
  const here = w.index(main.x, main.y, main.z);
  const same = known && known.day === s.day && known.main === main.id && known.hands === now;
  const reached = SEARCH_STEP && same && known.reached !== here && known.fronts.some((f) => f.target === undefined && f.to === here);
  if (same && !reached) return known.fronts;
  const fronts = campaign(s, w, player, main);
  memo.set(player * 4096 + main.id, { day: s.day, main: main.id, hands: now, fronts, reached: reached ? here : same ? known.reached : undefined });
  return fronts;
}

export function frontOf(s: AdventureState, w: World, player: number, main: Hero): Front | undefined {
  const memo = perGame(w, "front", () => new Map<number, { day: number; main: number; hands: string; front?: Front; reached?: number }>());
  const known = memo.get(player * 4096 + main.id);
  const now = hands(s, w, main);
  // (A search is walked afresh from wherever the main hero stands (PL_SEARCHSTEP): its entry is the fog's edge as seen
  // from there, and once reached the day's entry is a tile behind it. Shadow Valleys seed 2 at Hard, 2026-11-08: Red's
  // main army (704,000, the game at 0.99) reached its search entry each morning, the day's front then claimed, and
  // walked its last movement back toward home for 58,000 of troops; Blue's last town 25 tiles off held for 27 days.)
  const here = w.index(main.x, main.y, main.z);
  const same = known && known.day === s.day && known.main === main.id && known.hands === now;
  const reached = SEARCH_STEP && same && known.reached !== here && known.front?.target === undefined && known.front?.to === here;
  if (same && !reached) return known.front;
  // (The grand strategy, kingdom/strategy.ts: a rival's town is a front when the stance goes for it (the war's rival once
  // the muster is done, a last town, whatever is cheap); a search stays one.)
  const every = frontsOf(s, w, player, main);
  let fronts = every.filter((f) => f.rate > 0 && (f.target === undefined || takes(s, w, player, main, s.objects[f.target], f.against ?? 0)));
  // (Holding against a rival whose towns we know, the main army does not leave on a search for another. The same
  // replay, days 113 to 121: Britain, level with Spain beside it (0.96 to 1.01), set out for unseen Norway five days
  // east on each morning it held and back for Spain on each it was at war, 25 tiles a day for nine days, no battle.)
  if (holds(s, w, player) && every.some((f) => f.target !== undefined)) fronts = fronts.filter((f) => f.target !== undefined);
  // (And at war, the fronts against that rival before any other's, and no search for another: the scouts search. The
  // first replay with it, Viking from day 62: Norway's main army, at war with Italy and a town of Italy's taken, turned
  // to a search for Spain five days off on the days Italy's next town had no rate.)
  const foe = warRival(s, w, player);
  if (foe !== undefined) fronts = fronts.some((f) => f.rival === foe) ? fronts.filter((f) => f.rival === foe) : fronts.filter((f) => f.target !== undefined);
  // (The rival once chosen is kept until another front is clearly better: a plan, not a daily pick. Darwin's Prize,
  // seed 1, 2026-11-06: Orange's main army turned between a search for Green at the top and one for Blue at the
  // bottom, a week apart, on days 129, 131, 132 and 134, and reached neither.)
  const mind = mindOf(s, player);
  const war = warOf(mind, player, main.id); // (PL_ARMIES: each leader's own rival, armies.ts)
  const kept = war && fronts.find((f) => f.rival === war!.rival);
  let front = fronts[0];
  if (kept && front && front.rival !== kept.rival && front.rate < KEEP_WAR * kept.rate) front = kept;
  if (war && seatOn(WAR_DAYS > 0, player, "WARDAYS")) {
    if (kept) [war.last, war.rate] = [s.day, kept.rate];
    else if (s.players[war.rival]?.alive && s.day - (war.last ?? war.day) < WAR_DAYS && !(front && front.rate >= KEEP_WAR * (war.rate ?? 0))) {
      // (No front against the rival we are on today: the war stays, and today has no front.)
      memo.set(player * 4096 + main.id, { day: s.day, main: main.id, hands: now, front: undefined, reached: reached ? here : same ? known.reached : undefined });
      return undefined;
    }
  }
  if (front && front.rival !== war?.rival) {
    if (war) note(s, player, `the campaign turns from ${war.rival} to ${front.rival} (${Math.round(front.rate)} a day against ${Math.round(kept?.rate ?? 0)})`);
    setWar(mind, player, main.id, { rival: front.rival, day: s.day });
  }
  if (env("FR_DEBUG") && known?.day === s.day) note(s, player, `  front again at ${here}: ${front ? `rival ${front.rival} to ${front.to} target ${front.target} rate ${Math.round(front.rate)} days ${front.days}` : "none"}`);
  memo.set(player * 4096 + main.id, { day: s.day, main: main.id, hands: now, front, reached: reached ? here : same ? known.reached : undefined });
  return front;
}

/** What an army for the main hero adds to the campaign: the odds it adds against the front, by what the front is worth. */
export function frontGain(s: AdventureState, w: World, player: number, main: Hero, army: (ArmySlot | null)[]): number {
  // (Or the odds it adds against the rival's strongest army in the field, by what beating that is worth: war.ts.)
  return Math.max(townsGain(s, w, player, main, army), FIELD_BRING ? fieldGain(s, w, player, main, army) : 0);
}
function townsGain(s: AdventureState, w: World, player: number, main: Hero, army: (ArmySlot | null)[]): number {
  if (!GAIN_ALL) {
    const f = frontOf(s, w, player, main);
    if (!f || f.odds >= 1) return 0;
    return Math.max(0, f.oddsWith({ ...main, army }) - f.odds) * f.worth;
  }
  // (PL_GAINALL: on every front, not only today's: a front the main army alone can't take (rate below zero, so never
  // today's) is the one troops joining it open. Golems Aplenty seed 1 day 57 at Hard, 2026-11-07: with Grindan's
  // 125,000 beside Green's town Tan's main army of 35,000 had no front, and the 85,000 and 111,000 under two level-1
  // and level-2 heroes stayed where they were.)
  let best = 0;
  for (const f of frontsOf(s, w, player, main)) if (f.odds < 1 && f.target !== undefined) best = Math.max(best, (f.oddsWith({ ...main, army }) - f.odds) * f.worth);
  return best;
}

/** The campaign in the diary (FR_DEBUG or PL_CAMPAIGN=show): what the kingdom would go for, and the army it has. */
export function noteCampaign(s: AdventureState, w: World, player: number, main: Hero | undefined) {
  if (!main || !(env("FR_DEBUG") || env("PL_CAMPAIGN") === "show")) return;
  const fronts = campaign(s, w, player, main);
  note(s, player, `  campaign (main ${Math.round(armyGold(w, main.army))}): ${fronts.map((f) => `${f.rival}${f.target !== undefined ? ` town ${f.target}` : ` unseen${f.to !== undefined ? ` (search at ${f.to})` : ""}`} odds ${f.odds.toFixed(2)}${f.foreseen !== undefined && f.foreseen < ATTACK_BAR ? ` (no siege: foreseen ${f.foreseen.toFixed(2)} against ${Math.round(f.against ?? 0)}, the bar is ${ATTACK_BAR})` : ""} in ${f.days}d worth ${Math.round(f.worth)} -> ${Math.round(f.rate)}`).join("; ") || "no rival"}`);
}

/** PL_TAKENWALLS=0: the campaign's walk to a rival town is exposed there as in the open. PL_TAKENUNSEEN: the walls of a town not in sight (a Fort's). */
const TAKEN_WALLS = env("PL_TAKENWALLS") !== "0";
const TAKEN_UNSEEN = Number(env("PL_TAKENUNSEEN") ?? 1.3);
/**
 * The strength (`mine` behind walls) that stands at the front's town once the walk to it (`to`) has taken it; undefined
 * when the walk ends short of the town. A town taken, the army stands in it behind its walls: what a rival's army in
 * reach of the gate must beat is that, not our army in the open. Shadow Valleys seed 4 at Hard, 2026-11-12: Red's main
 * hero, 313,000, walked two days to Green's town 61, held by a hero with ten creatures, and each time a day off turned
 * home: Green's main hero, 351,000 and two days away at a town of Red's, "caught" it at the gate; five walks in three
 * weeks, the town taken on day 118; with the walls counted, on day 105, and Green out by day 127.
 */
export function takenWalls(s: AdventureState, player: number, f: Front | undefined, to: number, mine: number): number | undefined {
  const o = TAKEN_WALLS && f?.target !== undefined && to === f.to ? s.objects[f.target] : undefined;
  return o?.town ? mine * (knows(s, player, to) ? wallsOf(o) : TAKEN_UNSEEN) : undefined;
}
