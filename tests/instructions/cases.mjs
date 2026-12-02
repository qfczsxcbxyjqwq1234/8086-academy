// CS:IP=0100:0100, SS:SP=3000:0100 unless a case overrides it.
const C = 0x001, P = 0x004, A = 0x010, Z = 0x040, S = 0x080, T = 0x100, I = 0x200, D = 0x400, O = 0x800;
const status = C | P | A | Z | S | O;
const logic = status & ~A;
const allFlags = status | T | I | D;
const word = (address, value) => [[address, value & 0xff], [address + 1, value >> 8]];
const memory = (access, address, width, value) => ({ type: 'memory', access, address, width, value });
const port = (access, port, width, value) => ({ type: 'port', access, port, width, value });
const irq = (vector, origin) => ({ type: 'interrupt', vector, origin });
const fixture = (id, instruction, count, options) => ({
  id, source: `CPU 8086\nBITS 16\nORG 0x100\n${instruction}\n`,
  setup: { registers: {}, flags: 2, memory: [], ports: [], ...options.setup },
  expected: {
    flags: { mask: allFlags, value: 0 },
    memory: [],
    ip: 0x100 + count,
    events: [],
    ...options.expected,
    registers: { cs: 0x100, ...options.expected.registers },
  },
  note: options.note,
});
const arithmetic = (id, instruction, registers, output, flags, note, inputFlags = 2, mask = status) =>
  fixture(id, instruction, 2, {
    setup: { registers, flags: inputFlags },
    expected: { registers: output, flags: { mask, value: flags } },
    note,
  });
const vector = (number) => [...word(number * 4, 0x0123), ...word(number * 4 + 2, 0x0200)];
const intStack = (ip, storedFlags) =>
  [...word(0x300fa, ip), ...word(0x300fc, 0x0100), [0x300fe, storedFlags & 0xff], [0x300ff, storedFlags >> 8, 0x0f]];
const intEvents = (number, ip, flags, origin) => [
  irq(number, origin), memory('read', number * 4, 16, 0x0123), memory('read', number * 4 + 2, 16, 0x0200),
  memory('write', 0x300fe, 16, flags),
  memory('write', 0x300fc, 16, 0x0100), memory('write', 0x300fa, 16, ip),
];

export const cases = [
  fixture('mov-byte-high-address', 'mov al, [bx]', 2, {
    setup: { registers: { ds: 0x1000, bx: 0x30, ax: 0x1200 }, memory: [[0x10030, 0x5a], [0x1030, 0xc3]] },
    expected: { registers: { ax: 0x125a }, events: [memory('read', 0x10030, 8, 0x5a)] },
    note: '段乘 16，AL 写入保留 AH。第2章 p107–111。',
  }),
  fixture('mov-word-little-endian', 'mov [bx], ax', 2, {
    setup: { registers: { ds: 0x1000, bx: 0x31, ax: 0x1234 } },
    expected: { memory: word(0x10031, 0x1234), events: [memory('write', 0x10031, 16, 0x1234)] },
    note: '奇地址字访问的语义为低字节在先。逻辑写入与两个 8086 物理总线周期分别验证。',
  }),
  fixture('mov-direct', 'mov ax,[0x0030]', 3, {
    setup: { registers: { ds: 0x1000 }, memory: word(0x10030, 0x739c) },
    expected: { registers: { ax: 0x739c }, events: [memory('read', 0x10030, 16, 0x739c)] },
    note: '直接内存寻址走 DS。第3章 p21–24。',
  }),
  fixture('mov-segment-alias', 'mov al,[bx]', 2, {
    setup: { registers: { ds: 0x1001, bx: 0x20 }, memory: [[0x10030, 0x5a]] },
    expected: { registers: { ax: 0x5a }, events: [memory('read', 0x10030, 8, 0x5a)] },
    note: '1001:0020 与 1000:0030 指向同一物理地址。',
  }),
  fixture('mov-bp-default-ss', 'mov ax, [bp+si-2]', 3, {
    setup: { registers: { ds: 0x1000, bp: 0x20, si: 0x10 }, memory: word(0x3002e, 0xa1b2) },
    expected: { registers: { ax: 0xa1b2 }, events: [memory('read', 0x3002e, 16, 0xa1b2)] },
    note: 'BP 作为基址时默认 SS，并覆盖负位移及基址变址。',
  }),
  fixture('mov-bp-es-override', 'mov ax, [es:bp+si-2]', 4, {
    setup: { registers: { es: 0x4000, bp: 0x20, si: 0x10 }, memory: word(0x4002e, 0xa1b2) },
    expected: { registers: { ax: 0xa1b2 }, events: [memory('read', 0x4002e, 16, 0xa1b2)] },
    note: '段超越优先于默认 SS，IP 包含段前缀。',
  }),
  fixture('mov-20-bit-wrap', 'mov al,[bx]', 2, {
    setup: { registers: { ds: 0xffff, bx: 0x21 }, memory: [[0x11, 0x76]] },
    expected: { registers: { ax: 0x76 }, events: [memory('read', 0x11, 8, 0x76)] },
    note: '原始 8086 只有 20 条地址线，线性地址 100011h 回绕。',
  }),
  fixture('lea-bx-si-displacement', 'lea ax,[bx+si+4]', 3, {
    setup: { registers: { bx: 0x100, si: 0x10 } },
    expected: { registers: { ax: 0x114 } },
    note: 'LEA 只计算偏移，不读数据内存。第3章 p81。',
  }),
  fixture('xchg-registers', 'xchg ax,bx', 1, {
    setup: { registers: { ax: 0x1234, bx: 0xabcd } },
    expected: { registers: { ax: 0xabcd, bx: 0x1234 } },
    note: '寄存器交换，标志不变。',
  }),
  fixture('xchg-memory-word', 'xchg ax,[bx]', 2, {
    setup: { registers: { ax: 0xabcd, ds: 0x1000, bx: 0x30 }, memory: word(0x10030, 0x1234) },
    expected: { registers: { ax: 0x1234 }, memory: word(0x10030, 0xabcd),
      events: [memory('read', 0x10030, 16, 0x1234), memory('write', 0x10030, 16, 0xabcd)] },
    note: '交换只检查逻辑读写，LOCK 线时序单独验收。',
  }),
  arithmetic('add-byte-signed-overflow', 'add al,bl', { ax: 0x7f, bx: 1 }, { ax: 0x80 }, A | S | O, '有符号溢出但无 CF。'),
  arithmetic('add-word-carry', 'add ax,bx', { ax: 0xffff, bx: 1 }, { ax: 0 }, C | P | A | Z, '字加法回绕，PF 取低字节。'),
  arithmetic('adc-word-incoming-carry', 'adc ax,bx', { ax: 0x7fff, bx: 0 }, { ax: 0x8000 }, P | A | S | O, '进位输入使正数跨过有符号边界。', 3),
  arithmetic('sub-byte-borrow', 'sub al,bl', { ax: 0, bx: 1 }, { ax: 0xff }, C | P | A | S, '从 0 借位，PF 检查低八位。'),
  arithmetic('sbb-word-incoming-borrow', 'sbb ax,bx', { ax: 0x8000, bx: 0x7fff }, { ax: 0 }, P | A | Z | O, '包含输入借位和带符号溢出。', 3),
  fixture('inc-keeps-carry', 'inc ax', 1, {
    setup: { registers: { ax: 0xffff }, flags: 3 },
    expected: { registers: { ax: 0 }, flags: { mask: status, value: C | P | A | Z } },
    note: 'INC 改变状态位但保留输入 CF。',
  }),
  fixture('dec-keeps-carry', 'dec ax', 1, {
    setup: { registers: { ax: 0x8000 }, flags: 3 },
    expected: { registers: { ax: 0x7fff }, flags: { mask: status, value: C | P | A | O } },
    note: 'DEC 从最小负值跨到最大正值，同时保留输入 CF。',
  }),
  arithmetic('mul-byte', 'mul bl', { ax: 0xff, bx: 2 }, { ax: 0x01fe }, C | O, 'AL×r/m8 → AX。', 2, C | O),
  arithmetic('mul-word', 'mul bx', { ax: 0x100, bx: 0x100 }, { ax: 0, dx: 1 }, C | O, 'AX×r/m16 → DX:AX。', 2, C | O),
  arithmetic('imul-byte', 'imul bl', { ax: 0xfe, bx: 3 }, { ax: 0xfffa }, 0, '一操作数 IMUL，AH 是 AL 的符号扩展。', 2, C | O),
  arithmetic('imul-word', 'imul bx', { ax: 0x4000, bx: 2 }, { ax: 0x8000, dx: 0 }, C | O, '字结果低半部分的符号扩展与高半不符。', 2, C | O),
  arithmetic('div-byte', 'div bl', { ax: 0x102, bx: 3 }, { ax: 0x0056 }, 0, '字除字节，AL 商，AH 余数。算术状态标志未定义。', 2, 0),
  arithmetic('div-word', 'div bx', { ax: 0, dx: 1, bx: 2 }, { ax: 0x8000, dx: 0 }, 0, '双字除字，AX 商，DX 余数。', 2, 0),
  arithmetic('idiv-byte', 'idiv bl', { ax: 0xfff9, bx: 3 }, { ax: 0xfffe }, 0, '−7÷3 向 0 截断，余数与被除数同号。', 2, 0),
  arithmetic('idiv-word', 'idiv bx', { ax: 0xfff9, dx: 0xffff, bx: 3 }, { ax: 0xfffe, dx: 0xffff }, 0, 'DX:AX 的有符号除法。', 2, 0),
  fixture('div-zero-8086-return-ip', 'div bl', 2, {
    setup: { registers: { ax: 1, bx: 0 }, flags: 0x202, memory: vector(0) },
    expected: { registers: { cs: 0x0200, sp: 0x00fa }, ip: 0x0123,
      flags: { mask: I | T, value: 0 }, memory: intStack(0x0102, 0x0202).slice(0, 4),
      events: intEvents(0, 0x0102, undefined, 'exception') },
    note: '8086 除法异常栈上是下一指令 IP。除法后未定义的算术标志不比较。',
  }),
  fixture('div-quotient-overflow', 'div bl', 2, {
    setup: { registers: { ax: 0x0100, bx: 1 }, memory: vector(0) },
    expected: { registers: { cs: 0x0200, sp: 0x00fa }, ip: 0x0123,
      flags: { mask: I | T, value: 0 }, memory: intStack(0x0102, 2).slice(0, 4),
      events: intEvents(0, 0x0102, undefined, 'exception') },
    note: '商 256 放不进 AL，走 0 型中断，不截断继续。',
  }),
  arithmetic('and-byte', 'and al,bl', { ax: 0x12f0, bx: 0x0f }, { ax: 0x1200 }, P | Z, '结果为零，CF/OF 清零，AF 未定义。', 0x803, logic),
  arithmetic('or-word', 'or ax,bx', { ax: 0x80, bx: 0x8000 }, { ax: 0x8080 }, S, '字结果的符号取 bit15，奇偶取低字节。', 2, logic),
  arithmetic('xor-word', 'xor ax,bx', { ax: 0x1234, bx: 0x1234 }, { ax: 0 }, P | Z, '结果为零。', 2, logic),
  arithmetic('not-byte-keeps-flags', 'not al', { ax: 0x1234 }, { ax: 0x12cb }, C | Z | O, 'NOT 不修改标志。', C | Z | O | 2),
  arithmetic('cmp-word-no-write', 'cmp ax,bx', { ax: 0x8000, bx: 1 }, { ax: 0x8000, bx: 1 }, P | A | O, 'CMP 只更新减法标志。'),
  arithmetic('test-byte-no-write', 'test al,bl', { ax: 0x80, bx: 0x80 }, { ax: 0x80, bx: 0x80 }, S, 'TEST 只更新逻辑标志。', 2, logic),
  arithmetic('shl-one', 'shl al,1', { ax: 0x81 }, { ax: 0x02 }, C | O, '单步移位保留移出的 CF，OF 对 1 次有定义。', 2, logic),
  arithmetic('shr-one', 'shr al,1', { ax: 0x80 }, { ax: 0x40 }, O, 'SHR 1 次时 OF 为原最高位。', 2, logic),
  arithmetic('sar-one', 'sar al,1', { ax: 0x81 }, { ax: 0xc0 }, C | P | S, '保留符号位，单次 SAR 的 OF=0。', 2, logic),
  arithmetic('rol-one', 'rol al,1', { ax: 0x81 }, { ax: 0x03 }, C | Z | O, 'OF 为结果 MSB XOR CF，保持 ZF。', Z | 2),
  arithmetic('ror-one', 'ror al,1', { ax: 0x01 }, { ax: 0x80 }, C | Z | O, 'OF 为结果最高两位的异或，保持 ZF。', Z | 2),
  arithmetic('shift-zero-count', 'shl al,cl', { ax: 0x81, cx: 0 }, { ax: 0x81 }, C | O | P, 'CL=0 时结果和 FLAGS 不变。', C | O | P | 2),
  arithmetic('shift-count-32-8086', 'shl al,cl', { ax: 0x81, cx: 32 }, { ax: 0 }, P | Z, '8086 不采用 286+ 的 5 位计数屏蔽。', 2, P | Z | S),
  fixture('push-word', 'push ax', 1, {
    setup: { registers: { ax: 0x1234 } },
    expected: { registers: { sp: 0x00fe }, memory: word(0x300fe, 0x1234), events: [memory('write', 0x300fe, 16, 0x1234)] },
    note: 'SS:SP 先减 2 后写入字。',
  }),
  fixture('push-sp-8086', 'push sp', 1, {
    expected: { registers: { sp: 0x00fe }, memory: word(0x300fe, 0x00fe), events: [memory('write', 0x300fe, 16, 0x00fe)] },
    note: '8086 PUSH SP 将减 2 后的 SP 作为操作数。',
  }),
  fixture('pop-word', 'pop bx', 1, {
    setup: { memory: word(0x30100, 0xbeef) },
    expected: { registers: { bx: 0xbeef, sp: 0x0102 }, events: [memory('read', 0x30100, 16, 0xbeef)] },
    note: 'POP 读字后更新 SP，原内存字节保持。',
  }),
  fixture('call-near-relative', 'call target\nnop\ntarget: nop', 4, {
    expected: { registers: { sp: 0x00fe }, memory: word(0x300fe, 0x0103), events: [memory('write', 0x300fe, 16, 0x0103)] },
    note: '近调用压入下一指令的字节偏移。',
  }),
  fixture('call-far-immediate', 'call 0x2222:0x1234', 5, {
    expected: { registers: { sp: 0x00fc, cs: 0x2222 }, ip: 0x1234,
      memory: [...word(0x300fc, 0x0105), ...word(0x300fe, 0x0100)],
      events: [memory('write', 0x300fe, 16, 0x0100), memory('write', 0x300fc, 16, 0x0105)] },
    note: '远调用先压 CS 再压 IP。',
  }),
  fixture('ret-near', 'ret', 1, {
    setup: { memory: word(0x30100, 0x0234) },
    expected: { registers: { sp: 0x0102 }, ip: 0x0234, events: [memory('read', 0x30100, 16, 0x0234)] },
    note: '近返回仅从栈恢复 IP。',
  }),
  fixture('ret-near-cleanup', 'ret 4', 3, {
    setup: { memory: word(0x30100, 0x0234) },
    expected: { registers: { sp: 0x0106 }, ip: 0x0234, events: [memory('read', 0x30100, 16, 0x0234)] },
    note: '返回地址之外再回收 4 字节参数。',
  }),
  fixture('ret-far', 'retf', 1, {
    setup: { memory: [...word(0x30100, 0x0234), ...word(0x30102, 0x2222)] },
    expected: { registers: { sp: 0x0104, cs: 0x2222 }, ip: 0x0234,
      events: [memory('read', 0x30100, 16, 0x0234), memory('read', 0x30102, 16, 0x2222)] },
    note: '按 IP、CS 顺序出栈。',
  }),
  fixture('jmp-short', 'jmp short target\nnop\ntarget: nop', 3, {
    expected: {},
    note: '相对基准是下一条指令地址。',
  }),
  fixture('jmp-far', 'jmp 0x2222:0x1234', 5, {
    expected: { registers: { cs: 0x2222 }, ip: 0x1234 },
    note: '远直接跳转同时更新 CS 与 IP。',
  }),
  fixture('jz-taken', 'jz target\nnop\ntarget: nop', 3, {
    setup: { flags: Z | 2 },
    expected: { flags: { mask: allFlags, value: Z } },
    note: 'ZF=1 时跳转，并保留标志。',
  }),
  fixture('jz-not-taken', 'jz target\nnop\ntarget: nop', 2, {
    expected: {},
    note: 'ZF=0 时顺序执行。',
  }),
  fixture('jp-taken', 'jp target\nnop\ntarget: nop', 3, {
    setup: { flags: P | 2 },
    expected: { flags: { mask: allFlags, value: P } },
    note: 'PF=1 时 JP 跳转。',
  }),
  fixture('jcxz-taken', 'jcxz target\nnop\ntarget: nop', 3, {
    setup: { registers: { cx: 0 } },
    expected: {},
    note: 'JCXZ 直接检查 CX。',
  }),
  fixture('int-software', 'int 0x60', 2, {
    setup: { flags: I | C | 2, memory: vector(0x60) },
    expected: { registers: { cs: 0x0200, sp: 0x00fa }, ip: 0x0123, flags: { mask: allFlags, value: C },
      memory: intStack(0x0102, 0x0203), events: intEvents(0x60, 0x0102, 0xf203, 'software') },
    note: '真实 IVT 及 FLAGS、CS、IP 入栈，IF/TF 清零。第3章 p201、第6章 p17–18。',
  }),
  fixture('iret-restores-cs-ip-flags', 'iret', 1, {
    setup: { memory: [...word(0x30100, 0x1234), ...word(0x30102, 0x3000), ...word(0x30104, 0xf243)] },
    expected: { registers: { cs: 0x3000, sp: 0x0106 }, ip: 0x1234, flags: { mask: allFlags, value: I | Z | C },
      events: [memory('read', 0x30100, 16, 0x1234), memory('read', 0x30102, 16, 0x3000), memory('read', 0x30104, 16, 0xf243)] },
    note: 'IRET 恢复 IP、CS 和可写 FLAGS。',
  }),
  fixture('in-byte-immediate', 'in al,0x42', 2, {
    setup: { registers: { ax: 0xab00 }, ports: [[0x42, 8, 0x5a]] },
    expected: { registers: { ax: 0xab5a }, events: [port('read', 0x42, 8, 0x5a)] },
    note: '8 位立即端口读取保留 AH。',
  }),
  fixture('in-word-dx', 'in ax,dx', 1, {
    setup: { registers: { dx: 0x0300 }, ports: [[0x0300, 16, 0x1234]] },
    expected: { registers: { ax: 0x1234 }, events: [port('read', 0x0300, 16, 0x1234)] },
    note: 'DX 可选高于 FFh 的端口，AX 接收整字。',
  }),
  fixture('out-byte-immediate', 'out 0x42,al', 2, {
    setup: { registers: { ax: 0xab5a } },
    expected: { events: [port('write', 0x42, 8, 0x5a)] },
    note: '输出 AL 到立即端口。',
  }),
  fixture('out-word-dx', 'out dx,ax', 1, {
    setup: { registers: { dx: 0x0300, ax: 0x1234 } },
    expected: { events: [port('write', 0x0300, 16, 0x1234)] },
    note: 'DX 指定端口，字值高字节不得丢失。',
  }),
];

export const rejected = [
  ['pusha-80186', 'pusha'],
  ['push-immediate-80186', 'push byte 1'],
  ['shift-immediate-80186', 'shl al,2'],
  ['imul-three-operands-80186', 'imul ax,bx,3'],
  ['mov-32bit-register', 'mov eax, ebx'],
  ['mov-invalid-ea', 'mov al,[ax]'],
].map(([id, op]) => ({ id, source: `CPU 8086\nBITS 16\n${op}\n` }));
