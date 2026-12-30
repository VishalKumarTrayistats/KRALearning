import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const rootDir = process.cwd();
const configPath = path.join(rootDir, 'dev.config.json');

if (!fs.existsSync(configPath)) {
  console.error('Missing dev.config.json in project root.');
  process.exit(1);
}

const config = JSON.parse(fs.readFileSync(configPath, 'utf8'));

function parseEnvContent(content) {
  const vars = {};
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx === -1) continue;
    const key = line.slice(0, eqIdx).trim();
    let value = line.slice(eqIdx + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    if (key) vars[key] = value;
  }
  return vars;
}

function formatEnvValue(val) {
  const str = String(val ?? '');
  if (/[\s#"']/.test(str)) {
    return `"${str.replace(/"/g, '\\"')}"`;
  }
  return str;
}

function prepareEnv(service) {
  const envFile = path.join(rootDir, service.envFile);
  const envExample = path.join(rootDir, service.envExample);

  if (!fs.existsSync(envFile) && fs.existsSync(envExample)) {
    fs.copyFileSync(envExample, envFile);
    console.log(`[${service.name}] Created ${service.envFile} from ${service.envExample}`);
  }

  const existingContent = fs.existsSync(envFile) ? fs.readFileSync(envFile, 'utf8') : '';
  const existingVars = parseEnvContent(existingContent);
  const toInject = {
    ...(config.sharedEnv ?? {}),
    ...(service.env ?? {}),
  };

  let nextContent = existingContent;
  const injectedKeys = [];
  const lines = nextContent.length > 0 ? nextContent.split(/\r?\n/) : [];

  for (const [key, rawValue] of Object.entries(toInject)) {
    const value = String(rawValue ?? '');
    const keyExists = Object.prototype.hasOwnProperty.call(existingVars, key);
    const hasNonEmptyValue = keyExists && existingVars[key] !== '';

    if (hasNonEmptyValue && !config.overwriteEnv) {
      continue;
    }

    const formatted = `${key}=${formatEnvValue(value)}`;
    const lineRegex = new RegExp(`^\\s*${key}\\s*=`);
    const existingIdx = lines.findIndex((l) => lineRegex.test(l));

    if (existingIdx !== -1) {
      lines[existingIdx] = formatted;
    } else {
      lines.push(formatted);
    }
    existingVars[key] = value;
    injectedKeys.push(key);
  }

  if (injectedKeys.length > 0) {
    fs.mkdirSync(path.dirname(envFile), { recursive: true });
    fs.writeFileSync(envFile, `${lines.join('\n').replace(/\n*$/, '\n')}`, 'utf8');
    console.log(`[${service.name}] Injected env keys into ${service.envFile}: ${injectedKeys.join(', ')}`);
  }

  return existingVars;
}

function installDeps(service) {
  console.log(`[${service.name}] Running npm install in ${service.dir}/...`);
  const res = spawnSync(npmCmd, ['install'], {
    cwd: path.join(rootDir, service.dir),
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    console.error(`[${service.name}] npm install failed with exit code ${res.status ?? 1}`);
    process.exit(res.status ?? 1);
  }
}

function runService(service, injectedVars) {
  const child = spawn(npmCmd, ['--prefix', service.dir, 'run', service.script], {
    stdio: ['ignore', 'pipe', 'pipe'],
    shell: process.platform === 'win32',
    env: {
      ...process.env,
      ...injectedVars,
    },
  });

  const tag = `[${service.name}]`;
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

console.log('Starting AI Code Reviewer (using dev.config.json)...\n');

const serviceEnvs = new Map();

for (const service of config.services) {
  if (config.injectEnv) {
    const vars = prepareEnv(service);
    serviceEnvs.set(service.name, vars);
  } else {
    serviceEnvs.set(service.name, {});
  }

  if (config.autoInstall) {
    installDeps(service);
  }
}

console.log('\nLaunching services:');
for (const service of config.services) {
  console.log(`  ${service.name.padEnd(8)}: ${service.url}`);
}
console.log('');

const children = config.services.map((service) =>
  runService(service, serviceEnvs.get(service.name) ?? {}),
);

const shutdown = () => {
  for (const child of children) {
    child.kill();
  }
  process.exit(0);
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
