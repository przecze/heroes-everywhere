// Every multiplayer game recorded day by day (2026-11-05: "all of that should happen by default"), in the
// same shape as a single player's timeline (packages/client/timelineApi.ts), so the tools that read people's games
// (packages/sim/src/humanPlays.ts, humanTable.ts, timelineStates.ts) read these too:
//   <rooms dir>/records/room-<id>/index.json   { game: { id, mapFile, name, seats: [{ name, color }], ... }, points }
//   <rooms dir>/records/room-<id>/<point>.gz   the whole state that day (gzipped JSON)
// A point at the start, each new day and the end. Players' names are kept (the owner: his friends, he allows it).
// Nothing ever deletes a record: dropping the room (rooms.ts drop) leaves it.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import type { Room } from "./roomTypes.ts";

interface Point {
  id: string;
  day: number;
  kind: "start" | "day" | "end";
  whole: true;
  at: number;
  depth: number;
}
interface Index {
  game: Record<string, unknown> & { day: number; over?: boolean };
  points: Point[];
}

const writeWhole = (file: string, body: string | Buffer) => {
  writeFileSync(`${file}.tmp`, body);
  renameSync(`${file}.tmp`, file);
};

export const recordDir = (dir: string, room: Room) => join(dir, "records", `room-${room.info.id}`);

/** Adds a point when the game has started, reached a new day or ended since the last one. Returns the point's id, if one was made. */
export function recordRoom(dir: string, room: Room, now: number): string | undefined {
  const s = room.server?.state;
  if (!room.info.started || !s) return;
  const at = recordDir(dir, room);
  let index: Index | null = null;
  try {
    index = JSON.parse(readFileSync(join(at, "index.json"), "utf8")) as Index;
  } catch {
    // the first point
  }
  const over = s.winner !== undefined;
  const last = index?.points.at(-1);
  const kind: Point["kind"] | undefined = !last ? "start" : over && !index!.game.over ? "end" : s.day > last.day ? "day" : undefined;
  if (!kind) return;
  mkdirSync(at, { recursive: true });
  const id = `${kind === "end" ? "end" : "d"}${s.day}${existsSync(join(at, `d${s.day}.gz`)) ? `-${now.toString(36)}` : ""}`;
  writeWhole(join(at, `${id}.gz`), gzipSync(JSON.stringify(s)));
  const seats = room.info.players.map((p) => ({ name: p.name, color: p.seat }));
  const game = {
    ...(index?.game ?? { createdAt: now }),
    id: `room-${room.info.id}`,
    room: room.info.id,
    multiplayer: true,
    mapFile: s.mapFile,
    name: room.info.map,
    seats,
    color: seats[0]?.color ?? 0,
    humans: seats.length,
    day: s.day,
    updatedAt: now,
    ...(over ? { over: true, winner: s.winner } : {}),
  };
  const points = [...(index?.points ?? []), { id, day: s.day, kind, whole: true as const, at: now, depth: 0 }];
  writeWhole(join(at, "index.json"), JSON.stringify({ game, points }));
  return id;
}
