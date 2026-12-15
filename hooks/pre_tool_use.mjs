import fs from 'node:fs';
import {
  resolveDataDir,
  loadState,
  saveState,
  getOrInitEffectiveSession,
  isSessionActive,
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
const toolName = input.toolCall?.name || '';

if (!conversationId || !toolName) {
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

// Block ask_question so the model cannot stall asking the user trivial choices mid-run
if (toolName === 'ask_question' && state.blockAskQuestion !== false) {
  process.stdout.write(
    JSON.stringify({
      decision: 'deny',
      reason:
        'Persistent Mode (∞): do not pause to ask the user. Pick the best default, implement it, and verify it yourself.',
    })
  );
  process.exit(0);
}

process.stdout.write('{}');
