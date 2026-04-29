import * as vscode from 'vscode';
import { openChatPanel } from '../chat/chatPanel';
import { ensureBundledEngineRunning } from '../engine/engineManager';

export async function openChatCommand(context: vscode.ExtensionContext): Promise<void> {
    await ensureBundledEngineRunning(context);
    await openChatPanel(context);
}
