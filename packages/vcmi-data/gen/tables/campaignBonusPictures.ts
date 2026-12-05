// The campaign screen's picture for a starting-building bonus, per faction and building key (VCMI's faction configs'
// and the HotA mod's structures, "campaignBonus": the original's BO*.PCX, the mod's own pictures for its towns).
import type { Table } from "../build.ts";
import { loadConfig } from "../config.ts";
import { header, record } from "../emit.ts";

export default {
  out: "campaignBonusPictures.ts",
  make(up) {
    const rows: [string, Record<string, string>][] = [];
    for (const [faction, f] of loadConfig(up, "factions", { skip: /\/gameBalance\// }).entries as Map<string, Record<string, any>>) {
      const pics: Record<string, string> = {};
      for (const [k, s] of Object.entries<Record<string, unknown>>(f.town?.structures ?? {})) {
        if (typeof s?.campaignBonus === "string") pics[k] = s.campaignBonus.replace(/\.(pcx|bmp|png)$/i, "");
      }
      if (Object.keys(pics).length) rows.push([faction, pics]);
    }
    return (
      header(["The campaign screen's picture for a starting-building bonus, per faction and building key (VCMI's faction configs'", "and the HotA mod's structures, \"campaignBonus\": the original's BO*.PCX, the mod's own pictures for its towns)."]) +
      record("CAMPAIGN_BONUS_PICTURES", "Record<string, Record<string, string>>", rows)
    );
  },
} satisfies Table;
