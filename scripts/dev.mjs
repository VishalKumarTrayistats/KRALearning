import { spawn } from 'node:child_process';

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function runService(name, prefix, args) {
  const child = spawn(npmCmd, args, {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
    env: process.env,
  });

  const tag = `[${name}]`;
  const pipeLines = (stream, target) => {
    let buffer = '';
    stream.on('data', (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';
      for (const line of lines) {
        if (line.length > 0) target.write(`${tag} ${line}\n`);
      }
    });
    stream.on('end', () => {
      if (buffer.length > 0) target.write(`${tag} ${buffer}\n`);
    });
  };

  pipeLines(child.stdout, process.stdout);
  pipeLines(child.stderr, process.stderr);

  child.on('exit', (code) => {
    if (code && code !== 0) {
      process.stderr.write(`${tag} exited with code ${code}\n`);
    }
  });

  return child;
}

console.log('Starting AI Code Reviewer...');
console.log('  Backend : http://localhost:3000');
console.log('  Frontend: http://localhost:5173\n');

const backend = runService('backend', 'backend', ['--prefix', 'backend', 'run', 'dev']);
const frontend = runService('frontend', 'frontend', ['--prefix', 'frontend', 'run', 'dev']);

const shutdown = () => {
  backend.kill();
  frontend.kill();
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
