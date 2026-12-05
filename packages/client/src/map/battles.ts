// The battle screen over the adventure map: opened by the first battle update, closed once its
// results window is dismissed (the messages queued after the fight wait for that), and HotA's Restart
// after a quick combat.
import { type AdventureState, battleFor } from "@heroes/core";
import { settings } from "../settings.ts";
import { BattleView } from "../battle/view.ts";
import { whileWaiting } from "../ui/loadingNote.ts";
import { Restarts, quickStarts } from "./restarts.ts";
import type { MapSession } from "./session.ts";

export class MapBattles {
  /** The id of the battle on screen. */
  shown: number | undefined;
  /** The battle is drawn whole (until then the controller's buttons wait, not the battle's prompts over the map). */
  drawn = false;
  /** HotA's Restart after quick combat, as the queued windows see it (restarts.ts: the one rule, asked with `stands`). */
  readonly restarts = new Restarts();
  /** The battle restarted (its id): fought by hand when it comes back, whatever System Options' Quick Combat says. */
  private restarting: number | null = null;
  /** The battle already under way when the page opened this game (its id): left to whoever was fighting it (quickStarts). */
  private underway: number | null = null;
  /** The game's first update on this page: a battle of ours in it began before the page opened. */
  met(first: AdventureState) {
    this.underway = battleFor(first, this.s.me())?.pb.battle.id ?? null;
  }
  /** Our hero in the battle on screen (the attacker or the one attacked): selected again after it, even when the
   *  game was reloaded mid-battle (2026-11-01: a reloaded battle ended on the first hero instead). */
  fought: number | undefined;
  // The battle stays on screen until its results window is dismissed (close).
  /** Resolves once no battle is on screen (messages after a fight wait for its results window). */
  private gone: (() => void)[] = [];
  private readonly s: MapSession;

  constructor(s: MapSession) {
    this.s = s;
  }

  afterBattle = () => (this.s.battle ? new Promise<void>((r) => this.gone.push(r)) : Promise.resolve());

  /** A battle of ours in the game as the server has it now (ahead of what the map has drawn). */
  inGame = () => {
    const game = this.s.inbox.latestState();
    return !!game && !!battleFor(game, this.s.me());
  };
  /** What was told at `mark` (`restarts.mark()`) still stands in the game: asked by a queued window before it opens. */
  stands = (mark: number) => this.restarts.stands(mark, this.inGame);

  async enter() {
    const s = this.s;
    const { app, follow } = s;
    if (s.battle) return;
    const pending = s.state ? battleFor(s.state, s.me())?.pb : undefined;
    const ours = pending && [pending.hero, pending.defender].find((id) => id !== undefined && id >= 0 && s.state?.heroes[id]?.owner === s.me());
    if (ours !== undefined) this.fought = ours;
    // Attacked while in a town (a rival's turn, or simultaneous turns): the battle comes first, as
    // in the original; the town screen would otherwise sit over it to the end.
    s.allies.closeFollowedTown();
    s.town.close();
    const watched = follow.battle !== undefined;
    const b = (s.battle = new BattleView(app, (action) => (watched ? s.allies.stopWatching() : s.send({ t: "act", action }))));
    if (!watched) s.allies.tellLook({ k: "battle" });
    // The map stays until the battle is drawn whole (no black or half-drawn field while its art loads).
    this.drawn = false;
    void whileWaiting(b.shown).then(() => s.battle === b && (s.setMapVisible(false), (this.drawn = true)));
    s.messages.tutorial.on(s.state, "battle");
    // Hot seat, two humans fighting: both sides are played at this screen.
    const both = s.hotSeat >= 0 && !!s.lastBattle && s.lastBattle.sides.every((x) => x.controller === "human");
    b.viewer = both ? undefined : s.me();
    // Auto combat: the AI takes over our side for the rest of this b.
    b.goldOf = (player) => s.state?.players[player]?.resources[6];
    b.onAuto = () => {
      if (watched) return s.allies.stopWatching();
      const pb = s.state ? battleFor(s.state, s.me())?.pb.battle : undefined;
      const side = pb?.sides.findIndex((x) => x.owner === s.me() && x.controller === "human");
      if (pb && side !== undefined && side >= 0) s.send({ t: "control", side: side as 0 | 1, controller: "ai" });
    };
    b.onResultClosed = () => this.close();
    // An addition (EXTRAS battleUndo): the battle back to before the last decision (another player in it agrees first).
    b.undoing.send = watched ? null : () => s.send({ t: "battleUndo" });
    // HotA's Restart after a quick combat. In a game with friends too (2026-11-04: with Quick
    // Combat on there was no way to fight the battle yourself): the game server only keeps the battle's
    // start while nobody else has moved, and says so with canRestart, so the button is offered on its word.
    if (!watched)
      b.onRestart = () => {
        this.restarts.press();
        // (The battle's own id: a restart the game refuses must not take Quick Combat from the next battle, a player's
        // note 2026-11-06 12:42.)
        this.restarting = s.lastBattle?.id ?? null;
        // (What the first try's end left to tell is drawn but not told.)
        s.inbox.forgetQueued();
        this.close();
        s.send({ t: "battleRestart" });
      };
    // System Options' Quick Combat (not when two humans share this screen, nor a restarted battle).
    const again = this.restarting !== null && this.restarting === s.lastBattle?.id;
    b.quickStart = quickStarts({ setting: settings().quickCombat, both, again, watched, underway: this.underway !== null && this.underway === s.lastBattle?.id });
    this.restarting = null;
    if (again) this.restarts.answer("back");
    app.stage.addChild(b.root);
    // (The battle's own seed picks its tune: the game's id would give every battle the same one.)
    await b.init(s.lastBattle?.id ?? s.state?.id ?? 0);
  }

  close = () => {
    const s = this.s;
    const b = s.battle;
    s.battle = null;
    b?.destroy();
    if (s.follow.battle !== undefined) s.follow.battle = undefined;
    else if (b) s.allies.tellLook({ k: "map" });
    s.setMapVisible(true);
    s.adventureMusic();
    // (What the battle left to tell and choose, its level-ups too, comes with the update that ends it: map/reactions.ts.)
    const waiting = this.gone;
    this.gone = [];
    waiting.forEach((r) => r());
  };
}
