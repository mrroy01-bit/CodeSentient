# Change Log

## 0.0.3

- Added a `Team` assistant mode for coordinated planner, builder, and reviewer style responses on larger tasks
- Added `codesentient.mcpServers` settings support so MCP server definitions can be surfaced in the UI and included as engine context
- Improved the chat UI with capability status cards and quick prompt actions for planning, review, and multi-agent style workflows
- Added a dedicated CodeSentient sidebar view and activity bar entry so the chat no longer depends on reopening it from the Command Palette

## 0.0.2

- Bundled the local CodeSentient engine into the extension and start it automatically in the background
- Removed the old `cd engine` setup flow from the user experience
- Added first-run onboarding for one-time machine setup
- Added a built-in free Ollama model picker with presets like `llama3`, `qwen2.5-coder:7b`, `deepseek-coder:6.7b`, `codellama:7b`, and `mistral:7b`
- Added in-chat setup guidance focused on Ollama instead of per-project engine setup
- Improved engine and Ollama error messages to better explain what users need to install or run
- Added an `Agent` mode that searches a read-only workspace snapshot and answers task-style prompts more like a coding planner
- Added workspace file writes and deletes for `Agent` mode when approval mode is `auto`

## 0.0.1

- Initial Marketplace-ready package for CodeSentient
- Added local chat workflow
- Added `Explain This File`
- Added approval mode support
- Added `AGENTS.md`-aware engine context
