import * as vscode from 'vscode';
import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import * as path from 'path';

const ENGINE_START_TIMEOUT_MS = 12_000;

let engineProcess: ChildProcessWithoutNullStreams | undefined;
let startupPromise: Promise<void> | undefined;

export async function ensureBundledEngineRunning(context: vscode.ExtensionContext): Promise<void> {
    if (await isEngineHealthy()) {
        return;
    }

    if (startupPromise) {
        return startupPromise;
    }

    startupPromise = startBundledEngine(context);

    try {
        await startupPromise;
    } finally {
        startupPromise = undefined;
    }
}

export function stopBundledEngine(): void {
    engineProcess?.kill();
    engineProcess = undefined;
}

async function startBundledEngine(context: vscode.ExtensionContext): Promise<void> {
    const engineUrl = getConfiguredEngineUrl();
    const port = getPortFromUrl(engineUrl);
    const scriptPath = path.join(context.extensionPath, 'out', 'bundled-engine', 'src', 'server.js');

    engineProcess = spawn(process.execPath, [scriptPath], {
        env: {
            ...process.env,
            CODESENTIENT_ENGINE_PORT: String(port),
        },
        stdio: 'pipe',
    });

    engineProcess.stdout.on('data', (chunk) => {
        console.log(`[CodeSentient engine] ${chunk.toString().trim()}`);
    });

    engineProcess.stderr.on('data', (chunk) => {
        console.error(`[CodeSentient engine] ${chunk.toString().trim()}`);
    });

    engineProcess.on('exit', () => {
        engineProcess = undefined;
    });

    await waitForHealth(engineUrl);
}

async function waitForHealth(engineUrl: string): Promise<void> {
    const startedAt = Date.now();

    while (Date.now() - startedAt < ENGINE_START_TIMEOUT_MS) {
        if (await isEngineHealthy(engineUrl)) {
            return;
        }

        await delay(250);
    }

    throw new Error(`CodeSentient could not start its bundled engine at ${engineUrl}.`);
}

async function isEngineHealthy(engineUrl = getConfiguredEngineUrl()): Promise<boolean> {
    try {
        const response = await fetch(`${engineUrl}/health`);
        return response.ok;
    } catch {
        return false;
    }
}

function getConfiguredEngineUrl(): string {
    const configured = vscode.workspace.getConfiguration('codesentient').get<string>('engineUrl');
    return configured?.trim() || 'http://localhost:3000';
}

function getPortFromUrl(engineUrl: string): number {
    try {
        const parsed = new URL(engineUrl);
        return parsed.port ? Number(parsed.port) : 3000;
    } catch {
        return 3000;
    }
}

function delay(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
