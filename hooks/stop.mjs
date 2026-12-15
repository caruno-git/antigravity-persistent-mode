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

// Zero-token Resting state: if background tasks/timers are still running, let the turn sleep
if (!fullyIdle && reason === 'NO_TOOL_CALL') {
  session.status = 'resting';
  session.lastStopReason = 'RESTING_FOR_BACKGROUND_TASKS';
  session.lastUpdatedAt = now;
  saveState(state, dataDir);
  process.stdout.write('{}');
  process.exit(0);
}

const remaining = formatRemaining(session.deadlineAt);

// 1. Force fix if the last run_command failed
if (session.lastCommandFailed) {
  session.continuations += 1;
  session.lastStopReason = 'LAST_COMMAND_FAILED';
  session.lastUpdatedAt = now;
  saveState(state, dataDir);
  process.stdout.write(
    JSON.stringify({
      decision: 'continue',
      reason: `[Persistent Mode ∞ — Iteration ${session.continuations}/${session.maxContinuations}, ${remaining} left] Your last command (${session.lastCommandName}) failed: ${session.lastCommandError}. Diagnose the root cause, fix it, and re-run verification until it passes.`,
    })
  );
  process.exit(0);
}

// 2. Force verification if files were edited without running any command afterwards
if (session.dirtySinceLastVerify) {
  session.continuations += 1;
  session.lastStopReason = 'UNVERIFIED_EDITS';
  session.lastUpdatedAt = now;
  saveState(state, dataDir);
  process.stdout.write(
    JSON.stringify({
      decision: 'continue',
      reason: `[Persistent Mode ∞ — Iteration ${session.continuations}/${session.maxContinuations}, ${remaining} left] You modified files without running a verification command afterwards. Run real tests, build, or checks now and verify everything passes.`,
    })
  );
  process.exit(0);
}

// 3. Hard verifyCommand gate if configured
if (session.verifyCommand) {
  const check = runVerifyCommand(session.verifyCommand, input.cwd);
  if (!check.ok) {
    session.continuations += 1;
    session.lastStopReason = 'HARD_VERIFY_FAILED';
    session.lastUpdatedAt = now;
    saveState(state, dataDir);
    process.stdout.write(
      JSON.stringify({
        decision: 'continue',
        reason: `[Persistent Mode ∞ — HARD VERIFY FAILED] \`${session.verifyCommand}\` exited non-zero:\n${check.output}\nFix the failure and verify again.`,
      })
    );
    process.exit(0);
  }
}

// 4. Mandatory hostile Verifier subagent audit if any files were edited since last audit
if (session.editedInSession && !session.verifierRanSinceEdit) {
  session.continuations += 1;
  session.lastStopReason = 'UNAUDITED_AI_CODE';
  session.lastUpdatedAt = now;
  saveState(state, dataDir);
  process.stdout.write(
    JSON.stringify({
      decision: 'continue',
      reason: `[Persistent Mode ∞ — HOSTILE AUDIT REQUIRED, ${remaining} left] You edited files and have NOT run an independent adversarial verifier yet. Launch \`invoke_subagent\` (Model: "inherit", TypeName: "self", Role: "Hostile AI-Code Auditor") and tell it explicitly: this is AI-generated code, do not be polite or trust any claims, hunt for stubs, swallowed errors, mocked/skipped tests, and edge-case bugs, and run all builds/tests from scratch. Fix every issue it finds.`,
    })
  );
  process.exit(0);
}

// 5. Mandatory Astra "keep going." pass (adversarial self-audit) on first stop attempt of each turn
if ((session.turnKeepGoingChecks || 0) < 1 && reason === 'NO_TOOL_CALL') {
  session.turnKeepGoingChecks = (session.turnKeepGoingChecks || 0) + 1;
  session.continuations += 1;
  session.lastStopReason = 'KEEP_GOING_CHECK';
  session.lastUpdatedAt = now;
  saveState(state, dataDir);
  process.stdout.write(
    JSON.stringify({
      decision: 'continue',
      reason: `[Persistent Mode ∞ — Keep Going Check, ${remaining} left] Treat your own previous output as untrusted AI-generated code. Do not sugarcoat or assume it works: check for stubs, half-implemented paths, swallowed errors, untested edge cases, or relaxed assertions. Ask yourself what you would do next if the user simply replied "keep going." Fix anything weak and re-verify before finishing.`,
    })
  );
  process.exit(0);
}

// All checks passed and "keep going" pass completed: allow clean exit
session.status = 'completed';
session.completedAt = now;
session.lastStopReason = 'VERIFIED_COMPLETE';
session.lastUpdatedAt = now;
saveState(state, dataDir);
process.stdout.write('{}');
