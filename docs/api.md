# API Notes

## `POST /ask`

Request fields:
- `prompt`: user request
- `mode`: `chat` or `explain-file`
- `filePath`: optional path for file-focused requests
- `workspaceRoot`: optional workspace root used to discover `AGENTS.md`
- `approvalMode`: `safe` or `auto`

Response fields:
- `reply`: model response
- `error`: error message when the request fails
