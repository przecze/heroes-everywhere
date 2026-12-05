// A campaign's scenario screen (the region map, the campaign's and the scenario's text, the bonus, the difficulty, Begin and
// Back; on phones a page of its own), opened from the set screen in campaign/page.ts, which it reaches through CampaignPage.
import { PICKED } from "../ui/blocks/palette.ts";
import { phoneSized } from "../ui/screen.ts";
import { barButton, bigText, contentArea, openPage, pageColumn, pageSize, scrollList } from "../ui/mobilePage.ts";
import { CAMPAIGN_INTRO, CAMPAIGN_REGIONS, TOWNS, type CampaignStart, campaignBonusBuilding, campaignMapRef, readCampaign, setPiecesBefore, trimCarried } from "@heroes/core";
import { CAMPAIGN_BONUS_PICTURES } from "../../../vcmi-data/src/campaignBonusPictures.ts";
import { type CampaignBonus, type H3Map, parseH3m } from "@heroes/formats";
import { type Application, Container, Graphics, Rectangle, Sprite, type Texture } from "pixi.js";
import { GSELPOP1, tiledPart } from "../ui/blocks/windowParts.ts";
import { panelBack, panelBox } from "../ui/blocks/menuBlocks.ts";
import { creaturePortrait, fetchRes, heroPortrait, loadDef, loadImage, loadPng } from "../assets.ts";
import { WHITE, YELLOW } from "../text.ts";
import { fullVideo, prologue } from "../ui/prologue.ts";
import { DefButton, helpRow, hoverHelp, label, loadButtonHelp } from "../ui/kit.ts";
import { Modals } from "../ui/modals.ts";
import { loadData } from "../gameData.ts";
import { resolveText } from "../ui/gameText.ts";
import { en, tr, said, type Text } from "../i18n/index.ts";
import { loadProgress, saveProgress, startNext } from "./session.ts";

/** The campaign page as its scenario screen sees it (page.ts owns it). */
export interface CampaignPage {
  app: Application;
  modals: Modals;
  root: Container;
  /** The screen's keys (Enter begins, Escape goes back, Left / Right the difficulty); set by the scenario screen. */
  keys: ((key: string) => boolean) | null;
  /** Back to the set's screen. */
  showSet: () => Promise<void>;
  surrounded: (bg: Texture, own?: boolean) => Container;
}

/** The scenario screen for one campaign. */
export async function showCampaign(cp: CampaignPage, file: string) {
  const c = readCampaign(await fetchRes(`${file}.h3c`));
  const progress = loadProgress()[file] ?? { file, conquered: [], carried: [], difficulty: 1 };
  if (progress.finished) Object.assign(progress, { conquered: [], carried: [], pools: {}, heroes: [], last: undefined, finished: false, vars: undefined, run: undefined });
  cp.root.removeChildren().forEach((ch) => ch.destroy({ children: true }));
  const region = CAMPAIGN_REGIONS[c.region];
  const playable = c.scenarios.map((sc, i) => !!sc.mapName && !progress.conquered.includes(i) && sc.requires.every((r) => progress.conquered.includes(r)));
  let chosen = playable.findIndex((x) => x);
  let bonus = 0;
  // The campaign's own difficulty unless the player may pick (then the last choice).
  let difficulty = c.difficultyChosenByPlayer ? (progress.difficulty ?? 1) : (c.scenarios[Math.max(0, chosen)]?.difficulty ?? 1);
  // Scenario names from the maps themselves.
  // (And their sizes and teams, for the card's size icon and flags.)
  const heads = c.maps.map((m) => {
    try {
      return m ? parseH3m(m) : undefined;
    } catch {
      return undefined;
    }
  });
  const mapNames = heads.map((h) => said(h?.name));
  const map = new Container();
  const panel = new Container();
  cp.root.addChild(map, panel);

  const regionImage = (i: number, kind: 0 | 1 | 2) => {
    const d = region.desc[i];
    const colors = [[""], ["R", "B", "N", "G", "O", "V", "T", "P"], ["Re", "Bl", "Br", "Gr", "Or", "Vi", "Te", "Pi"]][region.colorSuffixLength] ?? [""];
    const color = colors[c.scenarios[i].regionColor] ?? colors[0] ?? "";
    const suffix = (region.suffix ?? ["En", "Se", "Co"])[kind];
    return `${region.prefix}${d.infix}_${suffix}${color}`;
  };
  const drawMap = async () => {
    map.removeChildren().forEach((ch) => ch.destroy({ children: true }));
    const bg = await tex(region.background ?? `${region.prefix}_BG`);
    if (bg) map.addChild(new Sprite(bg));
    for (const [i, d] of region.desc.entries()) {
      if (!c.scenarios[i]?.mapName) continue;
      const conquered = progress.conquered.includes(i);
      if (!conquered && !playable[i]) continue;
      const t = await tex(regionImage(i, conquered ? 2 : i === chosen ? 1 : 0));
      if (!t) continue;
      const sp = new Sprite(t);
      sp.position.set(d.x, d.y);
      if (playable[i]) {
        sp.eventMode = "static";
        sp.cursor = "pointer";
        sp.on("pointertap", () => {
          chosen = i;
          bonus = 0;
          void drawMap();
          void drawPanel();
        });
      }
      map.addChild(sp);
    }
  };

  const bonusIcon = async (b: CampaignBonus): Promise<{ texture: Texture | null; text: string }> => {
    const frame = async (def: string, i: number) => (await loadDef(def).catch(() => null))?.get(0)?.[i]?.texture ?? null;
    const { texture, text } = await bonusIconOurs(b, frame);
    return { texture, text: (await originalBonusText(b, heads[chosen])) ?? text };
  };
  const bonusIconOurs = async (b: CampaignBonus, frame: (def: string, i: number) => Promise<Texture | null>): Promise<{ texture: Texture | null; text: string }> => {
    switch (b.type) {
      case "spell":
        return { texture: await frame("spellbon.def", b.spell), text: tr("Start with a spell") };
      case "scroll":
        return { texture: await frame("spellbon.def", b.spell), text: tr("Start with a spell scroll") };
      case "creatures":
        // (HotA's creatures aren't in TWCRPORT: their own portraits.)
        return { texture: (await frame("twcrport.def", b.creature + 2)) ?? (await creaturePortrait({ id: b.creature }, "large").catch(() => null)), text: tr("Start with %1 creatures", b.amount) };
      case "artifact":
        return { texture: (await frame("artifbon.def", b.artifact)) ?? (await frame("artifact.def", b.artifact)), text: tr("Start with an artifact") };
      case "primary":
        return { texture: await frame("pskilbon.def", b.amounts.indexOf(Math.max(...b.amounts))), text: tr("Start with +%1 to primary skills", b.amounts.join("/")) };
      case "secondary":
        return { texture: await frame("sskilbon.def", b.skill * 3 + b.mastery - 1), text: tr("Start with a secondary skill") };
      case "resource":
        return { texture: await frame("bores.def", b.resource === 0xfd ? 7 : b.resource === 0xfe ? 8 : b.resource), text: tr("Start with %1 extra resources", b.amount) };
      case "building": {
        // The town's own BO* picture of the building (VCMI's structures' campaignBonus), the faction the player's town's.
        const at = heads[chosen] ? campaignBonusBuilding(heads[chosen]!, b) : undefined;
        const key = at ? TOWNS[at.subid]?.buildings[at.id]?.key : undefined;
        const pic = at && key ? CAMPAIGN_BONUS_PICTURES[TOWNS[at.subid]!.faction]?.[key] : undefined;
        return { texture: pic ? await tex(pic) : null, text: tr("Start with a building") };
      }
      case "hero":
        return { texture: b.hero >= 0 ? await heroPortrait(b.hero, "large").catch(() => null) : await loadImage("hpsrand.pcx").catch(() => null), text: tr("Start with this hero") };
      case "previousHeroes":
        return { texture: await frame("crest58.def", b.player), text: tr("Heroes from an earlier scenario") };
    }
  };

  /**
   * Phones: the panel's small text is unreadable, so beside the region map go the scenario's name
   * and big buttons; the briefing (descriptions, bonuses, difficulty) is a page of its own.
   */
  const drawPhonePanel = async () => {
    panel.removeChildren().forEach((ch) => ch.destroy({ children: true }));
    const sc = c.scenarios[chosen];
    // In CAMPBRF's place, the menus' blue window (menuBlocks' panelBack) with its recessed boxes (panelBox), the
    // original's Begin and Back (CBBEGIB, CBCANCB) half as big again for a finger; without the pictures, dark boxes.
    const [x0, y0, pw, ph] = [456, 6, 338, 588];
    const back = new Container();
    panel.addChild(back);
    back.addChild(Object.assign(panelBack(pw, ph), { x: x0, y: y0 }));
    const box = (x: number, y: number, w: number, h: number) => void back.addChild(Object.assign(panelBox(w, h), { x, y }));
    const x = x0 + 18;
    const w = pw - 36;
    const name = bigText(sc ? (mapNames[chosen] ?? said(sc.mapName.replace(/\.h3m$/i, ""))) : said(c.name), "bigfont", YELLOW, 1.5, { wrap: w });
    name.position.set(x, y0 + 22);
    box(x0 + 10, y0 + 14, pw - 20, name.height + 16);
    const say = bigText(tr("Tap a region on the map to pick a scenario."), "medfont", WHITE, 1.5, { wrap: w });
    say.position.set(x, y0 + 22 + name.height + 22);
    box(x0 + 10, say.y - 8, pw - 20, say.height + 16);
    panel.addChild(name, say);
    const K = 1.5;
    const start = new DefButton("cbbegib.def", 0, 0);
    start.label = "button: Begin";
    start.disabled = !sc;
    start.onClick = () => void begin();
    const cancel = new DefButton("cbcancb.def", 0, 0);
    cancel.label = "button: Back";
    cancel.onClick = () => void cp.showSet();
    let by = y0 + ph - 14;
    for (const b of [cancel, start]) {
      b.scale.set(K);
      by -= 40 * K;
      b.position.set(x0 + Math.round((pw - 146 * K) / 2), by);
      by -= 8;
      panel.addChild(b);
    }
    // The briefing and the bonus (their own page: the panel's small text is unreadable on a phone).
    const brief = await barButton(tr(en("Briefing and bonus")), 146 * K, 52, () => void briefing());
    brief.position.set(x0 + Math.round((pw - 146 * K) / 2), by - 52);
    panel.addChild(brief);
  };
  const briefing = async () => {
    const sc = c.scenarios[chosen];
    const page = await openPage(cp.modals, { draw: () => draw() });
    const draw = async () => {
      // The original's BEGIN and BACK (CBBEGIB, CBCANCB), as on the campaign screen beside it.
      const parts = await pageColumn(said(c.name), { buttons: [["Begin", () => (page.close(), void begin()), !!sc, "cbbegib.def"], ["Back", () => page.close(), true, "cbcancb.def"]] });
      const area = contentArea();
      const content = new Container();
      let y = 0;
      const say = (t: Text, color: readonly [number, number, number], gap = 10) => {
        if (!t) return;
        const l = bigText(t, "medfont", color, 1.5, { wrap: area.w });
        l.y = y;
        content.addChild(l);
        y += l.height + gap;
      };
      say(tr("Campaign"), YELLOW, 4);
      say(said(c.description), WHITE, 18);
      if (sc) {
        say(mapNames[chosen] ?? said(sc.mapName.replace(/\.h3m$/i, "")), YELLOW, 4);
        say(said(sc.regionText), WHITE, 18);
        if (sc.bonuses.length) say(tr("Choose a bonus:"), YELLOW, 8);
        for (const [i, b] of sc.bonuses.entries()) {
          const { texture, text: hint } = await bonusIcon(b);
          const card = new Container();
          card.y = y;
          // On the menus' recessed box (menuBlocks' panelBox), the chosen one framed in yellow as the original's.
          card.addChild(panelBox(area.w, 76));
          if (i === bonus) card.addChild(new Graphics().rect(0, 0, area.w, 76).stroke({ color: PICKED, width: 3 }));
          if (texture) {
            const k = Math.min(1, 64 / texture.height, 58 / texture.width);
            card.addChild(Object.assign(new Sprite(texture), { x: 6, y: 6, scale: { x: k, y: k } }));
          }
          card.addChild(Object.assign(bigText(said(hint), "medfont", WHITE, 1.5, { w: area.w - 90 }), { x: 80, y: 22 }));
          card.eventMode = "static";
          card.cursor = "pointer";
          card.on("pointertap", () => !list.moved() && ((bonus = i), void draw()));
          content.addChild(card);
          y += 84;
        }
      }
      if (c.difficultyChosenByPlayer) {
        say(tr("Difficulty"), YELLOW, 8);
        // The original's five chess pieces (GSPBUT3-7), the chosen one pressed, as the New Game card's.
        const K = Math.min(1.5, area.w / (5 * 34));
        for (let i = 0; i < 5; i++) {
          const b = new DefButton(`gspbut${i + 3}.def`, i * 34 * K, y, -1, i === difficulty ? [1, 1, 2, 3] : [0, 1, 2, 3]);
          b.scale.set(K);
          b.label = `button: ${["Easy", "Normal", "Hard", "Expert", "Impossible"][i]}`;
          b.onClick = () => ((difficulty = i), void draw());
          content.addChild(b);
        }
        y += 32 * K + 12;
      }
      const list = scrollList(content, area);
      // The whole briefing on the menus' blue marble (CAMPBRF's, GSELPOP1's ground), title and buttons too, not brown
      // bands round a blue middle (2026-10-26: "colors mixed blue brown, we sure?"); the bonuses in their recessed boxes.
      const { w: pw, h: ph } = pageSize();
      const ground = await tiledPart(GSELPOP1, "ground", -1, pw, ph);
      if (ground) parts.addChildAt(ground, 0);
      parts.addChild(list.view);
      page.setContent(parts);
    };
    await draw();
    await page.show();
  };

  const drawPanel = async () => {
    if (phoneSized()) return drawPhonePanel();
    panel.removeChildren().forEach((ch) => ch.destroy({ children: true }));
    const brf = await loadImage("campbrf.pcx");
    panel.addChild(Object.assign(new Sprite(brf), { x: 456, y: 6 }));
    const text = (t: Text, x: number, y: number, font: "bigfont" | "smalfont" | "medfont", color: readonly [number, number, number] = WHITE, w = 286) => {
      const l = label(t, font, color, "left", w);
      l.position.set(x, y);
      panel.addChild(l);
      return l;
    };
    text(said(c.name), 481, 28, "bigfont", YELLOW);
    text(tr("Campaign Description"), 481, 63, "smalfont", YELLOW);
    text(wrap(c.description, 50, 8), 480, 86, "smalfont");
    const sc = c.scenarios[chosen];
    if (sc) {
      text(mapNames[chosen] ?? said(sc.mapName.replace(/\.h3m$/i, "")), 481, 219, "bigfont", YELLOW);
      // The scenario's size (SCNRMPSZ) in the corner, as VCMI's CBonusSelection.
      const head = heads[chosen];
      const sizeFrame = head ? ({ 36: 0, 72: 1, 108: 2, 144: 3 } as Record<number, number>)[head.size] ?? 4 : -1;
      const sz = sizeFrame >= 0 ? (await loadDef("scnrmpsz.def")).get(0)?.[sizeFrame] : undefined;
      if (sz) panel.addChild(Object.assign(new Sprite(sz.texture), { x: 735, y: 26 }));
      text(tr("Scenario Description"), 481, 253, "smalfont", YELLOW);
      text(wrap(sc.regionText, 50, 8), 480, 276, "smalfont");
      if (sc.bonuses.length) text(tr("Choose a bonus:"), 475, 432, "smalfont");
      for (const [i, b] of sc.bonuses.entries()) {
        const box = new Container();
        box.position.set(475 + i * 68, 455);
        const { texture, text: hint_ } = await bonusIcon(b);
        box.addChild(new Graphics().rect(0, 0, 60, 66).fill({ color: 0, alpha: 0.4 }));
        if (texture) {
          const s = new Sprite(texture);
          s.width = Math.min(58, s.width);
          s.height = Math.min(64, s.height);
          s.position.set(1, 1);
          box.addChild(s);
        }
        if (i === bonus) box.addChild(new Graphics().rect(0, 0, 60, 66).stroke({ color: PICKED, width: 2 }));
        box.eventMode = "static";
        box.cursor = "pointer";
        box.on("pointertap", () => {
          bonus = i;
          void drawPanel();
        });
        box.on("pointerover", () => hint(said(hint_)));
        box.on("pointerout", () => hint(said("")));
        panel.addChild(box);
      }
    }
    // Allies and enemies (VCMI's CFlagBox at 486, 407); a bonus's words there while the mouse is on it.
    const flagBox = new Container();
    const head = heads[chosen];
    if (head) {
      const flags = (await loadDef("itgflags.def")).get(0) ?? [];
      const me = Math.max(0, head.players.findIndex((p) => p.canHuman));
      const active = head.players.map((p, i) => (p.canHuman || p.canComputer ? i : -1)).filter((i) => i >= 0 && i !== me);
      const team = head.players[me]?.team;
      const allies = active.filter((i) => team !== undefined && head.players[i].team === team);
      const enemies = active.filter((i) => !allies.includes(i));
      for (const [x, title, who] of [[486, "Allies:", [me, ...allies]], [619, "Enemies:", enemies]] as const) {
        const t = label(said(title), "smalfont", YELLOW);
        t.position.set(x, 407);
        flagBox.addChild(t);
        who.forEach((p, k) => {
          const f = flags[p];
          if (f) flagBox.addChild(Object.assign(new Sprite(f.texture), { x: x + t.width + 4 + 12 * k, y: 407 }));
        });
      }
    }
    panel.addChild(flagBox);
    const status = text(said(""), 486, 407, "smalfont");
    status.visible = false;
    const hint = (t: Text) => {
      status.value = t;
      status.visible = !!t;
      flagBox.visible = !t;
    };
    // Difficulty: the current one's icon; arrows when the campaign lets the player choose.
    const diffLabel = label(tr("Difficulty"), "medfont", WHITE, "center", 100);
    diffLabel.position.set(724 - 50, 432);
    panel.addChild(diffLabel);
    const diffIcon = (await loadDef(`gspbut${difficulty + 3}.def`)).get(0)?.[0];
    if (diffIcon) {
      // A right-click on it says what the level means (HELP.TXT 24-28, VCMI's difficultyIconAreas).
      await loadButtonHelp().catch(() => {});
      const icon = Object.assign(new Sprite(diffIcon.texture), { x: 709, y: 455, eventMode: "static" as const });
      const row = helpRow(24 + difficulty);
      if (row) hoverHelp(icon, () => row);
      panel.addChild(icon);
    }
    if (c.difficultyChosenByPlayer) {
      const less = new DefButton("scnrblf.def", 694, 508);
      less.onClick = () => ((difficulty = Math.max(0, difficulty - 1)), void drawPanel());
      const more = new DefButton("scnrbrt.def", 738, 508);
      more.onClick = () => ((difficulty = Math.min(4, difficulty + 1)), void drawPanel());
      panel.addChild(less, more);
    }
    const start = new DefButton("cbbegib.def", 475, 536);
    start.disabled = !sc;
    start.onClick = () => void begin();
    const back = new DefButton("cbcancb.def", 624, 536);
    back.onClick = () => void cp.showSet();
    panel.addChild(start, back);
    cp.keys = (k) => {
      if (k === "Enter" && !start.disabled) return (void begin(), true);
      if (k === "Escape") return (void cp.showSet(), true);
      if (!c.difficultyChosenByPlayer || (k !== "ArrowLeft" && k !== "ArrowRight")) return false;
      difficulty = Math.max(0, Math.min(4, difficulty + (k === "ArrowLeft" ? -1 : 1)));
      return (void drawPanel(), true);
    };
  };

  const begin = async () => {
    const sc = c.scenarios[chosen];
    if (!sc) return;
    // A campaign's own intro before its first scenario, then the scenario's prologue: its video, music and scrolling text.
    if (!progress.conquered.length && CAMPAIGN_INTRO[file]) await fullVideo(cp.modals, CAMPAIGN_INTRO[file]);
    if (sc.prologue) await prologue(cp.modals, sc.prologue);
    const b = sc.bonuses[bonus];
    // The heroes come from the scenario won last, or the one the bonus names; the scenario's own
    // travel options say what of them comes along (VCMI's CGameStateCampaign). Dragon Slayer's
    // third scenario takes no creatures, as VCMI's special case.
    const source = b?.type === "previousHeroes" ? b.scenario : progress.last;
    const pool = source === undefined ? progress.carried : (progress.pools?.[source] ?? (source === progress.last ? progress.carried : []));
    const slayerThird = file === "slayer" && progress.conquered.length === 2;
    const start: CampaignStart = { carried: trimCarried(pool, sc, slayerThird), byType: trimCarried(progress.heroes ?? progress.carried, sc, slayerThird), bonus: b, ...(progress.vars ? { vars: progress.vars } : {}), setPieces: setPiecesBefore(c, chosen) };
    saveProgress({ ...progress, current: chosen, bonus, difficulty });
    startNext({ ref: campaignMapRef(file, chosen), start, difficulty });
    location.hash = "#map";
  };

  await drawMap();
  await drawPanel();
  // Around it, the screen as drawn (the region map and the blue panel beside it): the map picture alone is black
  // where CAMPBRF goes, and that black came back mirrored above and below the panel.
  // (A render of the whole screen, not a picture cut into parts: windowParts has nothing to do with it.)
  const screen = new Rectangle(0, 0, 800, 600);
  if (!cp.root.destroyed) cp.root.addChildAt(cp.surrounded(cp.app.renderer.generateTexture({ target: cp.root, frame: screen }), true), 0);
}

export const tex = (name: string): Promise<Texture | null> =>
  name.includes("/")
    ? loadPng(`${name.toLowerCase()}.png`, true).catch(() => null)
    : // (HotA's own campaign pictures are PNGs in its mod.)
      loadImage(`${name.toLowerCase()}.pcx`).catch(() => loadPng(`${name.toLowerCase()}.png`).catch(() => null));

/** The texts carry the original's line breaks: keep paragraphs, let the label wrap the rest. */
export function wrap(text: string, _width: number, _lines: number): Text {
  return said(text
    .replace(/\r/g, "")
    .split(/\n\s*\n/)
    .map((p) => p.replace(/\s*\n\s*/g, " ").trim())
    .join("\n\n"));
}

/**
 * A campaign bonus's words as the original's (VCMI's CBonusSelection, GENRLTXT 715-722): "Start with %s",
 * "Start with a scroll of %s", "Start with %d %s", "Start with %s %s", "Start with a random hero"; null
 * without the game files (ours then).
 */
export async function originalBonusText(b: CampaignBonus, map?: H3Map): Promise<string | null> {
  const data = await loadData().catch(() => null);
  if (!data) return null;
  const g = (id: number, ...args: (string | number)[]) => resolveText({ file: "genrltxt", id, args });
  const spell = (id: number) => data.spells?.find((x) => x.id === id)?.name ?? "";
  switch (b.type) {
    case "spell":
      return g(715, spell(b.spell));
    case "scroll":
      return g(716, spell(b.spell));
    case "creatures":
      return g(717, b.amount, data.creatures[b.creature]?.plural ?? "");
    case "artifact":
      return g(715, data.artifacts[b.artifact]?.name ?? "");
    case "secondary": {
      const level = (await resolveText({ file: "skilllev", id: b.mastery - 1 }))?.trim() ?? "";
      const skill = (await resolveText({ file: "sstraits", id: b.skill }))?.trim() ?? "";
      return g(718, level, skill);
    }
    case "resource": {
      const name = b.resource === 0xfd ? await g(721) : b.resource === 0xfe ? await g(722) : (await resolveText({ file: "restypes", id: b.resource }))?.trim();
      return name ? g(717, b.amount, name) : null;
    }
    case "hero":
      return b.hero < 0 ? g(720) : g(715, data.heroNames[b.hero] ?? "");
    case "building": {
      // "Start with %s" and the building's name in the game's words (VCMI's CBonusSelection).
      const at = map ? campaignBonusBuilding(map, b) : undefined;
      const name = at ? data.townTexts?.names[at.subid]?.[at.id] || TOWNS[at.subid]?.buildings[at.id]?.name : undefined;
      return name ? g(715, name) : null;
    }
    default:
      return null;
  }
}
