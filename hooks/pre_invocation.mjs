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
const invocationNum = Number(input.invocationNum) || 0;

if (!conversationId) {
  process.stdout.write('{}');
  process.exit(0);
}

const dataDir = resolveDataDir();
const state = loadState(dataDir);
const existed = Boolean(state.conversations[conversationId]);
const session = getOrInitEffectiveSession(state, conversationId, input.lastUserInput || '');

if (!existed && session) {
  saveState(state, dataDir);
}

if (!isSessionActive(session)) {
  process.stdout.write('{}');
  process.exit(0);
}

// Wake up from resting state when a new invocation runs
if (session.status === 'resting') {
  session.status = 'active';
  session.lastUpdatedAt = Date.now();
  saveState(state, dataDir);
}

// Inject time-aware + persistent_turn_budget protocol reminder
if (invocationNum <= 1 || state.currentTimeReminder !== false) {
  const nowStr = new Date().toLocaleTimeString('ru-RU', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const remaining = formatRemaining(session.deadlineAt);
  const deadlineStr = session.deadlineAt
    ? new Date(session.deadlineAt).toISOString()
    : 'unlimited';
  const parts = [
    `[Persistent Mode ∞ | ${nowStr} | Left: ${remaining} | Iter: ${session.continuations}/${session.maxContinuations}]`,
    `The task deadline is ${deadlineStr}.`,
  ];
  if (session.goal) parts.push(`Goal: ${session.goal}.`);
  if (session.verifyCommand) parts.push(`Verify: \`${session.verifyCommand}\`.`);
  if (invocationNum <= 1) {
    parts.push(
      `Be extremely persistent. Use your time budget fully to produce the best answer you can. Keep improving and verifying your work before submitting your final answer.`
    );
    parts.push(
      `Before ending your turn, ask yourself what you would do next if the user simply replied "keep going." If that would meaningfully improve, complete, or verify the requested result and is within scope, do it now and reassess.`
    );
    if (state.nonBlockingInput !== false) {
      parts.push(
        `Non-blocking mode ON: do not pause for minor clarifications or ask_question; pick sensible defaults and keep executing.`
      );
    }
    parts.push(
      `Mandatory verification gate: before calling \`persistent_complete\`, you MUST run an Independent Verifier subagent (\`invoke_subagent\` with \`Model: "inherit"\`, \`TypeName: "self"\`, Role \`"Independent Verifier"\`) to check files and run tests from scratch, then pass its \`verifierConversationId\` and \`verifierVerdict: "PASS"\` to \`persistent_complete\`.`
    );
    parts.push(
      `You can use \`persistent_status\` to check current time and remaining budget, and \`schedule\`/background tasks for zero-token Resting waits.`
    );
  }

  process.stdout.write(
    JSON.stringify({
      injectSteps: [
        {
          systemMessage: {
            systemMessage: parts.join(' '),
          },
        },
      ],
    })
  );
  process.exit(0);
}

process.stdout.write('{}');
