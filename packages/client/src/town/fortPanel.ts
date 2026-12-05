// One level's panel of the Fort (386 x 126 in TPCASTL7 / TPCASTL8), as three blocks every layout places: the dwelling
// (the creature's name, the dwelling's picture and name, how many wait), the creature on its town's backdrop, and its
// six numbers by the original's icons (TPCAINFO). The desktop puts them where the original has them, on the window's
// whole picture; a phone puts the same blocks, bigger, on the panel's own cuts (windowParts' TPCASTL7). After VCMI's
// CFortScreen::RecruitArea.
import { Container, Sprite, type Texture } from "pixi.js";
import type { CreatureStats } from "@heroes/core";
import { loadImage } from "../assets.ts";
import { WHITE } from "../text.ts";
import { label } from "../ui/kit.ts";
import { creaturePic } from "../ui/creaturePic.ts";
import { originalWords } from "../ui/gameText.ts";
import { said, fmt, type Text } from "../i18n/index.ts";

export interface FortLevel {
  level: number;
  creature: CreatureStats;
  /** The dwelling as it stands (or would): its name and the hall's picture of it. */
  dwelling: string;
  picture: Texture | null;
  /** Its dwelling stands: creatures wait there and a tap recruits. */
  built: boolean;
  available: number;
  growth: number;
}

/** Where the blocks are in the panel (the desktop's spots), and the panel's size. */
export const FORT_PANEL = { w: 386, h: 126, dwelling: { x: 0, w: 157 }, creature: { x: 157, w: 104 }, stats: { x: 261, w: 125 } } as const;

/** What every panel needs once: the icons' strip and the numbers' names (GENRLTXT 190 / 191 / 199 / 388 / 193 / 194). */
export async function fortPanelArt() {
  const [info, word] = await Promise.all([loadImage("tpcainfo.pcx").catch(() => null), originalWords("genrltxt", { Attack: 190, Defense: 191, Damage: 199, Health: 388, Speed: 193, Growth: 194 })]);
  return { info, word };
}

/**
 * A level's three blocks, each drawn from the panel's own left top corner (so the three added to one container at
 * 0, 0 are the desktop's panel). `available`: "Available: " in the game's words.
 */
export async function fortBlocks(l: FortLevel, art: Awaited<ReturnType<typeof fortPanelArt>>, available: Text): Promise<{ dwelling: Container; creature: Container; stats: Container }> {
  const c = l.creature;
  const dwelling = new Container();
  dwelling.label = "panel: dwelling";
  if (l.picture) dwelling.addChild(Object.assign(new Sprite(l.picture), { x: 4, y: 21 }));
  // The creature's name over the dwelling's picture (CFortScreen::RecruitArea: centred at 78, 11).
  const cname = label(said(c.plural), "smalfont", WHITE, "center", 152);
  cname.centreOn(78, 11);
  const name = label(said(l.dwelling), "smalfont", WHITE, "center", 152);
  name.position.set(2, 94);
  dwelling.addChild(cname, name);
  // Only a built dwelling has creatures waiting.
  if (l.built) {
    const avail = label(fmt`${available}${l.available}`, "smalfont", WHITE, "center", 152);
    avail.position.set(2, 112);
    dwelling.addChild(avail);
  }
  // The small (100 x 120) picture, unscaled, as VCMI's CFortScreen (CCreaturePic, not big).
  const creature = new Container();
  creature.label = "picture: creature";
  const card = await creaturePic(c, false);
  card.position.set(159, 4);
  creature.addChild(card);
  const stats = new Container();
  stats.label = "panel: creature's numbers";
  if (art.info) stats.addChild(Object.assign(new Sprite(art.info), { x: 261, y: 3 }));
  const rows = [
    [art.word("Attack"), c.attack],
    [art.word("Defense"), c.defense],
    [art.word("Damage"), `${c.minDamage}-${c.maxDamage}`],
    [art.word("Health"), c.hp],
    [art.word("Speed"), c.speed],
    [art.word("Growth"), `+${l.growth}`],
  ] as const;
  // TPCAINFO has the icons in its left column: VCMI's LabeledValue boxes (287, 4, 96 x 18), 20 apart, the name 3 in
  // from the left, the value 3 in from the right.
  rows.forEach(([k, v], i) => {
    const left = label(said(String(k)), "smalfont", WHITE);
    left.position.set(290, 4 + i * 20);
    const right = label(said(String(v)), "smalfont", WHITE);
    right.position.set(380 - right.width, 4 + i * 20);
    stats.addChild(left, right);
  });
  return { dwelling, creature, stats };
}
