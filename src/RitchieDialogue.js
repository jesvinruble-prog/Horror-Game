/**
 * NUCLEAR OPACITY - RITCHIE DIALOGUE STATE MACHINE
 * Pure, deterministic state & typing-animation controller for Ritchie's 5-line dialogue.
 */

export const RITCHIE_DIALOGUE_LINES = [
  'Hey! My Name is Ritchie.. *ruff ruff',
  '*ruff* My Owner Philip used to do some bad things to me... so i escaped!',
  'im here now.. in a Nuclear Power Plant in Chernobyl and I dont like this place at all..',
  'so please escape from here in time so i can join in too *ruff ruff',
  'To make me feel safe you can get a bone from somewhere around the place and give it to me.. *ruff ruff'
];

export class RitchieDialogue {
  /**
   * @param {string[]} [lines]
   * @param {number} [charsPerSecond]
   */
  constructor(lines = RITCHIE_DIALOGUE_LINES, charsPerSecond = 38) {
    this.lines = lines;
    this.charsPerSecond = charsPerSecond;
    this.lineIndex = -1;
    this.typedCount = 0;
    this.isOpen = false;
  }

  /**
   * Advances to the next dialogue line and restarts the typing animation.
   * Closes cleanly after the final line so the next interaction starts fresh from line 1.
   * @returns {{ isOpen: boolean, lineIndex: number, totalLines: number, displayText: string }}
   */
  advance() {
    if (this.lineIndex + 1 >= this.lines.length) {
      this.close();
      return this.getState();
    }

    this.lineIndex += 1;
    this.typedCount = 0;
    this.isOpen = true;
    return this.getState();
  }

  /**
   * Closes the dialogue box and resets line progress.
   */
  close() {
    this.lineIndex = -1;
    this.typedCount = 0;
    this.isOpen = false;
  }

  /**
   * Advances typing animation based on frame delta time.
   * @param {number} delta - Elapsed seconds since last frame
   * @returns {boolean} True if visible text changed on this tick
   */
  update(delta) {
    if (!this.isOpen || this.lineIndex < 0 || this.lineIndex >= this.lines.length) {
      return false;
    }

    const fullLen = this.lines[this.lineIndex].length;
    if (this.typedCount >= fullLen) {
      return false;
    }

    const prevWhole = Math.floor(this.typedCount);
    this.typedCount = Math.min(fullLen, this.typedCount + Math.max(0, delta) * this.charsPerSecond);
    return Math.floor(this.typedCount) !== prevWhole;
  }

  /**
   * Returns the current line text prefixed with "> ".
   * @returns {string}
   */
  getDisplayText() {
    if (!this.isOpen || this.lineIndex < 0 || this.lineIndex >= this.lines.length) {
      return '';
    }
    const line = this.lines[this.lineIndex];
    const count = Math.max(0, Math.min(line.length, Math.floor(this.typedCount)));
    return `> ${line.slice(0, count)}`;
  }

  /**
   * Whether the current line has finished typing.
   * @returns {boolean}
   */
  isLineComplete() {
    if (!this.isOpen || this.lineIndex < 0 || this.lineIndex >= this.lines.length) {
      return false;
    }
    return Math.floor(this.typedCount) >= this.lines[this.lineIndex].length;
  }

  /**
   * Snapshot of current dialogue state.
   */
  getState() {
    return {
      isOpen: this.isOpen,
      lineIndex: this.lineIndex,
      totalLines: this.lines.length,
      displayText: this.getDisplayText(),
      isComplete: this.isLineComplete()
    };
  }
}
