# CodeSentient

CodeSentient is a local AI coding assistant for VS Code backed by a small Node engine and Ollama.

The current foundation now includes:
- project-level agent instructions through [`AGENTS.md`](/home/mr-roy/Desktop/Dark/CodeSentient/AGENTS.md)
- a configurable approval mode with `safe` and `auto`
- engine-side prompt/context building that reads project rules before calling the model
- a `team` assistant mode for coordinated multi-agent-style planning
- MCP server definitions that can be surfaced as local engine context without pretending live MCP calls already exist

The broader vision is to move toward a more capable local coding agent with:
- file system access
- terminal execution
- memory
- a richer IDE-style UI

Those deeper agent tools are still roadmap items rather than fully implemented runtime capabilities.

## Layout
- `extension/`: VS Code extension UI and commands
- `engine/`: local HTTP engine that prepares context and talks to Ollama
- `shared/`: shared types and defaults
- `docs/`: architecture and roadmap notes

## Current Workflow
1. Open the CodeSentient chat in VS Code.
2. Choose an approval mode.
3. Ask a codebase question or use "Explain This File".
4. The extension sends the request, workspace root, and approval mode to the engine.
5. The engine reads `AGENTS.md` when present and injects that guidance into the model context.
