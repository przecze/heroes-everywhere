// The original hero screen (HEROSCR4), laid out like the game (positions from VCMI's CHeroWindow).
import type { PadBinding } from "../pad/index.ts";
import { heroPortraitHold } from "./heroPortraitHold.ts";
import { BOXES, HEAD, SKILLS_PART, heroHead, heroSkills } from "./blocks/heroBlocks.ts";
import { said, fallback, fmt, type Text, NONE, tr } from "../i18n/index.ts";
import { type ArtifactRef, type Hero, COMBOS, LOCKED, SLOT } from "@heroes/core";
import { Container, Graphics, Sprite, Texture } from "pixi.js";
import { artifactText } from "./artifactText.ts";
import { loadDef, heroPortrait } from "../assets.ts";
import { WHITE } from "../text.ts";
import { redraws } from "./redraw.ts";
import { extra } from "../settings.ts";
import { HEROSCR4, partTexture } from "./blocks/windowParts.ts";
import { DefButton, FingerArea, blankButton, dragSource, label, slotAt } from "./kit.ts";
import { loadImagePlayer } from "../playerImage.ts";
import { type Modals } from "./modals.ts";
import { YES_NO, textPopup, messageBox, explain } from "./dialogs.ts";
import { ArtifactHand, type HandPlace } from "./artifactHand.ts";
import { setPopupPlayer } from "./creatureInfo.ts";
import { StackGrid } from "./blocks/stackGrid.ts";
import { gameTexts } from "./highScores.ts";
import { resolveText, heroClassName, englishLine } from "./gameText.ts";
import { phoneSized } from "./screen.ts";
import { mobileHeroScreen } from "./mobileHero.ts";
import { ARTS, type HeroScreenOptions, SLOT_POS, dismissable, hasTactics, heroSends } from "./heroModel.ts";
import { askAssemble, assemblesInto, comboOffers, confirmDismiss, heroArmyClicks, noComboOffer } from "./heroShared.ts";

/** The backpack button's picture: the Endless Bag of Gold's (ARTIFACT.DEF 116), a bag. */
const BAG_ICON = 116;

export async function heroScreen(modals: Modals, player: number, o: HeroScreenOptions): Promise<void> {
  // Phones get a screen of their own, laid out for big text and fingers.
  if (phoneSized()) return mobileHeroScreen(modals, player, o);
  setPopupPlayer(player);
  const win = new Container();
  win.addChild(new Sprite(await loadImagePlayer("heroscr4.pcx", player)));
  // The player's flag over the column of heroes (CREST58, VCMI's banner at 606,8).
  const crest = (await loadDef("crest58.def").catch(() => null))?.get(0)?.[Math.max(0, player)];
  if (crest) win.addChild(Object.assign(new Sprite(crest.texture), { x: 606, y: 8 }));
  const shown = new Container();
  win.addChild(shown);
  const status = label(said(""), "smalfont", WHITE, "center", 660);
  status.position.set(7, 562);
  status.label = "status bar: hover line";
  win.addChild(status);
  const arts = await loadDef("artifact.def");
  // The hero shown: the one opened, or another picked from the column on the right.
  let current = o.hero().id;
  const hero = (): Hero => o.heroes?.().find((x) => x.id === current) ?? o.hero();
  const sends = heroSends(o);
  /** An artifact picked up (the cursor, with a mouse): a click puts it down (ArtifactHand). */
  const hand: ArtifactHand = new ArtifactHand({
    heroes: () => [hero()],
    artifacts: o.data.artifacts,
    move: (from, to) => sends.equip(hero(), from, to),
    spellbook: () => o.spellbook?.(hero()),
    catapult: async () => void messageBox(modals, (await gameTexts()).general[312] || fallback("The Catapult must be equipped."), player),
    changed: () => void draw(),
  });
  /** The hero's own army: a picked stack moves, swaps, merges or splits; picked again, its window. */
  const army = heroArmyClicks(modals, player, o, hero);
  let bagScroll = 0;

  const draw = redraws(shown, async (layer) => {
    const h = hero();
    const add = (x: number, y: number, sp: Sprite | Container) => (sp.position.set(x, y), layer.addChild(sp));
    // The head: the same block every layout draws (the portrait's and the name's boxes, the name and the level
    // centred; a tap on the portrait its biography).
    const head = add(BOXES.portrait.x, BOXES.portrait.y, await heroHead(modals, player, h, HEAD.w));
    // The skills section: the same block every layout draws (HEROSCR4's boxes, the names, the values and their texts).
    add(SKILLS_PART.x, SKILLS_PART.y, await heroSkills(modals, player, h, o.moraleLuck(h), { hover: (t) => (status.value = said(t)) }));
    // The portrait: the hero's biography, the portrait over the name (a dialog on a tap, held on the right button).
    // (Its text is the head block's; here only the status bar's words: GENRLTXT 15 "%s the %s".)
    const bioHover = (await resolveText({ file: "genrltxt", id: 15, args: [h.name, await heroClassName(h.heroClass, h)] })) ?? said(h.name);
    head.eventMode = "static";
    head.on("pointerover", () => (status.value = bioHover)).on("pointerout", () => (status.value = said("")));
    // Army: the shared stack row (click a stack, then another place to move, swap or merge it, as in the original; or drag it there).
    const artSlots: { c: Container; ref: ArtifactRef & { bagAt?: number } }[] = [];
    const grid: StackGrid = new StackGrid(
      { size: "large", at: Array.from({ length: 7 }, (_, i) => [15 + 66 * i, 485] as const), count: "corner" },
      {
        creatures: o.data.creatures,
        clicks: army,
        changed: () => void draw(),
        drag: { layer: win, grids: () => [grid] },
      },
    );
    await grid.set(h.army);
    layer.addChild(grid);
    // Artifacts: the paper doll and five backpack places.
    const artPlace = (x: number, y: number, real: number, ref: ArtifactRef, bagAt?: number) => {
      const c = new Container();
      c.position.set(x, y);
      c.addChild(new Graphics().rect(0, 0, 44, 44).fill({ color: 0, alpha: 0.001 }));
      const hp: HandPlace = { who: 0, ...ref };
      // The artifact in hand is on the cursor: its place shows empty.
      const art = hand.hides(hp) ? -1 : real;
      // A slot taken by a combination artifact's part shows the lock (frame 145).
      const f = art >= 0 ? arts.get(0)?.[art] : art === LOCKED ? arts.get(0)?.[145] : undefined;
      // At its place in the 44x44 slot: ARTIFACT.DEF's frames are trimmed.
      if (f) c.addChild(Object.assign(new Sprite(f.texture), { x: f.x, y: f.y }));
      // The slots that take the artifact in hand (and, on a touch screen, the one picked) light up: ARTIFACT.DEF's frame 144.
      const lit = arts.get(0)?.[144];
      if (lit && ((ref.slot !== undefined && hand.takes(0, ref.slot)) || hand.framed(hp))) c.addChild(Object.assign(new Sprite(lit.texture), { x: lit.x, y: lit.y }));
      c.eventMode = "static";
      c.cursor = "pointer";
      c.on("pointerover", () => (status.value = art >= 0 ? (said(o.data.artifacts[art]?.name) ?? said("")) : said("")));
      const isWornCombo = () => art >= 0 && ref.slot !== undefined && !!COMBOS[art] && !!h.combos?.[ref.slot];
      // GENRLTXT 733 (take it apart?), under the artifact's own text; true if it was taken apart.
      const askDisassemble = (text: Text) =>
        gameTexts().then(async (g) => {
          const pic = arts.get(0)?.[art];
          const a = await messageBox(modals, fmt`${text}\n\n${g.general[733] || englishLine("genrltxt", 733)}`, player, {
            buttons: YES_NO,
            components: pic ? [{ texture: pic.texture, caption: NONE }] : undefined,
          });
          if (a === "yes") {
            // (Its parts are all worn again, but it was the player's own wish: no offer to put it back together.)
            noComboOffer(h.id, art);
            o.send({ type: "disassemble", hero: h.id, slot: ref.slot! });
          }
          return a === "yes";
        });
      c.on("pointerdown", (e) => {
        if (e.button !== 2 || art < 0) return;
        const text = artifactText(o.data, art, h, ref);
        // A worn combination can be taken apart from here.
        if (isWornCombo()) return void askDisassemble(text);
        // A worn part of a set that is all worn: the question to put it together again (the first one may have been
        // answered No; A player 2026-11-18: a right click on a part "should open the window to assemble it").
        const combo = ref.slot !== undefined ? assemblesInto(h, art) : undefined;
        if (combo !== undefined) void askAssemble(modals, player, o, hero, combo);
        else textPopup(text, player, e.global.x, e.global.y);
      });
      artSlots.push({ c, ref });
      // (Dragging is HD mod's way; the original's is the click to pick up and the click to put down.)
      const dragged = art >= 0 && !hand.held && ref.slot !== SLOT.SPELLBOOK && ref.slot !== SLOT.MACH4
        ? dragSource(c, win, (x, y) => {
            const to = slotAt(artSlots, x, y);
            hand.drop();
            if (to && (to.slot !== ref.slot || to.backpack !== ref.backpack)) o.send({ type: "equip", hero: h.id, from: ref, to: to.slot !== undefined ? to : { backpack: to.bagAt } });
            void draw();
          })
        : () => false;
      c.on("pointertap", (e) => {
        if (e.button !== 0 || dragged()) return;
        // Clicking a worn combination with an empty hand offers to take it apart; "No" picks it up as usual.
        if (!hand.held && isWornCombo()) {
          void askDisassemble(artifactText(o.data, art, h, ref)).then((done) => {
            if (!done) hand.click(hp, bagAt);
          });
          return;
        }
        hand.click(hp, bagAt);
      });
      artSlots.push({ c, ref: { ...ref, bagAt } });
      layer.addChild(c);
    };
    SLOT_POS.forEach(([x, y], slot) => artPlace(x + ARTS.x, y + ARTS.y, h.equipped?.[slot] ?? -1, { slot }));
    // The backpack: five places; with more, the arrows turn it round (VCMI's scrollBackpack, wrapping).
    const bag = hand.bag(0);
    bagScroll = bag.length > 5 ? ((bagScroll % bag.length) + bag.length) % bag.length : 0;
    for (let k = 0; k < 5; k++) {
      const i = bag.length > 5 ? (bagScroll + k) % bag.length : k;
      artPlace(403 + 46 * k + ARTS.x, 365 + ARTS.y, bag[i]?.art ?? -1, { backpack: bag[i]?.index }, i);
    }
    bagArrows(bag.length > 5);
  });

  let bagArrows = (_on: boolean) => {};
  await draw();
  const offerCombos = comboOffers(modals, player, o, hero);
  void offerCombos();
  const unlistenState = o.listen(() => {
    hand.check();
    void draw();
    void offerCombos();
  });
  // Leaving the screen lets go of an artifact in hand (it stays where it was).
  let unlisten = () => (hand.drop(), unlistenState());
  return new Promise((resolve) => {
    let close = () => {};
    const left = new DefButton("hsbtns3.def", 379 + ARTS.x, 364 + ARTS.y, player);
    left.onClick = () => ((bagScroll -= 1), void draw());
    const right = new DefButton("hsbtns5.def", 632 + ARTS.x, 364 + ARTS.y, player);
    right.onClick = () => ((bagScroll += 1), void draw());
    // Blocked while the backpack holds five or fewer (nothing to turn).
    bagArrows = (on) => ((left.disabled = !on), (right.disabled = !on));
    void draw();
    const quit = new DefButton("hsbtns.def", 609, 516, player);
    quit.onClick = () => (unlisten(), close(), resolve());
    win.addChild(left, right, quit);
    // No captions beside the buttons: SoD wrote "Quest Log" and "Dismiss Hero" there (JKTEXT, VCMI's 370,430 and
    // 510,430); HotA shows the buttons alone (its gallery's scr4.png).
    if (o.questLog) {
      const quests = new DefButton("hsbtns4.def", 314, 429, player);
      quests.onClick = () => o.questLog?.();
      win.addChild(quests);
    }
    // The whole backpack at once (EXTRAS backpackWindow; the HD mod's and VCMI's backpack window: HotA's own files have
    // no art for one, tools/hotalod.ts, so it stands on the original's pieces: the message window, the hero screen's own
    // backpack place under each artifact). A click on one brings it to the front of the row and closes the window; held
    // with the right button, its text (2026-11-16).
    if (extra("backpackWindow"))
      void (async () => {
      const open = new Container();
      open.label = "button: Backpack";
      open.position.set(387, 429);
      open.addChild(await blankButton(58, 32));
      const bagIcon = arts.get(0)?.[BAG_ICON];
      if (bagIcon) open.addChild(Object.assign(new Sprite(bagIcon.texture), { x: 29 - 13 + bagIcon.x * 0.6, y: 16 - 13 + bagIcon.y * 0.6, scale: 0.6 }));
      open.eventMode = "static";
      open.cursor = "pointer";
      const empty = (await partTexture(HEROSCR4, "bagPlace", player)) ?? Texture.EMPTY;
      open.on("pointertap", () => {
        const h = hero();
        const bag = hand.bag(0);
        const grid = new Container();
        const PER = 8;
        const ac = new AbortController();
        // (Never narrower than a row of five, so a small backpack's window isn't a sliver.)
        grid.addChild(new Graphics().rect(0, 0, 46 * Math.max(5, Math.min(PER, bag.length)) - 2, 1).fill({ color: 0, alpha: 0.001 }));
        bag.forEach((b, i) => {
          const s = new Container();
          s.position.set((i % PER) * 46, Math.floor(i / PER) * 46);
          s.addChild(new Sprite(empty));
          const f = arts.get(0)?.[b.art];
          if (f) s.addChild(Object.assign(new Sprite(f.texture), { x: f.x, y: f.y }));
          s.label = `artifact: ${o.data.artifacts[b.art]?.name ?? b.art}`;
          s.eventMode = "static";
          s.cursor = "pointer";
          s.on("pointerdown", (e) => {
            if (e.button === 2) return void textPopup(artifactText(o.data, b.art, h, { backpack: b.index }), player, e.global.x, e.global.y);
          });
          s.on("pointertap", (e) => {
            if (e.button === 2) return;
            bagScroll = i;
            ac.abort();
            void draw();
          });
          grid.addChild(s);
        });
        void messageBox(modals, bag.length ? NONE : tr("The backpack is empty."), player, { title: tr("Backpack"), below: bag.length ? grid : undefined, signal: ac.signal });
      });
      if (!win.destroyed) win.addChild(open);
      })();
    // Dismiss the hero (after asking).
    const dismiss = explain(new DefButton("hsbtns2.def", 454, 429, player), modals, player, () => o.dismissWhy?.(hero()));
    dismiss.onClick = async () => {
      const h = hero();
      if (!(await confirmDismiss(modals, player, h))) return;
      sends.dismiss(h);
      unlisten();
      close();
      resolve();
    };
    // Formation (tight / loose) and Tactics: toggles kept on the hero.
    const formation = (tight: boolean) => {
      const b = new DefButton(tight ? "hsbtns6.def" : "hsbtns7.def", 481, tight ? 483 : 519, player, (hero().tight ?? false) === tight ? [1, 1, 2, 3] : [0, 1, 2, 3]);
      b.onClick = () => sends.formation(hero(), tight);
      return b;
    };
    const toggles = new Container();
    let splitNow = () => {};
    const drawToggles = () => {
      dismiss.disabled = !dismissable(o, hero());
      toggles.removeChildren().forEach((c) => c.destroy({ children: true }));
      toggles.addChild(formation(true), formation(false));
      if (hasTactics(hero())) {
        const t = new DefButton("hsbtns8.def", 539, 483, player, hero().noTactics ? [0, 1, 2, 3] : [1, 1, 2, 3]);
        t.onClick = () => sends.tactics(hero());
        toggles.addChild(t);
      }
      // Split: the picked stack into two (the Split Stack window), the new half into the first free place.
      const split = new DefButton("hsbtns9.def", 539, 519, player);
      splitNow = () => split.onClick();
      split.onClick = async () => void (await army.splitSelected());
      toggles.addChild(split);
    };
    drawToggles();
    win.addChild(dismiss, toggles);
    const unlistenToggles = o.listen(drawToggles);
    const baseUnlisten = unlisten;
    unlisten = () => (unlistenToggles(), baseUnlisten());
    // The player's heroes down the right (PortraitsSmall): a click shows that hero.
    const column = new Container();
    win.addChild(column);
    const drawColumn = async () => {
      column.removeChildren().forEach((c) => c.destroy({ children: true }));
      for (const [i, other] of (o.heroes?.() ?? []).slice(0, 8).entries()) {
        const pic = new Sprite(await heroPortrait(other, "small"));
        pic.position.set(612, 87 + i * 54);
        // (Touch: a finger high, into the gap between the portraits.)
        pic.hitArea = new FingerArea(pic, pic.texture.width, pic.texture.height);
        pic.eventMode = "static";
        pic.cursor = "pointer";
        const show = () => {
          current = other.id;
          hand.drop();
          army.selected = null;
          bagScroll = 0;
          void draw();
        };
        pic.on("pointertap", (e) => e.button !== 2 && show());
        heroPortraitHold(pic, show);
        column.addChild(pic);
      }
    };
    void drawColumn();
    // (A controller: L1 / R1 the previous and the next of the column's heroes, the owner's notes of 2026-11-16: "L1 / R1
    // always page whatever the window pages".)
    const page = (d: number) => {
      const list = (o.heroes?.() ?? []).slice(0, 8);
      const i = list.findIndex((h) => h.id === current);
      if (list.length < 2 || i < 0) return;
      current = list[(i + d + list.length) % list.length].id;
      hand.drop();
      army.selected = null;
      bagScroll = 0;
      void draw();
    };
    (win as Container & { padKeys?: () => PadBinding[] }).padKeys = () =>
      (o.heroes?.() ?? []).length > 1 ? [{ button: "l1", label: tr("Previous hero"), act: () => page(-1) }, { button: "r1", label: tr("Next hero"), act: () => page(1) }] : [];
    // The original's keys (VCMI's keyBindingsConfig): S split, D dismiss, T / L tight / loose formation, B Tactics.
    const keys: Record<string, () => void> = {
      s: () => splitNow(),
      d: () => void dismiss.onClick(),
      t: () => sends.formation(hero(), true),
      l: () => sends.formation(hero(), false),
      b: () => hasTactics(hero()) && sends.tactics(hero()),
    };
    close = modals.show(win, {
      onKey: (k) => {
        if (k === "Escape" || k === "Enter") (unlisten(), close(), resolve());
        else if (army.quickKey(k)) void draw();
        else keys[k.toLowerCase()]?.();
        return true;
      },
    });
  });
}
