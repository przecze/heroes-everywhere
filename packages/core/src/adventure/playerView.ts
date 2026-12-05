// What one player may know of the game: the same view for a person's screen (the server sends it
// to each human in a game with rivals) and for the computer (its turn is played on it, see
// aiView.ts), so the computer knows no more than a player in its seat would.
import { plainCopy } from "../plainCopy.ts";
import { disguisedArmy } from "./advSpells.ts";
import { allied, type AdventureEvent } from "./rules.ts";
import { thievesGuild } from "./thieves.ts";
import { mapGarrisonArmy } from "./objects.ts";
import { type AdvObject, type AdventureState, type Hero, Obj } from "./types.ts";
import { type World, isRevealed, maskTiles } from "./world.ts";

/** A rival hero out of sight: only who it is, nowhere on the map. */
function unseenHero(h: Hero): Hero {
  return { id: h.id, type: h.type, name: h.name, owner: h.owner, heroClass: h.heroClass, x: 0, y: 0, z: 0, movement: 0, maxMovement: 0, army: Array(7).fill(null), primary: [0, 0, 0, 0], experience: 0, level: 1, dir: h.dir, removed: true, unseen: true };
}

/** What only a hero's owner knows (the AI's notes on it among them). */
const OWN_HERO_KEYS = ["backpack", "scrolls", "levelUps", "levelUpPrimary", "offer", "aiCrossed", "aiVisited", "aiCast", "aiExploring", "aiReason", "aiTarget", "heading"] as const;
/** What only a player knows of themselves. */
const OWN_PLAYER_KEYS = ["tavern", "obelisks", "keys", "views", "aiStuck", "aiDiary", "aiGuards", "aiMain", "aiFresh", "aiSeen", "aiPlaces", "aiHonest", "startBonus"] as const;

export interface ViewOptions {
  /** The Thieves' Guild ranking made from the whole game (a screen shows it; the computer reads its own guilds' instead). */
  ranks?: boolean;
  /** Map objects on ground nobody on the viewer's side explored left out (the computer's view). A player's screen
   * still gets them all, as before: whether it copes with one coming back as the shroud lifts is untried (ROADMAP). */
  shroud?: boolean;
  /** Rivals' armies, rival towns' garrisons and the map's monsters as a player sees them: "a pack" (10-19), not 14
   * (the computer's view; a screen shows the band from the counts itself). */
  bands?: boolean;
  /** With `bands`: a rival hero's army and a rival town's garrison read where such stacks lie in their bands
   * (bandGuess), not at the bands' middles. */
  guess?: boolean;
}

/**
 * The count a player would guess from what the game shows of a stack it doesn't own: the middle of its band (Few 1-4,
 * Several 5-9, Pack 10-19, Lots 20-49, Horde 50-99, Throng 100-249, Swarm 250-499, Zounds 500-999, Legion 1000+).
 */
export function bandCount(n: number): number {
  if (n <= 0) return 0;
  const bands = [4, 9, 19, 49, 99, 249, 499, 999];
  let lo = 1;
  for (const hi of bands) {
    if (n <= hi) return Math.round((lo + hi) / 2);
    lo = hi + 1;
  }
  return 1500;
}
/**
 * The most a stack shown by its band can be, from the count a view gives it (the band's middle, bandCount): what a
 * careful player fights against ("a pack" may be 19). Any other count is taken as exact.
 */
export function bandTop(n: number): number {
  const bands = [4, 9, 19, 49, 99, 249, 499, 999];
  let lo = 1;
  for (const hi of bands) {
    if (n === Math.round((lo + hi) / 2)) return hi;
    lo = hi + 1;
  }
  return n;
}
/** The least a stack with this band's top can be (1-4, 5-9, 10-19, ...). */
export function bandLow(top: number): number {
  const bands = [4, 9, 19, 49, 99, 249, 499, 999];
  const i = bands.indexOf(top);
  return i <= 0 ? 1 : bands[i - 1] + 1;
}
/**
 * The count a view gives a stack of a rival hero's army or of a rival town's garrison when it reads the band by where
 * such stacks lie in it (ViewOptions.guess; the computer's view, aiView.ts AI_BANDREAD), in the bands' order from Few
 * to Zounds. An army grows into a band from its bottom and the bands widen as they rise, so most stacks stand in a
 * band's lower half: 32 recorded games, days 7 to 28, 2,864 stacks in heroes' armies of 3,000 or more (2026-11-27,
 * `_probe/bandread.ts`): a Pack (10-19) is 14.0 on average, Lots (20-49) 30.5, a Horde (50-99) 65.5, a Throng
 * (100-249) 139; town garrisons the same (13.4, 29.7, 65.1). Read at the middles (15, 35, 75, 175) a rival's army
 * looked 15 to 18% stronger than it was from the second week on, a quarter of them 25% and more. A fight turns on less.
 * Carpe Diem, Tan, days 9 to 26: Charna's 32,830 stood beside Blue's Edric, 14,680 (63 Pikemen, 24 Griffins, 17
 * Swordsmen, 10 Archers, read as 75, 35, 15 and 15: 17,500), and never attacked, at a foreseen 0.55; fought with the
 * rules' own battle AI (`_probe/heroplay.ts`) it won 8 of 8 against the army as it was (foreseen 0.85), 3 of 12
 * against the army as read, none of 12 against every count at its band's most.
 * Few and Several stay at their middles: their stacks lie there (2.5 and 6.9 on average), and a Few of a kingdom's
 * dearest creatures is not read low. A Swarm and Zounds, hardly met by day 28, at the Throng's place in its band.
 * Monsters and map garrisons keep the middle, which is their band's name to the plan: their fights are priced over
 * the whole band (plan/fight.ts monsterOutcomes, bandedOutcomes).
 * The verdict of 2026-11-27 (off; aiView.ts AI_BANDREAD=1 turns it on): seats with the reading against seats without,
 * 16 maps to day 56, two seeds, 120 seats each: no stronger and no weaker (power +2,707 [90%: -18,924 .. +25,435], the
 * seeds +30,278 and -24,863; towns +0.12 [-0.26 .. +0.46]), a ninth more attacks on players (564 against 506), nine
 * in ten won either way, towns taken from rivals 216 against 184, seats out 34 against 29. But against the growth
 * check's raider (sim growth.ts) on the Quick game's map the seat lost its only town in 4 of 16 games against 1, its
 * median army at the end 20,675 against 23,229. The three new losses played again (sim _probe/raidloss.ts): the main
 * army ended its day within reach of a raider's army a quarter stronger; it walked three days at the raider's town
 * with an equal army eight tiles from its own; a hero of level 1 with 11,138 attacked 7,380 and lost. The middles
 * were a margin of a sixth wherever a town or the main army hangs on the reading: that margin belongs in those
 * decisions (a rival's reach, what holds a town) before this reading goes on (docs/ai/journal.md of the date).
 */
const GUESS = [3, 7, 14, 30, 65, 140, 320, 640];
export function bandGuess(n: number): number {
  if (n <= 0) return 0;
  const bands = [4, 9, 19, 49, 99, 249, 499, 999];
  const i = bands.findIndex((hi) => n <= hi);
  return i < 0 ? 1500 : GUESS[i];
}
const UP_SEEN = (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env?.VIEW_UPSEEN !== "0";
const banded = <T extends { count: number } | null>(slots: T[], guess = false): T[] => slots.map((x) => (x ? { ...x, count: guess ? bandGuess(x.count) : bandCount(x.count) } : x));

/**
 * One player's view of the adventure: what they (and their allies) may know. Rivals' heroes out
 * of sight are left out (where, what army, and their walks there), and of the ones in sight what
 * only their owner knows (backpack, spells, offers, plans); so are what lies under the shroud
 * (the map's objects on tiles never explored, gone from the view until seen), rivals' resources,
 * taverns, explored maps, keys and obelisks, their towns' creatures for hire and guild spells,
 * their battles, the random seed and the game's log. `viewer` marks whose view it is (their
 * routes then keep to explored ground).
 */
export function viewFor(s: AdventureState, w: World, seat: number, events: AdventureEvent[], opts: ViewOptions = {}): { state: AdventureState; events: AdventureEvent[] } {
  // (The game's log stays behind: the view's is empty.)
  return hideFrom(s, w, seat, plainCopy({ ...s, log: [] }), events, opts);
}

/**
 * The same view made again inside an earlier one (the computer's, after each of its moves: aiView.ts bridged): the
 * real game copied into it field by field, its objects and arrays kept (the computer holds on to its heroes and
 * towns), then hidden as viewFor hides. One pass over the game instead of a copy and a merge.
 *
 * `changed`: the map objects (by index) the move may have changed (aiView.ts touched); only those are made again,
 * with any new ones and the ones the shroud kept from the view that are in sight now (the objects are most of the
 * game, and a move changes a few). "all" (a new day, a refusal): every object.
 */
export function refreshView(view: AdventureState, s: AdventureState, w: World, seat: number, opts: ViewOptions = {}, changed: ReadonlySet<number> | "all" = "all"): void {
  const vo = view.objects;
  if (changed === "all" || s.objects.length < vo.length) {
    copyInto(view as unknown as Record<string, unknown>, { ...s, log: [] } as unknown as Record<string, unknown>);
    hideFrom(s, w, seat, view, [], opts);
    return;
  }
  // Objects the shroud kept from the view are looked at again only when the side has seen new ground.
  const friend = (p: number) => p === seat || allied(s, p, seat);
  const sightGrew = s.players.some((p, k) => friend(p.color) && !sameWords(view.players[k]?.revealed, p.revealed));
  // (The view's objects stand in for the game's in the copy: copied over as they are, no work; and rivals' explored
  // maps, which hideFrom empties, aren't copied first.)
  const players = s.players.map((p) => (friend(p.color) ? p : { ...p, revealed: [], aiFresh: undefined, aiSeen: undefined, aiPlaces: undefined, aiHonest: undefined, aiDiary: undefined }));
  copyInto(view as unknown as Record<string, unknown>, { ...s, log: [], objects: vo, players } as unknown as Record<string, unknown>);
  hideFrom(s, w, seat, view, [], opts, (hide, seen) => {
    const so = s.objects;
    for (let i = 0; i < so.length; i++) {
      const again = changed.has(i) || i >= vo.length || (sightGrew && !!opts.shroud && !!vo[i].removed && !so[i].removed && so[i].carriedBy === undefined && objectSeen(w, so[i], seen));
      if (!again) continue;
      vo[i] = copiedOver(vo[i], so[i]) as AdvObject;
      hide(vo[i]);
    }
  });
}

const sameWords = (a: number[] | undefined, b: number[]) => {
  if (!a || a.length !== b.length) return false;
  for (let i = 0; i < b.length; i++) if (a[i] !== b[i]) return false;
  return true;
};

/** `dst` made a copy of `src`, keeping `dst`'s own objects and arrays where both have one. */
function copyInto(dst: Record<string, unknown> | unknown[], src: Record<string, unknown> | unknown[]) {
  if (Array.isArray(dst) && Array.isArray(src)) {
    for (let i = 0; i < src.length; i++) dst[i] = copiedOver(dst[i], src[i]);
    dst.length = src.length;
    return;
  }
  const d = dst as Record<string, unknown>;
  const f = src as Record<string, unknown>;
  for (const k in d) if (!(k in f)) delete d[k];
  for (const k in f) d[k] = k === "block" || k === "visit" ? f[k] : copiedOver(d[k], f[k]);
}
// (An object's footprint masks are never changed in place: a new footprint is a new array, a template's. The view
// shares the game's, so they are not copied again after every move, and the view's world sees them unchanged.)
const plain = (v: unknown): v is object => typeof v === "object" && v !== null && (Array.isArray(v) || Object.getPrototypeOf(v) === Object.prototype);
function copiedOver(a: unknown, b: unknown): unknown {
  if (typeof b !== "object" || b === null || a === b) return b;
  if (plain(a) && plain(b) && Array.isArray(a) === Array.isArray(b)) {
    copyInto(a as Record<string, unknown>, b as Record<string, unknown>);
    return a;
  }
  return plainCopy(b);
}

/** What `seat` may not know, taken out of `state` (a copy of `s`). */
function hideFrom(
  s: AdventureState,
  w: World,
  seat: number,
  state: AdventureState,
  events: AdventureEvent[],
  opts: ViewOptions,
  /** Which objects to hide from (refreshView's changed ones); every object when left out. */
  objects?: (hide: (o: AdvObject) => void, seen: (i: number) => boolean) => void,
): { state: AdventureState; events: AdventureEvent[] } {
  state.viewer = seat;
  const friend = (p: number) => p === seat || allied(s, p, seat);
  // (Allies share what they see, as they share their heroes.)
  const friends = s.players.filter((p) => friend(p.color)).map((p) => p.color);
  const seen = (i: number) => i >= 0 && friends.some((p) => isRevealed(s, p, i));
  // (A hero up in a town's garrison is seen with the town, by any tile of it that is explored, as the town and its
  // troops are: the town's window shows what holds it. By the town's corner tile alone, a town whose gate was seen and
  // whose corner was not looked empty with a hero and its army up: a scout of 60 attacked two Genies behind walls at
  // a foreseen 1.00, Elbow Room and Strife in the Woods, 2026-11-26. VIEW_UPSEEN=0: by the corner, as before.)
  const upSeen = (id: number) => (UP_SEEN && s.objects[id] ? objectSeen(w, s.objects[id], seen) : seen(objectTile(w, s, id)));
  const hidden = new Set<number>();
  if (opts.ranks !== false) state.ranks = thievesGuild(s, w, 20);
  state.rng = 0;
  state.log = [];
  // (In place: an earlier view's array stays the computer's.)
  state.heroes.forEach((h, i, heroes) => (heroes[i] = hidden1(h)));
  function hidden1(h: AdventureState["heroes"][number]) {
    if (h.removed || friend(h.owner)) return h;
    if (h.garrison !== undefined ? !upSeen(h.garrison) : !seen(w.index(h.x, h.y, h.z))) {
      hidden.add(h.id);
      return unseenHero(h);
    }
    // Disguise: a rival's copy holds only the army the spell shows, never the real one.
    const disguised = disguisedArmy(s, w, s.heroes[h.id], seat);
    if (disguised) h.army = disguised;
    if (opts.bands) h.army = banded(h.army, opts.guess);
    for (const k of OWN_HERO_KEYS) delete h[k];
    if (h.spells) h.spells = [];
    return h;
  }
  for (const p of state.players) {
    if (friend(p.color)) continue;
    p.revealed = [];
    p.resources = p.resources.map(() => 0);
    for (const k of OWN_PLAYER_KEYS) delete p[k];
  }
  const hide = (o: AdvObject) => {
    if (o.removed || o.carriedBy !== undefined) return;
    if (opts.shroud && !friend(o.owner) && !objectSeen(w, o, seen)) {
      o.removed = true;
      return;
    }
    if (opts.bands && o.type === Obj.MONSTER && o.amount !== undefined) o.amount = bandCount(o.amount);
    // (A garrison's stacks show as bands too: "three stacks of Elementals, lots", the owner's Province break, 2026-11-03.)
    if (opts.bands && (o.type === Obj.GARRISON || o.type === Obj.GARRISON2) && !friend(o.owner)) o.army = banded(mapGarrisonArmy(w, s.objects[o.id]).map((x) => (x ? { ...x } : x)));
    if (!o.town || friend(o.owner)) return;
    if (opts.bands) o.town.garrison = banded(o.town.garrison, opts.guess);
    o.town.available = o.town.available.map(() => 0);
    delete o.town.guild;
  };
  if (objects) objects(hide, seen);
  else for (const o of state.objects) hide(o);
  for (const [key, pb] of Object.entries(state.battles)) if (!friend(Number(key)) && !pb.battle.sides.some((x) => x.owner !== undefined && friend(x.owner))) delete state.battles[Number(key)];
  // A hidden hero's walk shows only when some of it crosses explored ground.
  const shown = events.filter((e) => !(e.e === "move" && hidden.has(e.hero) && !e.path.some(seen)));
  return { state, events: shown };
}

/** An object's tile (its anchor), for a hero in its garrison. */
function objectTile(w: World, s: AdventureState, id: number): number {
  const o = s.objects[id];
  return o ? w.index(o.x, o.y, o.z) : -1;
}

/** Is any tile the object covers (blocks or is entered from) explored? */
/** Whether any tile of the object (its anchor, footprint or entrance) is seen. */
export function objectSeen(w: World, o: AdvObject, seen: (i: number) => boolean): boolean {
  if (seen(w.index(o.x, o.y, o.z))) return true;
  const on = (dx: number, dy: number) => seen(w.index(o.x + dx, o.y + dy, o.z));
  return tilesOf(o.block, 0).some(({ dx, dy }) => on(dx, dy)) || tilesOf(o.visit, 1).some(({ dx, dy }) => on(dx, dy));
}

/** A mask's tiles, worked out once per mask (masks aren't changed in place). */
const blockTiles = new WeakMap<number[], { dx: number; dy: number }[]>();
const visitTiles = new WeakMap<number[], { dx: number; dy: number }[]>();
function tilesOf(mask: number[], want: 0 | 1): { dx: number; dy: number }[] {
  const memo = want ? visitTiles : blockTiles;
  let tiles = memo.get(mask);
  if (!tiles) memo.set(mask, (tiles = maskTiles(mask, want)));
  return tiles;
}
