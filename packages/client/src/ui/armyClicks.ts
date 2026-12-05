// Clicking around armies, the same in every window that shows them (hero screen, exchange, town
// garrison, the garrison window of creatures waiting to join, the adventure info bar): click a stack, then another
// place to move, swap or merge it; the picked stack again opens its window; Shift splits with the original split
// window. HotA's quick shortcuts on a stack, as heroes.thelazy.net's Keybinds lists them (Hero Trade Screen; The owner
// 2026-11-18: "in any stack management context"):
//   Ctrl            one creature off into a free slot, or a lone one back onto its kind ("make 1 stacks, or remove 1 stacks")
//   Shift           split into even stacks, one more a click; uneven stacks of it are evened first (2026-11-18)
//   Ctrl+Shift      one creature into each free slot
//   Alt             gather every stack of its kind into it
//   Alt+Shift       dismiss it (asked, as the stack window's Dismiss)
//   Alt+Ctrl        the whole stack to the other army (a hero's last stack keeps one)
//   Alt+Ctrl+Shift  the whole army to the other one, one of the clicked creature staying

import { QUICK_KEYS, type QuickKind, type QuickOps, quickPlan } from "./quickPlan.ts";
import type { PadBinding } from "../pad/index.ts";
import { tr } from "../i18n/index.ts";
import type { CreatureInfo } from "./creatureInfo.ts";

/** A place in one of the armies on screen (`who` indexes them). */
export interface StackRef {
  who: number;
  slot: number;
}

type Stack = { creature: number; count: number } | null | undefined;

export interface ArmyClickOps {
  /** The armies on screen, as they are now. */
  armies: () => Stack[][];
  move: (from: StackRef, to: StackRef, count?: number) => void;
  /**
   * The split window between `left` (the picked stack) and `right` (the clicked place); answers the new right-hand
   * count (null: cancelled). `quick`: HotA's quick actions shown in it (the Split button's window).
   */
  split?: (creature: number, left: number, right: number, minLeft: number, quick?: QuickOps) => Promise<number | null>;
  /** The picked stack clicked again: its window. */
  details?: (ref: StackRef) => void;
  /**
   * What the stack's window and its right-click pop-up show (the count, the hero's attack, defense and speed for it,
   * his morale and luck): one answer for both, so the pop-up can't tell other numbers than the window (a player's
   * note 2026-11-25 09:04: the pop-up showed neutral morale and luck under a hero with +3).
   */
  info?: (ref: StackRef) => CreatureInfo | undefined;
  /** A hero's army can't be left empty: its last stack keeps one creature when sent away. */
  keepsOne?: (who: number) => boolean;
  /** The window's Dismiss for that stack (asked first), undefined where it can't go (a hero's last stack). */
  dismiss?: (ref: StackRef) => (() => void) | undefined;
}

export interface ClickKeys {
  shiftKey?: boolean;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
}

export class ArmyClicks {
  /** The picked place and the creature picked there. */
  private pick: { ref: StackRef; creature: number } | null = null;
  private readonly ops: ArmyClickOps;

  /**
   * The picked stack, as long as it is still there: a stack dismissed, sold, swapped with the town's garrison hero or
   * moved by the server ends the pick by itself, in every window (it once stayed, invisible, and the next tap moved
   * whatever had come to that place, or ate the tap).
   */
  get selected(): StackRef | null {
    const p = this.pick;
    if (p && this.ops.armies()[p.ref.who]?.[p.ref.slot]?.creature !== p.creature) this.pick = null;
    return this.pick?.ref ?? null;
  }
  set selected(ref: StackRef | null) {
    const st = ref && this.ops.armies()[ref.who]?.[ref.slot];
    this.pick = ref && st ? { ref, creature: st.creature } : null;
  }

  /** A stack dragged onto another place (desktop): what picking it and clicking there does, with the same rules. */
  drop(from: StackRef, to: StackRef) {
    if (from.who === to.who && from.slot === to.slot) return;
    this.selected = from;
    if (this.selected) this.click(to);
  }

  constructor(ops: ArmyClickOps) {
    this.ops = ops;
  }

  /**
   * A stack's window (a tap on the picked stack again, or a long press on any): the pick ends here, so what the window
   * does (Upgrade, Dismiss) doesn't leave a stack picked for the next tap to move (2026-11-06 19:54).
   */
  details(ref: StackRef) {
    this.selected = null;
    this.ops.details?.(ref);
  }

  /** What the stack at `ref` shows in its window and pop-up (ArmyClickOps.info). */
  info(ref: StackRef): CreatureInfo | undefined {
    return this.ops.info?.(ref);
  }

  /** HotA's quick stack actions on a stack (ui/quickStack.ts): the moves they make inside its army. */
  quickOps(ref: StackRef): QuickOps {
    const plan = (kind: QuickKind) => quickPlan(this.ops.armies()[ref.who] ?? [], ref.slot, kind);
    return {
      can: (kind) => plan(kind).length > 0,
      run: (kind) => {
        this.selected = null;
        for (const m of plan(kind)) this.ops.move({ who: ref.who, slot: m.from }, { who: ref.who, slot: m.to }, m.count);
      },
    };
  }

  /**
   * The Split button, the same in every army (2026-10-25): the picked stack's split window with HotA's quick
   * actions in it; the part split off goes to the army's first free place. False: no stack picked (or no split here).
   */
  async splitSelected(): Promise<boolean> {
    const ref = this.selected;
    const st = ref && this.stack(ref);
    if (!ref || !st || !this.ops.split) return false;
    const to = (this.ops.armies()[ref.who] ?? []).findIndex((a) => !a);
    const n = await this.ops.split(st.creature, st.count, 0, to < 0 ? st.count : 1, this.quickOps(ref));
    this.selected = null;
    if (n && to >= 0 && n < st.count) this.ops.move(ref, { who: ref.who, slot: to }, n);
    return true;
  }

  /** The hotkeys (1 to 4) on the picked stack; true when one was used. */
  quickKey(key: string): boolean {
    const kind = QUICK_KEYS[key];
    const ref = this.selected;
    if (!kind || !ref) return false;
    const q = this.quickOps(ref);
    if (q.can(kind)) q.run(kind);
    return true;
  }

  isSelected(ref: StackRef) {
    return !!this.selected && this.selected.who === ref.who && this.selected.slot === ref.slot;
  }

  private stack(ref: StackRef): Stack {
    return this.ops.armies()[ref.who]?.[ref.slot];
  }

  /** How many may leave a stack: all, or all but one when it's the last of an army that must keep one. */
  private movable(ref: StackRef): number {
    const st = this.stack(ref);
    if (!st) return 0;
    const last = this.ops.armies()[ref.who].filter((a) => a).length === 1;
    return last && this.ops.keepsOne?.(ref.who) ? st.count - 1 : st.count;
  }

  /** The place a stack of `creature` goes in army `who`: its kind's stack, else the first free slot. */
  private placeFor(who: number, creature: number): StackRef | null {
    const army = this.ops.armies()[who] ?? [];
    const same = army.findIndex((a) => a?.creature === creature);
    const slot = same >= 0 ? same : army.findIndex((a) => !a);
    return slot >= 0 ? { who, slot } : null;
  }

  /** HotA's Alt+Ctrl+Shift: every stack of this army to the other one where it fits, one of the clicked creature staying. */
  private allAcross(ref: StackRef) {
    if (this.ops.armies().length < 2) return;
    const other = ref.who === 0 ? 1 : 0;
    const army = this.ops.armies()[ref.who];
    for (let slot = 0; slot < army.length; slot++) {
      const st = this.ops.armies()[ref.who][slot];
      const to = st && this.placeFor(other, st.creature);
      if (!st || !to) continue;
      const n = slot === ref.slot ? st.count - 1 : st.count;
      if (n > 0) this.ops.move({ who: ref.who, slot }, to, n === st.count ? undefined : n);
    }
  }

  /** A click on a place; returns true when something changed (redraw). */
  click(ref: StackRef, keys: ClickKeys = {}): boolean {
    const st = this.stack(ref);
    const ctrl = keys.ctrlKey || keys.metaKey;
    const quick = ctrl || keys.altKey || keys.shiftKey;
    if (quick && st && !this.selected) {
      // HotA's (and VCMI's) shortcuts on a stack: Ctrl one creature off, Shift one more equal stack (the owner's note
      // 2026-11-07: "more clicks more stacks", as the phone's button), Alt+Shift evenly across the free slots,
      // Ctrl+Shift one in each free slot, Alt gathers its kind, Alt+Ctrl the whole stack to the other army.
      if (keys.altKey && ctrl && keys.shiftKey) this.allAcross(ref);
      else if (keys.altKey && ctrl) {
        if (this.ops.armies().length > 1) {
          const to = this.placeFor(ref.who === 0 ? 1 : 0, st.creature);
          const n = this.movable(ref);
          if (to && n > 0) this.ops.move(ref, to, n === st.count ? undefined : n);
        }
      } else if (keys.altKey && keys.shiftKey) this.ops.dismiss?.(ref)?.();
      else if (keys.altKey) this.quickOps(ref).run("gather");
      else if (keys.shiftKey) this.quickOps(ref).run(ctrl ? "ones" : "half");
      else {
        const army = this.ops.armies()[ref.who];
        const free = army.findIndex((a) => !a);
        // A lone creature goes back onto its kind's biggest stack; else one comes off into a free slot.
        const kin = army.map((a, i) => (i !== ref.slot && a?.creature === st.creature ? i : -1)).filter((i) => i >= 0);
        const back = kin.sort((i, j) => army[j]!.count - army[i]!.count)[0];
        if (st.count === 1 && back !== undefined) this.ops.move(ref, { who: ref.who, slot: back });
        else if (free >= 0 && st.count > 1) this.ops.move(ref, { who: ref.who, slot: free }, 1);
      }
      return true;
    }
    const from = this.selected;
    if (!from) {
      if (!st) return false;
      this.selected = ref;
      return true;
    }
    this.selected = null;
    if (from.who === ref.who && from.slot === ref.slot) {
      this.ops.details?.(from);
      return true;
    }
    const src = this.stack(from);
    if (!src) return true;
    // A hero's last stack onto the same kind in another army: the split window, not a silent all-but-one
    // (VCMI's CGarrisonSlot::clickPressed, "merge last stack to other hero stack").
    const lastMerge = !!st && st.creature === src.creature && from.who !== ref.who && this.movable(from) < src.count;
    if ((keys.shiftKey || lastMerge) && this.ops.split && (!st || st.creature === src.creature)) {
      const before = st?.count ?? 0;
      const minLeft = from.who !== ref.who ? src.count - this.movable(from) : 0;
      void this.ops.split(src.creature, src.count, before, minLeft).then((after) => {
        if (after === null || after === before) return;
        if (after > before) this.ops.move(from, ref, after - before);
        else this.ops.move(ref, from, before - after);
      });
      return true;
    }
    // A hero's last stack: across to another army with one creature left behind (a swap is fine).
    if (from.who !== ref.who && (!st || st.creature === src.creature)) {
      const n = this.movable(from);
      if (n > 0) this.ops.move(from, ref, n === src.count ? undefined : n);
      return true;
    }
    this.ops.move(from, ref);
    return true;
  }

  /**
   * A controller on a place (pad/, the hint row under the gold frame; The owner 2026-11-16 "what to press to grab, split or
   * inspect"): ✕ the click itself (pick, then move, swap or merge, the picked one again its window), △ the split
   * window (the picked stack's with HotA's quick actions, or between the picked stack and this place), □ held the
   * info as the right click, ○ puts a picked stack down. Nothing on an empty place with nothing picked.
   */
  padActs(ref: StackRef, changed: () => void): PadBinding[] {
    const st = this.stack(ref);
    const from = this.selected;
    const drop: PadBinding = { button: "east", label: tr("Put down"), act: () => ((this.selected = null), changed()) };
    if (!from) {
      // (What doesn't apply stays in the row, greyed and without its glyph, an empty place's whole row: the owner
      // 2026-11-16 on Songs of Conquest's, so the row never jumps about as the frame moves.)
      const split: PadBinding = { button: "north", label: tr("Split"), off: !(st && this.ops.split && st.count > 1), act: () => ((this.selected = ref), changed(), void this.splitSelected().then(changed)) };
      // (L3 dismisses, asked first as the stack window's own Dismiss: Songs of Conquest's disband, the owner's notes.)
      const dismiss = this.ops.dismiss ? [{ button: "l3", label: tr("Dismiss"), off: !st || !this.ops.dismiss(ref), act: () => (this.ops.dismiss?.(ref)?.(), changed()) } as PadBinding] : [];
      return [{ button: "south", label: tr("Pick"), off: !st }, ...(this.ops.split ? [split] : []), { button: "west", label: tr("Info"), off: !st }, ...dismiss];
    }
    if (from.who === ref.who && from.slot === ref.slot) {
      return [{ button: "south", label: tr("Details") }, ...(this.ops.split && st && st.count > 1 ? [{ button: "north", label: tr("Split"), act: () => void this.splitSelected().then(changed) } as PadBinding] : []), drop];
    }
    const src = this.stack(from);
    const verb = !st ? tr("Move here") : st.creature === src?.creature ? tr("Merge") : tr("Swap");
    const splitHere: PadBinding = { button: "north", label: tr("Split here"), act: () => (this.click(ref, { shiftKey: true }), changed()) };
    return [{ button: "south", label: verb }, ...(this.ops.split && (!st || st.creature === src?.creature) ? [splitHere] : []), drop];
  }
}
