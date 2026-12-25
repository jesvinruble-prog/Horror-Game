/**
 * The one-and-only mission order. Everything is derived from the real world state (fuses socketed, levers pulled,
 * valves vented), so there is no separate save state that can drift out of sync.
 *
 *   FUSES -> LEVER -> VALVES -> MASTER -> ESCAPE
 *   1) find the 3 fuses and socket them in Sector 5
 *   2) pull the main lever next to the receptacle (Sector 5)
 *   3) vent BOTH dome valves (Sector 2 / Room 1 domes)
 *   4) throw the master switch (Reactor, Room 4)
 *   5) reach the white truck
 */
export const STAGE = { FUSES: 0, LEVER: 1, VALVES: 2, MASTER: 3, ESCAPE: 4 };

export const STAGE_INFO = [
  { id: 'FUSES',  title: 'RESTORE POWER',   hint: (s) => `Find the 3 fuses and socket them in the Sector 5 receptacle (${s.fuses}/3)` },
  { id: 'LEVER',  title: 'ENGAGE POWER',    hint: () => 'Pull the main lever next to the receptacle in Sector 5' },
  { id: 'VALVES', title: 'VENT THE DOMES',  hint: (s) => `Hold and vent BOTH dome valves (${(s.valveA ? 1 : 0) + (s.valveB ? 1 : 0)}/2)` },
  { id: 'MASTER', title: 'MASTER SWITCH',   hint: () => 'Throw the master switch in the Reactor room' },
  { id: 'ESCAPE', title: 'ESCAPE',          hint: () => 'Get everyone to the white truck' },
];

/**
 * @param {{fuses:number, leverPulled:boolean, valveA:boolean, valveB:boolean, masterPulled:boolean}} s
 * @returns {number} STAGE.*  (first requirement that is not yet met)
 */
export function computeStage(s) {
  if ((s.fuses | 0) < 3) return STAGE.FUSES;
  if (!s.leverPulled) return STAGE.LEVER;
  if (!(s.valveA && s.valveB)) return STAGE.VALVES;
  if (!s.masterPulled) return STAGE.MASTER;
  return STAGE.ESCAPE;
}

const RULES = {
  insertFuse:   { stage: STAGE.FUSES,  locked: 'RECEPTACLE FULL' },
  sector5Lever: { stage: STAGE.LEVER,  locked: 'LEVER LOCKED // SOCKET ALL 3 FUSES FIRST' },
  valves:       { stage: STAGE.VALVES, locked: 'VALVES LOCKED // NO POWER // PULL THE SECTOR 5 LEVER FIRST' },
  masterSwitch: { stage: STAGE.MASTER, locked: 'MASTER SWITCH LOCKED // VENT BOTH DOME VALVES FIRST' },
  truck:        { stage: STAGE.ESCAPE, locked: 'ESCAPE TRUCK LOCKED // COMPLETE ALL OBJECTIVES FIRST' },
};

/** Whether `action` may be used right now. Each action is only usable during its own step (or later for the truck). */
export function canDo(action, stage) {
  const r = RULES[action];
  if (!r) return false;
  if (action === 'truck') return stage >= r.stage;
  return stage === r.stage;
}

/** Why the action is blocked right now (text for the prompt). `done` text when the step was already finished. */
export function lockedReason(action, stage) {
  const r = RULES[action];
  if (!r) return '';
  if (stage > r.stage && action !== 'truck') return 'ALREADY COMPLETE';
  return r.locked;
}
