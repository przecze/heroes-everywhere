/**
 * Map objects HotA's maps name by DEFs the game files lack, which the HotA mod has under its own names (Bulwark's
 * dwellings, its Seer's Hut and Trapper Lodge, the garrisons of the wasteland and the anti-magic ones). The whole list
 * of the mod's map support (mods/mapSupport/mod.json: every file it serves under another name than the map's;
 * test/defAliases.test.ts holds the two together). By hand it had four of them, so the Kobold Burrow and the rest
 * stood on the map without a picture.
 */
export const DEF_ALIASES: Record<string, string> = {
  "avcgmpav.def": "garmpav0.def",
  "avcgmpah.def": "garmpah0.def",
  "avcgrmwv.def": "0w_gmwv0.def",
  "avcgrmwh.def": "0w_gmwh0.def",
  "avcgmpsv.def": "garmpsv0.def",
  "avcgmpsh.def": "garmpsh0.def",
  "avgarha.def": "avgagrl0.def",
  "avgjotu.def": "avgjotn0.def",
  "avgkobo.def": "avgkbl01.def",
  "avgmamm.def": "avgmmth0.def",
  "avgsham.def": "avgshmn0.def",
  "avgself.def": "avgvori0.def",
  "avgyeti.def": "avgyeti0.def",
  "avmtrap0.def": "avmtrap0a.def",
  "avxseek0.def": "avxseeka0.def",
};
