// The Altar of Sacrifice's deal, for both its drawings (ui/altar.ts, the original's screens; ui/mobileAltar.ts, phones):
// what is on the altar (creatures per army slot, or artifacts), what it is worth, the All / Fill / Backpack buttons and
// the sacrifice. No drawing here; test/altarModel.test.ts checks it.
import type { CreatureStats, Hero } from "@heroes/core";

export interface AltarOptions {
  hero: () => Hero;
  evil: boolean;
  /** HotA's Altar of Mana: creatures for spell points. */
  mana?: { value: (creature: number) => number; current: () => number; cap: () => number };
  creatures: CreatureStats[];
  artifacts: { name: string; tier: string; description?: string }[];
  creatureXp: (creature: number) => number;
  artifactXp: (id: number) => number;
  sacrifice: (a: { stacks?: [number, number][]; artifacts?: number[] }) => void;
  toNextLevel: () => number;
  listen: (fn: () => void) => () => void;
}

/** The window's words from the game's text (GENRLTXT 272, 479, 480, 475, 476). */
export interface AltarWords {
  troops: string;
  altar: string;
  how: string;
  toNext: string;
  onAltar: string;
}

export class AltarDeal {
  /** Creatures on the altar, by army slot (the evil heroes' altar). */
  readonly offered = new Map<number, number>();
  /** Artifacts on the altar, in the order put there. */
  readonly onAltar: number[] = [];
  /** The picked stack's slot, or -1. */
  chosen = -1;
  private o: AltarOptions;
  constructor(o: AltarOptions) {
    this.o = o;
  }

  /** What one creature of a kind is worth: experience, or the Altar of Mana's spell points. */
  worth(creature: number): number {
    return this.o.mana ? this.o.mana.value(creature) : this.o.creatureXp(creature);
  }
  /** The hero's stacks less what is on the altar, and what is on the altar, slot by slot. */
  stacks(): { left: ({ creature: number; count: number } | null)[]; offered: ({ creature: number; count: number } | null)[] } {
    const army = this.o.hero().army;
    return {
      left: army.map((a, i) => a && { creature: a.creature, count: a.count - (this.offered.get(i) ?? 0) }),
      offered: army.map((a, i) => (a && this.offered.get(i) ? { creature: a.creature, count: this.offered.get(i)! } : null)),
    };
  }
  /** The worth of the creatures on the altar (not rounded). */
  creaturesWorth(): number {
    let xp = 0;
    this.o.hero().army.forEach((a, i) => a && (xp += (this.offered.get(i) ?? 0) * this.worth(a.creature)));
    return xp;
  }
  /** The worth of the artifacts on the altar. */
  artifactsWorth(): number {
    let xp = 0;
    for (const id of this.onAltar) xp += this.o.artifactXp(id);
    return xp;
  }
  /** The hero's worn artifacts (by slot, -1 where one went on the altar) and backpack, less what is on the altar. */
  artifactsLeft(): { held: number[]; bag: number[] } {
    const h = this.o.hero();
    const held = [...(h.equipped ?? [])];
    const bag = [...(h.backpack ?? [])];
    for (const id of this.onAltar) {
      const b = bag.indexOf(id);
      if (b >= 0) bag.splice(b, 1);
      else held[held.indexOf(id)] = -1;
    }
    return { held, bag };
  }
  /** An artifact put on the altar (one worth nothing stays). False: it stayed. */
  put(id: number): boolean {
    if (!this.o.artifactXp(id)) return false;
    this.onAltar.push(id);
    return true;
  }
  /** The k-th artifact on the altar taken back. */
  takeBack(k: number) {
    this.onAltar.splice(k, 1);
  }
  /** How many of the picked stack go on the altar (the slider). False: no stack picked. */
  setCount(v: number): boolean {
    if (this.chosen < 0) return false;
    this.offered.set(this.chosen, v);
    return true;
  }
  /** All / Fill: every creature but one (a hero keeps at least one), or every artifact worth something. */
  all() {
    const h = this.o.hero();
    if (this.o.evil) {
      h.army.forEach((a, i) => a && this.offered.set(i, a.count));
      const last = [...this.offered.keys()].pop();
      if (last !== undefined) this.offered.set(last, this.offered.get(last)! - 1);
    } else {
      this.onAltar.length = 0;
      this.onAltar.push(...[...(h.equipped ?? []), ...(h.backpack ?? [])].filter((id) => id >= 0 && this.o.artifactXp(id) > 0));
    }
  }
  /** Backpack: the backpack's artifacts worth something, nothing else. */
  backpack() {
    this.onAltar.length = 0;
    this.onAltar.push(...(this.o.hero().backpack ?? []).filter((id) => this.o.artifactXp(id) > 0));
  }
  /** Sacrifice: what is on the altar, if anything. */
  sacrifice() {
    if (this.o.evil) {
      const stacks = [...this.offered].filter(([, n]) => n > 0);
      if (stacks.length) this.o.sacrifice({ stacks });
    } else if (this.onAltar.length) this.o.sacrifice({ artifacts: [...this.onAltar] });
  }
  /** The game moved on (a sacrifice made): the altar empties. */
  reset() {
    this.offered.clear();
    this.onAltar.length = 0;
    this.chosen = -1;
  }
}
