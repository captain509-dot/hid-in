// R2-20: Runs on capacitor:sync:after to ensure neither Android nor iOS config.xml reverts to <access origin="*" />
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const FRONTEND = path.resolve(__dirname, '..');

const HARDENED_ACCESS = `  <access origin="https://api.hidin.app" />\n  <access origin="https://hid-in-kjv.onrender.com" />`;

const targets = [
  path.join(FRONTEND, 'android', 'app', 'src', 'main', 'res', 'xml', 'config.xml'),
  path.join(FRONTEND, 'ios', 'App', 'App', 'config.xml')
];

for (const cfgPath of targets) {
  if (!fs.existsSync(cfgPath)) continue;
  let xml = fs.readFileSync(cfgPath, 'utf-8');
  if (xml.includes('<access origin="*"')) {
    xml = xml.replace(/<access origin="\*"\s*\/>/g, HARDENED_ACCESS.trim());
    fs.writeFileSync(cfgPath, xml, 'utf-8');
    console.log(`[harden-cap-config-xml] Locked access origin in ${path.relative(FRONTEND, cfgPath)}`);
  }
}
