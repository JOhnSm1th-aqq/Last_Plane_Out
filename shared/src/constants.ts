export const PARTS = ["engine", "propeller", "fuel", "landing_gear", "radio", "ignition_key"] as const;
export type Part = (typeof PARTS)[number];

export const ZONES = ["beach", "forest", "village", "hill", "runway"] as const;
export type Zone = (typeof ZONES)[number];

export const PHASES = ["lobby", "setup", "scramble", "assembly", "auction", "takeoff", "over"] as const;
export type Phase = (typeof PHASES)[number];

export const MATCH_SECONDS = 1200; // 20 minutes
export const MAX_PLAYERS = 6;
export const SEARCH_SPOTS = 12;

// Second at which each phase starts (see "Match structure" in the game doc)
export const PHASE_START = { setup: 0, scramble: 120, assembly: 840, auction: 1020, takeoff: 1140 } as const;

// Second at which each zone floods. The runway goes last.
export const FLOOD_AT: Record<Zone, number> = { beach: 240, forest: 480, village: 720, hill: 960, runway: 1200 };

// Boarding Claim weights: tune these in playtests
export const CLAIM_WEIGHTS = { installed: 3, held: 1, bid: 1 };
