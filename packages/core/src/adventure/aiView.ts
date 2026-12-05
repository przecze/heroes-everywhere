// The computer plays from a player's view (playerView.ts viewFor), the same one a person's screen
// gets in a game with rivals: no heroes out of sight, no treasure or towns under the shroud, no
// Disguise seen through, no rivals' resources, spellbooks or plans. Its moves still go to the real
// game through the rules (act -> applyAdventureAction), and after each one the view is made again
// from the real game (a fight, a pickup, new ground in sight change what it knows).
//
// "The computer sees only what it explored" (rule `aiFair`, on by default) turns this off for the
// original's computer, which knows the whole map and where every hero is.
import { ruleOn } from "./gameRules.ts";
import { type AdventureAction, type AdventureEvent, allied, applyAdventureAction } from "./rules.ts";
import { type AdventureState, type AdvObject, type Hero, Obj } from "./types.ts";
import { World, heroSight, isRevealed } from "./world.ts";
import { objectSeen, refreshView, viewFor } from "./playerView.ts";

/** Does the computer read the whole game (the original's), not a player's view? */
export const aiSeesAll = (s: AdventureState): boolean => !ruleOn(s.rules, "aiFair");

interface Bridge {
  real: AdventureState;
  realWorld: World;
  view: AdventureState;
  viewWorld: World;
  player: number;
}
let bridge: Bridge | undefined;

/** The computer's turn on its view; `turn` is the AI itself (it gets the view and a world kept for it). */
export function onView(s: AdventureState, w: World, player: number, turn: (s: AdventureState, w: World, player: number) => AdventureEvent[]): AdventureEvent[] {
  const outer = bridge;
  const view = viewFor(s, w, player, [], viewOpts(player, true)).state;
  const viewWorld = worldFor(w);
  remember(view, viewWorld, player);
  bridge = { real: s, realWorld: w, view, viewWorld, player };
  try {
    viewWorld.refresh(view);
    return turn(view, viewWorld, player);
  } finally {
    writeBack(bridge);
    bridge = outer;
    w.refresh(s);
  }
}

/** The action on the real game, when `s` is the view the computer is playing on; undefined otherwise. */
export function bridged(s: AdventureState, action: AdventureAction, player: number): AdventureEvent[] | undefined {
  const b = bridge;
  if (!b || s !== b.view) return undefined;
  const { real, view } = b;
  writeBack(b);
  // What the computer put aside for later (a quest's price) it sees as gone from its purse: the rules spend from what it sees.
  const purse = real.players[player].resources;
  const kept = purse.map((n, r) => n - view.players[player].resources[r]);
  kept.forEach((n, r) => (purse[r] -= n));
  let changed: Set<number> | "all" = "all";
  let ranks = true;
  try {
    b.realWorld.refresh(real);
    const before = action.type === "endTurn" ? undefined : marks(real, action);
    const out = applyAdventureAction(real, b.realWorld, action, player);
    if (before) {
      changed = touched(real, action, out, before);
      ranks = out.some((e) => e.e === "battle" || e.e === "townTaken");
    }
    return out;
  } finally {
    kept.forEach((n, r) => (purse[r] += n));
    const prevRanks = view.ranks;
    refreshView(view, real, b.realWorld, b.player, viewOpts(b.player, ranks), changed);
    if (!ranks && prevRanks) view.ranks = prevRanks;
    if (CHECK) check(view, real, b, changed, action);
    remember(view, b.viewWorld, player);
    view.players[player].resources.forEach((_, r, a) => (a[r] -= kept[r]));
    b.viewWorld.refresh(view);
  }
}

/**
 * What a move may change of the map's objects, so the view makes only those again (playerView.ts refreshView): the
 * objects it names (the action's town or object, its events' objects and destinations), the ones near the hero where
 * it set off and where it stopped (what it visits: schools, arenas, pickups, a monster beside it), and any that moved,
 * went, changed hands or kind. A new day (endTurn) changes the whole map: every object.
 * Measured 2026-11-04 on Province and Myth and Legend (every object compared before and after each move): every
 * changed object a move doesn't name lay within 8 x 6 tiles of the hero. AI_VIEW_CHECK=1 compares each refresh with a
 * whole one (aiView's check) and throws on a difference.
 */
interface Marks {
  /** The hero's tile before the move (x, y, z), or none. */
  at?: [number, number, number];
  /** Each object's place, hands and kind before the move. */
  x: Int32Array;
  y: Int32Array;
  z: Int32Array;
  owner: Int32Array;
  kind: Int32Array;
  flags: Uint8Array;
}
const NEAR_X = 10;
const NEAR_Y = 8;
function marks(s: AdventureState, action: AdventureAction): Marks {
  const n = s.objects.length;
  const m: Marks = { x: new Int32Array(n), y: new Int32Array(n), z: new Int32Array(n), owner: new Int32Array(n), kind: new Int32Array(n), flags: new Uint8Array(n) };
  const h = "hero" in action && action.hero !== undefined ? s.heroes[action.hero] : undefined;
  if (h) m.at = [h.x, h.y, h.z];
  for (let i = 0; i < n; i++) {
    const o = s.objects[i];
    m.x[i] = o.x;
    m.y[i] = o.y;
    m.z[i] = o.z;
    m.owner[i] = o.owner;
    m.kind[i] = o.type * 4096 + (o.subid ?? 0);
    m.flags[i] = (o.removed ? 1 : 0) | (o.carriedBy !== undefined ? 2 : 0);
  }
  return m;
}
function touched(s: AdventureState, action: AdventureAction, events: AdventureEvent[], m: Marks): Set<number> {
  const out = new Set<number>();
  const name = (v: unknown, k?: string) => {
    if (typeof v === "number") {
      if (k === "object" || k === "town" || k === "to" || k === "other") out.add(v);
    } else if (v && typeof v === "object") for (const key in v) name((v as Record<string, unknown>)[key], key);
  };
  name(action);
  name(events);
  const h = "hero" in action && action.hero !== undefined ? s.heroes[action.hero] : undefined;
  const near = (at: [number, number, number] | undefined, o: { x: number; y: number; z: number }) => !!at && at[2] === o.z && Math.abs(at[0] - o.x) <= NEAR_X && Math.abs(at[1] - o.y) <= NEAR_Y;
  const now: [number, number, number] | undefined = h && [h.x, h.y, h.z];
  for (let i = 0; i < s.objects.length; i++) {
    const o = s.objects[i];
    if (i >= m.x.length) {
      out.add(i);
      continue;
    }
    const flags = (o.removed ? 1 : 0) | (o.carriedBy !== undefined ? 2 : 0);
    if (o.x !== m.x[i] || o.y !== m.y[i] || o.z !== m.z[i] || o.owner !== m.owner[i] || o.type * 4096 + (o.subid ?? 0) !== m.kind[i] || flags !== m.flags[i] || near(m.at, o) || near(now, o)) out.add(i);
  }
  return out;
}

/** AI_VIEW_CHECK=1: each refresh by the changed objects compared with one of the whole game. */
const CHECK = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.AI_VIEW_CHECK === "1";
function check(view: AdventureState, real: AdventureState, b: Bridge, changed: Set<number> | "all", action: AdventureAction) {
  if (changed === "all") return;
  const whole = structuredClone(view);
  refreshView(whole, real, b.realWorld, b.player, viewOpts(b.player, true), "all");
  // (What the computer worked out on its view and the game hasn't yet, a value made on first asking (an abandoned
  // mine's guards: rules.ts abandonedMine), stays with the view until the object changes in the game: left out here.)
  const lazy = (v: unknown, w: unknown): unknown => {
    if (!v || typeof v !== "object" || !w || typeof w !== "object" || Array.isArray(v)) return v;
    const out: Record<string, unknown> = {};
    for (const k in v) if (k in w) out[k] = k === "data" ? lazy((v as Record<string, unknown>)[k], (w as Record<string, unknown>)[k]) : (v as Record<string, unknown>)[k];
    return out;
  };
  const places = view.players[b.player].aiPlaces ?? {};
  for (let i = 0; i < whole.objects.length; i++) {
    if (places[i]) continue;
    const a = JSON.stringify(lazy(view.objects[i], whole.objects[i]));
    const c = JSON.stringify(whole.objects[i]);
    if (a !== c) stop(`AI view: object ${i} (type ${real.objects[i].type}) differs on day ${real.day} after ${JSON.stringify(action)}: ${a.slice(0, 400)} / ${c.slice(0, 400)}`);
  }
  if (JSON.stringify({ ...view, objects: [] }) !== JSON.stringify({ ...whole, objects: [] })) stop("AI view: differs from a whole refresh (not in the objects)");
}
/** (Not thrown: act() takes a throw for a refusal and plays on.) */
function stop(why: string): never {
  const p = (globalThis as { process?: { exit(code: number): never; stderr: { write(s: string): void } } }).process!;
  p.stderr.write(`${why}\n`);
  return p.exit(3);
}

/**
 * How long a rival's hero gone out of sight is still reckoned with (AI_SEENDAYS), its reach growing each day (fresh/
 * danger.ts). 1v1 against the old AI, 64 games, 2026-11-05: 3 days 27-23, pinned where last seen 24-26; 7 days 29-21,
 * but the old AI plays on this memory too and grew 12% less (ai:growth), so the comparison wasn't fair: kept at 3.
 */
/** AI_BANDS=0: exact counts of rivals' stacks and monsters, as before 2026-11-01. */
const BANDS = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.AI_BANDS !== "0";
/**
 * AI_BANDREAD=1 (built, off until its duel is in): a rival's army read where its stacks lie in their bands, not at the
 * bands' middles (playerView.ts bandGuess has the measure and the game it was read from). By the seat, as the plan's
 * switches (plan/mind.ts seatOn): PL_OFF_BANDREAD="1,3", and the seats of PL_OLD_SEATS.
 */
const BAND_READ = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.AI_BANDREAD === "1";
const seatsOff = (name: string) => ((env) => new Set(`${env?.PL_OLD_SEATS ?? ""},${env?.[`PL_OFF_${name}`] ?? ""}`.split(",").filter((x) => x !== "").map(Number)))((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env);
const BAND_READ_OFF = seatsOff("BANDREAD");
/** The computer's view of the game for `player`: a player's, the shroud and the bands with it. */
const viewOpts = (player: number, ranks = false) => ({ ranks, shroud: true, bands: BANDS, guess: BAND_READ && !BAND_READ_OFF.has(player) });
export const SEEN_DAYS = Number((globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.AI_SEENDAYS ?? 3);

/**
 * A player remembers the rival heroes they saw: one gone into the shroud is still reckoned with where it was last seen,
 * for a few days (else a raider out of sight is a raider forgotten, and the towns are left bare in its way).
 */
function remember(view: AdventureState, w: World, player: number) {
  const me = view.players[player];
  const seen = (me.aiSeen ??= {});
  // (A rival's army under Disguise shows every stack as its strongest creature (from Advanced, with no numbers): no
  // word of its strength, as a person reads it. The army last seen without it stands in. Small 1v1 seed 17,
  // 2026-11-06: a rival of 38,800 cast it every day, showed 343,000 to 1,100,000, and our main army of 30,000-140,000
  // sat in its town from day 15 to day 84 while the rival grew.)
  const honest = (me.aiHonest ??= {});
  for (const h of view.heroes) {
    if (h.removed || h.unseen || h.owner < 0 || h.owner === player || allied(view, h.owner, player)) continue;
    const prev = honest[h.id];
    const fresh = prev && view.day - prev.day <= 7;
    if (!looksDisguised(h.army, fresh ? prev.army : undefined)) honest[h.id] = { day: view.day, army: structuredClone(h.army) };
    else if (HONEST && fresh) h.army = structuredClone(prev.army);
  }
  for (const id of Object.keys(honest).map(Number)) if (!view.heroes[id] || (view.heroes[id].removed && !view.heroes[id].unseen) || view.heroes[id].owner === player) delete honest[id];
  for (const h of view.heroes) {
    if (h.removed || h.owner < 0 || h.owner === player || allied(view, h.owner, player) || h.garrison !== undefined) continue;
    seen[h.id] = { x: h.x, y: h.y, z: h.z, day: view.day, army: structuredClone(h.army), primary: h.primary.slice(), maxMovement: h.maxMovement };
  }
  for (const [key, m] of Object.entries(seen)) {
    const h = view.heroes[Number(key)];
    // (Seen gone: beaten, or no longer out there. Too long ago: forgotten.)
    // (Where it stood is in a hero of ours' sight now, and it isn't there: gone. Kept on, the phantom drew a leader's
    // heroes to an empty tile underground, trying to attack it twelve times a day for months: Free for All, 8 fair
    // computers, day 600.)
    if (!h || (h.removed && !h.unseen) || view.day - m.day > SEEN_DAYS || (h.unseen && inSight(view, player, m))) {
      delete seen[Number(key)];
      continue;
    }
    if (!h.unseen) continue;
    // (aiAgo: how long ago; where it may be by now grows with it: fresh/danger.ts.)
    Object.assign(h, { x: m.x, y: m.y, z: m.z, army: structuredClone(m.army), primary: m.primary.slice(), maxMovement: m.maxMovement, movement: m.maxMovement, aiAgo: view.day - m.day });
    delete h.removed;
  }
  rememberPlaces(view, w, player);
}

/** What stands in a hero's way, so remembered where it stood: a garrison, a town, a monster. */
const PLACES = new Set<number>([Obj.GARRISON, Obj.GARRISON2, Obj.TOWN, Obj.MONSTER]);
/** AI_KEEPPLACES=0: a remembered place is dropped by the second look of a turn, as before 2026-11-27. By the seat, as
 * the plan's switches (plan/mind.ts seatOn): PL_OFF_KEEPPLACES="1,3", and the seats of PL_OLD_SEATS. */
const viewEnv = (k: string) => (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env[k];
const KEEP_PLACES = viewEnv("AI_KEEPPLACES") !== "0";
const KEEP_OFF = new Set(`${viewEnv("PL_OLD_SEATS") ?? ""},${viewEnv("PL_OFF_KEEPPLACES") ?? ""}`.split(",").filter((x) => x !== "").map(Number));
/**
 * A player remembers the map they saw: a garrison, a town or a monster on ground the shroud has covered again (a
 * Necropolis's Cover of Darkness takes the land around its town out of the view every morning) stands in the view as
 * last seen; the plan's routes know the ground there (plan/mind.ts known) and so must know what blocks it. Darwin's
 * Prize seed 1, days 110-125, 2026-11-06: Red's main army of 745,000 planned its way to Green's last town, 116,000,
 * straight through Green's garrison the view had dropped, and the move was refused every day for a month.
 */
function rememberPlaces(view: AdventureState, w: World, player: number) {
  const me = view.players[player];
  const places = (me.aiPlaces ??= {});
  const seen = (o: AdvObject) => objectSeen(w, o, (i) => i >= 0 && isRevealed(view, player, i));
  for (const o of view.objects) {
    if (!PLACES.has(o.type)) continue;
    if (!o.removed && o.carriedBy === undefined) {
      // (In the view now, on revealed ground: the live one is the memory. Shown on ground not revealed: a friend's,
      // always shown, needs no memory; any other is the memory itself, stood in by an earlier look of this turn, and
      // is kept. It was dropped there, by the turn's second look: a place remembered lasted one day under the shroud
      // unless a hero saw it again that day. The growth check's 2007 skirmish, 2026-11-27: a band of Medusa Queens
      // seen on day 25, covered on the 26th, was gone from Red's view on the 27th with two more places; a hero's way
      // ran through its reach, the game refused it, and the walk "as far as the game lets it" ended in that fight.)
      const friendly = o.owner === player || (o.owner >= 0 && allied(view, o.owner, player));
      if (seen(o) && !friendly) places[o.id] = structuredClone(o);
      else if (!KEEP_PLACES || KEEP_OFF.has(player) || friendly) delete places[o.id];
      continue;
    }
    const m = places[o.id];
    if (!m) continue;
    // (Its ground in sight again and nothing there: gone, as a person sees it. A friendly town/garrison is always
    // shown while still ours, so a missing one was lost and must not be resurrected as ours.)
    if (seen(m) || m.owner === player || (m.owner >= 0 && allied(view, m.owner, player))) {
      delete places[o.id];
      continue;
    }
    view.objects[o.id] = structuredClone(m);
  }
}

/** AI_HONEST=0: a disguised rival's army read as shown. */
const HONEST = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.AI_HONEST !== "0";

/** What Disguise looks like (advSpells.ts disguisedArmy): stacks with no numbers (Adv/Exp), or 2+ identical stacks when previously seen with multiple creature kinds (Basic). */
export function looksDisguised(army: ({ creature: number; count: number } | null)[], prev?: ({ creature: number; count: number } | null)[]): boolean {
  const stacks = army.filter((x) => x !== null);
  if (stacks.some((x) => x.count <= 0)) return true;
  if (stacks.length < 2 || !stacks.every((x) => x.creature === stacks[0].creature)) return false;
  if (!prev) return true;
  return new Set(prev.filter((x) => x && x.count > 0).map((x) => x!.creature)).size >= 2;
}

/** A tile one of the player's (or allies') heroes or towns sees from where it stands (disc, matching world.ts reveal). */
function inSight(view: AdventureState, player: number, at: { x: number; y: number; z: number }): boolean {
  const friendly = (owner: number) => owner === player || (owner >= 0 && allied(view, owner, player));
  const sees = (x: number, y: number, z: number, r: number) => {
    if (z !== at.z) return false;
    const dx = x - at.x, dy = y - at.y;
    return dx * dx + dy * dy <= r * r + r;
  };
  return (
    view.heroes.some((h) => !h.removed && friendly(h.owner) && h.garrison === undefined && sees(h.x, h.y, h.z, heroSight(h))) ||
    view.objects.some((o) => o.town && !o.removed && friendly(o.owner) && sees(o.x, o.y, o.z, 5))
  );
}

/** The computer's own notes (ai* fields of its heroes and of itself) go back to the real game. */
function writeBack({ real, view, player }: Bridge) {
  const copy = (to: object, from: object) => {
    const t = to as Record<string, unknown>;
    const f = from as Record<string, unknown>;
    for (const k of Object.keys(t)) if (k.startsWith("ai") && !(k in f)) delete t[k];
    for (const k of Object.keys(f)) if (k.startsWith("ai")) t[k] = structuredClone(f[k]);
  };
  copy(real.players[player], view.players[player]);
  for (const h of view.heroes) if (h.owner === player && real.heroes[h.id]) copy(real.heroes[h.id], h);
}

/** A world of the same map for a copy of a state (the search engine's playouts), its tile layers made from the copy. */
export function cloneWorld(w: World, copy: AdventureState): World {
  const v = worldFor(w);
  v.refresh(copy);
  return v;
}

/** A world of the same map for the view: its own tile layers (who stands and what lies where, as the view has it). */
function worldFor(w: World): World {
  const v = Object.assign(Object.create(Object.getPrototypeOf(w)) as World, w);
  const fresh = v as unknown as Record<string, unknown>;
  for (const k of ["blockedBy", "visitBy", "heroAt", "teleportTo", "guardedBy"]) fresh[k] = new Int32Array(0);
  for (const k of ["heroMarks", "stamps", "blockers", "visitors", "guards", "lit"]) fresh[k] = [];
  fresh.footprints = new WeakMap();
  return v;
}

/**
 * Both players watched a battle to its end: each remembers the other's hero as it stands now (remember), not as last
 * seen before it. Darwin's Prize seed 3, 2026-11-06: Ingham, down to 24,000 after beating Red's main army, was still the
 * 203,000 raider Red had seen two days before, and Red's home town was left to one Goblin.
 */
export function rememberFight(s: AdventureState, h: Hero | undefined, d: Hero | undefined): void {
  for (const [x, y] of [[h, d], [d, h]] as const) {
    if (!x || !y || y.removed || x.owner < 0 || y.owner < 0 || x.owner === y.owner) continue;
    const p = s.players[x.owner];
    if (!p?.aiSeen) continue;
    p.aiSeen[y.id] = { x: y.x, y: y.y, z: y.z, day: s.day, army: structuredClone(y.army), primary: y.primary.slice(), maxMovement: y.maxMovement };
    if (p.aiHonest) p.aiHonest[y.id] = { day: s.day, army: structuredClone(y.army) };
  }
}
