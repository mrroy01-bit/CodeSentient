const { randomUUID } = require('crypto');

const previewSessions = new Map();
const undoHistoryByWorkspace = new Map();
const MAX_UNDO_HISTORY = 12;

function createPreviewSession({ workspaceRoot, payload }) {
  const previewId = randomUUID();
  previewSessions.set(previewId, {
    previewId,
    workspaceRoot,
    payload,
    createdAt: Date.now(),
  });
  return previewId;
}

function getPreviewSession(previewId) {
  if (typeof previewId !== 'string' || previewId.trim().length === 0) {
    return null;
  }

  return previewSessions.get(previewId.trim()) || null;
}

function deletePreviewSession(previewId) {
  if (typeof previewId !== 'string' || previewId.trim().length === 0) {
    return;
  }

  previewSessions.delete(previewId.trim());
}

function pushUndoHistory(workspaceRoot, entry) {
  const key = normalizeWorkspaceKey(workspaceRoot);
  const history = undoHistoryByWorkspace.get(key) || [];
  history.push(entry);

  while (history.length > MAX_UNDO_HISTORY) {
    history.shift();
  }

  undoHistoryByWorkspace.set(key, history);
}

function popUndoHistory(workspaceRoot) {
  const key = normalizeWorkspaceKey(workspaceRoot);
  const history = undoHistoryByWorkspace.get(key) || [];

  if (history.length === 0) {
    return null;
  }

  const entry = history.pop() || null;
  undoHistoryByWorkspace.set(key, history);
  return entry;
}

function normalizeWorkspaceKey(workspaceRoot) {
  return typeof workspaceRoot === 'string' ? workspaceRoot : '';
}

module.exports = {
  createPreviewSession,
  getPreviewSession,
  deletePreviewSession,
  pushUndoHistory,
  popUndoHistory,
};
