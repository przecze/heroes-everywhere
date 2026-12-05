// Which building is which: the ids every town shares by name, the four special slots, what a town is and whether
// it has its faction's special building, the Bank's loan terms. A leaf (the town data and the types only), so the
// world (sight, lighthouses), the mage guilds, the towns' own rules and the special buildings' effects all ask here
// and none of them needs another to know a building.
import { TOWNS, type TownInfo } from "../townData.ts";
import type { AdvObject } from "./types.ts";

export const B = {
  MAGE_GUILD_1: 0,
  TAVERN: 5,
  SHIPYARD: 6,
  FORT: 7,
  CITADEL: 8,
  CASTLE: 9,
  VILLAGE_HALL: 10,
  TOWN_HALL: 11,
  CITY_HALL: 12,
  CAPITOL: 13,
  MARKETPLACE: 14,
  RESOURCE_SILO: 15,
  BLACKSMITH: 16,
  HORDE_1: 18,
  HORDE_1_UPG: 19,
  HORDE_2: 24,
  HORDE_2_UPG: 25,
  GRAIL: 26,
  DWELLING: 30,
  DWELLING_UPG: 37,
} as const;

/** Building ids of the four special slots and the shipyard's ship. */
export const SPECIAL = { s1: 17, s2: 21, s3: 22, s4: 23 } as const;

export function townInfo(o: AdvObject): TownInfo | undefined {
  return TOWNS[o.subid];
}

/** Does the town have this faction's special building (slot 17, 21, 22 or 23)? */
export function hasSpecial(o: AdvObject, f: string, id: number): boolean {
  return townInfo(o)?.faction === f && !!o.town?.built.includes(id);
}

/** The Factory's Bank: gold now, paid back out of the town's income a day at a time. */
export const BANK_LOAN = { gold: 2500, daily: 500, days: 5 };
