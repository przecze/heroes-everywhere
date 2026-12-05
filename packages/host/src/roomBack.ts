// A way back in a room (2026-11-13, replacing his 10-24 "rooms are never taken back"): the room's host asks to
// take the game back to before the last battle or to the start of the day, and it goes back only once every other
// player here has agreed (nobody else here: at once). Why: a player's hand-fought battle was played out by the
// computer after a reload, in a room, and nothing could undo it.
//
// What is kept, in memory (a host restart forgets "before the last battle"; the day's start is then read from the
// room's record, roomRecord.ts): the state before the move that brought the last battle of a player's, and the state
// as each day began.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { type AdventureState, battleFor } from "@heroes/core";
import type { BackTo } from "./protocol.ts";
import { recordDir } from "./roomRecord.ts";
import { startClock, tick } from "./roomTurns.ts";
import { type Client, type Room, type RoomsHost, here, seatOf } from "./roomTypes.ts";
import { wordsIn } from "./words.ts";
import { LobbyError } from "./wellFormed.ts";

/** How long an ask waits for the others' answers. */
export const BACK_ASK_MS = 120_000;

const fighting = (room: Room, s: AdventureState) => room.info.players.some((p) => !!battleFor(s, p.seat));

/** A kept game, and how far the journal of the players away (roomWatch.ts) had come by then. */
type Kept = { day: number; json: string; n?: number };
const told = (room: Room) => room.journal?.at(-1)?.n ?? 0;

/** Before a player's move: the game as it stands, when no player is in a battle (else nothing). */
export function calm(room: Room): Kept | undefined {
  const s = room.server?.state;
  return s && s.winner === undefined && !fighting(room, s) ? { day: s.day, json: JSON.stringify(s), n: told(room) } : undefined;
}

/** After the move: a battle of a player's began with it (the state before is kept), a new day began (kept as it starts). */
export function keep(room: Room, before: Kept | undefined) {
  const s = room.server?.state;
  if (!s) return;
  const fight = fighting(room, s);
  if (before && fight) room.beforeBattle = before;
  if (!fight && s.day > (room.dayStart?.day ?? (before ? before.day : s.day))) room.dayStart = { day: s.day, json: JSON.stringify(s), n: told(room) };
}

type Back = { state: AdventureState; n?: number };

/** The state to go back to (none: nothing kept). */
function target(h: RoomsHost, room: Room, to: BackTo): Back | null {
  const s = room.server!.state!;
  const kept = to === "battle" ? room.beforeBattle : room.dayStart?.day === s.day ? room.dayStart : undefined;
  if (kept) return { state: JSON.parse(kept.json) as AdventureState, n: kept.n };
  if (to === "battle") return null;
  // (Not seen beginning by this host, restarted since: the day's point in the room's record.)
  if (!h.dir) return null;
  try {
    const at = recordDir(h.dir, room);
    const index = JSON.parse(readFileSync(join(at, "index.json"), "utf8")) as { points: { id: string; day: number }[] };
    const point = index.points.filter((p) => p.day === s.day).at(-1);
    const file = point && join(at, `${point.id}.gz`);
    return file && existsSync(file) ? { state: JSON.parse(gunzipSync(readFileSync(file)).toString("utf8")) as AdventureState } : null;
  } catch {
    return null;
  }
}

/** The players here besides `name` (each once, however many pages they have open). */
const othersHere = (room: Room, name: string) => [...new Set([...room.clients].map((c) => c.name))].filter((n) => n !== name && seatOf(room, n) >= 0);

function drop(room: Room) {
  room.backAsk?.stop();
  room.backAsk = undefined;
}

/** The room's host asks to take the game back (anyone playing, when the host isn't here). */
export async function askBack(h: RoomsHost, c: Client, to: BackTo) {
  const room = c.room;
  const s = room?.server?.state;
  if (!room?.server || !s || !room.info.started) throw new LobbyError("The game hasn't started.");
  if (seatOf(room, c.name) < 0) throw new LobbyError("You're not playing in this game.");
  if (s.winner !== undefined) throw new LobbyError("This game is over.");
  if (room.info.host !== c.name && [...room.clients].some((o) => o.name === room.info.host)) throw new LobbyError("Only the room's host can take the game back.");
  if (room.backAsk) throw new LobbyError("The others are already being asked.");
  const back = target(h, room, to);
  const state = back?.state;
  if (!back || !state) throw new LobbyError(to === "battle" ? "There is no battle to go back before." : "The start of this day isn't kept.");
  const waiting = new Set(othersHere(room, c.name));
  if (!waiting.size) return goBack(h, room, c.name, to, back);
  h.tell(room, to === "battle" ? "%1 asks to take the game back to before the last battle (day %2)." : "%1 asks to take the game back to the start of day %2.", c.name, state.day);
  room.backAsk = { from: c.name, to, waiting, stop: h.time.after(BACK_ASK_MS, () => (room.backAsk && (drop(room), h.tell(room, "Not everyone answered: the game goes on.")))) };
  for (const o of room.clients) if (waiting.has(o.name)) o.send({ t: "mpBackAsk", from: c.name, to, day: state.day });
}

/** An asked player's answer: one no and the game goes on; the last yes takes it back. */
export async function answerBack(h: RoomsHost, c: Client, yes: boolean) {
  const room = c.room;
  const ask = room?.backAsk;
  if (!room?.server || !ask?.waiting.has(c.name)) return;
  if (!yes) {
    drop(room);
    return h.tell(room, "%1 said no: the game goes on.", c.name);
  }
  ask.waiting.delete(c.name);
  if (ask.waiting.size) return;
  drop(room);
  // (Read again: what is kept may have moved on while they were asked.)
  const back = target(h, room, ask.to);
  if (!back) return h.tell(room, "There is nothing to go back to any more: the game goes on.");
  await goBack(h, room, ask.from, ask.to, back);
}

/** Someone asked has left, or someone came in who was not asked: the ask is dropped (agreeing is for everyone here). */
export function backChanged(h: RoomsHost, room: Room) {
  if (!room.backAsk) return;
  drop(room);
  h.tell(room, "Someone came or went while the others were asked: the game goes on.");
}

/**
 * Played by notification: what was kept for the friends away is of the game as it was. What was undone is forgotten
 * (the battles and towns to tell of, the moves to watch), whose turn was told starts over (a turn played and taken
 * back is told of again), and each friend away hears at once that the game was taken back, as they were not asked.
 */
function forget(h: RoomsHost, room: Room, from: string, to: BackTo, { state, n }: Back) {
  if (!room.info.async) return;
  // (A day's start read from the room's record, after a host restart: by the day, every report of this day came after.)
  if (room.journal) room.journal = room.journal.filter((e) => (n !== undefined ? e.n <= n : e.r.day < state.day));
  const last = told(room);
  for (const seen of Object.values(room.seen ?? {})) seen.n = Math.min(seen.n, last);
  room.attacked = undefined;
  room.replays = undefined;
  for (const p of room.info.players) {
    if (room.told?.[p.seat]) room.told[p.seat] = "back";
    if (here(room, p.name) || !p.key) continue;
    const w = wordsIn(p.lang);
    h.notify(p.key, {
      title: w("The game was taken back: day %1", state.day),
      body: `${w(to === "battle" ? "%1 took the game back to before the last battle (day %2)." : "%1 took the game back to the start of day %2.", from, state.day)} ${w("Game %1.", room.info.id)}`,
      url: `/#map?room=${room.info.id}`,
      tag: `turn-${room.info.id}`,
    });
  }
}

async function goBack(h: RoomsHost, room: Room, from: string, to: BackTo, back: Back) {
  const server = room.server!;
  const { state } = back;
  room.beforeBattle = undefined;
  if (to === "day") room.dayStart = { day: state.day, json: JSON.stringify(state), n: back.n };
  forget(h, room, from, to, back);
  await server.handle({ t: "advResume", state }, -1);
  // The colours as they are played now: the computer where it stands in for someone gone, a person elsewhere.
  for (const p of room.info.players) server.setController(p.seat, room.info.away?.includes(p.seat) ? "ai" : "human");
  // (The timers start afresh, as after a host restart.)
  room.clockWait?.();
  room.clockWait = undefined;
  room.clock = undefined;
  startClock(room);
  h.tell(room, to === "battle" ? "%1 took the game back to before the last battle (day %2); everyone here agreed." : "%1 took the game back to the start of day %2; everyone here agreed.", from, state.day);
  // Every page opens the game afresh from where it stands now.
  for (const c of room.clients) c.send({ t: "mpBackDone", to, day: state.day });
  h.save(room);
  h.broadcastRoom(room);
  await tick(h, room);
}
