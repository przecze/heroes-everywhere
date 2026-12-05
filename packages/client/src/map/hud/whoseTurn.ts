// The others' turn, as the original tells it: the mover's crest and the hourglass running (VCMI's VisibleEnemyTurnInfo).
// One drawing for the desktop's info box and the phone's End Turn button, where it stays while the others move.
import { Container, Sprite, Texture } from "pixi.js";
import { type AdventureState, canAct, movingNow } from "@heroes/core";
import { loadDef } from "../../assets.ts";

/** A DEF's frames played in place, each with its own offset inside the DEF's box (once: stops on the last). */
export function playFrames(frames: { texture: Texture; x?: number; y?: number }[], x: number, y: number, ms: number, once = false): Sprite {
  const sp = new Sprite(frames[0]?.texture ?? Texture.EMPTY);
  const place = (f?: { x?: number; y?: number }) => sp.position.set(x + (f?.x ?? 0), y + (f?.y ?? 0));
  place(frames[0]);
  let i = 0;
  const timer = setInterval(() => {
    if (sp.destroyed) return clearInterval(timer);
    if (once && i >= frames.length - 1) return clearInterval(timer);
    i = (i + 1) % frames.length;
    if (frames[i]) {
      sp.texture = frames[i].texture;
      place(frames[i]);
    }
  }, ms);
  return sp;
}

/**
 * Whether the others are moving and we only wait. (Not while our own hero walks, the session busy: the turn is still
 * ours. A walk into a battle showed Blue's crest in simultaneous turns, the owner's note 2026-11-07 13:42.) Not once the game
 * is over: no one moves then.
 */
export const othersMove = (s: AdventureState, me: number, myTurn: boolean) => !myTurn && !canAct(s, me) && s.winner === undefined;

/**
 * The mover's crest (58 x 64; in simultaneous turns the crests of everyone still moving, in turn) and the hourglass
 * (its sand and glass, in a box of their own at 0,0), for the caller to place.
 */
export async function whoseTurn(s: AdventureState, me: number): Promise<{ crest: Sprite | null; glass: Container }> {
  const [crests, sand, hour] = await Promise.all([loadDef("crest58.def"), loadDef("hoursand.def"), loadDef("hourglas.def")]);
  const flags = crests.get(0) ?? [];
  const movers = movingNow(s).filter((p) => p !== me || s.turnMode === "sequential");
  let crest: Sprite | null = null;
  if (movers.length && flags[movers[0]]) {
    const c = (crest = new Sprite(flags[movers[0]].texture));
    let k = 0;
    const t = setInterval(() => {
      if (c.destroyed || movers.length < 2) return clearInterval(t);
      k = (k + 1) % movers.length;
      const f = flags[movers[k]];
      if (f) c.texture = f.texture;
    }, 1000);
  }
  const glass = new Container();
  glass.addChild(playFrames((sand.get(0) ?? []) as { texture: Texture }[], 0, 0, 100), playFrames((hour.get(0) ?? []) as { texture: Texture }[], 0, 0, 1000, true));
  return { crest, glass };
}
