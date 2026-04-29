# CodeSentient

CodeSentient is a local VS Code assistant for understanding and working with your codebase through a chat panel backed by a bundled local engine and Ollama.

## Version

Current extension release: `0.0.3`

## How Users Use It In VS Code

1. Install the CodeSentient extension in VS Code.
2. Start Ollama on the same machine.
3. Let the extension start its bundled local engine automatically.
4. Open your project folder in VS Code.
5. Open the Command Palette with `Ctrl+Shift+P` or `Cmd+Shift+P`.
6. Run `CodeSentient: Open CodeSentient Chat`.
7. Ask a question about your codebase in the chat panel.

You can also open CodeSentient from its dedicated sidebar icon without going through the Command Palette each time.

You can also right-click a file in the Explorer or editor and choose `Explain This File`.

## Features

- Open a dedicated CodeSentient chat panel inside VS Code
- Open CodeSentient from a dedicated sidebar view with its own activity bar icon
- Ask codebase questions in natural language
- Explain the currently open file or a file from the Explorer
- Start and use a bundled local engine automatically from the extension
- Show one-time onboarding instead of repeating engine setup in every project
- Add an `Agent` mode that searches a read-only workspace snapshot and answers more like a coding planner
- Add a `Team` mode that frames larger tasks like a small coordinated coding crew
- Let `Agent` mode apply workspace file edits when approval mode is `auto`
- Surface configured MCP servers in the UI and send their definitions to the engine as configuration context
- Choose an approval mode:
  - `safe`: more cautious, better for review-oriented workflows
  - `auto`: more autonomous assistant behavior
- Switch between free local Ollama models such as `llama3`, `qwen2.5-coder:7b`, `deepseek-coder:6.7b`, `codellama:7b`, and `mistral:7b`
- Send project instructions from `AGENTS.md` to the local engine for project-specific guidance

## Requirements

CodeSentient depends on a bundled local engine and a local Ollama instance.

- Start Ollama locally
- Make sure the model selected in the extension is installed in Ollama

If the engine is not running, the extension will show a clear connection error in chat.

## Installation And Setup

After installing the extension in VS Code:

1. Install the extension.
2. Install Ollama from `https://ollama.com` if it is not already installed.
3. Make sure Ollama is running.
4. Install at least one Ollama model.
5. Open VS Code settings if you want to change `codesentient.engineUrl` or `codesentient.ollamaModel`.
6. Open a workspace and start chatting.

Example Ollama check:

```bash
ollama list
```

Example free model installs:

```bash
ollama pull llama3
ollama pull qwen2.5-coder:7b
ollama pull deepseek-coder:6.7b
ollama pull codellama:7b
ollama pull mistral:7b
```

If Ollama is not installed yet, install it first from `https://ollama.com`, start the Ollama app or service, then run one of the `ollama pull ...` commands above.

If you are intentionally using an external engine instead of the bundled one, update `codesentient.engineUrl` in VS Code settings.

## What Changed In 0.0.3

- Added a `Team` assistant mode for larger tasks that benefit from a coordinator, builder, and reviewer style response.
- Added `codesentient.mcpServers` so MCP server definitions can be configured in VS Code settings and surfaced as engine context.
- Improved the chat UI with status cards for assistant mode, approval mode, MCP configuration count, and workspace.
- Added quick prompt actions for common workflows like planning, file discovery, risk review, and team-style breakdowns.
- Moved the main chat experience into a persistent sidebar view so users do not need to reopen it from the Command Palette every time.
- Kept MCP support honest: definitions are now visible and included in context, but live MCP tool execution is not implemented yet.

## Commands

- `CodeSentient: Open CodeSentient Chat`
- `CodeSentient: Explain This File`

`Explain This File` is also available from the editor and Explorer context menus.

## Extension Settings

This extension contributes the following settings:

- `codesentient.engineUrl`: base URL of the bundled local CodeSentient engine, or a custom external engine if you override it
- `codesentient.approvalMode`: `safe` or `auto`
- `codesentient.ollamaModel`: the Ollama model name to use, such as `llama3` or `qwen2.5-coder:7b`
- `codesentient.assistantMode`: `chat`, `agent`, or `team`
- `codesentient.mcpServers`: optional MCP server definitions for context and future tool wiring

## Typical User Flow

### Ask About The Codebase

1. Run `CodeSentient: Open CodeSentient Chat`.
2. Type a question like:
   - `How does authentication work here?`
   - `Where is the API client defined?`
   - `Explain the project structure`
3. Read the response in the chat panel.

### Explain A Specific File

1. Open a file in the editor, or right-click one in the Explorer.
2. Run `CodeSentient: Explain This File`.
3. Read the explanation in the chat panel.

### Choose Approval Mode

- `safe`: better when you want more cautious behavior
- `auto`: better when you want more autonomous guidance

### Choose A Free Ollama Model

- Use the model picker in the chat composer to switch models.
- If a model is not installed, run the matching command shown in the UI, for example `ollama pull qwen2.5-coder:7b`.
- If you want a different free Ollama model, set `codesentient.ollamaModel` manually in VS Code settings.

### Choose Chat, Agent, Or Team Mode

- `chat`: better for normal explanations and short coding help.
- `agent`: better for task-style prompts like `add toggle for dark to light`, because the engine searches the workspace snapshot for likely matching files before answering.
- `team`: better for larger changes where you want the response framed as coordinator, builder, and reviewer roles.
- In `agent` + `safe`, CodeSentient proposes edits but does not write files.
- In `agent` + `auto`, CodeSentient can apply file writes and deletes inside the current workspace.
- In `team` mode, the same preview and apply flow is available, but the response is structured more like a coordinated multi-agent plan.

## Local Workflow

1. Open the chat panel.
2. Ask about the codebase or run `Explain This File`.
3. The extension sends the request to its bundled local engine.
4. The engine reads `AGENTS.md` from the workspace when present.
5. Ollama generates the response and sends it back to VS Code.

## MCP Support

- `codesentient.mcpServers` lets you define MCP server metadata in VS Code settings.
- CodeSentient currently uses those definitions as configuration context and shows their count in the chat UI.
- Live MCP tool invocation is not implemented yet, so the assistant must not claim it called MCP tools at runtime.

## Known Limitations

- Live MCP tool invocation, terminal execution, and memory-backed retrieval are still evolving and should not be described as active runtime capabilities unless they are actually implemented.

## Release Notes

See the bundled `CHANGELOG.md` file in the extension package for release notes.
