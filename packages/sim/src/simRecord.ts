// Release build: sim games are not recorded (the record of every sim game is the project's own AI work).
import type { AdventureState, World } from "@heroes/core";

export interface SimRecord {
  dir: string;
  turn(s: AdventureState, w: World, player: number): void;
  day(s: AdventureState, w: World): void;
  end(s: AdventureState, row: Record<string, unknown>): void;
}
export function simRecord(_file: string, _seed: number): SimRecord | undefined {
  return undefined;
}
