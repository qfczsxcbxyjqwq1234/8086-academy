import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { available } from '../../src/emulator/adapter.ts';

const general = { ax: 'regEAX', bx: 'regEBX', cx: 'regECX', dx: 'regEDX', si: 'regESI', di: 'regEDI', bp: 'regEBP' };
const machine = {
  getMachineComponent: () => undefined,
  getMachineParm: () => undefined,
  getMachineBoolean: (_name, fallback) => fallback,
};

export async function pcjsClass(root) {
  async function get(file) {
    return (await import(pathToFileURL(join(root, 'machines/pcx86/modules/v2', file)).href)).default;
  }
  const [CPUx86, Busx86, Memoryx86, X86] = await Promise.all(['cpux86.js', 'bus.js', 'memory.js', 'x86.js'].map(get));
  // PCjs loads these augmentation modules before constructing the machine.
  for (const file of ['x86help.js', 'x86func.js', 'x86mods.js', 'x86op0f.js', 'x86ops.js']) await get(file);

  return class PcjsBackend {
    eventSupport = { memory: true, port: true, interrupt: false, bus: false };

    constructor(setup) { this.setup = setup; }

    reset() {
      this.cpu = new CPUx86({ model: X86.MODEL_8086, autoStart: false });
      this.bus = new Busx86({ busWidth: 20 }, this.cpu);
      this.bus.printf = () => {};
      this.bus.addMemory(0, 0x100000, Memoryx86.TYPE.RAM);
      this.cpu.initBus(machine, this.bus, this.cpu, undefined);
      this.events = [];
      this.fetchDepth = 0;
      this.memoryDepth = 0;
      this.installHooks();
    }

    load(program) {
      const { cs, ip } = program.entry;
      this.cpu.setCSIP(ip, cs);
      const { registers, flags, memory, ports } = this.setup;
      for (const [register, name] of Object.entries(general)) this.cpu[name] = registers[register] ?? 0;
      this.cpu.setDS(registers.ds ?? 0);
      this.cpu.setES(registers.es ?? 0);
      this.cpu.setSS(registers.ss ?? 0x3000, true);
      this.cpu.setSP(registers.sp ?? 0x0100);
      this.cpu.setPS(flags);
      program.bytes.forEach((value, i) => this.bus.setByteDirect(((cs << 4) + ((ip + i) & 0xffff)) & 0xfffff, value));
      for (const [address, value] of memory) this.bus.setByteDirect(address, value);
      for (const [port, width, value] of ports) {
        this.bus.addPortInputWidth(port, width / 8);
        this.bus.addPortInputNotify(port, port, () => value);
      }
    }

    installHooks() {
      for (const name of ['getIPByte', 'getIPShort', 'getIPAddr', 'getIPWord', 'getIPLong']) {
        if (typeof this.cpu[name] !== 'function') continue;
        const fetch = this.cpu[name].bind(this.cpu);
        this.cpu[name] = (...args) => {
          this.fetchDepth++;
          try { return fetch(...args); }
          finally { this.fetchDepth--; }
        };
      }
      for (const [name, access, width] of [
        ['getByte', 'read', 8], ['getShort', 'read', 16], ['getWord', 'read', 16],
        ['setByte', 'write', 8], ['setShort', 'write', 16], ['setWord', 'write', 16],
      ]) {
        const original = this.cpu[name].bind(this.cpu);
        this.cpu[name] = (address, input) => {
          const record = !this.fetchDepth && !this.memoryDepth;
          this.memoryDepth++;
          try {
            const result = original(address, input);
            if (record) this.events.push({
              type: 'memory', access, address: address & 0xfffff, width,
              value: (access === 'read' ? result : input) & (width === 8 ? 0xff : 0xffff),
            });
            return result;
          } finally { this.memoryDepth--; }
        };
      }
      const read = this.bus.checkPortInputNotify.bind(this.bus);
      this.bus.checkPortInputNotify = (port, size, addr) => {
        const value = read(port, size, addr);
        this.events.push({ type: 'port', access: 'read', port, width: size * 8, value });
        return value;
      };
      const write = this.bus.checkPortOutputNotify.bind(this.bus);
      this.bus.checkPortOutputNotify = (port, size, value, addr) => {
        write(port, size, value, addr);
        this.events.push({ type: 'port', access: 'write', port, width: size * 8, value });
      };
    }

    step() {
      this.events = [];
      try {
        for (let i = 0; i < 16; i++) {
          this.cpu.stepCPU(0);
          if (!(this.cpu.opFlags & X86.OPFLAG_PREFIXES)) {
            return { halted: !!(this.cpu.intFlags & X86.INTFLAG.HALT), events: this.events };
          }
        }
        throw new Error('Prefix chain did not finish within the test harness limit');
      }
      catch (error) {
        // PCjs terminates its current burst with a numeric exception vector
        // after installing guest exception state. Propagate ordinary host errors.
        if (!Number.isInteger(error) || error < 0 || error > 255) throw error;
      }
      return { halted: !!(this.cpu.intFlags & X86.INTFLAG.HALT), events: this.events };
    }

    registers() {
      return available({
        ...Object.fromEntries(Object.entries(general).map(([reg, name]) => [reg, this.cpu[name] & 0xffff])),
        sp: this.cpu.getSP(), ip: this.cpu.getIP(),
        cs: this.cpu.segCS.sel, ds: this.cpu.segDS.sel, es: this.cpu.segES.sel, ss: this.cpu.segSS.sel,
      });
    }
    flags() { return available({ value: this.cpu.getPS() & 0xffff }); }
    memory(address, count) {
      if (!Number.isInteger(address) || address < 0 || address > 0xfffff || !Number.isInteger(count) || count < 0 || count > 0x10000) {
        throw new RangeError('Invalid memory window');
      }
      return available(Uint8Array.from({ length: count }, (_, i) => this.bus.getByteDirect((address + i) & 0xfffff)));
    }
    stack(count) {
      if (!Number.isInteger(count) || count < 0 || count > 256) throw new RangeError('Invalid stack window');
      const { ss, sp } = this.registers().value;
      return available(Array.from({ length: count }, (_, i) => {
        const offset = (sp + 2 * i) & 0xffff;
        const physical = ((ss << 4) + offset) & 0xfffff;
        const bytes = this.memory(physical, 2).value;
        return { offset, physical, value: bytes[0] | (bytes[1] << 8) };
      }));
    }
  };
}
