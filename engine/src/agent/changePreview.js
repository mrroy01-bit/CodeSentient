const fs = require('fs/promises');

async function buildOperationPreviews({ workspaceRoot, operations, resolveWorkspacePath }) {
  const previews = [];

  for (const operation of operations) {
    const absolutePath = resolveWorkspacePath(workspaceRoot, operation.filePath);
    const currentContent = await readFileIfExists(absolutePath);

    previews.push({
      type: operation.type,
      filePath: operation.filePath,
      explanation: typeof operation.explanation === 'string' ? operation.explanation.trim() : '',
      diff: buildDiffPreview({
        type: operation.type,
        before: currentContent,
        after: operation.type === 'write' ? operation.content : null,
      }),
    });
  }

  return previews;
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

function buildDiffPreview({ type, before, after }) {
  if (type === 'delete') {
    return buildFileRemovalPreview(before);
  }

  if (before === null) {
    return buildNewFilePreview(after || '');
  }

  return buildModifiedFilePreview(before, after || '');
}

function buildNewFilePreview(content) {
  const lines = splitLines(content).slice(0, 20).map((line) => `+${line}`);
  if (splitLines(content).length > 20) {
    lines.push('+... (truncated)');
  }

  return lines.join('\n') || '+(empty file)';
}

function buildFileRemovalPreview(content) {
  if (content === null) {
    return '-(file already missing)';
  }

  const sourceLines = splitLines(content);
  const lines = sourceLines.slice(0, 20).map((line) => `-${line}`);
  if (sourceLines.length > 20) {
    lines.push('-... (truncated)');
  }

  return lines.join('\n') || '-(empty file)';
}

function buildModifiedFilePreview(before, after) {
  const beforeLines = splitLines(before);
  const afterLines = splitLines(after);
  let prefix = 0;

  while (prefix < beforeLines.length && prefix < afterLines.length && beforeLines[prefix] === afterLines[prefix]) {
    prefix += 1;
  }

  let suffix = 0;
  while (
    suffix < beforeLines.length - prefix &&
    suffix < afterLines.length - prefix &&
    beforeLines[beforeLines.length - 1 - suffix] === afterLines[afterLines.length - 1 - suffix]
  ) {
    suffix += 1;
  }

  const contextBefore = beforeLines.slice(Math.max(0, prefix - 2), prefix).map((line) => ` ${line}`);
  const removed = beforeLines.slice(prefix, beforeLines.length - suffix).map((line) => `-${line}`);
  const added = afterLines.slice(prefix, afterLines.length - suffix).map((line) => `+${line}`);
  const contextAfter = afterLines.slice(afterLines.length - suffix, Math.min(afterLines.length - suffix + 2, afterLines.length)).map((line) => ` ${line}`);

  const combined = [...contextBefore, ...limitLines(removed, 14, '-'), ...limitLines(added, 14, '+'), ...contextAfter];
  return combined.join('\n') || ' No visible line changes.';
}

function limitLines(lines, maxLines, prefix) {
  if (lines.length <= maxLines) {
    return lines;
  }

  return [...lines.slice(0, maxLines), `${prefix}... (truncated)`];
}

function splitLines(value) {
  return value.split(/\r?\n/);
}

module.exports = {
  buildOperationPreviews,
};
