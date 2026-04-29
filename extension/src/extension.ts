import * as vscode from 'vscode';
import { registerChatView } from './chat/chatPanel';
import { openChatCommand } from './commands/askCodebase';
import { explainThisFileCommand } from './commands/explainFile';
import { ensureBundledEngineRunning, stopBundledEngine } from './engine/engineManager';

const ONBOARDING_SHOWN_KEY = 'codesentient.onboardingShown';

export function activate(context: vscode.ExtensionContext): void {
    registerChatView(context);

    const disposables = [
        vscode.commands.registerCommand('codesentient.openChat', async () => openChatCommand(context)),
        vscode.commands.registerCommand('codesentient.explainFile', (resource?: vscode.Uri) =>
            explainThisFileCommand(context, resource)
        ),
        new vscode.Disposable(() => stopBundledEngine()),
    ];

    context.subscriptions.push(...disposables);
    void ensureBundledEngineRunning(context).catch((error) => {
        const message = error instanceof Error ? error.message : 'CodeSentient could not start its bundled engine.';
        void vscode.window.showWarningMessage(message);
    });
    void maybeShowFirstRunWelcome(context);
}

export function deactivate(): void {
    // No-op for now. Kept for future engine lifecycle management.
}

async function maybeShowFirstRunWelcome(context: vscode.ExtensionContext): Promise<void> {
    if (context.globalState.get<boolean>(ONBOARDING_SHOWN_KEY) === true) {
        return;
    }

    await context.globalState.update(ONBOARDING_SHOWN_KEY, true);

    const selection = await vscode.window.showInformationMessage(
        'CodeSentient needs one-time local setup for Ollama and the engine. Open the chat setup now?',
        'Open Setup',
        'Later',
    );

    if (selection === 'Open Setup') {
        openChatCommand(context);
    }
}
