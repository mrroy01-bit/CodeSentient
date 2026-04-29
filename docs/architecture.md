# Architecture

## Current Flow
1. The VS Code extension gathers the user request.
2. It forwards the prompt, workspace root, active mode, and optional file context to the local engine.
3. The engine builds runtime context, including project instructions from `AGENTS.md`.
4. The engine sends a grounded prompt to Ollama.
5. The response is returned to the extension chat panel.

## Key Design Decisions
- `AGENTS.md` is the project-level contract for assistant behavior.
- Approval mode is explicit and travels with each request.
- Context building happens in the engine so prompt assembly stays centralized.
- The UI can evolve independently from the engine contract.

## Planned Next Layer
- tool execution contracts for file system and terminal access
- memory adapters for lightweight JSON storage or vector-backed retrieval
- a fuller workspace UI around chat, files, and generated actions
