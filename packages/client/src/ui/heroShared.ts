// The hero screen's pieces that open windows, shared by both its drawings (ui/heroScreen.ts, ui/mobileHero.ts) and the
// windows that show a hero's army or specialty (the exchange, the Hill Fort, the setup): the army's clicks, the
// combination questions, the dismiss question, the specialty texts.
import { has, lang, said, fallback, fmt, type Text, NONE } from "../i18n/index.ts";
import { specialtyTexts } from "../i18n/names.ts";
import { COMBOS, HERO_INFO, type Hero, assemblable } from "@heroes/core";
import { artifactText } from "./artifactText.ts";
import { parseTxt } from "@heroes/formats";
import { loadDef, fetchRes } from "../assets.ts";
import { type Modals } from "./modals.ts";
import { YES_NO, messageBox } from "./dialogs.ts";
import { splitWindow } from "./split.ts";
import { ArmyClicks } from "./armyClicks.ts";
import { type StackWindowOptions, askedDismiss, stackWindow } from "./stackWindow.ts";
import { gameTexts } from "./highScores.ts";
import { englishLine } from "./gameText.ts";
import { stackInfo } from "./stackBreakdown.ts";
import { type HeroScreenOptions } from "./heroModel.ts";

/** HEROSPEC.TXT: two header lines, then per hero: short name, long name, description (tab separated). */
let specTable: Promise<Text[][]> | null = null;
let specLang = "";
export function specialties(): Promise<Text[][]> {
  if (specLang !== lang()) (specTable = null), (specLang = lang());
  specTable ??= Promise.all([
    fetchRes("herospec.txt")
      .then((b) => parseTxt(b).slice(2))
      .catch(() => [] as string[][]),
    hotaTexts(),
  ]).then(([rows, hota]) => {
    // HotA's own heroes are past the original's table: their name, tooltip and description from
    // the HotA mod's English texts (hero.hota.<town>.<key>.specialty.*).
    for (const [id, info] of Object.entries(HERO_INFO)) {
      if (rows[Number(id)]?.[0]) continue;
      const base = Object.keys(hota).find((k) => k.endsWith(`.${info.key}.specialty.name`))?.replace(/\.name$/, "");
      if (base) rows[Number(id)] = [hota[`${base}.name`] ?? "", hota[`${base}.tooltip`] ?? "", hota[`${base}.description`] ?? ""];
    }
    // A language with the packs' names (languages.ts): their name, tooltip and description of each hero's specialty.
    const l = lang();
    if (has(l, "names")) {
      for (const id of Object.keys(HERO_INFO)) {
        const t = specialtyTexts(Number(id), l);
        if (t) rows[Number(id)] = [t[0] || rows[Number(id)]?.[0] || "", t[1] || rows[Number(id)]?.[1] || "", t[2] || rows[Number(id)]?.[2] || ""];
      }
    }
    // (In a language with the packs' names their words; English where neither has them.)
    return rows as Text[][];
  });
  return specTable;
}

/** The HotA mod's English texts (its translation file), or nothing without the mod. */
let hotaTable: Promise<Record<string, string>> | null = null;
export function hotaTexts(): Promise<Record<string, string>> {
  hotaTable ??= fetchRes("english.json")
    .then((b) => JSON.parse(new TextDecoder().decode(b).replace(/^\s*\/\/.*$/gm, "")) as Record<string, string>)
    .catch(() => ({}));
  return hotaTable;
}

/**
 * A hero's own army: a picked stack moves, swaps, merges or splits; picked again, its window (Dismiss; Upgrade where
 * the place offers one: the Hill Fort). The hero screen, the map's hero widget and the Hill Fort share it.
 */
export function heroArmyClicks(
  modals: Modals,
  player: number,
  o: Pick<HeroScreenOptions, "data" | "send" | "upgrade"> & { moraleLuck?: HeroScreenOptions["moraleLuck"] },
  hero: () => Hero,
  upgrade?: (slot: number) => StackWindowOptions["upgrade"],
): ArmyClicks {
  // A hero keeps at least one stack.
  const dismiss = (slot: number) => {
    const h = hero();
    return h.army.filter((x) => x).length > 1 ? () => o.send({ type: "dismissStack", hero: h.id, slot }) : undefined;
  };
  const info = (slot: number) => {
    const h = hero();
    const a = h.army[slot];
    const c = a && o.data.creatures[a.creature];
    return a && c ? { count: a.count, ...stackInfo(h, c, o.data, o.moraleLuck?.(h)) } : undefined;
  };
  const clicks: ArmyClicks = new ArmyClicks({
    info: (ref) => info(ref.slot),
    armies: () => [hero().army],
    dismiss: (ref) => askedDismiss(modals, player, dismiss(ref.slot)),
    move: (from, to, count) => o.send({ type: "transfer", heroes: [hero().id, hero().id], kind: "army", from: { who: 0, slot: from.slot }, to: { who: 0, slot: to.slot }, count }),
    split: (creature, left, right, minLeft, quick) => splitWindow(modals, player, o.data.creatures[creature], left, right, minLeft, quick),
    details: (ref) => {
      const h = hero();
      const a = h.army[ref.slot];
      const c = a && o.data.creatures[a.creature];
      if (!a || !c) return;
      void stackWindow(modals, player, c, {
        info: info(ref.slot)!,
        upgrade: upgrade ? upgrade(ref.slot) : o.upgrade?.(h, ref.slot),
        dismiss: dismiss(ref.slot),
      });
    },
  });
  return clicks;
}

/**
 * Combination questions on screen, or answered yes and not yet carried out, by hero and combination
 * (two screens, or one reopened before the state catches up, mustn't ask again).
 */
const asking = new Set<string>();

/** A combination the player just took apart: no offer to put it back together while its parts stay worn. */
export function noComboOffer(hero: number, combo: number) {
  asking.add(`${hero}:${combo}`);
}

/**
 * The question itself: GENRLTXT 732 (the parts are all here: assemble?) under the combination's own text, with its
 * picture (VCMI's showArtifactAssemblyDialog); true when it was put together.
 */
export async function askAssemble(modals: Modals, player: number, o: Pick<HeroScreenOptions, "data" | "send">, hero: () => Hero, combo: number): Promise<boolean> {
  const h = hero();
  const name = o.data.artifacts[combo]?.name ?? "artifact";
  const line = said(((await gameTexts()).general[732] || englishLine("genrltxt", 732)).replace("%s", name));
  const pic = (await loadDef("artifact.def").catch(() => null))?.get(0)?.[combo];
  const a = await messageBox(modals, fmt`${artifactText(o.data, combo, h)}\n\n${line}`, player, {
    buttons: YES_NO,
    components: pic ? [{ texture: pic.texture, caption: NONE }] : undefined,
  });
  // (Still all worn: the state may have moved on while the question was up.)
  const now = hero();
  if (a !== "yes" || now.id !== h.id || !assemblable(now).includes(combo)) return false;
  o.send({ type: "assemble", hero: h.id, artifact: combo });
  return true;
}

/** The combination this worn part could be put into right now (every part worn), if any. */
export const assemblesInto = (h: Hero, art: number): number | undefined => assemblable(h).find((combo) => COMBOS[combo]?.includes(art));

/** All the parts of a combination worn: offers to put it together (once per hero and combination while the screen is open). */
export function comboOffers(modals: Modals, player: number, o: HeroScreenOptions, hero: () => Hero): () => Promise<void> {
  const asked = new Set<string>();
  return async () => {
    const h = hero();
    const can = assemblable(h);
    for (const key of asking) if (key.startsWith(`${h.id}:`) && !can.includes(Number(key.slice(key.indexOf(":") + 1)))) asking.delete(key);
    for (const combo of can) {
      const key = `${h.id}:${combo}`;
      if (asked.has(key) || asking.has(key)) continue;
      asked.add(key);
      asking.add(key);
      try {
        if (!(await askAssemble(modals, player, o, hero, combo))) asking.delete(key);
      } catch (e) {
        asking.delete(key);
        throw e;
      }
    }
  };
}

/** Asks before a hero is dismissed (GENRLTXT 22, the original's question). */
export async function confirmDismiss(modals: Modals, player: number, h: Hero): Promise<boolean> {
  const question = (await gameTexts()).general[22] || fallback(`Are you sure you want to dismiss ${h.name}?`);
  const answer = await messageBox(modals, question, player, { buttons: YES_NO });
  return answer === "yes";
}
