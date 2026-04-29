const fs = require('fs/promises');
const path = require('path');

const MAX_OPERATIONS = 8;

async function applyAgentOperations({ workspaceRoot, operations }) {
  if (!workspaceRoot) {
    throw new Error('A workspace is required before CodeSentient can edit files.');
  }

  if (!Array.isArray(operations) || operations.length === 0) {
    return {
      applied: [],
      undoOperations: [],
    };
  }

  if (operations.length > MAX_OPERATIONS) {
    throw new Error(`CodeSentient refused to apply more than ${MAX_OPERATIONS} file operations in one request.`);
  }

  const applied = [];
  const undoOperations = [];

  for (const operation of operations) {
    const normalized = normalizeOperation(operation);
    const absolutePath = resolveWorkspacePath(workspaceRoot, normalized.filePath);
    const previousContent = await readFileIfExists(absolutePath);

    if (normalized.type === 'write') {
      await fs.mkdir(path.dirname(absolutePath), { recursive: true });
      await fs.writeFile(absolutePath, normalized.content, 'utf8');
      applied.push({ type: 'write', filePath: normalized.filePath });
      undoOperations.push({
        type: 'write',
        filePath: normalized.filePath,
        previousExists: previousContent !== null,
        previousContent,
      });
      continue;
    }

    if (normalized.type === 'delete') {
      await fs.unlink(absolutePath).catch((error) => {
        if (error && error.code === 'ENOENT') {
          return;
        }

        throw error;
      });
      applied.push({ type: 'delete', filePath: normalized.filePath });
      undoOperations.push({
        type: 'delete',
        filePath: normalized.filePath,
        previousExists: previousContent !== null,
        previousContent,
      });
      continue;
    }
  }

  return {
    applied,
    undoOperations,
  };
}

function normalizeOperation(operation) {
  if (!operation || typeof operation !== 'object') {
    throw new Error('Agent operation must be an object.');
  }

  const type = operation.type === 'delete' ? 'delete' : operation.type === 'write' ? 'write' : null;
  const filePath = typeof operation.filePath === 'string' ? operation.filePath.trim() : '';

  if (!type || !filePath) {
    throw new Error('Each agent operation must include a valid type and filePath.');
  }

  if (type === 'write') {
    const content = typeof operation.content === 'string' ? operation.content : null;
    if (content === null) {
      throw new Error(`Write operation for "${filePath}" must include full file content.`);
    }

    return { type, filePath, content };
  }

  return { type, filePath };
}

function resolveWorkspacePath(workspaceRoot, relativeFilePath) {
  const normalized = relativeFilePath.replace(/\\/g, '/');
  const absolutePath = path.resolve(workspaceRoot, normalized);
  const relativeToRoot = path.relative(workspaceRoot, absolutePath);

  if (relativeToRoot.startsWith('..') || path.isAbsolute(relativeToRoot)) {
    throw new Error(`Refused to edit file outside the workspace: ${relativeFilePath}`);
  }

  return absolutePath;
}

async function undoAgentOperations({ workspaceRoot, operations }) {
  if (!workspaceRoot) {
    throw new Error('A workspace is required before CodeSentient can undo file changes.');
  }

  if (!Array.isArray(operations) || operations.length === 0) {
    return [];
  }

  const restored = [];

  for (const operation of [...operations].reverse()) {
    const filePath = typeof operation?.filePath === 'string' ? operation.filePath.trim() : '';
    if (!filePath) {
      continue;
    }

    const absolutePath = resolveWorkspacePath(workspaceRoot, filePath);

    if (operation.previousExists) {
      await fs.mkdir(path.dirname(absolutePath), { recursive: true });
      await fs.writeFile(absolutePath, typeof operation.previousContent === 'string' ? operation.previousContent : '', 'utf8');
    } else {
      await fs.unlink(absolutePath).catch((error) => {
        if (error && error.code === 'ENOENT') {
          return;
        }

        throw error;
      });
    }

    restored.push({
      type: operation.type === 'delete' ? 'delete' : 'write',
      filePath,
    });
  }

  return restored.reverse();
}

async function readFileIfExists(filePath) {
  try {
    return await fs.readFile(filePath, 'utf8');
  } catch (error) {
    if (error && error.code === 'ENOENT') {
      return null;
    }

    throw error;
  }
}

module.exports = {
  applyAgentOperations,
  normalizeOperation,
  resolveWorkspacePath,
  undoAgentOperations,
};
