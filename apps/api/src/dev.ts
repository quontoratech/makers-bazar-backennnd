import 'reflect-metadata';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { bootstrap, Logger } from '@vendure/core';

import { config } from './config/vendure-config';

// Email and other background jobs require the worker, including during local development.
bootstrap(config).then(() => {
    const worker = spawn(process.execPath, [
        '-r', 'ts-node/register', '-r', 'dotenv/config', path.join(__dirname, 'worker.ts'),
    ], { env: { ...process.env, APP_ENV: 'dev' }, stdio: 'inherit' });
    let stopping = false;
    function stop(signal: NodeJS.Signals) {
        if (stopping) return;
        stopping = true;
        if (!worker.killed) worker.kill(signal);
    }
    // A failed API process must not leave its SQLite worker running after a restart.
    process.once('exit', () => stop('SIGTERM'));
    process.once('SIGINT', () => stop('SIGINT'));
    process.once('SIGTERM', () => stop('SIGTERM'));
    worker.once('exit', (code, signal) => {
        if (stopping) return;
        Logger.error(`Background worker stopped unexpectedly (${signal ?? code ?? 'unknown'})`, 'WorkerBootstrap');
        process.exit(1);
    });
}).catch(error => {
    Logger.error(error instanceof Error ? error.message : String(error), 'Bootstrap');
    process.exitCode = 1;
});
