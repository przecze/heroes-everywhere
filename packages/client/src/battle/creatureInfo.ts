// The battle's right-click creature popup (CRSTKPU, ui/creatureInfo.ts) with this battle's values:
// attack, defense and speed with their bonuses, shots and health left, morale and luck, the spells on the stack.
import { sideName } from "./sideName.ts";
import { type BattleState, type MoraleLuckPart, type Unit, attackOf, defenseOf, luckOf, moraleOf, speedOf, stats } from "@heroes/core";
import type { Container } from "pixi.js";
import { tr } from "../i18n/index.ts";
import { creaturePopup } from "../ui/creatureInfo.ts";

/** Draws the popup for a stack into `box`, its top left corner at the origin (300 wide, 315 high). */
export async function drawCreatureInfo(box: Container, s: BattleState, u: Unit) {
  const c = stats(s, u);
  // (The lines behind the numbers, for a right click on their boxes.)
  const moraleParts: MoraleLuckPart[] = [];
  const luckParts: MoraleLuckPart[] = [];
  const morale = moraleOf(s, u, moraleParts);
  const luck = luckOf(s, u, luckParts);
  box.addChild(
    await creaturePopup(c, {
      count: u.count,
      attack: attackOf(s, u),
      defense: defenseOf(s, u),
      speed: speedOf(s, u),
      shots: u.shots,
      healthLeft: u.firstHp,
      morale,
      luck,
      moraleParts,
      luckParts,
      status: u.defending ? tr("Defending") : u.waited ? tr("Waiting") : sideName(s, u.side),
      effects: u.effects,
    }),
  );
}
