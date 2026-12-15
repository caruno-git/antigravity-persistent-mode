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
const prevJson = JSON.stringify(state.conversations[conversationId] || null);
const session = getOrInitEffectiveSession(state, conversationId, input.lastUserInput || '');

if (session && JSON.stringify(session) !== prevJson) {
  saveState(state, dataDir);
}

if (!isSessionActive(session)) {
  process.stdout.write('{}');
  process.exit(0);
}

if (session.status === 'resting') {
  session.status = 'active';
  session.lastUpdatedAt = Date.now();
  saveState(state, dataDir);
}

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

  if (invocationNum <= 1) {
    parts.push(
      `Be extremely persistent. Use your 24-hour time budget fully to produce the best answer you can. Keep improving and verifying your work before submitting your final answer.`
    );
    parts.push(
      `Before ending your turn, ask yourself what you would do next if the user simply replied "keep going." If that would meaningfully improve, complete, or verify the requested result and is within scope, do it now and reassess.`
    );
    parts.push(
      `Do not stop with unverified edits or failing commands. Run real tests/builds, self-correct on failures, and use background tasks or \`schedule\` for zero-token waits.`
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
