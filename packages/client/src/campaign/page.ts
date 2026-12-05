// Campaigns: the original campaign selection screens (CAMPBACK / CAMPBKX2 with each campaign's
// picture) and the scenario screen (the campaign's region map, CAMPBRF with the texts, bonuses
// and difficulty). Progress lives in this browser; the map page plays the scenarios.
import { type CampaignPage, showCampaign as openCampaign, tex } from "./scenarioScreen.ts";
import { centre, onLayout, screenSize } from "../ui/screen.ts";
import { pictureSurround } from "../ui/backdrops.ts";
import { readCampaign } from "@heroes/core";
import { type Application, Container, Sprite, type Texture } from "pixi.js";
import { fetchRes } from "../assets.ts";
import { YELLOW, loadFonts } from "../text.ts";
import { videoSprite } from "../ui/video.ts";
import { DefButton, label } from "../ui/kit.ts";
import { Modals } from "../ui/modals.ts";
import { playMusic } from "../audio.ts";
import { said, type Text } from "../i18n/index.ts";
import { campaignSet, chooseCampaignSet, loadProgress, syncProgress, takeReopened } from "./session.ts";

interface CampaignItem {
  file: string;
  /** Its animation, played over the picture while the mouse is on it (VCMI's campaignSets.json). */
  video: string;
  image: string;
  x: number;
  y: number;
  /** Campaigns (ids in this set) that must be finished first. */
  requires: number[];
}

/** The campaign sets with their screens (VCMI's campaignSets.json; AB and HotA reuse the SoD screen). */
const SETS: { name: string; background: string; items: CampaignItem[] }[] = [
  {
    name: "Restoration of Erathia",
    background: "campback.pcx",
    items: [
      { file: "good1", video: "cgood1", image: "campgd1s", x: 90, y: 72, requires: [] },
      { file: "evil1", video: "cevil1", image: "campev1s", x: 539, y: 72, requires: [] },
      { file: "good2", video: "cgood2", image: "campgd2s", x: 43, y: 245, requires: [1, 2, 4] },
      { file: "neutral1", video: "cneutral", image: "campneus", x: 313, y: 244, requires: [] },
      { file: "evil2", video: "cevil2", image: "campev2s", x: 586, y: 244, requires: [1, 2, 4] },
      { file: "good3", video: "cgood3", image: "campgd3s", x: 34, y: 417, requires: [3, 5] },
      { file: "secret1", video: "csecret", image: "campscts", x: 404, y: 414, requires: [6] },
    ],
  },
  {
    name: "Armageddon's Blade",
    background: "campbkx2.pcx",
    items: [
      { file: "ab", video: "c1ab7", image: "camp1ab7", x: 90, y: 72, requires: [] },
      { file: "blood", video: "c1db2", image: "camp1db2", x: 539, y: 72, requires: [] },
      { file: "slayer", video: "c1ds1", image: "camp1ds1", x: 43, y: 245, requires: [] },
      { file: "festival", video: "c1fl3", image: "camp1fl3", x: 313, y: 244, requires: [] },
      { file: "fire", video: "c1pf2", image: "camp1pf2", x: 586, y: 244, requires: [] },
      { file: "fool", video: "c1fw1", image: "camp1fw1", x: 33, y: 417, requires: [1, 2, 3, 4, 5] },
    ],
  },
  {
    name: "Shadow of Death",
    background: "campbkx2.pcx",
    items: [
      { file: "gem", video: "new", image: "campnb1", x: 90, y: 72, requires: [] },
      { file: "gelu", video: "elixir", image: "campel1", x: 539, y: 72, requires: [] },
      { file: "crag", video: "hack", image: "camphs1", x: 43, y: 245, requires: [] },
      { file: "sandro", video: "rise", image: "camprn1", x: 313, y: 244, requires: [1, 2, 3, 5] },
      { file: "yog", video: "birth", image: "campbb1", x: 586, y: 244, requires: [] },
      { file: "final", video: "unholy", image: "campua1", x: 34, y: 417, requires: [4] },
      { file: "secret", video: "spectre", image: "campsp1", x: 404, y: 414, requires: [6] },
    ],
  },
  {
    // (HotA's own screen, CAMPHOTA, and pictures, as its campaignSets.json.)
    name: "Horn of the Abyss",
    background: "camphota.pcx",
    items: [
      { file: "h1roger", video: "mvroger", image: "campujr1", x: 90, y: 72, requires: [] },
      { file: "h2terror", video: "mvterror", image: "campts1", x: 539, y: 72, requires: [] },
      { file: "h3horn", video: "mvhorn", image: "campha1", x: 43, y: 245, requires: [] },
      { file: "h4fact", video: "mvnight", image: "campfa1", x: 313, y: 244, requires: [] },
      { file: "h5allin", video: "mvallin", image: "campal1", x: 586, y: 246, requires: [] },
    ],
  },
];


/**
 * The campaign screens. `overMenu`: opened from the main menu, which stays the page underneath (its
 * music going on, as in HotA); the set screen's Back then takes this away and calls `back`.
 */
export async function startCampaignPage(app: Application, toolbar: HTMLElement | null, overMenu?: { modals: Modals; back: () => void }) {
  // (With the scenarios won on the other devices: session.ts syncProgress, a few seconds at most.)
  await Promise.all([loadFonts(), syncProgress(2500)]);
  const root = new Container();
  app.stage.addChild(root);
  centre(root);
  const modals = overMenu?.modals ?? new Modals(app);
  const gone = new AbortController();
  // (The menu's own name for the track: another spelling would start it again.)
  playMusic("MAINMENU.MP3");
  let set = campaignSet();
  const pick = document.createElement("select");
  SETS.forEach((st, i) => pick.add(new Option(st.name, String(i))));
  pick.value = String(set);
  pick.onchange = () => {
    set = Number(pick.value);
    chooseCampaignSet(set);
    void showSet();
  };
  toolbar?.append(pick);
  // The campaign screen's keys (VCMI's CBonusSelection: Enter begins, Esc goes back, Left / Right the difficulty); set by the scenario screen.
  let keys: ((key: string) => boolean) | null = null;
  window.addEventListener(
    "keydown",
    (e) => {
      if (modals.open || e.ctrlKey || e.metaKey || e.altKey || !keys?.(e.key)) return;
      e.preventDefault();
    },
    { signal: gone.signal },
  );

  /** Around a screen's picture, whatever the screen's shape: its own edges, not black (pictureSurround, as the menus'). */
  const surrounded = (bg: Texture, own = false) => {
    const s = pictureSurround();
    if (own) s.view.once("destroyed", () => bg.destroy(true));
    const stop = onLayout(() => (s.view.destroyed ? queueMicrotask(() => stop()) : s.place(bg, { origin: { x: screenSize.ox, y: screenSize.oy } })));
    return s.view;
  };
  /** The set's screen: each campaign's picture; locked ones dimmed until their predecessors are won. */
  const showSet = async () => {
    keys = null;
    root.removeChildren().forEach((c) => c.destroy({ children: true }));
    const st = SETS[set];
    const bg = await tex(st.background.replace(/\.pcx$/, ""));
    if (bg) root.addChild(surrounded(bg), new Sprite(bg));
    const progress = loadProgress();
    const check = await tex("campchk");
    /** The campaign's name under its picture while the mouse is over it (VCMI's CCampaignButton). */
    const hover = label(said(""), "medfont", YELLOW, "center", 300);
    for (const item of st.items) {
      // A locked campaign isn't drawn: the screen's own grey picture stays (as the original).
      const open = item.requires.every((r) => progress[st.items[r - 1]?.file]?.finished);
      if (!open) continue;
      const pic = await tex(item.image);
      if (!pic) continue;
      const sp = new Sprite(pic);
      sp.position.set(item.x, item.y);
      sp.eventMode = "static";
      sp.cursor = "pointer";
      sp.on("pointertap", () => void showCampaign(item.file));
      let name: Text = said("");
      // The original's campaign animation while the mouse is over the picture.
      let film: Container | null = null;
      sp.on("pointerover", async (e) => {
        if (e.pointerType === "mouse" && !film) {
          film = root.addChild(new Container());
          film.position.set(item.x, item.y);
          film.eventMode = "none";
          film.addChild(videoSprite([item.video], pic.width, pic.height, film));
        }
        name ||= await fetchRes(`${item.file}.h3c`).then((b) => said(readCampaign(b).name), () => said(""));
        if (hover.destroyed) return;
        hover.value = name;
        hover.position.set(item.x + pic.width / 2 - 150, item.y + pic.height + 20 - Math.round(hover.height / 2));
        hover.visible = true;
      });
      sp.on("pointerout", () => {
        hover.visible = false;
        film?.destroy({ children: true });
        film = null;
      });
      root.addChild(sp);
      // Won: the check mark in the picture's corner (CAMPCHK).
      if (progress[item.file]?.finished && check) root.addChild(Object.assign(new Sprite(check), { x: item.x, y: item.y }));
    }
    hover.visible = false;
    root.addChild(hover);
    // Back to the main menu's campaign buttons.
    const exit = new DefButton("cmpscan.def", 658, 482);
    exit.onClick = () => {
      if (!overMenu) return void (location.hash = "#menu?campaign");
      gone.abort();
      pick.remove();
      root.destroy({ children: true });
      overMenu.back();
    };
    root.addChild(exit);
  };
  /** The scenario screen for one campaign (scenarioScreen.ts). */
  const cp: CampaignPage = {
    app, modals, root, showSet, surrounded,
    get keys() { return keys; },
    set keys(k) { keys = k; },
  };
  const showCampaign = (file: string) => openCampaign(cp, file);

  const resume = takeReopened();
  if (resume) {
    // (The set picker shows the campaign's own set.)
    const own = SETS.findIndex((st) => st.items.some((it) => it.file === resume));
    if (own >= 0) {
      set = own;
      pick.value = String(own);
      chooseCampaignSet(own);
    }
    await showCampaign(resume);
  } else await showSet();
}
