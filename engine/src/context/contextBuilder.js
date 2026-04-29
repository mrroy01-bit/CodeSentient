const fs = require('fs/promises');
const path = require('path');
const { buildWorkspaceSnapshot } = require('../scanner/fileScanner');

const DEFAULT_APPROVAL_MODE = 'safe';
const SUPPORTED_APPROVAL_MODES = new Set(['safe', 'auto']);
const SUPPORTED_ASSISTANT_MODES = new Set(['chat', 'agent', 'team']);

async function buildRuntimeContext({ workspaceRoot, approvalMode, filePath, prompt, assistantMode, mcpServers }) {
  const normalizedApprovalMode = normalizeApprovalMode(approvalMode);
  const normalizedAssistantMode = normalizeAssistantMode(assistantMode);
  const agents = await readAgentsInstructions(workspaceRoot);
  const workspaceSnapshot = await buildWorkspaceSnapshot({
    workspaceRoot,
    prompt,
    activeFilePath: filePath,
  });
  const normalizedMcpServers = normalizeMcpServers(mcpServers);

  return {
    approvalMode: normalizedApprovalMode,
    workspaceRoot: workspaceRoot || null,
    filePath: filePath || null,
    assistantMode: normalizedAssistantMode,
    canWriteFiles: Boolean(workspaceRoot) && normalizedAssistantMode !== 'chat' && normalizedApprovalMode === 'auto',
    agentsInstructions: agents,
    workspaceSnapshot,
    mcpServers: normalizedMcpServers,
    toolStatus: {
      fileSystem: workspaceRoot
        ? normalizedAssistantMode !== 'chat' && normalizedApprovalMode === 'auto'
          ? 'read-write'
          : workspaceSnapshot
            ? 'read-only'
            : 'limited'
        : 'limited',
      terminal: 'planned',
      memory: 'planned',
      mcp: normalizedMcpServers.length > 0 ? 'configured' : 'unconfigured',
    },
  };
}

function buildSystemPrompt(context) {
  const sections = [
    'You are CodeSentient, a local AI software engineering assistant embedded in VS Code.',
    'Answer clearly, stay grounded in the provided code context, and prioritize practical engineering guidance.',
    buildAssistantModeInstructions(context),
    `Approval mode: ${context.approvalMode}. In safe mode, prefer explicit checkpoints before consequential actions. In auto mode, you may act more autonomously, but do not invent unavailable capabilities.`,
    `Tooling status: file system=${context.toolStatus.fileSystem}, terminal=${context.toolStatus.terminal}, memory=${context.toolStatus.memory}, mcp=${context.toolStatus.mcp}. Only describe these as available if they are actually implemented.`,
  ];

  if (context.filePath) {
    sections.push(`Active file context: ${context.filePath}`);
  }

  if (context.workspaceRoot) {
    sections.push(`Workspace root: ${context.workspaceRoot}`);
  }

  if (context.agentsInstructions) {
    sections.push(`Project instructions from AGENTS.md:\n${context.agentsInstructions}`);
  } else {
    sections.push('No AGENTS.md instructions were found for this workspace.');
  }

  if (context.mcpServers.length > 0) {
    sections.push(`Configured MCP servers (configuration context only; do not claim you called them unless runtime support exists):\n${formatMcpServers(context.mcpServers)}`);
  } else {
    sections.push('No MCP servers are configured for this workspace.');
  }

  if (context.workspaceSnapshot) {
    sections.push(`Workspace snapshot:\n${context.workspaceSnapshot}`);
  } else {
    sections.push('No workspace snapshot was available.');
  }

  return sections.join('\n\n');
}

async function readAgentsInstructions(workspaceRoot) {
  if (!workspaceRoot) {
    return null;
  }

  const agentsPath = path.join(workspaceRoot, 'AGENTS.md');

  try {
    const contents = await fs.readFile(agentsPath, 'utf8');
    const trimmed = contents.trim();
    return trimmed.length > 0 ? trimmed : null;
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return null;
    }

    throw new Error(`Could not read AGENTS.md from ${agentsPath}: ${error.message}`);
  }
}

function normalizeApprovalMode(value) {
  return SUPPORTED_APPROVAL_MODES.has(value) ? value : DEFAULT_APPROVAL_MODE;
}

function normalizeAssistantMode(value) {
  return SUPPORTED_ASSISTANT_MODES.has(value) ? value : 'chat';
}

function normalizeMcpServers(value) {
  if (!Array.isArray(value)) {
    return [];
  }

  return value
    .filter((server) => server && typeof server === 'object' && typeof server.name === 'string')
    .map((server) => ({
      name: server.name.trim(),
      transport: server.transport === 'http' ? 'http' : 'stdio',
      enabled: server.enabled !== false,
      command: typeof server.command === 'string' ? server.command.trim() : '',
      args: Array.isArray(server.args) ? server.args.filter((arg) => typeof arg === 'string') : [],
      url: typeof server.url === 'string' ? server.url.trim() : '',
      description: typeof server.description === 'string' ? server.description.trim() : '',
    }))
    .filter((server) => server.name.length > 0 && server.enabled);
}

function buildAssistantModeInstructions(context) {
  if (context.assistantMode === 'team') {
    return 'Assistant mode: team. Work like a small coordinated coding crew. First identify the most relevant files from the workspace snapshot, then structure your response with clear roles such as Coordinator, Builder, and Reviewer. If file system access is read-write, you may return structured file operations for the engine to apply. Do not claim edits were made unless the engine actually applied them.';
  }

  if (context.assistantMode === 'agent') {
    return 'Assistant mode: agent. Inspect the provided workspace snapshot, identify the most relevant files, and respond like a coding planner. If file system access is read-write, you may return structured file operations for the engine to apply. Do not claim edits were made unless the engine actually applied them.';
  }

  return 'Assistant mode: chat. Focus on direct explanation and guidance, and do not imply autonomous file or tool actions that are unavailable.';
}

function formatMcpServers(servers) {
  return servers
    .map((server) => {
      const connection = server.transport === 'http' ? server.url || '(missing url)' : [server.command || '(missing command)', ...server.args].join(' ').trim();
      const description = server.description ? ` - ${server.description}` : '';
      return `- ${server.name} [${server.transport}] ${connection}${description}`;
    })
    .join('\n');
}

module.exports = {
  buildRuntimeContext,
  buildSystemPrompt,
};
