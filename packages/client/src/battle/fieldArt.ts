// The battlefield's own art, drawn for the battle view (battle/view.ts): the creatures' sounds fetched up front, the
// field's obstacles, the spells' hazards on it (quicksand, land mines, fire walls, force fields).
import { type BattleState, WAR_MACHINES, obstacleType, hexRow, seesHazard } from "@heroes/core";
import { AnimatedSprite, type Container, Sprite } from "pixi.js";
import { loadDef, loadImage, loadPng } from "../assets.ts";
import { preloadSounds } from "../audio.ts";
import * as pace from "./anim/pace.ts";
import { cellOrigin } from "./layout.ts";

/** Every creature sound of the battle, fetched up front so blows aren't silent while they load. */
export function preloadBattleSounds(s: BattleState) {
  // (Only what each has: no sound prefix, no sounds; a shot only for shooters; the war machines
  // never step, strike or defend, and the game has only their wince, death and shot.)
  const machines = new Set(Object.values(WAR_MACHINES).map((m) => m.creature));
  preloadSounds(
    Object.entries(s.creatures).flatMap(([id, c]) =>
      c.sound ? [...(machines.has(+id) ? ["WNCE", "KILL"] : ["ATTK", "MOVE", "WNCE", "KILL", "DFND"]), ...(c.shots > 0 ? ["SHOT"] : [])].map((k) => c.sound + k) : [],
    ),
  );
}

/** The field's obstacles as sprites: the ones behind everything, the foreground ones (each standing in its row). */
export async function obstacleSprites(s: BattleState): Promise<{ back: Sprite[]; front: Sprite[]; rowOf: Map<Sprite, number> }> {
  const picture = (name: string, key = false) => (name.endsWith(".png") ? loadPng(name, key) : loadImage(name));
  const back: Sprite[] = [];
  const front: Sprite[] = [];
  // (A foreground obstacle stands in its row, as VCMI's BattleRenderer draws it: over the creatures of its own row
  // and those behind, under the ones in front, not over every creature: the owner 2026-10-27, bones over a Wight below.)
  const rowOf = new Map<Sprite, number>();
  for (const p of s.obstacles ?? []) {
    const o = obstacleType(p.type);
    if (!o) continue;
    try {
      if (o.absolute) {
        // Big cliffs: one image placed at fixed screen coordinates (stored in width/height).
        const img = new Sprite(await picture(o.art, true));
        img.position.set(o.width, o.height);
        back.push(img);
        continue;
      }
      const frames = (await loadDef(o.art)).get(0) ?? [];
      const f = frames[0];
      if (!f) continue;
      const cell = cellOrigin(p.pos);
      let offset = f.fullHeight % 42;
      if (o.blocked[0] < 0 || offset > 37) offset -= 42;
      const [x, y] = [cell.x, cell.y + 42 - f.fullHeight + offset];
      // Animated as the original (fiery fields, clover, pools...): 20 frames a second (VCMI's getObstaclesSpeed).
      const img = new AnimatedSprite(frames.map((fr) => fr.texture));
      const place = (i: number) => img.position.set(x + frames[i].x, y + frames[i].y);
      place(0);
      if (frames.length > 1) {
        img.onFrameChange = place;
        img.animationSpeed = pace.OBSTACLE_FPS / 60;
        img.play();
      }
      (o.foreground ? front : back).push(img);
      rowOf.set(img, hexRow(p.pos));
    } catch {
      // Missing obstacle art shouldn't stop the battle.
    }
  }
  return { back, front, rowOf };
}

/** The hazards a side sees, drawn into `layer`; one not in `before` (the last drawing's) appears first. `shown` gets each one's key. */
export async function drawHazardArt(layer: Container, s: BattleState, mySide: number | undefined, before: Set<string> | null, shown: Set<string>) {
  for (const z of s.hazards ?? []) {
    // (Hidden from the enemy until stepped on; the Lodestar shows them to a side with Cove creatures.)
    if (!seesHazard(s, mySide, z)) continue;
    const key = `${z.kind}:${z.hexes.join(",")}`;
    shown.add(key);
    const big = z.hexes.length > 2;
    // [loop, appear]: the force field's four shapes (/ \ > <) by side and size; "\" has no appearing DEF of its own.
    const [def, appearDef] =
      z.kind === "quicksand" ? ["c17spe1", "c17spe0"] : z.kind === "mine" ? ["c09spf1", "c09spf0"] : z.kind === "fireWall" ? ["c07spf61", "c07spf60"] : z.side === 0 ? (big ? ["c15spe10", "c15spe9"] : ["c15spe1", "c15spe0"]) : big ? ["c15spe7", "c15spe6"] : ["c15spe4", undefined];
    const frames = (await loadDef(`${def}.def`).catch(() => null))?.get(0) ?? [];
    if (!frames.length) continue;
    const fresh = !!before && !before.has(key) && appearDef ? ((await loadDef(`${appearDef}.def`).catch(() => null))?.get(0) ?? []) : [];
    // A force field is one picture standing on its lowest hex; the others repeat on every hex.
    const hexes = z.kind === "forceField" ? [z.hexes[0]] : z.hexes;
    for (const h of hexes) {
      const o = cellOrigin(h);
      // The DEF's canvas stands on the hex's bottom edge. (Quicksand too: lifted half a hex it sat on the hex's upper
      // edge, measured 25 px above the hex's middle; A player 2026-11-18 "quicksand is drawn with an offset".)
      const top = o.y + 42 - frames[0].fullHeight;
      const play = (list: typeof frames, loop: boolean) => {
        const sp = new AnimatedSprite(list.map((f) => f.texture));
        const place = (i: number) => sp.position.set(o.x + list[i].x, top + list[i].y);
        place(0);
        sp.onFrameChange = place;
        // Obstacles' 20 frames a second whatever the speed (VCMI's getObstaclesSpeed); they ran at 9.
        sp.animationSpeed = pace.OBSTACLE_FPS / 60;
        sp.loop = loop;
        sp.play();
        sp.label = `hazard: ${z.kind} ${h}`;
        layer.addChild(sp);
        return sp;
      };
      if (!fresh.length) play(frames, true);
      else {
        const appear = play(fresh, false);
        // Then the loop, unless the field was redrawn meanwhile.
        appear.onComplete = () => {
          if (appear.destroyed || layer.destroyed) return;
          appear.destroy();
          play(frames, true);
        };
      }
    }
  }
}
