// What a person can do in every situation. "yes" means allowed, and "no" gives part of the reason they see.
import test from 'node:test';
import assert from 'node:assert/strict';
import { REQUESTS, SITUATIONS } from './helpers/person.js';

const on = 'already on',
  off = 'already off',
  first = 'Check in first',
  turnOn = 'Turn on your check-ins',
  notPaused = 'not paused',
  noTimer = 'No timer',
  running = 'already running',
  endTimer = 'End your timer first',
  fixed = "can't be moved now";
const always = { begin: on, checkIn: 'yes', sos: 'yes', method: 'yes', asks: 'yes', resume: notPaused };
const noTimerRunning = { endTimer: noTimer, addTime: noTimer, startTimer: 'yes' };
const timerRunning = { endTimer: 'yes', addTime: 'yes', startTimer: running, quickTest: endTimer };
const quiet = { stop: 'yes', pause: 'yes', postpone: 'yes', settings: 'yes', contacts: 'yes', quickTest: 'yes' };
const waitingForAnswer = {
  stop: 'yes',
  pause: 'yes',
  postpone: 'yes',
  settings: first,
  contacts: first,
  quickTest: first
};
const alert = {
  stop: first,
  pause: first,
  postpone: fixed,
  settings: first,
  contacts: first,
  quickTest: first,
  startTimer: first
};

const EXPECTED = {
  waiting: { ...always, ...quiet, ...noTimerRunning },
  reminded: { ...always, ...waitingForAnswer, ...noTimerRunning },
  'missed a check-in': { ...always, ...waitingForAnswer, ...noTimerRunning },
  'last warning': { ...always, ...waitingForAnswer, ...noTimerRunning },
  alert: { ...always, ...noTimerRunning, ...alert },
  handled: { ...always, ...noTimerRunning, ...alert },
  'asked for help': { ...always, ...noTimerRunning, ...alert, sos: 'already been told' },
  paused: { ...always, ...quiet, ...noTimerRunning, resume: 'yes', postpone: fixed },
  'quick test': { ...always, ...noTimerRunning, ...alert, stop: 'yes', pause: 'yes' },
  'quick test alert': { ...always, ...noTimerRunning, ...alert },
  'said safe by a contact': { ...always, ...quiet, ...noTimerRunning },
  'timer running': { ...always, ...quiet, ...timerRunning },
  'timer nearly over': { ...always, ...quiet, ...timerRunning, contacts: first },
  'timer ran out': { ...always, ...quiet, ...timerRunning, contacts: first },
  // The usual check-in can still be moved or changed while the timer's alert is on.
  'timer alert': { ...always, ...alert, ...timerRunning, postpone: 'yes', settings: 'yes', addTime: fixed },
  'timer alert, paused': { ...always, ...alert, ...timerRunning, resume: 'yes', settings: 'yes', addTime: fixed },
  'alert, timer running': { ...always, ...alert, ...timerRunning }
};

test('the table covers every situation and action', () => {
  assert.deepEqual(
    Object.keys(EXPECTED).sort(),
    Object.keys(SITUATIONS)
      .filter(x => x !== 'check-ins off')
      .sort()
  );
  for (const row of Object.values(EXPECTED)) assert.deepEqual(Object.keys(row).sort(), Object.keys(REQUESTS).sort());
});
for (const [situation, row] of Object.entries(EXPECTED))
  test(`what is allowed: ${situation}`, () => {
    for (const [action, answer] of Object.entries(row)) {
      const { error = 'yes' } = SITUATIONS[situation]().try(action, REQUESTS[action]);
      assert.ok(
        answer === 'yes' ? error === 'yes' : error.includes(answer),
        `${action}: expected "${answer}", got "${error}"`
      );
    }
  });
