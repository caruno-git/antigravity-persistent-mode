import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  resolveDataDir,
  loadState,
  saveState,
  createSession,
  clampDuration,
  clampContinuations,
  formatRemaining,
} from './store.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PLUGIN_ROOT = path.resolve(__dirname, '..');
const APP_URI = 'ui://persistent-mode/app.html';
const APP_HTML_PATH = path.join(PLUGIN_ROOT, 'ui', 'dist', 'app.html');
const DATA_DIR = resolveDataDir();

function getSnapshot() {
  const state = loadState(DATA_DIR);
  const sessions = Object.values(state.conversations || {})
    .map((s) => ({
      ...s,
      remainingLabel: formatRemaining(s.deadlineAt),
      isExpired: Boolean(s.deadlineAt && Date.now() > s.deadlineAt),
    }))
    .sort((a, b) => (b.lastUpdatedAt || b.startedAt || 0) - (a.lastUpdatedAt || a.startedAt || 0))
    .slice(0, 30);

  return {
    now: Date.now(),
    globalEnabled: Boolean(state.globalEnabled),
    defaultDurationMinutes: state.defaultDurationMinutes,
    defaultMaxContinuations: state.defaultMaxContinuations,
    currentTimeReminder: state.currentTimeReminder !== false,
    nonBlockingInput: state.nonBlockingInput !== false,
    activeCount: sessions.filter((s) => s.enabled && (s.status === 'active' || s.status === 'resting')).length,
    sessions,
  };
}

function formatSnapshotText(snap, targetConvId) {
  const lines = [
    `Persistent Mode (∞): ${snap.globalEnabled ? 'ВКЛ глобально' : 'ВЫКЛ глобально'} | Дефолт: ${snap.defaultDurationMinutes}м, до ${snap.defaultMaxContinuations} итераций | Активных: ${snap.activeCount}`,
  ];
  const target = targetConvId
    ? snap.sessions.find((s) => s.conversationId === targetConvId)
    : snap.sessions[0];
  if (target) {
    lines.push(
      `Сессия ${target.conversationId.slice(0, 8)}: status=${target.status}, итерации=${target.continuations}/${target.maxContinuations}, осталось=${target.remainingLabel}` +
        (target.goal ? `, цель="${target.goal}"` : '')
    );
  }
  return lines.join('\n');
}

function resolveConvId(argConvId) {
  return (argConvId && String(argConvId).trim()) || process.env.ANTIGRAVITY_CONVERSATION_ID || 'default';
}

const server = new McpServer({
  name: 'persistent-mode',
  version: '1.0.0',
});

server.registerResource(
  'persistent-mode-app',
  APP_URI,
  {
    title: 'Persistent Mode (∞)',
    description: 'GPT-6.3 Astra style Persistent Mode control panel for Antigravity.',
    mimeType: 'text/html;profile=mcp-app',
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = fs.readFileSync(APP_HTML_PATH, 'utf8');
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: 'text/html;profile=mcp-app',
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    };
  }
);

server.registerTool(
  'open_persistent_mode',
  {
    title: 'Persistent Mode (∞)',
    description:
      'Open the Persistent Mode (∞) control panel to toggle autonomous execution, configure deadlines (up to 24h), and monitor active loops.',
    inputSchema: {},
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'global', title: 'Persistent Mode ∞' },
          { type: 'aux_pane', title: 'Persistent Mode ∞' },
        ],
      },
    },
  },
  async () => {
    const snap = getSnapshot();
    return {
      content: [{ type: 'text', text: formatSnapshotText(snap) }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'persistent_start',
  {
    title: 'Start Persistent Mode',
    description:
      'Activate GPT-6.3 Astra style Persistent Mode (∞) for a conversation with an explicit goal, deadline (up to 1440 min / 24h), and verification command.',
    inputSchema: {
      conversationId: z.string().optional().describe('Conversation ID (defaults to current conversation).'),
      goal: z.string().optional().describe('Clear end goal / acceptance criteria.'),
      verifyCommand: z.string().optional().describe('Optional shell command to verify success (e.g. npm test).'),
      durationMinutes: z.number().min(5).max(1440).optional().describe('Time budget in minutes (5..1440, default 240).'),
      maxContinuations: z.number().min(1).max(200).optional().describe('Maximum auto-continuations by the Stop hook (default 20).'),
    },
  },
  async (args = {}) => {
    const convId = resolveConvId(args.conversationId);
    const state = loadState(DATA_DIR);
    const session = createSession(state, convId, {
      goal: args.goal,
      verifyCommand: args.verifyCommand,
      durationMinutes: args.durationMinutes,
      maxContinuations: args.maxContinuations,
      enabled: true,
    });
    saveState(state, DATA_DIR);
    const snap = getSnapshot();
    return {
      content: [
        {
          type: 'text',
          text: `Persistent Mode ∞ включён для ${convId}: бюджет ${session.durationMinutes}м (до ${session.maxContinuations} итераций).`,
        },
      ],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'persistent_status',
  {
    title: 'Persistent Mode Status',
    description: 'Check remaining time, iteration count, and active goal for Persistent Mode.',
    inputSchema: {
      conversationId: z.string().optional(),
    },
  },
  async (args = {}) => {
    const convId = resolveConvId(args.conversationId);
    const snap = getSnapshot();
    return {
      content: [{ type: 'text', text: formatSnapshotText(snap, convId) }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'persistent_complete',
  {
    title: 'Complete Persistent Goal',
    description:
      'Mark the current Persistent Mode goal as verified and completed so the Stop hook allows the session to finish cleanly. Requires an Independent Verifier subagent PASS verdict.',
    inputSchema: {
      conversationId: z.string().optional(),
      summary: z.string().describe('Short summary of what was accomplished.'),
      verificationEvidence: z.string().describe('Observed test/build/check output confirming success.'),
      verifierVerdict: z
        .enum(['PASS', 'FAIL'])
        .describe('Verdict returned by the Independent Verifier subagent (must be PASS).'),
      verifierConversationId: z
        .string()
        .describe('Conversation ID of the Independent Verifier subagent that verified the work.'),
    },
  },
  async (args = {}) => {
    const convId = resolveConvId(args.conversationId);
    const verdict = args.verifierVerdict;
    const verifierId = String(args.verifierConversationId || '').trim();
    const evidence = String(args.verificationEvidence || '').trim();

    if (verdict !== 'PASS' || !verifierId || !evidence) {
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: 'Completion rejected: mandatory Independent Verifier gate not satisfied. Launch an Independent Verifier subagent (invoke_subagent, Model: "inherit", TypeName: "self"), obtain VERDICT: PASS, and provide verifierVerdict="PASS", verifierConversationId, and verificationEvidence.',
          },
        ],
      };
    }

    const state = loadState(DATA_DIR);
    const existing = state.conversations[convId] || createSession(state, convId, { enabled: false });
    existing.status = 'completed';
    existing.enabled = false;
    existing.completedAt = Date.now();
    existing.lastUpdatedAt = Date.now();
    existing.summary = String(args.summary || '').trim();
    existing.verificationEvidence = evidence;
    existing.verifierConversationId = verifierId;
    existing.verifierVerdict = verdict;
    existing.lastStopReason = 'GOAL_COMPLETED';
    state.conversations[convId] = existing;
    saveState(state, DATA_DIR);
    const snap = getSnapshot();
    return {
      content: [
        {
          type: 'text',
          text: `Persistent Mode ∞ завершён (${convId}) с проверкой ${verifierId}: ${existing.summary || 'Goal completed'}.`,
        },
      ],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'persistent_stop',
  {
    title: 'Stop Persistent Mode',
    description: 'Disable Persistent Mode for a conversation without marking the goal complete.',
    inputSchema: {
      conversationId: z.string().optional(),
    },
  },
  async (args = {}) => {
    const convId = resolveConvId(args.conversationId);
    const state = loadState(DATA_DIR);
    if (state.conversations[convId]) {
      state.conversations[convId].enabled = false;
      state.conversations[convId].status = 'stopped';
      state.conversations[convId].lastStopReason = 'MANUAL_STOP';
      state.conversations[convId].lastUpdatedAt = Date.now();
      saveState(state, DATA_DIR);
    }
    const snap = getSnapshot();
    return {
      content: [{ type: 'text', text: `Persistent Mode ∞ остановлен для ${convId}.` }],
      structuredContent: snap,
    };
  }
);

// App-only tools for the UI
server.registerTool(
  'app_get_state',
  {
    title: 'Get Persistent Mode State (App Only)',
    description: 'Internal UI refresh tool.',
    inputSchema: {},
    _meta: { ui: { visibility: ['app'] } },
  },
  async () => {
    const snap = getSnapshot();
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_toggle_global',
  {
    title: 'Update Global Persistent Settings (App Only)',
    description: 'Toggle global Persistent Mode ∞ and update default budget/iterations.',
    inputSchema: {
      globalEnabled: z.boolean().optional(),
      defaultDurationMinutes: z.number().min(5).max(1440).optional(),
      defaultMaxContinuations: z.number().min(1).max(200).optional(),
      currentTimeReminder: z.boolean().optional(),
      nonBlockingInput: z.boolean().optional(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async (args = {}) => {
    const state = loadState(DATA_DIR);
    if (typeof args.globalEnabled === 'boolean') state.globalEnabled = args.globalEnabled;
    if (args.defaultDurationMinutes !== undefined) {
      state.defaultDurationMinutes = clampDuration(args.defaultDurationMinutes);
      for (const s of Object.values(state.conversations || {})) {
        if (s.status === 'active' || s.status === 'resting') {
          s.durationMinutes = state.defaultDurationMinutes;
          s.deadlineAt = (s.startedAt || Date.now()) + s.durationMinutes * 60_000;
          if (s.deadlineAt < Date.now()) s.deadlineAt = Date.now() + s.durationMinutes * 60_000;
        }
      }
    }
    if (args.defaultMaxContinuations !== undefined) {
      state.defaultMaxContinuations = clampContinuations(args.defaultMaxContinuations);
      for (const s of Object.values(state.conversations || {})) {
        if (s.status === 'active' || s.status === 'resting') {
          s.maxContinuations = state.defaultMaxContinuations;
        }
      }
    }
    if (typeof args.currentTimeReminder === 'boolean') {
      state.currentTimeReminder = args.currentTimeReminder;
    }
    if (typeof args.nonBlockingInput === 'boolean') {
      state.nonBlockingInput = args.nonBlockingInput;
    }
    saveState(state, DATA_DIR);
    const snap = getSnapshot();
    return {
      content: [{ type: 'text', text: 'updated' }],
      structuredContent: snap,
    };
  }
);

server.registerTool(
  'app_manage_session',
  {
    title: 'Manage Persistent Session (App Only)',
    description: 'Stop, complete, or delete a conversation session from the UI.',
    inputSchema: {
      action: z.enum(['stop', 'complete', 'resume', 'delete']),
      conversationId: z.string(),
    },
    _meta: { ui: { visibility: ['app'] } },
  },
  async ({ action, conversationId }) => {
    const state = loadState(DATA_DIR);
    const s = state.conversations[conversationId];
    if (action === 'delete') {
      delete state.conversations[conversationId];
    } else if (s) {
      s.lastUpdatedAt = Date.now();
      if (action === 'stop') {
        s.enabled = false;
        s.status = 'stopped';
        s.lastStopReason = 'UI_STOP';
      } else if (action === 'complete') {
        s.enabled = false;
        s.status = 'completed';
        s.completedAt = Date.now();
        s.lastStopReason = 'UI_COMPLETE';
      } else if (action === 'resume') {
        s.enabled = true;
        s.status = 'active';
        s.deadlineAt = Date.now() + clampDuration(s.durationMinutes) * 60_000;
        s.lastStopReason = '';
      }
    }
    saveState(state, DATA_DIR);
    const snap = getSnapshot();
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: snap,
    };
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
