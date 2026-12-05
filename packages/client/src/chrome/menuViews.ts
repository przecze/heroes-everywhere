// The menu views over the game (docs/layers.md, layer 2): one stack, a ☰ item's view at its bottom and whatever was
// opened from inside it nested on top. Knows nothing of the ☰ panel or the windows' look, so both can use it;
// chrome/layers.ts steps it back on Escape and Back.

export interface MenuView {
  /** Takes it down (and whatever it needs undone). */
  close(): void;
  /** One step back inside it (a window open in Admin's frame); false when there is none and it should close. */
  back?(): boolean;
}

/** The menu views over the game, the front one last. */
const stack: MenuView[] = [];

/**
 * `v` comes up over the game: a ☰ item's view takes the place of whatever menu views were open (one stack at a
 * time), a `nested` one goes on top of the stack. Returns what to call once it closed itself (its own ✓).
 */
export function showMenuView(v: MenuView, nested = false): () => void {
  if (!nested) closeMenuViews();
  stack.push(v);
  return () => {
    const i = stack.indexOf(v);
    if (i >= 0) stack.splice(i, 1);
  };
}

/** Every menu view goes: back to the game. */
export function closeMenuViews() {
  for (const v of stack.splice(0).reverse()) v.close();
}

export const menuViewOpen = () => stack.length > 0;

/** The top view's step back (inside it, or it closes). False with none open. */
export function stepMenuView(): boolean {
  const top = stack.at(-1);
  if (!top) return false;
  if (!top.back?.()) {
    stack.pop();
    top.close();
  }
  return true;
}
