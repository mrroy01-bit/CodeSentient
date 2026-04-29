import * as vscode from 'vscode';
import { openChatPanel } from '../chat/chatPanel';
import { ensureBundledEngineRunning } from '../engine/engineManager';

export async function explainThisFileCommand(
    context: vscode.ExtensionContext,
    resource?: vscode.Uri,
): Promise<void> {
    const target = resource ?? vscode.window.activeTextEditor?.document.uri;

    if (!target) {
        void vscode.window.showWarningMessage('Open a file or right-click one in the explorer to use CodeSentient.');
        return;
    }

    await ensureBundledEngineRunning(context);
    const panel = await openChatPanel(context);
    await panel.explainFile(target);
}
