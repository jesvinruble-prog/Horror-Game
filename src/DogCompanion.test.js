import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { DogCompanion } from './DogCompanion.js';
import { RitchieDialogue, RITCHIE_DIALOGUE_LINES } from './RitchieDialogue.js';

test('DogCompanion initializes at requested coordinates (-3.1, 6.4, 94.4) with Ritchie nameplate', () => {
  const scene = new THREE.Scene();
  const dog = new DogCompanion(scene, null, new THREE.Vector3(-3.1, 6.4, 94.4));

  assert.equal(dog.position.x, -3.1, 'X coordinate must be -3.1');
  assert.equal(dog.position.y, 6.4, 'Y coordinate must be 6.4');
  assert.equal(dog.position.z, 94.4, 'Z coordinate must be 94.4');
  assert.equal(dog.name, 'Ritchie');

  // Verify group and nameplate are attached
  assert.equal(scene.children.includes(dog.group), true, 'Dog group must be attached to scene');
  assert.ok(dog.nameplateGroup, 'Ritchie nameplateGroup must exist');
  assert.ok(dog.nameplateGroup.position.y > 1.2, 'Nameplate must float above Ritchie');

  // Verify distance calculation
  const dist = dog.getDistanceTo(new THREE.Vector3(-3.1, 6.4, 94.4));
  assert.equal(Math.round(dist), 0, 'Distance to own coordinate should be 0');

  const playerPos = new THREE.Vector3(0, 6.46, 95);
  const distToGate = dog.getDistanceTo(playerPos);
  assert.ok(distToGate < 4.0, 'Dog should be near gate access road');
});

test('DogCompanion.selectRandomAnimationIndex returns valid index and avoids exact repeat', () => {
  const totalCount = 5;

  // Test across multiple runs
  for (let i = 0; i < 20; i++) {
    const prev = i % 5;
    const chosen = DogCompanion.selectRandomAnimationIndex(totalCount, prev);
    assert.ok(chosen >= 0 && chosen < totalCount, 'Chosen index must be within range [0, 4]');
    assert.notEqual(chosen, prev, 'Chosen index must differ from previous index to guarantee different refresh animation');
  }

  // Single count edge case
  assert.equal(DogCompanion.selectRandomAnimationIndex(1, 0), 0);
  assert.equal(DogCompanion.selectRandomAnimationIndex(0, null), 0);
});

test('DogCompanion.interact advances Ritchie 5-line typing dialogue without changing animation', () => {
  const scene = new THREE.Scene();
  let barkCount = 0;
  const mockAudio = { playDogBark: () => { barkCount++; } };
  const dog = new DogCompanion(scene, mockAudio);

  // Simulate multiple loaded skeletal actions
  let switchedAnim = false;
  dog.actions = [
    { reset: () => ({ fadeIn: () => ({ play: () => {} }) }), fadeOut: () => { switchedAnim = true; } },
    { reset: () => ({ fadeIn: () => ({ play: () => { switchedAnim = true; } }) }), fadeOut: () => {} }
  ];
  dog.currentAnimIndex = 0;
  dog.currentAnimName = 'sitting';

  // Step through all 5 lines via interact()
  for (let i = 0; i < RITCHIE_DIALOGUE_LINES.length; i++) {
    const state = dog.interact();
    assert.equal(state.isOpen, true);
    assert.equal(state.lineIndex, i);
    assert.equal(state.displayText, '> ', 'Typing animation starts with "> " prefix');

    // Simulate typing animation over time
    dog.update(0.2);
    const midText = dog.dialogue.getDisplayText();
    assert.ok(midText.startsWith('> '), 'Mid-typing text must keep "> " prefix');
    assert.ok(midText.length > 2 && midText.length < RITCHIE_DIALOGUE_LINES[i].length + 2);

    // Finish typing current line
    dog.update(5.0);
    assert.equal(dog.dialogue.getDisplayText(), `> ${RITCHIE_DIALOGUE_LINES[i]}`);
    assert.equal(dog.dialogue.isLineComplete(), true);
  }

  assert.equal(barkCount, 5);
  assert.equal(switchedAnim, false, 'Pressing E must NOT change dog animation');
  assert.equal(dog.currentAnimIndex, 0);

  // Pressing E after line 5 closes dialogue cleanly
  const closed = dog.interact();
  assert.equal(closed.isOpen, false);
  assert.equal(closed.displayText, '');
});

test('RitchieDialogue holds exact 5 lines requested by user', () => {
  const dlg = new RitchieDialogue();
  assert.equal(dlg.lines.length, 5);
  assert.equal(dlg.lines[0], 'Hey! My Name is Ritchie.. *ruff ruff');
  assert.equal(dlg.lines[1], '*ruff* My Owner Philip used to do some bad things to me... so i escaped!');
  assert.equal(dlg.lines[2], 'im here now.. in a Nuclear Power Plant in Chernobyl and I dont like this place at all..');
  assert.equal(dlg.lines[3], 'so please escape from here in time so i can join in too *ruff ruff');
  assert.equal(dlg.lines[4], 'To make me feel safe you can get a bone from somewhere around the place and give it to me.. *ruff ruff');
});

