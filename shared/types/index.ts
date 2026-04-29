export type CodeSentientMode = 'chat' | 'explain-file';
export type ApprovalMode = 'safe' | 'auto';
export type AssistantMode = 'chat' | 'agent' | 'team';

export interface AskRequest {
    prompt: string;
    mode?: CodeSentientMode;
    filePath?: string;
    workspaceRoot?: string;
    approvalMode?: ApprovalMode;
    assistantMode?: AssistantMode;
}

export interface AskResponse {
    reply: string;
}

export interface EngineErrorResponse {
    error: string;
}
