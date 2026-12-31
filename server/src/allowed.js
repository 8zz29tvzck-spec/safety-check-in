// What a person or a contact may do now, and whether it needs the PIN. Nothing else decides this:
// the server refuses with these reasons, and the app is sent the same answers (can), so a screen never offers what would be refused.
import { TEST_MINUTES, contactMoves, isLive } from './rules.js';
import { anyLive, moves, onRun, running } from './tracks.js';

const MIN = 60000;
// pin: "always" for anything that could reduce protection. "answer" when the PIN shows that it is really them:
// during an alert, or whenever they choose to check in with it. Left out when it is never needed.
// whenOff: works before check-ins are turned on.
// no: the reason it is refused in this situation, or nothing when it is allowed.
const TABLE = {
  begin: { whenOff: true, no: x => !x.off && 'Your check-ins are already on.' },
  stop: { pin: 'always', no: x => x.alert && 'An alert is active. Check in first.' },
  checkIn: { pin: 'answer' },
  // Help is refused only when it would change nothing.
  sos: {
    no: x =>
      !x.contacts
        ? 'You have no contacts to alert. In danger, call 000.'
        : x.helpAsked && 'Your contacts have already been told you need help.'
  },
  quickTest: {
    no: x =>
      x.timer
        ? 'End your timer first, then start a quick test.'
        : !x.settled
          ? 'Check in first, then start a quick test.'
          : x.untilNext < TEST_MINUTES * MIN && 'Your next check-in is too close. Run the test after it.'
  },
  pause: { pin: 'always', no: x => x.alert && 'An alert is active. Check in first.' },
  resume: { no: x => !x.paused && 'Check-ins are not paused.' },
  postpone: { pin: 'answer', no: x => (x.mainAlert || x.test || x.paused) && "This check-in can't be moved now." },
  settings: { pin: 'always', no: x => !x.settled && 'Check in first, then change your settings.' },
  contacts: {
    pin: 'always',
    whenOff: true,
    no: x => !((x.off || x.settled) && x.timerSettled) && 'Check in first, then change your contacts.'
  },
  method: { pin: 'always', whenOff: true },
  asks: { whenOff: true },
  helpOrder: { pin: 'always', whenOff: true },
  startTimer: {
    no: x => (x.timer ? 'A timer is already running.' : (x.test || x.alert) && 'Check in first, then start a timer.')
  },
  endTimer: { pin: 'answer', no: x => !x.timer && 'No timer is running.' },
  addTime: {
    pin: 'answer',
    no: x => (!x.timer ? 'No timer is running.' : x.timerAlert && "This check-in can't be moved now.")
  }
};
const situation = (s, now) => ({
  off: s.phase === 'off',
  paused: s.phase === 'paused',
  test: s.quick,
  // Nothing is waiting for an answer.
  settled: ['wait', 'paused'].includes(s.phase) && !s.quick,
  mainAlert: isLive(s),
  timerAlert: !!s.side && isLive(s.side),
  alert: anyLive(s),
  helpAsked: [s, s.side].some(t => t && isLive(t) && t.sos),
  timer: running(s),
  timerSettled: !running(s) || s.side.phase === 'wait',
  contacts: s.contacts.length,
  untilNext: s.next - now
});

export const isAction = name => Object.hasOwn(TABLE, name);
// Why this is refused now, or '' when it is allowed.
export function refusal(s, name, now) {
  const x = situation(s, now),
    { whenOff, no } = TABLE[name];
  return (x.off && !whenOff ? 'Turn on your check-ins first.' : no?.(x)) || '';
}
export const needsPin = (s, name) =>
  TABLE[name].pin === 'always' || (TABLE[name].pin === 'answer' && (s.method === 'pin' || anyLive(s)));
// Everything that is allowed now, for the app.
export const can = (s, now) =>
  Object.fromEntries(
    Object.keys(TABLE)
      .filter(name => !refusal(s, name, now))
      .map(name => [name, true])
  );

export function act(s, name, now, request = {}) {
  const error = refusal(s, name, now);
  return error ? { error } : moves[name](s, now, request);
}

// What a contact may answer. t: the check-ins or timer that the alert belongs to.
const ENDED = 'This alert has ended.',
  someoneElse = (t, id) => t.phase === 'handling' && t.handler !== id;
const ANSWERS = {
  handle: (t, id) => someoneElse(t, id) && `${t.contacts.find(c => c.id === t.handler).name} is already handling this.`,
  news: (t, id) => (t.phase !== 'handling' || t.handler !== id) && 'Choose "I\'m handling it" first.',
  cant: (t, id) => someoneElse(t, id) && 'Someone else is handling this.',
  safe: () => ''
};
function contactRefusal(t, run, now, { id, action }) {
  if (action === 'undo') return t.undo?.by === id && now <= t.undo.until ? '' : 'This can no longer be undone.';
  if (t.run !== run || !isLive(t) || !t.told.includes(id)) return ENDED;
  return Object.hasOwn(ANSWERS, action) ? ANSWERS[action](t, id) : 'Unknown action.';
}
// run: the alert that the contact's link belongs to.
export function contactActs(s, run, now, request) {
  const out = onRun(s, run, t => {
    const error = contactRefusal(t, run, now, request);
    return error ? { error } : contactMoves[request.action](t, now, request);
  });
  return out || { error: ENDED };
}
