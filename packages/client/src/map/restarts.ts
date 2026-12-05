// The one rule for "the game moved on" (HotA's Restart after a quick combat takes back what the first try's end told:
// its loot, level-ups, a town taken). Every window waiting in the map's queue (map/messages.ts) keeps a mark as it is
// queued and asks `stands` just before it opens: does what it came of still stand in the game as the server has it
// now? No screen in here (tested in test/restarts.test.ts).

/** The game's word on a Restart: not yet, the battle is back (the first try never happened), or refused (it stands). */
type Word = "asked" | "back" | "refused";

export class Restarts {
  /** Every Restart pressed, in order, with the game's word on it. */
  private readonly tries: Word[] = [];

  /** Restart pressed: sent to the game, its word awaited. */
  press() {
    this.tries.push("asked");
  }

  /** The game's word on the Restarts still asked. */
  answer(word: "back" | "refused") {
    this.tries.forEach((w, i) => w === "asked" && (this.tries[i] = word));
  }

  /** A Restart is on its way to the game. */
  get asked() {
    return this.tries.includes("asked");
  }

  /**
   * Where the game's telling stands now: what is queued from here came after every Restart answered so far. (A Restart
   * still asked is before the mark: what arrives while the game is deciding is still the first try's.)
   */
  mark(): number {
    const open = this.tries.indexOf("asked");
    return open < 0 ? this.tries.length : open;
  }

  /**
   * Does what was told at `mark` still stand? Yes with no Restart since. With one, the game's word is waited for (never
   * longer than `wait` ms): the battle back in the game (`inGame`, the newest state the server sent) means no, it comes
   * again when the battle is won; a refusal means yes. No word in time: no (asking would reach a game mid-restart).
   */
  async stands(mark: number, inGame: () => boolean, wait = 3000, step = 50): Promise<boolean> {
    for (let t = 0; this.tries.indexOf("asked", mark) >= 0; t += step) {
      if (inGame()) this.answer("back");
      else if (t >= wait) break;
      else await new Promise((r) => setTimeout(r, step));
    }
    return this.tries.slice(mark).every((w) => w === "refused");
  }
}

/**
 * System Options' Quick Combat hands a battle to the computer as it begins, and only then. Not a battle the player
 * restarted to fight by hand (`again`), and not one already under way when the page opened (`underway`): a reload in
 * the middle of a battle fought by hand gave it to the computer, which played it out with heavy losses (Michał,
 * 2026-11-13, after the "new version: reload" banner that says the battle is kept). Nor with two people at this
 * screen (`both`), nor an ally's battle watched.
 */
export const quickStarts = (o: { setting: boolean; both: boolean; again: boolean; watched: boolean; underway: boolean }): boolean => o.setting && !o.both && !o.again && !o.watched && !o.underway;
