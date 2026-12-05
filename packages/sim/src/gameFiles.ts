// The game's files for the sims and checks, read once from where the environment says: HEROES_DATA_DIRS (the installed
// game's archives), HEROES_LOOSE_DIRS (loose files), HEROES_MAP_DIRS (maps). Before this every script built its own store and
// listed the tables by hand (forty copies, six slightly different).
import { type GameData, GAME_LINE_FILES, buildGameData } from "@heroes/core";
import { ResourceStore } from "@heroes/formats/node";

/** A colon-separated list of folders from the environment. */
export const envDirs = (name: string): string[] => (process.env[name] ?? "").split(":").filter(Boolean);

let store: ResourceStore | undefined;
/** The installed game's files (HEROES_DATA_DIRS, HEROES_LOOSE_DIRS), opened on first use. */
export const gameStore = (): ResourceStore => (store ??= new ResourceStore(envDirs("HEROES_DATA_DIRS"), envDirs("HEROES_LOOSE_DIRS")));

/** The tables the rules are built from (the client's gameData.ts reads the same). */
const TABLES = ["crtraits", "objects", "hotraits", "hctraits", "artraits", "building", "bldgneut", "bldgspec", "dwelling", "sptraits"] as const;

export interface LoadOptions {
  /** With the random map templates (rmgtemplates.txt). */
  rmg?: boolean;
  /** With the game's message texts (GAME_LINE_FILES); default true. */
  lines?: boolean;
  /** buildGameData's own option: the templates added beyond the game's. */
  extraTemplates?: boolean;
  /** Where a file comes from; default the installed game (gameStore). The stand-ins: tools/shots/fake.ts fakeRes. */
  read?: (name: string) => Uint8Array | null | undefined;
}

/** The game's rules data from its files. */
export function loadGameData(o: LoadOptions = {}): GameData {
  const read = o.read ?? ((name: string) => gameStore().get(name));
  const names = o.lines === false ? TABLES : [...TABLES, ...GAME_LINE_FILES];
  const files: Record<string, Uint8Array | null | undefined> = Object.fromEntries(names.map((f) => [f, read(`${f}.txt`)!]));
  if (o.rmg) files.rmg = read("rmgtemplates.txt");
  return buildGameData(files as Parameters<typeof buildGameData>[0], o.extraTemplates === undefined ? undefined : { extraTemplates: o.extraTemplates });
}
