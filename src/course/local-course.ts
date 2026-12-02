export const localCourse = {
  id: 'ch02-memory-read',
  title: '8086 最小模式的存储器读周期',
  source: '微机原理与汇编语言课件 · 第2章 · p85–95、p107–111',
  description:
    '物理地址由段值左移 4 位加上偏移形成。用偶地址单字节读观察 AD0–AD7 怎样先传地址，再传数据。',
  example: `CPU 8086
BITS 16

mov ax, 1000h
mov ds, ax
mov bx, 0030h
mov al, [bx]    ; 1000:0030 → 10030h
hlt
`,
};
