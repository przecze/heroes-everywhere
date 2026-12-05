// A battle side's name in the player's language. The rules name the side without a hero in English ("Wandering
// monsters", "Cyclops Stockpile guards", "Fortress garrison"); a hero goes by name (2026-11-07 21:59: the
// creature window's bottom line said "Wandering monsters" in Polish).
import type { BattleState } from "@heroes/core";
import { knownWords } from "../i18n/text.ts";
import { fallback, said, tr, type Text } from "../i18n/index.ts";

export function sideName(s: BattleState, side: 0 | 1): Text {
  const hero = s.sides[side].hero;
  if (hero) return said(hero.name);
  const name = s.sides[side].name;
  switch (name) {
    case "Wandering monsters":
      return tr("Wandering monsters");
    case "Monsters":
      return tr("Monsters");
    case "Guards":
      return tr("Guards");
    case "Garrison":
      return tr("Garrison");
    case "Mine's guards":
      return tr("Mine's guards");
    case "Abandoned Mine's guards":
      return tr("Abandoned Mine's guards");
    case "Pandora's Box guards":
      return tr("Pandora's Box guards");
  }
  // (A dwelling's guards are named by their creatures, a town's garrison by the map's name for it: both come in the
  // language already; a bank's by its name, which the names layer knows.)
  let m = /^(.+) guarding the dwelling$/.exec(name);
  if (m) return tr("%1 guarding the dwelling", said(m[1]));
  m = /^(.+) garrison$/.exec(name);
  if (m) return tr("%1 garrison", m[1] === "Town" ? tr("Town") : said(m[1]));
  m = /^(.+) guards$/.exec(name);
  if (m) {
    const own = knownWords(m[1]);
    return tr("%1 guards", own ? said(own) : fallback(m[1]));
  }
  return said(name);
}
