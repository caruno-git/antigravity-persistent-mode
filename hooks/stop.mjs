import fs from 'node:fs';
import { execSync } from 'node:child_process';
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

function runVerifyCommand(cmd, cwd) {
  try {
    const out = execSync(cmd, {
      cwd: cwd || process.cwd(),
      timeout: 25_000,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return { ok: true, output: String(out || '').slice(-600) };
  } catch (err) {
    const stdout = err?.stdout ? String(err.stdout) : '';
    const stderr = err?.stderr ? String(err.stderr) : '';
    const msg = (stderr || stdout || err?.message || 'Verification failed').slice(-800);
    return { ok: false, output: msg };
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

if (!session) {
  process.stdout.write('{}');
  process.exit(0);
}

const now = Date.now();

// Hard verifyCommand gate: even if the model called persistent_complete, run verifyCommand if configured
if (session.status === 'completed' && session.verifyCommand) {
  const check = runVerifyCommand(session.verifyCommand, input.cwd);
  if (!check.ok) {
    session.status = 'active';
    session.enabled = true;
    session.continuations = (session.continuations || 0) + 1;
    session.lastStopReason = 'HARD_VERIFY_FAILED';
    session.lastUpdatedAt = now;
    saveState(state, dataDir);

    process.stdout.write(
      JSON.stringify({
        decision: 'continue',
        reason: `[Persistent Mode ∞ — HARD VERIFY GATE FAILED] \`${session.verifyCommand}\` exited non-zero after completion claim:\n${check.output}\nFix the failure, re-run your Independent Verifier subagent, and only then call \`persistent_complete\`.`,
      })
    );
    process.exit(0);
  }
}

if (!isSessionActive(session)) {
  process.stdout.write('{}');
  process.exit(0);
}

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
  `Mandatory gate: before calling \`persistent_complete\`, launch an Independent Verifier subagent (\`invoke_subagent\` with \`Model: "inherit"\`, \`TypeName: "self"\`, Role \`"Independent Verifier"\`) to verify from scratch and obtain \`VERDICT: PASS\`.`,
].join(' ');

process.stdout.write(
  JSON.stringify({
    decision: 'continue',
    reason: prompt,
  })
);
