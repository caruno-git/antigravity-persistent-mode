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
const errStr = input.error ? String(input.error) : '';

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

const EDIT_TOOLS = new Set(['write_file', 'edit_file', 'replace_file_content', 'multi_replace_file_content']);
const VERIFY_TOOLS = new Set(['run_command', 'command_status']);

if (EDIT_TOOLS.has(toolName)) {
  session.editedInSession = true;
  session.dirtySinceLastVerify = true;
  session.verifierRanSinceEdit = false;
  session.lastUpdatedAt = Date.now();
  saveState(state, dataDir);
} else if (VERIFY_TOOLS.has(toolName)) {
  if (errStr) {
    session.lastCommandFailed = true;
    session.lastCommandError = errStr.slice(0, 400);
    session.lastCommandName = input.toolCall?.args?.CommandLine || toolName;
  } else {
    session.lastCommandFailed = false;
    session.lastCommandError = '';
    session.dirtySinceLastVerify = false;
  }
  session.lastUpdatedAt = Date.now();
  saveState(state, dataDir);
} else if (toolName === 'invoke_subagent') {
  if (!errStr) {
    session.verifierRanSinceEdit = true;
  }
  session.lastUpdatedAt = Date.now();
  saveState(state, dataDir);
}

process.stdout.write('{}');
