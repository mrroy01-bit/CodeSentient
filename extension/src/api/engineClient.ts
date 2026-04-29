import * as vscode from 'vscode';

export type EngineReplyAction = {
    type: 'apply' | 'undo';
    label: string;
    previewId?: string;
};

export type EngineReplyFile = {
    type: 'write' | 'delete';
    path: string;
};

export type EngineReply = {
    text: string;
    actions?: EngineReplyAction[];
    files?: EngineReplyFile[];
};

export type McpServerDefinition = {
    name: string;
    transport: 'stdio' | 'http';
    enabled: boolean;
    command?: string;
    args?: string[];
    url?: string;
    description?: string;
};

type AskRequest = {
    prompt: string;
    approvalMode: 'safe' | 'auto';
    ollamaModel: string;
    assistantMode: 'chat' | 'agent' | 'team';
    workspaceRoot?: string;
    mcpServers?: McpServerDefinition[];
};

type ExplainFileRequest = {
    filePath: string;
    content: string;
    approvalMode: 'safe' | 'auto';
    ollamaModel: string;
    assistantMode: 'chat' | 'agent' | 'team';
    workspaceRoot?: string;
    mcpServers?: McpServerDefinition[];
};

type EngineResponse = {
    reply?: EngineReply;
    error?: string;
};

const DEFAULT_ENGINE_URL = 'http://localhost:3000';

export async function sendAskRequest(payload: AskRequest): Promise<EngineReply> {
    return sendRequest('/ask', payload);
}

export async function sendExplainFileRequest(payload: ExplainFileRequest): Promise<EngineReply> {
    return sendRequest('/ask', {
        prompt: buildExplainPrompt(payload),
        filePath: payload.filePath,
        mode: 'explain-file',
        approvalMode: payload.approvalMode,
        ollamaModel: payload.ollamaModel,
        assistantMode: payload.assistantMode,
        workspaceRoot: payload.workspaceRoot,
        mcpServers: payload.mcpServers,
    });
}

export async function applyAgentPreview(previewId: string, workspaceRoot?: string): Promise<EngineReply> {
    return sendRequest('/agent/action', {
        action: 'apply-preview',
        previewId,
        workspaceRoot,
    });
}

export async function undoLastAgentChange(workspaceRoot?: string): Promise<EngineReply> {
    return sendRequest('/agent/action', {
        action: 'undo-last-change',
        workspaceRoot,
    });
}

async function sendRequest(path: string, payload: Record<string, unknown>): Promise<EngineReply> {
    let response: Response;

    try {
        response = await fetch(`${getEngineUrl()}${path}`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(payload),
        });
    } catch (error) {
        const reason = error instanceof Error && error.message ? ` ${error.message}` : '';
        throw new Error(`CodeSentient could not reach its local engine at ${getEngineUrl()}. The extension should start this automatically, so check that Ollama is installed and running.${reason}`);
    }

    const data = (await response.json().catch(() => ({}))) as EngineResponse;

    if (!response.ok) {
        throw new Error(data.error ?? `The engine returned HTTP ${response.status}.`);
    }

    if (!data.reply || typeof data.reply.text !== 'string') {
        throw new Error('The engine returned an empty response.');
    }

    return data.reply;
}

function getEngineUrl(): string {
    const configured = vscode.workspace.getConfiguration('codesentient').get<string>('engineUrl');
    return configured?.trim() || process.env.CODESENTIENT_ENGINE_URL || DEFAULT_ENGINE_URL;
}

function buildExplainPrompt(payload: ExplainFileRequest): string {
    return [
        `Explain the file "${payload.filePath}" for a software engineer.`,
        'Cover its purpose, the important logic, key inputs/outputs, and any risks or follow-up questions.',
        'Keep the explanation grounded in the file content below.',
        '',
        payload.content,
    ].join('\n');
}
