const { applyAgentPreview, generateReply, toReplyPayload, undoLastAgentChange } = require('../ollama/ollamaClient');

async function handleAsk(req, res) {
  const prompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
  const mode = typeof req.body?.mode === 'string' ? req.body.mode : 'chat';

  if (!prompt) {
    return res.status(400).json({ error: 'A prompt is required.' });
  }

  try {
    const reply = await generateReply({
      prompt,
      mode,
      filePath: req.body?.filePath,
      workspaceRoot: req.body?.workspaceRoot,
      approvalMode: req.body?.approvalMode,
      ollamaModel: req.body?.ollamaModel,
      assistantMode: req.body?.assistantMode,
      mcpServers: req.body?.mcpServers,
    });

    return res.json({ reply: toReplyPayload(reply) });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Ollama request failed.';
    return res.status(502).json({ error: message });
  }
}

async function handleAgentAction(req, res) {
  const action = typeof req.body?.action === 'string' ? req.body.action.trim() : '';
  const workspaceRoot = req.body?.workspaceRoot;

  try {
    if (action === 'apply-preview') {
      const reply = await applyAgentPreview({
        previewId: req.body?.previewId,
        workspaceRoot,
      });
      return res.json({ reply: toReplyPayload(reply) });
    }

    if (action === 'undo-last-change') {
      const reply = await undoLastAgentChange({ workspaceRoot });
      return res.json({ reply: toReplyPayload(reply) });
    }

    return res.status(400).json({ error: 'Unknown agent action.' });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Agent action failed.';
    return res.status(502).json({ error: message });
  }
}

module.exports = {
  handleAsk,
  handleAgentAction,
};
