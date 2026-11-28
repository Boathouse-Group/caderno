// Starts the production server (build/index.js) with the saved settings, and starts it again
// when it exits with RESTART_EXIT_CODE after someone saved new settings in the app.
// Run with `node scripts/start.ts` (the image's command). SETTINGS_FILE names the settings
// file; the default is data/settings.json next to the build.
import { spawn, type ChildProcess } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	RESTART_EXIT_CODE,
	readSettingsFile,
	serverEnvironment,
	writeSettingsFile
} from './settings-file.ts';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const entry = path.join(root, 'build', 'index.js');
const file = path.resolve(process.env.SETTINGS_FILE || path.join(root, 'data', 'settings.json'));

let server: ChildProcess | undefined;
let stopping = false;

function start(): void {
	const { env, saved, secretGenerated } = serverEnvironment(
		process.env,
		readSettingsFile(file),
		file
	);
	if (secretGenerated) {
		writeSettingsFile(file, saved);
		console.log(`Generated the auth secret in ${file}. Keep this file: it signs every session.`);
	}
	server = spawn(process.execPath, [entry], { env, stdio: 'inherit' });
	server.on('exit', (code, signal) => {
		if (code === RESTART_EXIT_CODE && !stopping) {
			console.log('Settings saved: starting the server again.');
			start();
			return;
		}
		process.exit(code ?? (signal && !stopping ? 1 : 0));
	});
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
	process.on(signal, () => {
		stopping = true;
		server?.kill(signal);
	});
}

start();
