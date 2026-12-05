// What the adventure map tells the player in windows, one at a time and after the battle on screen:
// a visited object's message, the windows queued behind it (a level-up, a dwelling, an offer), HotA's
// tutorial hints and a new player's first-steps guide.
import { type Component, type TextRef } from "@heroes/core";
import { extra as extraOn } from "../settings.ts";
import { tr, type Text, said } from "../i18n/index.ts";
import { messageBox as dialog } from "../ui/dialogs.ts";
import { phoneSized } from "../ui/screen.ts";
import { resolveText, withHints } from "../ui/gameText.ts";
import { objectListWindow } from "../ui/objectList.ts";
import { mobileTutorialMessages } from "../ui/mobileTutorial.ts";
import { levelUpWindow } from "../ui/levelUp.ts";
import { componentViews, localLoot } from "./dialogs.ts";
import { noteTutorialHints, seenTutorialHints, tutorialGuide, tutorialTitle } from "./tutorial.ts";
import { firstStepsGuide } from "./firstSteps.ts";
import type { MapSession } from "./session.ts";

export class MapMessages {
  /** Adventure messages (what a visited object did): the original message box, one at a time. */
  chain: Promise<unknown> = Promise.resolve();
  // A new player's guided first game: its checklist (firstSteps.ts).
  readonly firstSteps = firstStepsGuide(() => !this.s.modals.open && !this.s.town.open && !this.s.battle);
  // HotA's tutorial: its hints at the moments the game itself shows them (tutorial.ts).
  readonly tutorial = tutorialGuide(
    (text) => this.show(said(text)),
    (text) => void withHints(text).then((t) => (noteTutorialHints(text), dialog(this.s.modals, t, this.s.color()))),
  );

  private readonly s: MapSession;
  constructor(s: MapSession) {
    this.s = s;
  }

  /**
   * Every queued window's turn, in one place: after the windows before it, the game loaded and the battle on screen
   * closed, and only if what it came of still stands in the game as the server has it now (restarts.ts: a battle
   * restarted meanwhile took back what its first try's end told). A window that fails is an error on the page
   * (reported) without stopping the windows after it.
   */
  private queue(open: () => Promise<unknown> | unknown) {
    const s = this.s;
    const mark = s.battles.restarts.mark();
    return (this.chain = this.chain.then(async () => {
      await s.untilLoaded();
      await s.battles.afterBattle();
      if (!(await s.battles.stands(mark))) return;
      try {
        await open();
      } catch (e) {
        queueMicrotask(() => {
          throw e;
        });
      }
    }));
  }

  /** Queues a window after the messages before it and the battle's results. */
  later = (fn: () => Promise<unknown> | unknown) => void this.queue(fn);

  show = (text: Text, extra: { text?: TextRef; components?: Component[]; toast?: boolean } = {}) => {
    const s = this.s;
    void this.queue(async () => {
      // The original's own line when the game files have it, with its reward pictures.
      const original = extra.text ? await resolveText((await localLoot(s.world, extra.text, extra.components)) ?? extra.text) : text.includes("#HINT_ID=") ? await withHints(text) : null;
      noteTutorialHints(text);
      const components = await componentViews(s.world, extra.components);
      // Nothing to say (a map event with no text and no reward): no empty box, as in the original.
      if (!(original ?? text).trim() && !components.length) return;
      // Options: a short visit's message as a toast (a story-length text still gets its window).
      if (extra.toast && extraOn("visitToasts") && (original ?? text).length <= 160) return s.hud.showComponents(components, original ?? text);
      return dialog(s.modals, original ?? text, s.color(), { components });
    });
  };

  /**
   * Once everything queued is told: the queue as it stands by then too (a window's answer may queue more). The one
   * order for whatever a battle or a visit leaves to tell and choose (the battle's results, the artifacts taken,
   * Eagle Eye, Necromancy, a bank's loot, level-ups, a player vanquished, the town taken): they are windows in this
   * queue, so a siege's town opens after them over the adventure map, and the next player's moves (a computer's turn
   * that attacked us) wait until the last is answered (notes of 2026-11-02 "Siege battle follow-ups... should be on
   * the adventure map, town view opens later", "Enemy turn shouldn't continue until I'm done with the battle
   * follow-ups"; 2026-11-03 23:45; The owner 2026-11-04).
   */
  async settled() {
    for (let i = 0; i < 1000; i++) {
      const c = this.chain;
      await c;
      await new Promise((r) => setTimeout(r, 0));
      if (c === this.chain) return;
    }
  }

  /** Heroes whose level-ups are queued (one entry each: it takes every level the hero has waiting). */
  private readonly levelling = new Set<number>();

  /** Every hero of ours with levels waiting (a game loaded with them, the catch-all as our turn starts). */
  showLevelUps() {
    for (const h of this.s.state?.heroes ?? []) if (!h.removed && h.owner === this.s.me() && h.levelUps?.length) this.levelUps(h.id);
  }

  /**
   * A hero's level-ups, in the queue after the windows before them (the Learning Stone's "+1000 experience", a
   * battle's results and loot are dismissed first, as in the original): the original's window, one per level, each
   * offer as the game has it once the pick before was taken (the next offer is drawn from the skills the hero has
   * then, and HotA's Learning gives a level more). The queue goes on only when the last level is taken.
   */
  levelUps(heroId: number) {
    const s = this.s;
    if (this.levelling.has(heroId)) return;
    this.levelling.add(heroId);
    // (A battle restarted while this waited: the level came of the first try, which the game is taking back. Asked
    // then, the pick reached a game already in the battle again, "finish the battle first", and the window held the
    // battle screen back: the players' [auto] reports 2026-11-06, 11-10, and a player's 2026-11-12 11:19 with the level
    // told 120 ms after the press. The queue's one rule now: the level comes again when the battle is won, or the
    // restart was refused and it stands.)
    void this.queue(async () => {
      for (let k = 0; k < 80; k++) {
        const h = s.inbox.latestHero(heroId);
        if (!h || h.removed || h.owner !== s.me() || !h.levelUps?.length) return;
        const level = h.level - (h.levelUps.length - 1);
        const asked = JSON.stringify(h.levelUps);
        // (A window that fails must not stop the level-ups after it: none picked.)
        const option = await levelUpWindow(s.modals, h, level, h.levelUpPrimary?.[0] ?? 0, h.levelUps[0], Math.max(0, h.owner), () => s.panel.openHeroScreen(h.id, true)).catch(() => null);
        if (option === null) return;
        // (The game went into a battle of ours while the window was up: the pick would be refused, "finish the
        // battle first"; the level is asked again after it.)
        if (s.battles.inGame()) return;
        s.sendAct({ type: "chooseSkill", hero: h.id, option });
        // The game's answer: the next offer (or none), read as it arrives (the map may be holding its updates for us).
        for (let t = 0; t < 200; t++) {
          await new Promise((r) => setTimeout(r, 50));
          const now = s.inbox.latestHero(heroId);
          if (!now || now.removed || JSON.stringify(now.levelUps ?? []) !== asked) break;
        }
      }
    }).finally(() => this.levelling.delete(heroId));
  }

  /**
   * HotA's View Tutorial Messages (the Getting Help hint: "the button in the top-right corner"): the
   * hints this tutorial has shown, by title, in the original's list window; one picked shows again.
   */
  async viewTutorialMessages() {
    const { modals } = this.s;
    const keys = seenTutorialHints();
    const texts = await Promise.all(keys.map((k) => withHints(`#HINT_ID=${k}`)));
    const shown = texts.map((t, i) => ({ text: t, title: said(t.startsWith("#HINT_ID=") ? keys[i] : tutorialTitle(t)) }));
    if (phoneSized()) return void mobileTutorialMessages(modals, shown);
    if (!shown.length) return void dialog(modals, tr("No tutorial messages yet."), this.s.color());
    const i = await objectListWindow(modals, this.s.color(), { title: tr("Tutorial Messages"), description: tr("Select a message to read again."), items: shown.map((x) => x.title) });
    if (i >= 0) await dialog(modals, shown[i].text, this.s.color());
  }
}
