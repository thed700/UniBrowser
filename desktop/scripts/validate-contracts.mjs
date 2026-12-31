// Validates shared/fixtures against shared/schemas.
//   <schema>.valid*.json   must validate
//   <schema>.invalid*.json must be rejected
import Ajv2020 from 'ajv/dist/2020.js';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'shared');
const schemaDir = join(root, 'schemas');
const fixtureDir = join(root, 'fixtures');

export function loadValidators() {
  const ajv = new Ajv2020({ allErrors: true, strict: true });
  const names = [];
  for (const f of readdirSync(schemaDir).filter((n) => n.endsWith('.schema.json')).sort()) {
    const schema = JSON.parse(readFileSync(join(schemaDir, f), 'utf8'));
    ajv.addSchema(schema);
    names.push({ name: f.replace('.schema.json', ''), id: schema.$id });
  }
  const validators = {};
  for (const { name, id } of names) validators[name] = ajv.getSchema(id);
  return validators;
}

function main() {
  const validators = loadValidators();
  let failures = 0;
  let checked = 0;
  for (const f of readdirSync(fixtureDir).filter((n) => /^[a-z-]+\.(valid|invalid)/.test(n)).sort()) {
    const [name, kind] = f.split('.');
    const validate = validators[name];
    if (!validate) { console.error(`✗ ${f}: no schema named "${name}"`); failures++; continue; }
    const data = JSON.parse(readFileSync(join(fixtureDir, f), 'utf8'));
    const ok = validate(data);
    const expected = kind === 'valid';
    checked++;
    if (ok === expected) console.log(`✓ ${f}`);
    else { failures++; console.error(`✗ ${f}: expected ${kind}`, ok ? '' : JSON.stringify(validate.errors)); }
  }
  console.log(`\n${checked} fixtures checked, ${failures} failure(s)`);
  process.exit(failures ? 1 : 0);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) main();
