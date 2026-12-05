// The town's windows as named parts: windowParts.ts's second page (that file re-exports this one; read its head).
// Recruit, tavern, Build, Blacksmith, the Mage Guild's room and the fort.
import type { Cut, WindowPicture } from "./windowParts.ts";

/**
 * TPRCRT.PCX, the recruit window (485 x 395): its sunken boxes, each painted on the leather with a 1-px bevel. The
 * desktop draws the whole picture; the phone's window (ui/mobileRecruit.ts) stands its own counts and prices on them
 * (`sunkenBox`).
 */
export const TPRCRT = {
  file: "tprcrt.pcx",
  w: 485,
  h: 395,
  parts: {
    // "Cost Per Troop" / "Total Cost": a title's plate.
    plate: { x: 65, y: 222, w: 97, h: 20 },
    // Available / Recruit: a count's box.
    count: { x: 173, y: 243, w: 65, h: 20 },
    // A price's amount.
    price: { x: 65, y: 277, w: 97, h: 20 },
  },
} as const satisfies WindowPicture;

/**
 * TPTAVERN.PCX, the tavern (395 x 504): the rumour's box, one hero's portrait box and the strip the price stands on
 * (under the painted gold). The phone's tavern (town/mobileTavern.ts) stands on them.
 */
export const TPTAVERN = {
  file: "tptavern.pcx",
  w: 395,
  h: 504,
  parts: {
    rumour: { x: 30, y: 188, w: 335, h: 73 },
    hero: { x: 71, y: 298, w: 61, h: 68 },
    price: { x: 271, y: 318, w: 97, h: 21 },
  },
} as const satisfies WindowPicture;

/**
 * TPUBUILD.PCX, the Build window (395 x 521): the building's picture box and the two boxes of words under it (what
 * the building does, whether it can be built), each with a 1-px light bevel. The phone's buy window (town/hallWindow.ts
 * phoneBuy) stands its picture and words on them.
 */
export const TPUBUILD = {
  file: "tpubuild.pcx",
  w: 395,
  h: 521,
  parts: {
    picture: { x: 123, y: 48, w: 153, h: 73 },
    text: { x: 31, y: 133, w: 333, h: 71 },
    state: { x: 31, y: 214, w: 333, h: 71 },
  },
} as const satisfies WindowPicture;

/**
 * TPSMITH.PCX, the Blacksmith (329 x 388): the gold line round the machine's picture, the strip "Resource cost:"
 * stands on, the gold's box and the amount's strip under it.
 */
export const TPSMITH = {
  file: "tpsmith.pcx",
  w: 329,
  h: 388,
  parts: {
    frame: { x: 63, y: 49, w: 202, h: 152 },
    strip: { x: 63, y: 209, w: 203, h: 19 },
    resource: { x: 128, y: 237, w: 71, h: 46 },
    amount: { x: 128, y: 283, w: 71, h: 19 },
  },
} as const satisfies WindowPicture;

/**
 * TPSHIP.PCX, the Shipyard (329 x 388, the Blacksmith's shape): the gold line round the water's picture, the strip
 * "Resource cost:" stands on, and the left price's box with its amount's strip (the right one 95 further).
 */
export const TPSHIP = {
  file: "tpship.pcx",
  w: 329,
  h: 388,
  parts: {
    frame: { x: 99, y: 68, w: 130, h: 98 },
    strip: { x: 63, y: 209, w: 203, h: 19 },
    resource: { x: 81, y: 237, w: 71, h: 46 },
    amount: { x: 81, y: 283, w: 71, h: 19 },
  },
} as const satisfies WindowPicture;

/**
 * TPMAGE, the Mage Guild's room (800 x 600, every town's; the town's own view goes in its arch): one bay under the
 * desk, dark planks over the board the first level's scrolls stand on. The phone's guild (town/mobileGuild.ts) stands
 * each level's scrolls in one.
 */
export const TPMAGE = {
  file: "tpmage.pcx",
  w: 800,
  h: 600,
  parts: {
    shelf: { x: 218, y: 423, w: 274, h: 97 },
  },
} as const satisfies WindowPicture;
/** Where the board's top is in the shelf's height (the scrolls' feet). */
export const SHELF_BOARD = 87 / 97;

/**
 * TPCASTL7.PCX, the fort (800 x 600; TPCASTL8 has the same boxes): a level's panel has a box for each of the
 * creature's numbers beside its icon. The phone's fort (town/mobileFort.ts) stands its numbers on them.
 */
export const TPCASTL7 = {
  file: "tpcastl7.pcx",
  w: 800,
  h: 600,
  parts: {
    value: { x: 296, y: 25, w: 98, h: 19 },
    // A level's whole panel (the first's), the phone's fort too (town/mobileFort.ts).
    level: { x: 10, y: 22, w: 386, h: 126 },
  },
} as const satisfies WindowPicture;

/** TPCAINFO.PCX (23 x 121): the fort's six icons, top to bottom, each in its own bevelled box. */
const infoIcon = (i: number): Cut => ({ x: 0, y: 20 * i, w: 23, h: 21 });
export const TPCAINFO = {
  file: "tpcainfo.pcx",
  plain: true,
  w: 23,
  h: 121,
  parts: { attack: infoIcon(0), defense: infoIcon(1), damage: infoIcon(2), health: infoIcon(3), speed: infoIcon(4), growth: infoIcon(5) },
} as const satisfies WindowPicture;


/**
 * ALTRART2.PCX, the Altar of Sacrifice's artifact page (601 x 595): an artifact's box on the altar's side with the strip
 * its worth stands on, and the box of each of the two experience numbers. The phone's altar (ui/mobileAltar.ts) stands
 * its artifacts and numbers on them.
 */
export const ALTRART2 = {
  file: "altrart2.pcx",
  w: 601,
  h: 595,
  parts: { slot: { x: 314, y: 51, w: 45, h: 45 }, worth: { x: 312, y: 98, w: 49, h: 18 }, value: { x: 41, y: 467, w: 68, h: 19 } },
} as const satisfies WindowPicture;

/** ALTARMON.PCX, the altar's creature page (601 x 595): the slider's box and the box of an experience number. */
export const ALTARMON = {
  file: "altarmon.pcx",
  w: 601,
  h: 595,
  parts: { sliderBox: { x: 228, y: 477, w: 142, h: 19 }, value: { x: 33, y: 467, w: 69, h: 19 } },
} as const satisfies WindowPicture;

/**
 * APHLFTBK.PCX, the Hill Fort (652 x 348): the hero's portrait box, one stack's column (its picture's box, the two
 * price lines and the button's box between the gold knots) and one total's box on the blue band. The desktop draws
 * the whole picture; the upright phone (ui/markets.ts hillFortWindow) stands each piece where it lays it out.
 */
export const APHLFTBK = {
  file: "aphlftbk.pcx",
  w: 652,
  h: 348,
  parts: { portrait: { x: 24, y: 47, w: 70, h: 89 }, column: { x: 101, y: 47, w: 70, h: 165 }, total: { x: 98, y: 228, w: 76, h: 34 } },
} as const satisfies WindowPicture;

/**
 * TPRANK.PCX, the Thieves' Guild (800 x 600, in the player's colour): a ranking's name box (nine, 32 apart) and one of
 * its places' boxes; the best hero's, personality's and best monster's boxes of the foot. The upright phone's guild
 * (ui/thievesGuild.ts) stands its rankings and players' lines on them.
 */
export const TPRANK = {
  file: "tprank.pcx",
  w: 800,
  h: 600,
  parts: {
    name: { x: 23, y: 38, w: 225, h: 27 },
    place: { x: 253, y: 38, w: 61, h: 27 },
    hero: { x: 23, y: 363, w: 225, h: 78 },
    personality: { x: 23, y: 444, w: 225, h: 29 },
    monster: { x: 23, y: 476, w: 225, h: 66 },
  },
} as const satisfies WindowPicture;

/**
 * LVLUPBKG.PCX, the level-up window (385 x 470, in the player's colour; its rim is the windows' rim, `windowRim`): the
 * title's strip and the two under the portrait and the primary skill (the same strip, 341 x 26), the portrait's box,
 * the primary skill's box, a medal of the two beside the portrait, the OK button's black recess. The
 * desktop draws the whole picture; the phone's window (ui/levelUpCard.ts) stands on these.
 */
export const LVLUPBKG = {
  file: "lvlupbkg.pcx",
  w: 385,
  h: 470,
  parts: {
    strip: { x: 22, y: 21, w: 341, h: 25 },
    portrait: { x: 166, y: 60, w: 67, h: 75 },
    primary: { x: 171, y: 188, w: 47, h: 47 },
    medal: { x: 58, y: 60, w: 68, h: 75 },
    okBox: { x: 294, y: 410, w: 68, h: 36 },
  },
} as const satisfies WindowPicture;

/**
 * GARRISON.PCX, the garrison window (549 x 396, in the player's colour): its band of two rows on the blue, cut as the
 * band's left end, one place's column (a cell of each row, the gold filigree between; places 62 apart, stacks at 3, 11
 * and 2, 107 in it) and its right end. The desktop draws the whole picture; upright (ui/joiners.ts) the band is seven
 * columns between its ends, without the crest's and hero's places (2026-11-03: "7 stacks, no hero spot").
 */
export const GARRISON = {
  file: "garrison.pcx",
  w: 549,
  h: 396,
  parts: {
    bandLeft: { x: 18, y: 116, w: 9, h: 180 },
    bandColumn: { x: 89, y: 116, w: 62, h: 180 },
    bandRight: { x: 525, y: 116, w: 9, h: 180 },
  },
} as const satisfies WindowPicture;

/**
 * SKTRNBK.PCX, the Skeleton Transformer (600 x 485, in the player's colour): a half's title strip and words box, a
 * stack's place and the box its count stands in. The upright phone (ui/markets.ts transformerWindow) puts the two halves
 * one over the other on them.
 */
export const SKTRNBK = {
  file: "sktrnbk.pcx",
  w: 600,
  h: 485,
  parts: {
    title: { x: 24, y: 20, w: 260, h: 21 },
    words: { x: 24, y: 53, w: 260, h: 46 },
    slot: { x: 44, y: 108, w: 61, h: 67 },
    count: { x: 40, y: 177, w: 69, h: 19 },
  },
} as const satisfies WindowPicture;
