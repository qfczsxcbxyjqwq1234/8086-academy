import { mkdtempSync, readFileSync, rmdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { SessionAdapter } from '../../src/emulator/adapter.ts';
import { pcjsClass } from './pcjs-backend.mjs';
import { cases, rejected } from './cases.mjs';

const [nasm, pcjs, resultPath, fixturePath] = process.argv.slice(2).map(input => resolve(input));
if (!nasm || !pcjs) throw new Error('Usage: node tests/instructions/run.mjs NASM.exe PCjsRoot [result.json] [compiled-fixtures.json]');
const PcjsBackend = await pcjsClass(pcjs);
const directory = mkdtempSync(join(tmpdir(), 'academy8086-'));
const input = join(directory, 'fixture.asm');
const output = join(directory, 'fixture.bin');
const reports = [];
const compiledFixtures = [];
const hex = n => n === undefined ? 'missing' : n.toString(16).padStart(4, '0');
const clean = value => JSON.stringify(value, (_key, item) => typeof item === 'number' ? hex(item) : item);

function assemble(source) {
  writeFileSync(input, source);
  const result = spawnSync(nasm, ['-f', 'bin', '-o', output, input], { encoding: 'utf8', windowsHide: true });
  if (result.error) throw result.error;
  if (result.status === 0) return { ok: true, diagnostics: [], program: { bytes: new Uint8Array(readFileSync(output)), entry: { cs: 0x100, ip: 0x100 } } };
  return { ok: false, diagnostics: result.stderr.trim().split('\n').map(message => ({ message })) };
}

function sameEvent(expected, actual) {
  return actual && Object.entries(expected).every(([key, value]) => value === undefined || actual[key] === value);
}

function check(test, result, bytes) {
  const { registers, flags, memory, ip, events } = test.expected;
  const errors = [];
  for (const [key, value] of Object.entries({ ...registers, ip })) {
    if (result.registers[key] !== value) errors.push(`${key} expected ${hex(value)} saw ${hex(result.registers[key])}`);
  }
  if ((result.flags & flags.mask) !== flags.value) errors.push(`FLAGS mask ${hex(flags.mask)} expected ${hex(flags.value)} saw ${hex(result.flags & flags.mask)}`);
  for (const [address, value, mask = 0xff] of memory) {
    const actual = result.read(address);
    if ((actual & mask) !== (value & mask)) errors.push(`RAM[${hex(address)}] expected ${hex(value)} mask ${hex(mask)} saw ${hex(actual)}`);
  }
  const eligible = events.filter(event => result.support[event.type]);
  const observed = result.events.filter(event => event.type !== 'instruction');
  if (eligible.length !== observed.length || !eligible.every((event, i) => sameEvent(event, observed[i]))) {
    errors.push(`Events expected ${clean(eligible)} saw ${clean(observed)}`);
  }
  const unexpectedWrites = observed.filter(event => event.type === 'memory' && event.access === 'write' &&
    !Array.from({ length: event.width / 8 }, (_, i) => event.address + i).every(address => memory.some(([expectedAddress]) => {
      // Exception fixtures intentionally omit undefined FLAGS bytes.
      return expectedAddress === address || (event.address === 0x300fe && events.some(e => e.type === 'interrupt' && e.origin === 'exception'));
    })));
  if (unexpectedWrites.length) errors.push(`Unexpected memory writes ${clean(unexpectedWrites)}`);

  const instruction = result.events.find(event => event.type === 'instruction');
  if (instruction?.before.ip !== 0x100 || instruction.after.ip !== result.registers.ip) errors.push('Missing instruction boundary snapshots');
  return {
    id: test.id, status: errors.length ? 'fail' : 'pass', errors, bytes: Array.from(bytes),
    actual: { registers: result.registers, flags: result.flags, events: result.events },
    unsupported: [...new Set(events.filter(event => !result.support[event.type]).map(event => event.type))],
  };
}

try {
  for (const test of cases) {
    const adapter = new SessionAdapter(new PcjsBackend(test.setup), { assemble: async source => assemble(source) });
    const assembly = (await adapter.assemble(test.source)).value;
    if (!assembly.ok) throw new Error(test.id + ' ' + JSON.stringify(assembly.diagnostics));
    adapter.load(assembly.program);
    const bytes = assembly.program.bytes;
    compiledFixtures.push({ ...test, bytes: Array.from(bytes) });
    try {
      adapter.step();
      reports.push(check(test, {
        registers: adapter.getRegisters().value,
        flags: adapter.getFlags().value.value,
        events: adapter.getExecutionEvents().events,
        support: adapter.eventSupport,
        read: address => adapter.getMemory(address, 1).value[0],
      }, bytes));
    } catch (error) {
      reports.push({ id: test.id, status: 'fail', errors: [String(error)] });
    }
  }
  for (const test of rejected) {
    const result = assemble(test.source);
    reports.push({ id: test.id, status: result.ok ? 'fail' : 'pass', kind: 'assembler-rejection', diagnostics: result.diagnostics });
  }
  if (resultPath) writeFileSync(resultPath, JSON.stringify(reports, null, 2));
  if (fixturePath) writeFileSync(fixturePath, JSON.stringify(compiledFixtures, null, 2));
  for (const row of reports) if (row.status === 'fail') console.log(row.id, row.errors ?? row.diagnostics);
  console.log(`PCjs: ${reports.filter(row => row.status === 'pass' && !row.kind).length}/${cases.length} cases, ${reports.filter(row => row.status === 'pass' && row.kind).length}/${rejected.length} assembler rejections`);
  if (reports.some(row => row.status === 'fail')) process.exitCode = 1;
} finally {
  rmSync(input, { force: true });
  rmSync(output, { force: true });
  rmdirSync(directory);
}
