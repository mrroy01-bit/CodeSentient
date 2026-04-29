const DEFAULT_OLLAMA_URL = process.env.CODESENTIENT_OLLAMA_URL || 'http://localhost:11434';
const DEFAULT_OLLAMA_MODEL = process.env.CODESENTIENT_OLLAMA_MODEL || 'llama3';

module.exports = {
  DEFAULT_OLLAMA_URL,
  DEFAULT_OLLAMA_MODEL,
};
