// What an artifact's popup says: its name and the game's description, a Spell Scroll's "[spell name]"
// filled in with the spell it holds: the scroll at `at` when the place is known (a slot on the hero's doll, a place in
// the backpack), else all the hero's scrolls' spells (a list that shows artifacts without their places).
import { scrollSpell, type ArtifactPlace, type Hero } from "@heroes/core";
import { type Text, said, fmt } from "../i18n/index.ts";

export function artifactText(
  data: { artifacts: { name: string; description?: string }[]; spells?: ({ name: string } | undefined)[] },
  art: number,
  hero?: Hero,
  at?: ArtifactPlace,
): Text {
  const a = data.artifacts[art];
  const here = hero && at ? scrollSpell(hero, at) : undefined;
  const names = (here !== undefined ? [here] : (hero?.scrolls ?? [])).map((id) => data.spells?.[id]?.name).filter(Boolean);
  const description = said((a?.description ?? "").replace("[spell name]", names.length ? names.join(", ") : "a"));
  return fmt`${said(a?.name) ?? said("")}\n\n${description}`;
}
