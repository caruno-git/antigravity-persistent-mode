import fs from 'node:fs';
import {
  resolveDataDir,
  loadState,
  saveState,
  getOrInitEffectiveSession,
  isSessionActive,
  formatRemaining,
} from '../server/store.mjs';

function readStdinJson() {
  try {
    const raw = fs.readFileSync(0, 'utf8').trim();
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

const input = readStdinJson();
const conversationId = input.conversationId || '';
const reason = input.terminationReason || '';
const fullyIdle = input.fullyIdle !== false;

if (!conversationId || reason === 'USER_CANCELED' || reason === 'MAX_TOKEN_BUDGET_EXCEEDED') {
  process.stdout.write('{}');
  process.exit(0);
}

const dataDir = resolveDataDir();
const state = loadState(dataDir);
const session = getOrInitEffectiveSession(state, conversationId, input.lastUserInput || '');

if (!isSessionActive(session)) {
  process.stdout.write('{}');
  process.exit(0);
}

const now = Date.now();

// Respect deadline
if (session.deadlineAt && now > session.deadlineAt) {
  session.status = 'stopped';
  session.lastStopReason = 'DEADLINE_EXCEEDED';
  session.lastUpdatedAt = now;
  saveState(state, dataDir);
  process.stdout.write('{}');
  process.exit(0);
}

// Respect continuation cap
if (session.continuations >= session.maxContinuations) {
  session.status = 'stopped';
  session.lastStopReason = 'MAX_CONTINUATIONS_REACHED';
  session.lastUpdatedAt = now;
  saveState(state, dataDir);
  process.stdout.write('{}');
  process.exit(0);
}

// Zero-token Resting state: if background tasks/timers are still running and model stopped normally, let it rest until wakeup
if (!fullyIdle && reason === 'NO_TOOL_CALL') {
  session.status = 'resting';
  session.lastStopReason = 'RESTING_FOR_BACKGROUND_TASKS';
  session.lastUpdatedAt = now;
  saveState(state, dataDir);
  process.stdout.write('{}');
  process.exit(0);
}

// Otherwise, continue the autonomous loop!
session.continuations += 1;
session.status = 'active';
session.lastStopReason = reason || 'AUTO_CONTINUE';
session.lastUpdatedAt = now;
saveState(state, dataDir);

const remaining = formatRemaining(session.deadlineAt);
const verifyHint = session.verifyCommand
  ? `Run \`${session.verifyCommand}\` to verify your changes.`
  : 'Run real verification (build, tests, lint, or runtime check) to confirm everything works.';

const prompt = [
  `[Persistent Mode ∞ — Iteration ${session.continuations}/${session.maxContinuations}, ${remaining} left]`,
  `Previous stop reason: ${reason || 'NO_TOOL_CALL'}.`,
  `Ask yourself what you would do next if the user simply replied "keep going." If that would meaningfully improve, complete, or verify the requested result and is within scope, do it now and reassess.`,
  verifyHint,
  `If anything failed, diagnose the root cause and try a different approach.`,
  `Once all acceptance criteria are verified passing, call \`persistent_complete\` with your verification summary so this session can finish cleanly.`,
].join(' ');

process.stdout.write(
  JSON.stringify({
    decision: 'continue',
    reason: prompt,
  })
);
