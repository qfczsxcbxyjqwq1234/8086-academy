# 课程指令测试

## 用例和预期来源

`tests/instructions/cases.mjs` 有 **60 条机器码执行用例**及 **6 条汇编拒绝用例**。每条执行用例都记录汇编源码、初始状态、应验收的寄存器、FLAGS 掩码和值、预期 RAM 写入、下一 IP、预期执行事件和说明。缺省程序入口为 `0100:0100`，初始栈顶为 `3000:0100`。夹具可指定不同段值、输入标志、内存和端口。NASM 在测试中把源程序编出机器码，期望值按原始 8086 语义给定。

| 课程参考 | 验证范围 |
| --- | --- |
| 第2章 p107–111，第3章 p17–37 | MOV 字节和字、段乘 16、重叠段、20 位回绕、BP 默认 SS、有符号位移、ES 段超越。 |
| 第3章 p55–85 | MOV、XCHG、LEA、PUSH、POP、IN、OUT，16 位端口值和高于 FFh 的 DX 端口。 |
| 第3章 p87–117 | ADD、ADC、SUB、SBB、INC、DEC、MUL、IMUL、DIV、IDIV，低字节奇偶、符号边界、商溢出和除零。 |
| 第3章 p120–139、第3章 p174 | AND、OR、XOR、NOT、CMP、TEST、SHL、SHR、SAR、ROL、ROR，FLAGS 的不变位和未定义位。 |
| 第3章 p161–203，第6章 p17–18 | 短跳转、条件跳转、JCXZ、近远 CALL/RET、RET 参数清理、真实软件 INT、IVT 和 IRET。 |

每次校验比对实际 `CS:IP`，FLAGS 只校验指令定义的位。对 `MUL/IMUL` 检查 CF/OF，除法成功时留空未定义的算术标志。除法异常按 8086 比较下一 IP。读和写的事件有序验证，PCjs 同时检查未声明的 RAM 写入。奇地址字访问的逻辑事件和物理总线传输分别处理。

以下专门覆盖早期型号差异。

- `PUSH SP` 的压栈值为减 2 后的 SP。
- `SHL AL,CL` 在 CL=0 时保持结果和 FLAGS，CL=32 不采用 286 及以后处理器的五位计数屏蔽。
- 8086 的除法异常保存下一条指令 IP。
- 拒绝 `PUSHA`、立即数 `PUSH`、多于 1 的立即数移位、三操作数 `IMUL`、32 位寄存器和 `[AX]`。这是文档化指令集加上汇编器校验，原始芯片的未定义编码还需独立测试。

从原厂用户手册第 2 章与表 2-21 确定架构语义。使用 SingleStepTests/8086 的 Intel P80C86A-2 数据对照 (4 个数据文件)。已检查的样本中，`ROR AL,1` 28 条和 `SHR AL,1` 43 条均与 OF 公式一致，`INT imm8` 2,000 条均先读 IVT 后写栈，977 条选取的字节除法 0 型中断均保存下一 IP。该数据覆盖给定芯片和采样条件，未定义细节需标出型号。[Intel 8086 Family User’s Manual](https://bitsavers.trailing-edge.com/components/intel/8086/9800722-03_The_8086_Family_Users_Manual_Oct79.pdf) [8086 实机数据与格式说明](https://github.com/SingleStepTests/8086/tree/e71c68d215a6bb8c356bd4cb3842de3bef345ca9)

## 执行入口

从 `8086-academy` 运行。尖括号内为本机路径。PCjs 的退出码会反映已知 OF 差异，运行过程仍输出结果及二进制夹具。

```powershell
npm.cmd run test:adapter
node tests/instructions/run.mjs <nasm.exe> <PCjs目录> <pcjs-results.json> <compiled-fixtures.json>
python tests/instructions/check-hardware.py <四个原始gz文件的目录>
cargo run --manifest-path tests/marty-probe/Cargo.toml -- <compiled-fixtures.json> <marty-results.json>
python tests/instructions/check-marty-bus.py <compiled-fixtures.json> <marty-results.json> <marty-bus-results.json>
```

`tiny-probe.py prepare` 生成 8086tiny 的临时测试副本，Windows MSVC 无图形编译后用 `tiny-probe.py run` 执行同一批机器码。`test:adapter` 只校验接口的暂停、复位、快照、能力与游标。执行器对比见 [结果](EMULATOR_COMPARISON.md)。

下一批用例增加跨段边界字访问、字串 REP、近远间接控制转移、硬件 INTR/NMI、完整标志保存、READY 等待和上半数据组。板级模型要单独核对图中哪些相位来自总线记录。
