import test from 'node:test';
import assert from 'node:assert/strict';
import { STAGE, computeStage, canDo, lockedReason, STAGE_INFO } from './ObjectiveFlow.js';

const S = (o = {}) => ({ fuses: 0, leverPulled: false, valveA: false, valveB: false, masterPulled: false, ...o });

test('stage advances strictly in order', () => {
  assert.equal(computeStage(S()), STAGE.FUSES);
  assert.equal(computeStage(S({ fuses: 2 })), STAGE.FUSES);
  assert.equal(computeStage(S({ fuses: 3 })), STAGE.LEVER);
  assert.equal(computeStage(S({ fuses: 3, leverPulled: true })), STAGE.VALVES);
  assert.equal(computeStage(S({ fuses: 3, leverPulled: true, valveA: true })), STAGE.VALVES);
  assert.equal(computeStage(S({ fuses: 3, leverPulled: true, valveA: true, valveB: true })), STAGE.MASTER);
  assert.equal(computeStage(S({ fuses: 3, leverPulled: true, valveA: true, valveB: true, masterPulled: true })), STAGE.ESCAPE);
});

test('later steps never count while an earlier one is missing', () => {
  // master pulled + valves done but lever never pulled -> still LEVER
  assert.equal(computeStage(S({ fuses: 3, valveA: true, valveB: true, masterPulled: true })), STAGE.LEVER);
  // everything done but only 2 fuses -> FUSES
  assert.equal(computeStage(S({ fuses: 2, leverPulled: true, valveA: true, valveB: true, masterPulled: true })), STAGE.FUSES);
});

test('each action is usable only during its own step; truck from the escape step on', () => {
  const actions = ['insertFuse', 'sector5Lever', 'valves', 'masterSwitch', 'truck'];
  const own = { insertFuse: STAGE.FUSES, sector5Lever: STAGE.LEVER, valves: STAGE.VALVES, masterSwitch: STAGE.MASTER };
  for (const a of actions.slice(0, 4)) {
    for (let st = 0; st <= 4; st++) assert.equal(canDo(a, st), st === own[a], `${a}@${st}`);
  }
  for (let st = 0; st <= 4; st++) assert.equal(canDo('truck', st), st >= STAGE.ESCAPE);
  assert.equal(canDo('nonsense', 2), false);
});

test('master switch cannot be used before the valves are vented', () => {
  assert.equal(canDo('masterSwitch', STAGE.VALVES), false);
  assert.match(lockedReason('masterSwitch', STAGE.VALVES), /VENT BOTH/);
  assert.equal(canDo('masterSwitch', STAGE.MASTER), true);
  assert.equal(lockedReason('masterSwitch', STAGE.ESCAPE), 'ALREADY COMPLETE');
});

test('hints report progress', () => {
  assert.match(STAGE_INFO[0].hint(S({ fuses: 2 })), /2\/3/);
  assert.match(STAGE_INFO[2].hint(S({ valveA: true })), /1\/2/);
});
