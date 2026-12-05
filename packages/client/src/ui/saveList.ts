// The saved games a Load or Save window lists, on every layout (scenarioSelect.ts on a computer, mobileScenarios.ts on a
// touch screen): this device's games, and for loading the other devices' (`cloud:`) behind a switch, or straight away
// when this device has none; and, loading, the short games left early (a quick try, a test) in a section of their
// own, so the games being played stand out. No drawing here.
import { type MapInfo } from "./newGameModel.ts";
import { extra } from "../settings.ts";

/** A game kept on another device (cloudSaves.ts lists them with this prefix). */
export const fromOtherDevice = (m: Pick<MapInfo, "file">) => m.file.startsWith("cloud:");

/** A game left at its start: up to this day. */
export const SHORT_DAYS = 3;
/** Left alone this long, a short game counts as left (one begun today stays with the games being played). */
export const SHORT_IDLE_MS = 24 * 3600_000;

/** A game begun and left within its first days: a timeline game not finished, not going on here, untouched for a day. */
export const isShortGame = (m: Pick<MapInfo, "timeline">, now = Date.now()): boolean => {
  const t = m.timeline;
  return !!t && !t.campaign && !t.now && !t.game.over && t.game.day <= SHORT_DAYS && now - t.game.updatedAt > SHORT_IDLE_MS;
};

export class SaveList {
  readonly all: readonly MapInfo[];
  readonly mode: "load" | "save";
  /** This device's games, and (loading only) the other devices'. */
  readonly mine: readonly MapInfo[];
  readonly others: readonly MapInfo[];
  /** Showing the other devices' games instead of this one's. */
  showOthers: boolean;
  /** The short games (isShortGame) of the list shown, set apart (loading, extras' shortGames). */
  readonly short: ReadonlySet<MapInfo>;
  /** Showing the short games instead of the rest. */
  showShort = false;

  constructor(all: readonly MapInfo[], mode: "load" | "save", now = Date.now(), split = extra("shortGames")) {
    this.all = all;
    this.mode = mode;
    this.mine = all.filter((m) => !fromOtherDevice(m));
    this.others = mode === "load" ? all.filter(fromOtherDevice) : [];
    this.showOthers = !this.mine.length && this.others.length > 0;
    const short = new Set(mode === "load" && split ? all.filter((m) => isShortGame(m, now)) : []);
    // (Only when something stays in the main list: with nothing but short games, they are the list.)
    const longs = [false, true].filter((side) => all.some((m) => fromOtherDevice(m) === side && !short.has(m)));
    for (const m of [...short]) if (!longs.includes(fromOtherDevice(m))) short.delete(m);
    this.short = short;
  }

  /** The short games set apart from the list shown now (this device's or the others'). */
  shortCount(): number {
    return [...this.short].filter((m) => this.onSide(m)).length;
  }

  /** Whether there is a switch between the two lists: loading, with games on both sides. */
  get switchable(): boolean {
    return this.mine.length > 0 && this.others.length > 0;
  }

  /** Whether a game is in the list shown now. */
  shows(m: MapInfo): boolean {
    return this.onSide(m) && this.short.has(m) === (this.showShort && this.shortCount() > 0);
  }

  private onSide(m: MapInfo): boolean {
    return this.mode !== "load" || !this.others.length ? true : fromOtherDevice(m) === this.showOthers;
  }

  /** The games shown now, in the order given. */
  shown(): MapInfo[] {
    return this.all.filter((m) => this.shows(m));
  }

  toggle() {
    if (this.switchable) this.showOthers = !this.showOthers;
    this.showShort = false;
  }

  /** Between the games being played and the short ones (when there are short ones on this side). */
  toggleShort() {
    this.showShort = !this.showShort && this.shortCount() > 0;
  }
}
