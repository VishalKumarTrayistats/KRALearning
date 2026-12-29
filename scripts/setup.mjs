import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

function copyEnvIfMissing(dir) {
  const examplePath = path.join(dir, '.env.example');
  const envPath = path.join(dir, '.env');
  if (fs.existsSync(examplePath) && !fs.existsSync(envPath)) {
    fs.copyFileSync(examplePath, envPath);
    console.log(`Created ${envPath} from .env.example`);
  }
}

function install(dir) {
  console.log(`\nInstalling dependencies in ${dir}/...`);
  const res = spawnSync(npmCmd, ['install'], {
    cwd: dir,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  });
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

copyEnvIfMissing('backend');
copyEnvIfMissing('frontend');

install('backend');
install('frontend');

console.log('\nSetup complete!');
console.log('Next steps:');
console.log('  1. Add your GEMINI_API_KEY to backend/.env');
console.log('  2. Run: npm run dev');
