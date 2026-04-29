import * as vscode from 'vscode';
import { spawn } from 'child_process';
import {
    applyAgentPreview,
    EngineReply,
    McpServerDefinition,
    sendAskRequest,
    sendExplainFileRequest,
    undoLastAgentChange,
} from '../api/engineClient';

const SETUP_COMPLETE_KEY = 'codesentient.setupComplete';
export const CHAT_VIEW_ID = 'codesentient.chatView';
export const CHAT_CONTAINER_ID = 'codesentient-sidebar';

type ChatRole = 'user' | 'assistant' | 'system';

type ChatEntryAction = {
    type: 'apply' | 'undo';
    label: string;
    previewId?: string;
};

type ChatEntryFile = {
    type: 'write' | 'delete';
    path: string;
};

type ChatEntry = {
    role: ChatRole;
    text: string;
    actions?: ChatEntryAction[];
    files?: ChatEntryFile[];
};

type ChatRequestMessage =
    | {
          command: 'ask';
          text: string;
      }
    | {
          command: 'explainFile';
          path: string;
          text: string;
      }
    | {
          command: 'setApprovalMode';
          value: 'safe' | 'auto';
      }
    | {
          command: 'setOllamaModel';
          value: string;
      }
    | {
          command: 'setAssistantMode';
          value: 'chat' | 'agent' | 'team';
      }
    | {
          command: 'markSetupComplete';
      }
    | {
          command: 'installOllamaModel';
          model: string;
      }
    | {
          command: 'applyPreview';
          previewId: string;
      }
    | {
          command: 'undoLastChange';
      };

type ChatResponseMessage =
    | {
          command: 'hydrate';
          messages: ChatEntry[];
          approvalMode: 'safe' | 'auto';
          ollamaModel: string;
          assistantMode: 'chat' | 'agent' | 'team';
          setupComplete: boolean;
          mcpServerCount: number;
          workspaceLabel: string;
      }
    | {
          command: 'pending';
      }
    | {
          command: 'reply';
          entry: ChatEntry;
      }
    | {
          command: 'error';
          text: string;
      }
    | {
          command: 'installPrompt';
          text: string;
          model: string;
      }
    | {
          command: 'installProgress';
          text: string;
      };

export class ChatPanel implements vscode.WebviewViewProvider {
    private readonly context: vscode.ExtensionContext;
    private readonly disposables: vscode.Disposable[] = [];
    private readonly messages: ChatEntry[] = [];
    private readonly viewReady: Promise<void>;
    private approvalMode: 'safe' | 'auto';
    private ollamaModel: string;
    private assistantMode: 'chat' | 'agent' | 'team';
    private viewReadyResolver: (() => void) | undefined;
    private view: vscode.WebviewView | undefined;

    public constructor(context: vscode.ExtensionContext) {
        this.context = context;
        this.approvalMode = this.readApprovalMode();
        this.ollamaModel = this.readOllamaModel();
        this.assistantMode = this.readAssistantMode();
        this.viewReady = new Promise((resolve) => {
            this.viewReadyResolver = resolve;
        });
    }

    public async explainFile(uri: vscode.Uri): Promise<void> {
        await this.reveal();

        const fileBytes = await vscode.workspace.fs.readFile(uri);
        const fileText = Buffer.from(fileBytes).toString('utf8');

        this.pushMessage('user', `Explain this file: ${this.relativePath(uri)}`);
        this.postMessage({ command: 'pending' });

            try {
                const reply = await sendExplainFileRequest({
                    filePath: this.relativePath(uri),
                    content: fileText,
                    approvalMode: this.getApprovalMode(),
                    ollamaModel: this.getOllamaModel(),
                    assistantMode: this.getAssistantMode(),
                    workspaceRoot: this.getWorkspaceRoot(),
                    mcpServers: this.getMcpServers(),
                });

                const entry = toAssistantEntry(reply);
                this.pushEntry(entry);
                this.postMessage({ command: 'reply', entry });
            } catch (error) {
                const message = toErrorMessage(error);
                const missingModel = getMissingModelFromError(message);
                if (missingModel) {
                    this.pushMessage('system', message);
                    this.postMessage({
                        command: 'installPrompt',
                        text: `The model "${missingModel}" is not installed in Ollama yet. Install it now?`,
                        model: missingModel,
                    });
                    return;
                }
                this.pushMessage('system', message);
                this.postMessage({ command: 'error', text: message });
            }
    }

    public resolveWebviewView(webviewView: vscode.WebviewView): void {
        this.view = webviewView;
        webviewView.webview.options = {
            enableScripts: true,
        };
        webviewView.webview.html = this.getHtml();

        this.disposables.push(
            webviewView.webview.onDidReceiveMessage(async (message: ChatRequestMessage) => this.handleMessage(message)),
        );

        this.seedWelcomeMessage();
        this.viewReadyResolver?.();
        this.viewReadyResolver = undefined;
    }

    public async reveal(): Promise<void> {
        await vscode.commands.executeCommand('workbench.view.extension.' + CHAT_CONTAINER_ID);
        try {
            await vscode.commands.executeCommand(CHAT_VIEW_ID + '.focus');
        } catch {
            // Some VS Code hosts may not expose the generated focus command yet.
        }
        if (!this.view) {
            await this.viewReady;
        }
        this.view?.show?.(true);
        this.postHydrate();
    }

    private seedWelcomeMessage(): void {
        if (this.messages.length > 0) {
            this.postHydrate();
            return;
        }

        this.pushMessage('assistant', 'CodeSentient is ready. Ask about your codebase or explain any file from the explorer.');
        this.postHydrate();
    }

    private async handleMessage(message: ChatRequestMessage): Promise<void> {
        if (message.command === 'ask') {
            const prompt = message.text.trim();
            if (!prompt) {
                return;
            }

            this.pushMessage('user', prompt);
            this.postMessage({ command: 'pending' });

            try {
                const reply = await sendAskRequest({
                    prompt,
                    approvalMode: this.getApprovalMode(),
                    ollamaModel: this.getOllamaModel(),
                    assistantMode: this.getAssistantMode(),
                    workspaceRoot: this.getWorkspaceRoot(),
                    mcpServers: this.getMcpServers(),
                });
                const entry = toAssistantEntry(reply);
                this.pushEntry(entry);
                this.postMessage({ command: 'reply', entry });
            } catch (error) {
                const messageText = toErrorMessage(error);
                const missingModel = getMissingModelFromError(messageText);
                if (missingModel) {
                    this.pushMessage('system', messageText);
                    this.postMessage({
                        command: 'installPrompt',
                        text: `The model "${missingModel}" is not installed in Ollama yet. Install it now?`,
                        model: missingModel,
                    });
                    return;
                }
                this.pushMessage('system', messageText);
                this.postMessage({ command: 'error', text: messageText });
            }
            return;
        }

        if (message.command === 'explainFile') {
            this.pushMessage('user', `Explain this file: ${message.path}`);
            this.postMessage({ command: 'pending' });

            try {
                const reply = await sendExplainFileRequest({
                    filePath: message.path,
                    content: message.text,
                    approvalMode: this.getApprovalMode(),
                    ollamaModel: this.getOllamaModel(),
                    assistantMode: this.getAssistantMode(),
                    workspaceRoot: this.getWorkspaceRoot(),
                    mcpServers: this.getMcpServers(),
                });

                const entry = toAssistantEntry(reply);
                this.pushEntry(entry);
                this.postMessage({ command: 'reply', entry });
            } catch (error) {
                const messageText = toErrorMessage(error);
                const missingModel = getMissingModelFromError(messageText);
                if (missingModel) {
                    this.pushMessage('system', messageText);
                    this.postMessage({
                        command: 'installPrompt',
                        text: `The model "${missingModel}" is not installed in Ollama yet. Install it now?`,
                        model: missingModel,
                    });
                    return;
                }
                this.pushMessage('system', messageText);
                this.postMessage({ command: 'error', text: messageText });
            }
            return;
        }

        if (message.command === 'applyPreview') {
            this.consumeAction((action) => action.type === 'apply' && action.previewId === message.previewId);
            this.postMessage({ command: 'pending' });

            try {
                const reply = await applyAgentPreview(message.previewId, this.getWorkspaceRoot());
                const entry = toAssistantEntry(reply);
                this.pushEntry(entry);
                this.postMessage({ command: 'reply', entry });
            } catch (error) {
                const messageText = toErrorMessage(error);
                this.pushMessage('system', messageText);
                this.postMessage({ command: 'error', text: messageText });
            }
            return;
        }

        if (message.command === 'undoLastChange') {
            this.consumeAction((action) => action.type === 'undo');
            this.postMessage({ command: 'pending' });

            try {
                const reply = await undoLastAgentChange(this.getWorkspaceRoot());
                const entry = toAssistantEntry(reply);
                this.pushEntry(entry);
                this.postMessage({ command: 'reply', entry });
            } catch (error) {
                const messageText = toErrorMessage(error);
                this.pushMessage('system', messageText);
                this.postMessage({ command: 'error', text: messageText });
            }
            return;
        }

        if (message.command === 'setApprovalMode') {
            this.approvalMode = message.value;
            await vscode.workspace
                .getConfiguration('codesentient')
                .update('approvalMode', message.value, this.getApprovalConfigurationTarget());
            this.postHydrate();
            return;
        }

        if (message.command === 'setOllamaModel') {
            this.ollamaModel = normalizeModelName(message.value);
            await vscode.workspace
                .getConfiguration('codesentient')
                .update('ollamaModel', this.ollamaModel, this.getApprovalConfigurationTarget());
            this.postHydrate();
            return;
        }

        if (message.command === 'setAssistantMode') {
            this.assistantMode = normalizeAssistantMode(message.value);
            await vscode.workspace
                .getConfiguration('codesentient')
                .update('assistantMode', this.assistantMode, this.getApprovalConfigurationTarget());
            this.postHydrate();
            return;
        }

        if (message.command === 'markSetupComplete') {
            await this.context.globalState.update(SETUP_COMPLETE_KEY, true);
            this.postHydrate();
            return;
        }

        if (message.command === 'installOllamaModel') {
            await this.installOllamaModel(message.model);
            return;
        }

    }

    private pushMessage(role: ChatRole, text: string): void {
        this.pushEntry({ role, text });
    }

    private pushEntry(entry: ChatEntry): void {
        this.messages.push(entry);
    }

    private consumeAction(predicate: (action: ChatEntryAction) => boolean): void {
        for (const entry of this.messages) {
            if (!entry.actions?.length) {
                continue;
            }

            entry.actions = entry.actions.filter((action) => !predicate(action));
        }
    }

    private postHydrate(): void {
        this.postMessage({
            command: 'hydrate',
            messages: this.messages,
            approvalMode: this.getApprovalMode(),
            ollamaModel: this.getOllamaModel(),
            assistantMode: this.getAssistantMode(),
            setupComplete: this.isSetupComplete(),
            mcpServerCount: this.getMcpServers().length,
            workspaceLabel: this.getWorkspaceLabel(),
        });
    }

    private postMessage(message: ChatResponseMessage): void {
        if (!this.view) {
            return;
        }

        void this.view.webview.postMessage(message);
    }

    private async installOllamaModel(model: string): Promise<void> {
        const normalizedModel = normalizeModelName(model);
        this.postMessage({ command: 'installProgress', text: `Installing Ollama model "${normalizedModel}"...` });

        try {
            await runOllamaPull(normalizedModel);
            const successMessage = `Installed Ollama model "${normalizedModel}". You can use it now.`;
            const entry: ChatEntry = { role: 'assistant', text: successMessage };
            this.pushEntry(entry);
            this.postMessage({ command: 'reply', entry });
        } catch (error) {
            const message = toErrorMessage(error);
            this.pushMessage('system', message);
            this.postMessage({ command: 'error', text: message });
        }
    }

    private relativePath(uri: vscode.Uri): string {
        const workspaceFolder = vscode.workspace.getWorkspaceFolder(uri);
        if (!workspaceFolder) {
            return uri.fsPath;
        }

        return vscode.workspace.asRelativePath(uri, false);
    }

    private getApprovalMode(): 'safe' | 'auto' {
        return this.approvalMode;
    }

    private getOllamaModel(): string {
        return this.ollamaModel;
    }

    private getAssistantMode(): 'chat' | 'agent' | 'team' {
        return this.assistantMode;
    }

    private readApprovalMode(): 'safe' | 'auto' {
        const configured = vscode.workspace.getConfiguration('codesentient').get<string>('approvalMode');
        return configured === 'auto' ? 'auto' : 'safe';
    }

    private readOllamaModel(): string {
        const configured = vscode.workspace.getConfiguration('codesentient').get<string>('ollamaModel');
        return normalizeModelName(configured);
    }

    private readAssistantMode(): 'chat' | 'agent' | 'team' {
        const configured = vscode.workspace.getConfiguration('codesentient').get<string>('assistantMode');
        return normalizeAssistantMode(configured);
    }

    private getApprovalConfigurationTarget(): vscode.ConfigurationTarget {
        return vscode.workspace.workspaceFolders?.length ? vscode.ConfigurationTarget.Workspace : vscode.ConfigurationTarget.Global;
    }

    private getWorkspaceRoot(): string | undefined {
        const folder = vscode.workspace.workspaceFolders?.[0];
        return folder?.uri.fsPath;
    }

    private getWorkspaceLabel(): string {
        const folder = vscode.workspace.workspaceFolders?.[0];
        return folder?.name || 'No workspace';
    }

    private getMcpServers(): McpServerDefinition[] {
        const configured = vscode.workspace.getConfiguration('codesentient').get<Record<string, unknown>>('mcpServers');
        return normalizeMcpServers(configured);
    }

    private isSetupComplete(): boolean {
        return this.context.globalState.get<boolean>(SETUP_COMPLETE_KEY) === true;
    }

    private getHtml(): string {
        return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>CodeSentient</title>
    <style>
        :root {
            color-scheme: dark;
            --bg: var(--vscode-editor-background);
            --bg-soft: color-mix(in srgb, var(--bg) 92%, white 8%);
            --surface: color-mix(in srgb, var(--bg) 86%, white 14%);
            --surface-strong: color-mix(in srgb, var(--bg) 78%, white 22%);
            --surface-float: color-mix(in srgb, var(--bg) 90%, white 10%);
            --border: color-mix(in srgb, var(--vscode-panel-border) 72%, transparent);
            --text: var(--vscode-editor-foreground);
            --muted: color-mix(in srgb, var(--vscode-descriptionForeground) 82%, var(--text) 18%);
            --accent: var(--vscode-button-background);
            --accent-text: var(--vscode-button-foreground);
            --assistant: color-mix(in srgb, var(--bg) 82%, white 18%);
            --user: color-mix(in srgb, var(--accent) 78%, var(--bg) 22%);
            --system: color-mix(in srgb, var(--vscode-inputValidation-errorBackground) 55%, var(--bg) 45%);
            --shadow: 0 24px 60px rgba(0, 0, 0, 0.28);
        }

        * {
            box-sizing: border-box;
        }

        html {
            height: 100%;
        }

        body {
            margin: 0;
            min-height: 100%;
            display: flex;
            flex-direction: column;
            background:
                radial-gradient(circle at top, color-mix(in srgb, var(--accent) 11%, transparent), transparent 32%),
                radial-gradient(circle at bottom, rgba(255, 255, 255, 0.04), transparent 30%),
                var(--bg);
            color: var(--text);
            font-family: var(--vscode-font-family, "Segoe UI", sans-serif);
        }

        .header {
            padding: 18px 22px 8px;
        }

        .eyebrow {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            padding: 6px 10px;
            border: 1px solid var(--border);
            border-radius: 999px;
            background: rgba(255, 255, 255, 0.03);
            color: var(--muted);
            font-size: 11px;
            letter-spacing: 0.08em;
            text-transform: uppercase;
        }

        .dot {
            width: 7px;
            height: 7px;
            border-radius: 999px;
            background: color-mix(in srgb, var(--accent) 74%, white 26%);
            box-shadow: 0 0 0 4px color-mix(in srgb, var(--accent) 14%, transparent);
        }

        .title-row {
            margin-top: 16px;
            display: flex;
            align-items: baseline;
            justify-content: space-between;
            gap: 12px;
        }

        .title-copy {
            max-width: 560px;
        }

        .title-copy h1 {
            margin: 0;
            font-size: 24px;
            font-weight: 700;
            letter-spacing: -0.03em;
        }

        .title-copy p {
            margin: 6px 0 0;
            color: var(--muted);
            font-size: 13px;
            line-height: 1.5;
        }

        .status-rail {
            padding: 0 22px 6px;
            display: grid;
            grid-template-columns: repeat(4, minmax(0, 1fr));
            gap: 10px;
        }

        .status-card {
            padding: 12px 14px;
            border-radius: 18px;
            border: 1px solid var(--border);
            background: rgba(255, 255, 255, 0.03);
            box-shadow: 0 12px 30px rgba(0, 0, 0, 0.1);
        }

        .status-card span {
            display: block;
            color: var(--muted);
            font-size: 11px;
            text-transform: uppercase;
            letter-spacing: 0.08em;
        }

        .status-card strong {
            display: block;
            margin-top: 7px;
            color: var(--text);
            font-size: 14px;
            font-weight: 600;
        }

        .messages {
            flex: 1;
            padding: 12px 22px 220px;
            overflow-y: auto;
            display: flex;
            flex-direction: column;
            gap: 14px;
        }

        .message {
            max-width: min(88%, 760px);
            padding: 14px 16px;
            border-radius: 18px;
            white-space: pre-wrap;
            line-height: 1.55;
            border: 1px solid var(--border);
            box-shadow: 0 12px 30px rgba(0, 0, 0, 0.14);
            animation: rise 180ms ease-out;
        }

        .message.user {
            align-self: flex-end;
            background: var(--user);
            color: var(--accent-text);
            border-color: transparent;
            border-bottom-right-radius: 8px;
        }

        .message.assistant {
            align-self: flex-start;
            background: var(--assistant);
            border-bottom-left-radius: 8px;
        }

        .message.system {
            align-self: stretch;
            background: var(--system);
        }

        .empty {
            flex: 1;
            min-height: 320px;
            display: grid;
            place-items: center;
            padding: 24px;
        }

        .empty.hidden {
            display: none;
        }

        .empty-card {
            display: grid;
            justify-items: center;
            gap: 18px;
            text-align: center;
            color: var(--muted);
        }

        .empty-logo {
            width: 68px;
            height: 68px;
            display: grid;
            place-items: center;
            border-radius: 22px;
            border: 1px solid var(--border);
            background:
                radial-gradient(circle at 30% 30%, rgba(255, 255, 255, 0.08), transparent 50%),
                linear-gradient(180deg, rgba(255, 255, 255, 0.04), rgba(255, 255, 255, 0.02));
            box-shadow: var(--shadow);
        }

        .empty-card h2 {
            margin: 0;
            color: var(--text);
            font-size: 22px;
            letter-spacing: -0.03em;
        }

        .empty-card p {
            margin: 0;
            max-width: 420px;
            font-size: 13px;
            line-height: 1.55;
        }

        .composer {
            position: sticky;
            bottom: 0;
            padding: 0 14px 14px;
            background: linear-gradient(180deg, transparent, rgba(0, 0, 0, 0.18) 18%, rgba(0, 0, 0, 0.28));
        }

        .composer-shell {
            width: min(100%, 860px);
            margin: 0 auto;
            padding: 14px;
            border-radius: 24px;
            border: 1px solid var(--border);
            background: color-mix(in srgb, var(--bg-soft) 86%, black 14%);
            box-shadow: var(--shadow);
            display: grid;
            gap: 12px;
        }

        .quick-actions {
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
        }

        .quick-action {
            display: inline-flex;
            align-items: center;
            min-height: 32px;
            padding: 0 12px;
            border-radius: 999px;
            border: 1px solid var(--border);
            background: rgba(255, 255, 255, 0.04);
            color: var(--text);
            font: inherit;
            font-size: 12px;
            cursor: pointer;
        }

        textarea {
            width: 100%;
            min-height: 84px;
            max-height: 220px;
            resize: none;
            border: none;
            background: transparent;
            color: var(--text);
            padding: 0;
            font: inherit;
            line-height: 1.5;
            outline: none;
        }

        textarea::placeholder {
            color: var(--muted);
        }

        .composer-bar {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 12px;
            flex-wrap: wrap;
        }

        .composer-left,
        .composer-right {
            display: flex;
            align-items: center;
            gap: 10px;
            flex-wrap: wrap;
        }

        .mode-wrap {
            position: relative;
        }

        .assistant-wrap {
            position: relative;
        }

        .model-wrap {
            position: relative;
        }

        .mode-button,
        .assistant-button,
        .model-button,
        .help-button,
        .hint-pill {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            min-height: 34px;
            padding: 0 12px;
            border-radius: 999px;
            border: 1px solid var(--border);
            background: rgba(255, 255, 255, 0.04);
            color: var(--muted);
            font: inherit;
        }

        .mode-button {
            cursor: pointer;
        }

        .model-button {
            cursor: pointer;
        }

        .assistant-button {
            cursor: pointer;
        }

        .help-button {
            cursor: pointer;
        }

        .mode-button strong,
        .assistant-button strong,
        .model-button strong {
            color: var(--text);
            font-weight: 600;
        }

        .caret {
            font-size: 11px;
            opacity: 0.8;
        }

        .mode-menu {
            position: absolute;
            left: 0;
            bottom: calc(100% + 10px);
            min-width: 220px;
            padding: 8px;
            border-radius: 16px;
            border: 1px solid var(--border);
            background: var(--surface-float);
            box-shadow: var(--shadow);
            display: none;
        }

        .model-menu {
            position: absolute;
            right: 0;
            bottom: calc(100% + 10px);
            width: min(320px, calc(100vw - 36px));
            padding: 8px;
            border-radius: 16px;
            border: 1px solid var(--border);
            background: var(--surface-float);
            box-shadow: var(--shadow);
            display: none;
        }

        .assistant-menu {
            position: absolute;
            left: 0;
            bottom: calc(100% + 10px);
            min-width: 240px;
            padding: 8px;
            border-radius: 16px;
            border: 1px solid var(--border);
            background: var(--surface-float);
            box-shadow: var(--shadow);
            display: none;
        }

        .mode-menu.open {
            display: grid;
            gap: 4px;
        }

        .model-menu.open {
            display: grid;
            gap: 4px;
        }

        .assistant-menu.open {
            display: grid;
            gap: 4px;
        }

        .help-panel {
            display: none;
            padding: 14px;
            border-radius: 18px;
            border: 1px solid var(--border);
            background: rgba(255, 255, 255, 0.03);
            gap: 10px;
        }

        .help-panel.open {
            display: grid;
        }

        .help-panel.first-run {
            display: grid;
        }

        .help-panel h3 {
            margin: 0;
            font-size: 14px;
        }

        .help-panel p {
            margin: 0;
            color: var(--muted);
            font-size: 12px;
            line-height: 1.5;
        }

        .help-panel ol {
            margin: 0;
            padding-left: 18px;
            color: var(--text);
            font-size: 13px;
            line-height: 1.6;
        }

        .help-panel li + li {
            margin-top: 4px;
        }

        .help-code {
            padding: 10px 12px;
            border-radius: 12px;
            border: 1px solid var(--border);
            background: rgba(0, 0, 0, 0.18);
            color: var(--text);
            font-family: var(--vscode-editor-font-family, monospace);
            font-size: 12px;
            white-space: pre-wrap;
            line-height: 1.5;
        }

        .secondary-button {
            min-height: 36px;
            padding: 0 14px;
            border-radius: 999px;
            border: 1px solid var(--border);
            background: rgba(255, 255, 255, 0.04);
            color: var(--text);
            font: inherit;
            cursor: pointer;
        }

        .message-actions {
            margin-top: 12px;
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
        }

        .message-files {
            margin-top: 12px;
            display: flex;
            gap: 8px;
            flex-wrap: wrap;
        }

        .file-chip {
            display: inline-flex;
            align-items: center;
            gap: 8px;
            min-height: 30px;
            padding: 0 10px;
            border-radius: 999px;
            border: 1px solid var(--border);
            background: rgba(255, 255, 255, 0.04);
            color: var(--text);
            font-size: 12px;
        }

        .mode-option {
            width: 100%;
            padding: 10px 12px;
            border-radius: 12px;
            border: none;
            background: transparent;
            color: var(--text);
            text-align: left;
            cursor: pointer;
            display: grid;
            gap: 3px;
        }

        .model-option {
            width: 100%;
            padding: 10px 12px;
            border-radius: 12px;
            border: none;
            background: transparent;
            color: var(--text);
            text-align: left;
            cursor: pointer;
            display: grid;
            gap: 3px;
        }

        .assistant-option {
            width: 100%;
            padding: 10px 12px;
            border-radius: 12px;
            border: none;
            background: transparent;
            color: var(--text);
            text-align: left;
            cursor: pointer;
            display: grid;
            gap: 3px;
        }

        .mode-option:hover,
        .mode-option.active {
            background: rgba(255, 255, 255, 0.06);
        }

        .model-option:hover,
        .model-option.active {
            background: rgba(255, 255, 255, 0.06);
        }

        .assistant-option:hover,
        .assistant-option.active {
            background: rgba(255, 255, 255, 0.06);
        }

        .mode-option small {
            color: var(--muted);
            font-size: 12px;
        }

        .assistant-option small,
        .model-option small,
        .setup-note {
            color: var(--muted);
            font-size: 12px;
        }

        .setup-note {
            margin: 6px 4px 2px;
            line-height: 1.45;
        }

        .setup-note code {
            font-family: var(--vscode-editor-font-family, monospace);
            color: var(--text);
        }

        .send {
            border: none;
            border-radius: 999px;
            background: var(--accent);
            color: var(--accent-text);
            min-width: 90px;
            min-height: 42px;
            padding: 0 18px;
            font: inherit;
            font-weight: 600;
            cursor: pointer;
        }

        .send:disabled {
            opacity: 0.6;
            cursor: wait;
        }

        .visually-hidden {
            position: absolute;
            width: 1px;
            height: 1px;
            padding: 0;
            margin: -1px;
            overflow: hidden;
            clip: rect(0, 0, 0, 0);
            white-space: nowrap;
            border: 0;
        }

        @keyframes rise {
            from {
                opacity: 0;
                transform: translateY(6px);
            }

            to {
                opacity: 1;
                transform: translateY(0);
            }
        }

        @media (max-width: 640px) {
            .header {
                padding: 16px 16px 6px;
            }

            .status-rail {
                padding: 0 16px 6px;
                grid-template-columns: repeat(2, minmax(0, 1fr));
            }

            .messages {
                padding: 8px 16px 220px;
            }

            .message {
                max-width: 100%;
            }

            .composer {
                padding: 0 10px 10px;
            }

            .composer-shell {
                border-radius: 20px;
            }

            .composer-bar {
                align-items: stretch;
            }

            .composer-right {
                width: 100%;
                justify-content: space-between;
            }
        }
    </style>
</head>
<body>
    <header class="header">
        <div class="eyebrow"><span class="dot"></span> Local workflow: VS Code -> Engine -> AGENTS.md -> Ollama</div>
        <div class="title-row">
            <div class="title-copy">
                <h1>CodeSentient Chat</h1>
                <p>Ask about your codebase, explain the current file, and keep every response grounded in your local workspace.</p>
            </div>
        </div>
    </header>

    <section class="status-rail">
        <div class="status-card">
            <span>Assistant</span>
            <strong id="statusAssistant">Chat</strong>
        </div>
        <div class="status-card">
            <span>Approval</span>
            <strong id="statusApproval">Safe</strong>
        </div>
        <div class="status-card">
            <span>MCP</span>
            <strong id="statusMcp">0 configured</strong>
        </div>
        <div class="status-card">
            <span>Workspace</span>
            <strong id="statusWorkspace">No workspace</strong>
        </div>
    </section>

    <main id="messages" class="messages"></main>
    <section id="emptyState" class="empty">
        <div class="empty-card">
            <div class="empty-logo" aria-hidden="true">
                <svg width="38" height="38" viewBox="0 0 64 64" fill="none" xmlns="http://www.w3.org/2000/svg">
                    <path d="M25 12C19.5 12 15 16.5 15 22C15 23.2 15.2 24.4 15.6 25.5C10.9 27.4 8 31.9 8 37C8 44.2 13.8 50 21 50H24.6C26.7 53.6 30.6 56 35 56C41.6 56 47 50.6 47 44C47 43.2 46.9 42.4 46.8 41.6C51.1 39.6 54 35 54 29.8C54 22.2 47.8 16 40.2 16C38.9 16 37.7 16.2 36.5 16.5C33.9 13.7 29.6 12 25 12Z" stroke="rgba(255,255,255,0.26)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M24 25.5C27.3 22.6 31.7 21.4 36 22.2M20.5 37C20.9 41 23.7 44.6 27.6 46M41.2 28.5C44.3 31.3 45.9 35.7 45.3 40" stroke="rgba(255,255,255,0.18)" stroke-width="3" stroke-linecap="round"/>
                </svg>
            </div>
            <h2>Ready when you are</h2>
            <p>Start with a question about architecture, a bug, or use Explain This File from the explorer to anchor the conversation in real code.</p>
        </div>
    </section>

    <footer class="composer">
        <div class="composer-shell">
            <div class="quick-actions">
                <button class="quick-action" type="button" data-quick-prompt="Plan a safe implementation approach for this change request.">Plan change</button>
                <button class="quick-action" type="button" data-quick-prompt="Find the most likely files involved in this bug and explain why.">Find files</button>
                <button class="quick-action" type="button" data-quick-prompt="Review this area for risks, regressions, and missing tests.">Review risks</button>
                <button class="quick-action" type="button" data-quick-prompt="Break this task into coordinator, builder, and reviewer steps.">Team breakdown</button>
            </div>
            <label class="visually-hidden" for="prompt">Ask CodeSentient</label>
            <textarea id="prompt" placeholder="Ask CodeSentient anything about your codebase, bugs, architecture, or the current file."></textarea>
            <div class="composer-bar">
                <div class="composer-left">
                    <div class="assistant-wrap">
                        <button id="assistantButton" class="assistant-button" type="button" aria-haspopup="true" aria-expanded="false">
                            <span>Assistant</span>
                            <strong id="assistantLabel">Chat</strong>
                            <span class="caret">▼</span>
                        </button>
                        <div id="assistantMenu" class="assistant-menu" role="menu">
                            <button class="assistant-option" type="button" data-assistant-mode="chat" role="menuitemradio">
                                <span>Chat</span>
                                <small>Normal coding chat for explanations and general guidance.</small>
                            </button>
                            <button class="assistant-option" type="button" data-assistant-mode="agent" role="menuitemradio">
                                <span>Agent</span>
                                <small>Search the workspace snapshot, find likely files, and respond like a coding planner.</small>
                            </button>
                            <button class="assistant-option" type="button" data-assistant-mode="team" role="menuitemradio">
                                <span>Team</span>
                                <small>Coordinate a planner, builder, and reviewer style response for bigger tasks.</small>
                            </button>
                        </div>
                    </div>
                    <div class="mode-wrap">
                        <button id="modeButton" class="mode-button" type="button" aria-haspopup="true" aria-expanded="false">
                            <span>Approval mode</span>
                            <strong id="modeLabel">Safe</strong>
                            <span class="caret">▼</span>
                        </button>
                        <div id="modeMenu" class="mode-menu" role="menu">
                            <button class="mode-option" type="button" data-mode="safe" role="menuitemradio">
                                <span>Safe</span>
                                <small>Ask before more significant actions and stay review-first.</small>
                            </button>
                            <button class="mode-option" type="button" data-mode="auto" role="menuitemradio">
                                <span>Auto</span>
                                <small>Allow a more autonomous posture while staying honest about tool limits.</small>
                            </button>
                        </div>
                    </div>
                    <button id="helpButton" class="help-button" type="button" aria-expanded="false">
                        <span>Setup Ollama</span>
                    </button>
                    <div class="hint-pill">Ctrl/Cmd + Enter to send</div>
                </div>
                <div class="composer-right">
                    <div class="model-wrap">
                        <button id="modelButton" class="model-button" type="button" aria-haspopup="true" aria-expanded="false">
                            <span>Model</span>
                            <strong id="modelLabel">llama3</strong>
                            <span class="caret">▼</span>
                        </button>
                        <div id="modelMenu" class="model-menu" role="menu">
                            <button class="model-option" type="button" data-model="llama3" role="menuitemradio">
                                <span>llama3</span>
                                <small>Balanced default free local model.</small>
                            </button>
                            <button class="model-option" type="button" data-model="qwen2.5-coder:7b" role="menuitemradio">
                                <span>qwen2.5-coder:7b</span>
                                <small>Strong coding-focused free model for Ollama.</small>
                            </button>
                            <button class="model-option" type="button" data-model="deepseek-coder:6.7b" role="menuitemradio">
                                <span>deepseek-coder:6.7b</span>
                                <small>Free coder model with solid local performance.</small>
                            </button>
                            <button class="model-option" type="button" data-model="codellama:7b" role="menuitemradio">
                                <span>codellama:7b</span>
                                <small>Lightweight code generation and explanation model.</small>
                            </button>
                            <button class="model-option" type="button" data-model="mistral:7b" role="menuitemradio">
                                <span>mistral:7b</span>
                                <small>General-purpose free local assistant model.</small>
                            </button>
                            <div id="setupNote" class="setup-note"></div>
                        </div>
                    </div>
                    <button id="send" class="send" type="button">Send</button>
                </div>
            </div>
            <section id="helpPanel" class="help-panel">
                <h3>One-Time Machine Setup</h3>
                <p>Do this once after installing the extension on your computer. CodeSentient starts its own bundled local engine automatically, so you only need Ollama and a free model.</p>
                <ol>
                    <li>Install Ollama from <code>https://ollama.com</code>.</li>
                    <li>Start Ollama on your machine.</li>
                    <li>Install a model with one of these commands.</li>
                    <li>Pick the same model from the <code>Model</code> menu here.</li>
                    <li>Click <code>Done, Hide This</code> and start chatting in any project.</li>
                </ol>
                <div class="help-code">ollama pull llama3
ollama pull qwen2.5-coder:7b
ollama pull deepseek-coder:6.7b
ollama pull codellama:7b
ollama pull mistral:7b</div>
                <button id="doneSetupButton" class="secondary-button" type="button">Done, Hide This</button>
            </section>
        </div>
    </footer>

    <script>
        const vscode = acquireVsCodeApi();
        const state = {
            waiting: false,
            pendingNode: null,
            approvalMode: 'safe',
            ollamaModel: 'llama3',
            assistantMode: 'chat',
            setupComplete: false,
            installPromptNode: null,
            mcpServerCount: 0,
            workspaceLabel: 'No workspace',
        };

        const messages = document.getElementById('messages');
        const emptyState = document.getElementById('emptyState');
        const prompt = document.getElementById('prompt');
        const send = document.getElementById('send');
        const quickActions = Array.from(document.querySelectorAll('.quick-action'));
        const assistantButton = document.getElementById('assistantButton');
        const assistantLabel = document.getElementById('assistantLabel');
        const assistantMenu = document.getElementById('assistantMenu');
        const assistantOptions = Array.from(document.querySelectorAll('.assistant-option'));
        const statusAssistant = document.getElementById('statusAssistant');
        const statusApproval = document.getElementById('statusApproval');
        const statusMcp = document.getElementById('statusMcp');
        const statusWorkspace = document.getElementById('statusWorkspace');
        const modeButton = document.getElementById('modeButton');
        const modeLabel = document.getElementById('modeLabel');
        const modeMenu = document.getElementById('modeMenu');
        const modeOptions = Array.from(document.querySelectorAll('.mode-option'));
        const helpButton = document.getElementById('helpButton');
        const helpPanel = document.getElementById('helpPanel');
        const doneSetupButton = document.getElementById('doneSetupButton');
        const modelButton = document.getElementById('modelButton');
        const modelLabel = document.getElementById('modelLabel');
        const modelMenu = document.getElementById('modelMenu');
        const modelOptions = Array.from(document.querySelectorAll('.model-option'));
        const setupNote = document.getElementById('setupNote');

        function syncEmptyState() {
            emptyState.classList.toggle('hidden', messages.children.length > 0);
        }

        function renderMessage(node, entry) {
            node.className = 'message ' + entry.role;
            node.innerHTML = '';

            const body = document.createElement('div');
            body.textContent = entry.text;
            node.appendChild(body);

            if (Array.isArray(entry.files) && entry.files.length > 0) {
                const fileList = document.createElement('div');
                fileList.className = 'message-files';
                entry.files.forEach((file) => {
                    const chip = document.createElement('span');
                    chip.className = 'file-chip';
                    chip.textContent = file.type + ': ' + file.path;
                    fileList.appendChild(chip);
                });
                node.appendChild(fileList);
            }

            if (Array.isArray(entry.actions) && entry.actions.length > 0) {
                const actions = document.createElement('div');
                actions.className = 'message-actions';
                entry.actions.forEach((action) => {
                    const button = document.createElement('button');
                    button.className = 'secondary-button';
                    button.type = 'button';
                    button.textContent = action.label;
                    button.addEventListener('click', () => {
                        actions.remove();
                        setWaiting(true);
                        if (action.type === 'apply' && action.previewId) {
                            vscode.postMessage({ command: 'applyPreview', previewId: action.previewId });
                            return;
                        }

                        if (action.type === 'undo') {
                            vscode.postMessage({ command: 'undoLastChange' });
                        }
                    });
                    actions.appendChild(button);
                });
                node.appendChild(actions);
            }
        }

        function appendMessage(roleOrEntry, text) {
            const entry = typeof roleOrEntry === 'string' ? { role: roleOrEntry, text } : roleOrEntry;
            const node = document.createElement('div');
            renderMessage(node, entry);
            messages.appendChild(node);
            messages.scrollTop = messages.scrollHeight;
            syncEmptyState();
            return node;
        }

        function appendInstallPrompt(text, model) {
            const node = document.createElement('div');
            node.className = 'message system';

            const body = document.createElement('div');
            body.textContent = text;
            node.appendChild(body);

            const actions = document.createElement('div');
            actions.className = 'message-actions';

            const installButton = document.createElement('button');
            installButton.className = 'secondary-button';
            installButton.type = 'button';
            installButton.textContent = 'Install';
            installButton.addEventListener('click', () => {
                body.textContent = 'Installing Ollama model "' + model + '"...';
                actions.remove();
                state.installPromptNode = node;
                setWaiting(true);
                vscode.postMessage({ command: 'installOllamaModel', model });
            });

            const cancelButton = document.createElement('button');
            cancelButton.className = 'secondary-button';
            cancelButton.type = 'button';
            cancelButton.textContent = 'Cancel';
            cancelButton.addEventListener('click', () => {
                body.textContent = 'Model install cancelled.';
                actions.remove();
                state.installPromptNode = null;
            });

            actions.appendChild(installButton);
            actions.appendChild(cancelButton);
            node.appendChild(actions);
            messages.appendChild(node);
            messages.scrollTop = messages.scrollHeight;
            syncEmptyState();
            state.installPromptNode = node;
            return node;
        }

        function renderHistory(history) {
            messages.innerHTML = '';
            history.forEach((entry) => appendMessage(entry));
            state.pendingNode = null;
            state.installPromptNode = null;
            syncEmptyState();
        }

        function setWaiting(waiting) {
            state.waiting = waiting;
            send.disabled = waiting;
            prompt.disabled = waiting;
        }

        function setApprovalMode(value) {
            state.approvalMode = value === 'auto' ? 'auto' : 'safe';
            modeLabel.textContent = state.approvalMode === 'auto' ? 'Auto' : 'Safe';
            statusApproval.textContent = state.approvalMode === 'auto' ? 'Auto' : 'Safe';
            modeOptions.forEach((option) => {
                const active = option.dataset.mode === state.approvalMode;
                option.classList.toggle('active', active);
                option.setAttribute('aria-checked', active ? 'true' : 'false');
            });
        }

        function setAssistantMode(value) {
            state.assistantMode = value === 'team' ? 'team' : value === 'agent' ? 'agent' : 'chat';
            assistantLabel.textContent =
                state.assistantMode === 'team' ? 'Team' : state.assistantMode === 'agent' ? 'Agent' : 'Chat';
            statusAssistant.textContent =
                state.assistantMode === 'team' ? 'Team' : state.assistantMode === 'agent' ? 'Agent' : 'Chat';
            assistantOptions.forEach((option) => {
                const active = option.dataset.assistantMode === state.assistantMode;
                option.classList.toggle('active', active);
                option.setAttribute('aria-checked', active ? 'true' : 'false');
            });
        }

        function setMcpServerCount(count) {
            const normalized = Number.isFinite(count) ? Math.max(0, count) : 0;
            state.mcpServerCount = normalized;
            statusMcp.textContent = normalized === 1 ? '1 configured' : normalized + ' configured';
        }

        function setWorkspaceLabel(label) {
            const normalized = typeof label === 'string' && label.trim() ? label.trim() : 'No workspace';
            state.workspaceLabel = normalized;
            statusWorkspace.textContent = normalized;
        }

        function setOllamaModel(value) {
            const normalized = typeof value === 'string' && value.trim() ? value.trim() : 'llama3';
            state.ollamaModel = normalized;
            modelLabel.textContent = normalized;
            setupNote.innerHTML = 'If this model is missing, run <code>ollama pull ' + normalized + '</code>. If Ollama is not installed, install it first from <code>ollama.com</code>.';
            modelOptions.forEach((option) => {
                const active = option.dataset.model === normalized;
                option.classList.toggle('active', active);
                option.setAttribute('aria-checked', active ? 'true' : 'false');
            });
        }

        function setMenuOpen(open) {
            modeMenu.classList.toggle('open', open);
            modeButton.setAttribute('aria-expanded', open ? 'true' : 'false');
        }

        function setAssistantMenuOpen(open) {
            assistantMenu.classList.toggle('open', open);
            assistantButton.setAttribute('aria-expanded', open ? 'true' : 'false');
        }

        function setModelMenuOpen(open) {
            modelMenu.classList.toggle('open', open);
            modelButton.setAttribute('aria-expanded', open ? 'true' : 'false');
        }

        function setHelpOpen(open) {
            helpPanel.classList.toggle('open', open && !state.setupComplete);
            helpButton.setAttribute('aria-expanded', open ? 'true' : 'false');
        }

        function setSetupComplete(value) {
            state.setupComplete = value === true;
            helpButton.style.display = state.setupComplete ? 'none' : 'inline-flex';
            helpPanel.classList.toggle('first-run', !state.setupComplete);
            if (state.setupComplete) {
                helpPanel.classList.remove('open');
                helpButton.setAttribute('aria-expanded', 'false');
            }
        }

        function submit() {
            const text = prompt.value.trim();
            if (!text || state.waiting) {
                return;
            }

            appendMessage('user', text);
            state.pendingNode = appendMessage({ role: 'assistant', text: 'Thinking...' });
            setWaiting(true);
            vscode.postMessage({ command: 'ask', text });
            prompt.value = '';
        }

        send.addEventListener('click', submit);
        quickActions.forEach((action) => {
            action.addEventListener('click', () => {
                const quickPrompt = action.dataset.quickPrompt || '';
                prompt.value = quickPrompt;
                prompt.focus();
            });
        });
        assistantButton.addEventListener('click', () => {
            setAssistantMenuOpen(!assistantMenu.classList.contains('open'));
            setMenuOpen(false);
            setModelMenuOpen(false);
        });
        assistantOptions.forEach((option) => {
            option.addEventListener('click', () => {
                const value =
                    option.dataset.assistantMode === 'team'
                        ? 'team'
                        : option.dataset.assistantMode === 'agent'
                            ? 'agent'
                            : 'chat';
                setAssistantMode(value);
                setAssistantMenuOpen(false);
                vscode.postMessage({ command: 'setAssistantMode', value });
            });
        });
        modeButton.addEventListener('click', () => {
            setMenuOpen(!modeMenu.classList.contains('open'));
            setAssistantMenuOpen(false);
            setModelMenuOpen(false);
        });
        modeOptions.forEach((option) => {
            option.addEventListener('click', () => {
                const value = option.dataset.mode === 'auto' ? 'auto' : 'safe';
                setApprovalMode(value);
                setMenuOpen(false);
                vscode.postMessage({ command: 'setApprovalMode', value });
            });
        });
        modelButton.addEventListener('click', () => {
            setModelMenuOpen(!modelMenu.classList.contains('open'));
            setMenuOpen(false);
            setAssistantMenuOpen(false);
            setHelpOpen(false);
        });
        modelOptions.forEach((option) => {
            option.addEventListener('click', () => {
                const value = option.dataset.model || 'llama3';
                setOllamaModel(value);
                setModelMenuOpen(false);
                vscode.postMessage({ command: 'setOllamaModel', value });
            });
        });
        helpButton.addEventListener('click', () => {
            const open = !helpPanel.classList.contains('open');
            setHelpOpen(open);
            setMenuOpen(false);
            setModelMenuOpen(false);
        });
        doneSetupButton.addEventListener('click', () => {
            setSetupComplete(true);
            vscode.postMessage({ command: 'markSetupComplete' });
        });
        prompt.addEventListener('keydown', (event) => {
            if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                submit();
            }
        });
        document.addEventListener('click', (event) => {
            if (!modeMenu.contains(event.target) && !modeButton.contains(event.target)) {
                setMenuOpen(false);
            }
            if (!assistantMenu.contains(event.target) && !assistantButton.contains(event.target)) {
                setAssistantMenuOpen(false);
            }
            if (!modelMenu.contains(event.target) && !modelButton.contains(event.target)) {
                setModelMenuOpen(false);
            }
            if (!helpPanel.contains(event.target) && !helpButton.contains(event.target)) {
                setHelpOpen(false);
            }
        });
        document.addEventListener('keydown', (event) => {
            if (event.key === 'Escape') {
                setMenuOpen(false);
                setAssistantMenuOpen(false);
                setModelMenuOpen(false);
                setHelpOpen(false);
            }
        });

        window.addEventListener('message', (event) => {
            const message = event.data;

            if (message.command === 'hydrate') {
                setAssistantMode(message.assistantMode);
                setApprovalMode(message.approvalMode);
                setOllamaModel(message.ollamaModel);
                setSetupComplete(message.setupComplete);
                setMcpServerCount(message.mcpServerCount);
                setWorkspaceLabel(message.workspaceLabel);
                renderHistory(message.messages);
                return;
            }

            if (message.command === 'pending') {
                setWaiting(true);
                return;
            }

            if (message.command === 'installPrompt') {
                if (state.pendingNode) {
                    state.pendingNode.remove();
                    state.pendingNode = null;
                }
                appendInstallPrompt(message.text, message.model);
                setWaiting(false);
                prompt.focus();
                return;
            }

            if (message.command === 'installProgress') {
                if (state.installPromptNode) {
                    state.installPromptNode.textContent = message.text;
                } else if (state.pendingNode) {
                    renderMessage(state.pendingNode, { role: 'assistant', text: message.text });
                } else {
                    state.installPromptNode = appendMessage({ role: 'assistant', text: message.text });
                }
                return;
            }

            if (message.command === 'reply' || message.command === 'error') {
                if (state.installPromptNode) {
                    renderMessage(
                        state.installPromptNode,
                        message.command === 'error' ? { role: 'system', text: message.text } : message.entry
                    );
                } else if (state.pendingNode) {
                    renderMessage(
                        state.pendingNode,
                        message.command === 'error' ? { role: 'system', text: message.text } : message.entry
                    );
                } else {
                    appendMessage(message.command === 'error' ? { role: 'system', text: message.text } : message.entry);
                }

                state.pendingNode = null;
                state.installPromptNode = null;
                setWaiting(false);
                prompt.focus();
            }
        });

        syncEmptyState();
    </script>
</body>
</html>`;
    }

    public dispose(): void {
        while (this.disposables.length > 0) {
            const disposable = this.disposables.pop();
            disposable?.dispose();
        }
    }
}

let currentProvider: ChatPanel | undefined;

export function registerChatView(context: vscode.ExtensionContext): ChatPanel {
    if (currentProvider) {
        return currentProvider;
    }

    currentProvider = new ChatPanel(context);
    context.subscriptions.push(vscode.window.registerWebviewViewProvider(CHAT_VIEW_ID, currentProvider));
    context.subscriptions.push(
        new vscode.Disposable(() => {
            currentProvider?.dispose();
            currentProvider = undefined;
        }),
    );
    return currentProvider;
}

export async function openChatPanel(context: vscode.ExtensionContext): Promise<ChatPanel> {
    const provider = registerChatView(context);
    await provider.reveal();
    return provider;
}

function toErrorMessage(error: unknown): string {
    if (error instanceof Error) {
        return error.message;
    }

    return 'CodeSentient could not complete that request.';
}

function toAssistantEntry(reply: EngineReply): ChatEntry {
    return {
        role: 'assistant',
        text: reply.text,
        actions: Array.isArray(reply.actions) ? reply.actions : [],
        files: Array.isArray(reply.files) ? reply.files : [],
    };
}

function normalizeModelName(value: string | undefined): string {
    const normalized = value?.trim();
    return normalized && normalized.length > 0 ? normalized : 'llama3';
}

function normalizeAssistantMode(value: string | undefined): 'chat' | 'agent' | 'team' {
    if (value === 'team') {
        return 'team';
    }

    return value === 'agent' ? 'agent' : 'chat';
}

function normalizeMcpServers(value: Record<string, unknown> | undefined): McpServerDefinition[] {
    if (!value || typeof value !== 'object') {
        return [];
    }

    return Object.entries(value).reduce<McpServerDefinition[]>((servers, [name, config]) => {
            if (!config || typeof config !== 'object') {
                return servers;
            }

            const record = config as Record<string, unknown>;
            const transport = record.transport === 'http' ? 'http' : 'stdio';
            const args = Array.isArray(record.args) ? record.args.filter((item): item is string => typeof item === 'string') : [];
            const server: McpServerDefinition = {
                name,
                transport,
                enabled: record.enabled !== false,
                command: typeof record.command === 'string' ? record.command : undefined,
                args,
                url: typeof record.url === 'string' ? record.url : undefined,
                description: typeof record.description === 'string' ? record.description : undefined,
            };

            if (server.enabled) {
                servers.push(server);
            }

            return servers;
        }, []);
}

function getMissingModelFromError(message: string): string | null {
    const match = message.match(/Ollama model "([^"]+)" is not installed/i);
    return match?.[1] ?? null;
}

function runOllamaPull(model: string): Promise<void> {
    return new Promise((resolve, reject) => {
        const child = spawn('ollama', ['pull', model], {
            stdio: ['ignore', 'pipe', 'pipe'],
        });

        let stderr = '';

        child.stderr.on('data', (chunk: Buffer) => {
            stderr += chunk.toString();
        });

        child.on('error', (error: NodeJS.ErrnoException) => {
            if (error.code === 'ENOENT') {
                reject(new Error('Ollama is not installed or not available in PATH. Install Ollama from https://ollama.com and try again.'));
                return;
            }

            reject(error);
        });

        child.on('close', (code) => {
            if (code === 0) {
                resolve();
                return;
            }

            const detail = stderr.trim();
            reject(new Error(detail || `Ollama could not install model "${model}".`));
        });
    });
}
