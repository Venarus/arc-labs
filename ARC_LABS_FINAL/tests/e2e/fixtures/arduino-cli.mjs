/**
 * Acts `arduino-cli` for the tests: says what the real one (1.5.1) says, for the few cases that matter. What it was
 * asked for is kept beside the program, in `asked.json`.
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const note = path.join(process.env.NOTREDA_USER_DATA_DIR, 'asked.json');
const asked = existsSync(note) ? JSON.parse(readFileSync(note, 'utf8')) : [];
asked.push(args);
writeFileSync(note, JSON.stringify(asked));

const say = (text) => process.stdout.write(`${text}\n`);
const [command, second] = args;
if (command === 'version') say(JSON.stringify({ Application: 'arduino-cli', VersionString: '1.5.1' }));
else if (command === 'core' && second === 'list') say(JSON.stringify({ platforms: [{ id: 'arduino:avr', installed_version: '1.8.8' }] }));
else if (command === 'lib' && second === 'install') say(`Installed ${args[2]}@1.0.0`);
else if (command === 'compile') {
  const folder = args.at(-1);
  const source = readFileSync(path.join(folder, `${path.basename(folder)}.ino`), 'utf8');
  const lines = source.split('\n');
  const wrong = lines.findIndex((line) => line.includes('digitalWrit('));
  const library = asked.some((entry) => entry[0] === 'lib' && entry[2] === 'Servo');
  if (wrong >= 0) {
    process.stderr.write(`${path.join(folder, 'ArcLabs.ino')}:${wrong + 1}:3: error: 'digitalWrit' was not declared in this scope\n\nError during build: exit status 1\n`);
    process.exitCode = 1;
  } else if (/#include <Servo\.h>/.test(source) && !library) {
    process.stderr.write(`${path.join(folder, 'ArcLabs.ino')}:1:10: fatal error: Servo.h: No such file or directory\ncompilation terminated.\n\nError during build: exit status 1\n`);
    process.exitCode = 1;
  } else say('Sketch uses 4564 bytes (14%) of program storage space. Maximum is 32256 bytes.\nGlobal variables use 273 bytes (13%) of dynamic memory.');
}
