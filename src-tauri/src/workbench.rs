use crate::ppi::{self, PpiConfig, PpiState, SharedPpi};
use crate::assembler::{self, Diagnostic, Image, SourcePoint, LOAD_SEG};
use marty_core::{
    bus::RamWrite,
    cpu_common::{builder::CpuBuilder, calc_linear_address, Cpu, CpuAddress, CpuDispatch, CpuError, CpuOption,
        CpuType, Disassembly, Register16, StepResult},
    cpu_validator::{BusCycle, BusState, CycleState},
    machine_config::{MachineConfiguration, MachineDescriptor},
};
use serde::{Deserialize, Serialize};
use std::{collections::BTreeMap, path::PathBuf, sync::mpsc, thread};
use tauri::{path::BaseDirectory, Manager};

const SPACE: usize = 0x100000;
const LPT: u32 = 0x378;
const REGS: [(&str, Register16); 12] = [
    ("ax", Register16::AX), ("bx", Register16::BX), ("cx", Register16::CX), ("dx", Register16::DX),
    ("cs", Register16::CS), ("ds", Register16::DS), ("ss", Register16::SS), ("es", Register16::ES),
    ("sp", Register16::SP), ("bp", Register16::BP), ("si", Register16::SI), ("di", Register16::DI),
];
type Registers = BTreeMap<&'static str, u16>;

#[derive(Clone, Default, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Setup {
    registers: BTreeMap<String, u16>,
    memory: Vec<(u32, u8)>,
    flags: Option<u16>,
    parallel_port: bool,
    ppi: Option<PpiConfig>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Probe {
    registers: Registers,
    next_line: Option<usize>,
    repeating: bool,
    memory_start: u32,
    memory: Vec<u8>,
    stack: Vec<(u16, u32, u16)>,
    port_value: Option<u8>,
    ppi: Option<PpiState>,
    status: &'static str,
    note: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct RawCycle {
    phase: String,
    tick: u32,
    bus_state: String,
    address: u32,
    data_bus: u16,
    ale: bool,
    high_byte_enabled: bool,
    read_active: bool,
    write_active: bool,
}

#[derive(Clone, Serialize)]
struct ByteAccess {
    address: u32,
    before: u8,
    after: u8,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct Access {
    kind: &'static str,
    address: u32,
    width: u8,
    bhe: u8,
    value: u16,
    segment: String,
    recorded: Vec<RawCycle>,
    memory: Vec<ByteAccess>,
    device: Option<&'static str>,
    io_lanes: Vec<IoLane>,
}

#[derive(Clone, Serialize)]
struct IoLane {
    port: u16,
    lane: &'static str,
    value: u8,
    device: Option<&'static str>,
    outcome: &'static str,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    sequence: u64,
    instruction_id: u64,
    instruction_cs: u16,
    instruction_ip: u16,
    repeat_iteration: Option<u32>,
    line: Option<usize>,
    instruction: String,
    bytes: Vec<u8>,
    before: Registers,
    after: Registers,
    access: Vec<Access>,
    ram_writes: Vec<ByteAccess>,
    cycles: u32,
    repeat: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Build {
    diagnostics: Vec<Diagnostic>,
    format: &'static str,
    image_start: Option<u32>,
    image_length: usize,
    points: Vec<SourcePoint>,
    state: Option<Probe>,
}

#[derive(Serialize)]
pub struct Step {
    entry: Option<Entry>,
    state: Probe,
}

#[derive(Clone, Copy)]
struct InstructionPosition {
    id: u64,
    cs: u16,
    ip: u16,
    iteration: u32,
}

struct Bench {
    cpu: CpuDispatch,
    image: Image,
    setup: Setup,
    sequence: u64,
    repeating: Option<InstructionPosition>,
    status: &'static str,
    note: Option<String>,
    port_value: Option<u8>,
    ppi: Option<SharedPpi>,
}

fn registers(cpu: &mut CpuDispatch) -> Registers {
    let mut regs: Registers = REGS.iter().map(|(name, reg)| (*name, cpu.get_register16(*reg))).collect();
    regs.insert("ip", cpu.get_ip());
    regs.insert("flags", cpu.get_flags());
    regs
}

impl Bench {
    fn new(image: Image, setup: Setup) -> Result<Self, String> {
        if setup.memory.len() > 4096 || setup.memory.iter().any(|(address, _)| *address as usize >= SPACE) {
            return Err("初始内存必须在 00000h–FFFFFh 内，最多 4096 条".into());
        }
        if setup.registers.keys().any(|name| name == "cs" || !REGS.iter().any(|(register, _)| register == name)) {
            return Err("初始寄存器设置含有未知或由装载器管理的寄存器".into());
        }
        let mut cpu = CpuBuilder::new().with_cpu_type(CpuType::Intel8086).build()
            .map_err(|e| e.to_string())?;
        cpu.set_reset_vector(CpuAddress::Segmented(image.cs, image.ip));
        cpu.reset();
        cpu.set_option(CpuOption::EnableWaitStates(false));
        if setup.parallel_port {
            let descriptor = MachineDescriptor { onboard_parallel: Some(LPT as u16), ..Default::default() };
            cpu.bus_mut().install_devices(&descriptor, &MachineConfiguration::default(), None, false)
                .map_err(|e| format!("MartyPC LPT 初始化失败: {e}"))?;
        }
        let ppi = setup.ppi.as_ref().map(|config| PpiState::install(cpu.bus_mut(), config)).transpose()?;
        cpu.bus_mut().set_conventional_size(SPACE);
        for (name, reg) in REGS {
            if name == "cs" { continue; }
            let default = match name { "ds" | "es" => LOAD_SEG, "ss" => image.ss, "sp" => image.sp, _ => 0 };
            cpu.set_register16(reg, setup.registers.get(name).copied().unwrap_or(default));
        }
        cpu.set_flags(setup.flags.unwrap_or(2));
        for (i, &byte) in image.bytes.iter().enumerate() {
            cpu.bus_mut().write_u8(image.address as usize + i, byte, 0)
                .map_err(|e| format!("程序装载: {e:?}"))?;
        }
        for &(address, value) in &setup.memory {
            if (image.address..image.address + image.bytes.len() as u32).contains(&address) {
                return Err(format!("初始化地址 {address:05X}h 与程序映像重叠"));
            }
            cpu.bus_mut().write_u8(address as usize, value, 0)
                .map_err(|e| format!("内存初始化: {e:?}"))?;
        }
        let port_value = setup.parallel_port.then(|| cpu.bus_mut().io_read_u8(LPT as u16, 0));
        Ok(Self { cpu, image, setup, sequence: 0, repeating: None, status: "ready", note: None, port_value, ppi })
    }

    fn probe(&mut self, memory: u32) -> Probe {
        let registers = registers(&mut self.cpu);
        let memory_start = memory.min((SPACE-256) as u32) & !15;
        let get = |address| self.cpu.bus().peek_u8(address as usize).unwrap_or(0);
        let stack = (0..12).map(|i| {
            let offset = registers["sp"].wrapping_add(2*i);
            let low = calc_linear_address(registers["ss"], offset);
            let high = calc_linear_address(registers["ss"], offset.wrapping_add(1));
            (offset, low, u16::from_le_bytes([get(low), get(high)]))
        }).collect();
        let next = self.repeating.map_or_else(|| physical(&registers),
            |origin| calc_linear_address(origin.cs, origin.ip));
        Probe { registers, repeating: self.repeating.is_some(), next_line: self.image.symbols.get(&next).filter(|p| !p.data).map(|p| p.line),
            memory_start, memory: (memory_start..memory_start+256).map(get).collect(), stack,
            port_value: self.port_value, ppi: self.ppi.as_ref().map(|device| device.lock().unwrap().clone()), status: self.status, note: self.note.clone() }
    }

    fn execute(&mut self, memory: u32) -> Step {
        if !matches!(self.status, "ready" | "paused") { return Step { entry: None, state: self.probe(memory) }; }
        let before = registers(&mut self.cpu);
        let mut origin = self.repeating.unwrap_or(InstructionPosition {
            id: self.sequence + 1, cs: before["cs"], ip: before["ip"], iteration: 0,
        });
        let pc = calc_linear_address(origin.cs, origin.ip);
        if let Some(note) = self.repeating.is_none().then(|| self.cannot_execute(pc, &before)).flatten() {
            self.status = if pc == self.image.address + self.image.bytes.len() as u32 { "complete" } else { "error" };
            self.note = Some(note);
            return Step { entry: None, state: self.probe(memory) };
        }
        self.cpu.bus_mut().begin_ram_write_trace();
        let mut disassembly = Disassembly::default();
        let initial_cycles = self.cpu.get_cycle_ct().0;
        let stepped = match self.cpu.step(false) {
            Err(CpuError::CpuHaltedError(_)) => Ok((StepResult::Normal,
                self.cpu.get_cycle_ct().0.saturating_sub(initial_cycles) as u32)),
            other => other,
        };
        let result = stepped.and_then(|(result, cycles)| {
            self.cpu.step_finish(Some(&mut disassembly)).map(|_| (result, cycles))
        });
        let ram_writes = self.cpu.bus_mut().take_ram_write_trace();
        let (result, cycles) = match result {
            Ok(value) => value,
            Err(error) => {
                self.repeating = None;
                self.status = "error";
                self.note = Some(format!("MartyPC: {error:?}"));
                return Step { entry: None, state: self.probe(memory) };
            }
        };
        if matches!(result, StepResult::ProgramEnd) {
            self.status = "complete";
            return Step { entry: None, state: self.probe(memory) };
        }
        let after = registers(&mut self.cpu);
        let trace = self.cpu.get_cycle_states();
        let ppi_error = self.ppi.as_ref().and_then(|device| device.lock().unwrap().error);
        let accesses = access_records(trace, &ram_writes, &self.cpu, self.setup.parallel_port,
            self.setup.ppi.as_ref(), ppi_error);
        let repeat = self.cpu.in_rep();
        let prefix_bytes = disassembly.bytes.iter().take_while(|byte|
            matches!(**byte, 0x26 | 0x2e | 0x36 | 0x3e | 0xf0 | 0xf2 | 0xf3));
        let repeated = origin.iteration != 0 || repeat || prefix_bytes.clone().any(|byte| matches!(byte, 0xf2 | 0xf3))
            && disassembly.bytes.get(prefix_bytes.count()).is_some_and(|opcode| matches!(opcode, 0xa4..=0xa7 | 0xaa..=0xaf));
        let repeat_iteration = repeated.then(|| {
            // A zero-count REP retires without executing a string iteration.
            if origin.iteration != 0 || before["cx"] != 0 { origin.iteration += 1; }
            origin.iteration
        });
        self.repeating = repeat.then_some(origin);
        let entry = Entry { sequence: self.sequence + 1, instruction_id: origin.id,
            instruction_cs: origin.cs, instruction_ip: origin.ip, repeat_iteration,
            line: self.image.symbols.get(&pc).map(|p| p.line),
            instruction: disassembly.i.to_string(), bytes: disassembly.bytes,
            before, after, access: accesses, ram_writes: ram_writes.iter().map(byte_access).collect(),
            cycles, repeat };
        self.sequence += 1;
        let opcode = entry.instruction.split_whitespace().next().unwrap_or("").to_ascii_uppercase();
        self.note = None;
        self.status = if opcode == "HLT" { "halted" } else if !repeat && physical(&entry.after) == self.image.address + self.image.bytes.len() as u32 {
            "complete"
        } else { "paused" };
        let mut lanes = entry.access.iter().flat_map(|event| &event.io_lanes);
        if entry.access.iter().filter(|event| event.kind == "io-write")
            .flat_map(|event| &event.io_lanes).any(|lane| lane.device == Some("MartyPC LPT")) {
            self.port_value = Some(self.cpu.bus_mut().io_read_u8(LPT as u16, 0));
        }
        let failures = lanes.clone().filter(|lane| lane.outcome != "handled")
            .map(|lane| match lane.outcome {
                "rejected" => format!("{:04X}h {}", lane.port, ppi_error.unwrap_or("外设拒绝访问")),
                "outside-board" => format!("{:04X}h 由核心设备处理，未接入当前教学板", lane.port),
                _ => format!("{:04X}h 未接入本工作台支持的外设", lane.port),
            }).collect::<Vec<_>>();
        if !failures.is_empty() {
            let committed = if lanes.any(|lane| matches!(lane.outcome, "handled" | "outside-board")) {
                "部分提交。CPU 已执行，已响应通道的效果保留。"
            } else {
                "CPU 已执行，无成功的外设通道。"
            };
            self.note = Some(format!("{committed} {}", failures.join("；")));
            self.status = "unsupported";
        }
        Step { entry: Some(entry), state: self.probe(memory) }
    }

    fn cannot_execute(&self, pc: u32, regs: &Registers) -> Option<String> {
        if pc == self.image.address + self.image.bytes.len() as u32 { return Some("已到达程序映像末尾。".into()); }
        if !(self.image.address..self.image.address+ self.image.bytes.len() as u32).contains(&pc) {
            return Some(format!("控制流到了映像外的 {pc:05X}h。请检查返回地址、段寄存器或中断向量。"));
        }
        if self.image.symbols.get(&pc).is_some_and(|point| point.data) {
            return Some(format!("控制流进入数据定义 {pc:05X}h。请显式跳过数据。"));
        }
        let get = |p| self.cpu.bus().peek_u8(p as usize).unwrap_or(0);
        let mut offset = 0u32;
        while offset < 15 && matches!(get((pc+offset)&0xfffff), 0x26|0x2e|0x36|0x3e|0xf0|0xf2|0xf3) { offset += 1; }
        let vector = match get((pc+offset)&0xfffff) {
            0xcc => 3, 0xcd => get((pc+offset+1)&0xfffff), 0xce if regs["flags"] & 0x800 != 0 => 4, _ => return None,
        };
        let table = u32::from(vector)*4;
        if (table..table+4).all(|addr| get(addr) == 0) {
            return Some(format!("INT {vector:02X}h 缺少已安装的中断处理程序。DOS / BIOS 服务需要相应环境。"));
        }
        None
    }
}

fn physical(regs: &Registers) -> u32 { calc_linear_address(regs["cs"], regs["ip"]) }

fn byte_access(write: &RamWrite) -> ByteAccess {
    ByteAccess { address: write.address as u32, before: write.before, after: write.after }
}

fn access_records(trace: &[CycleState], mut writes: &[RamWrite], cpu: &CpuDispatch, parallel: bool, ppi_config: Option<&PpiConfig>, ppi_error: Option<&str>) -> Vec<Access> {
    let mut records = Vec::new();

    for (index, start) in trace.iter().enumerate().filter(|(_, row)| row.t_state == BusCycle::T1) {
        let kind = match start.b_state {
            BusState::MEMR => "read", BusState::MEMW => "write", BusState::CODE => "fetch",
            BusState::IOR => "io-read", BusState::IOW => "io-write", _ => continue,
        };
        let rows: Vec<_> = trace[index..].iter().take(4).enumerate()
            .take_while(|(n, row)| row.t_state == [BusCycle::T1, BusCycle::T2, BusCycle::T3, BusCycle::T4][*n])
            .map(|(_, row)| row).collect();
        let Some(data) = rows.get(2) else { continue; };
        let low = start.addr & 1 == 0;
        let high = start.bhe;
        if !low && !high { continue; }
        let width = if low && high { 2 } else { 1 };
        // The core stores scalar IN results in its low byte, even on an odd
        // port. Preserve the raw sample and project the value onto the active lane.
        let value = if width == 2 { data.data_bus } else if high && kind != "io-read" {
            data.data_bus >> 8
        } else { data.data_bus & 0xff };
        let address = if kind.starts_with("io") { start.addr & 0xffff } else { start.addr & 0xfffff };
        let recorded = rows.iter().map(|c| RawCycle { phase: format!("{:?}", c.t_state), tick: c.n,
            bus_state: format!("{:?}", c.b_state), address: c.addr, data_bus: c.data_bus, ale: c.ale,
            high_byte_enabled: c.bhe, read_active: !c.mrdc || !c.iorc, write_active: !c.mwtc || !c.iowc }).collect();
        let memory = match kind {
            "read" => (0..width).map(|byte| {
                let location = (address + u32::from(byte)) & 0xfffff;
                let value = (value >> (8 * byte)) as u8;
                ByteAccess { address: location, before: value, after: value }
            }).collect(),
            "write" => {
                let count = usize::from(width);
                let captured = writes.get(..count).filter(|group| {
                    group.iter().enumerate().all(|(i, write)| {
                        write.address == ((address as usize + i) & (SPACE - 1))
                            && write.after == (value >> (8 * i)) as u8
                    })
                });
                // If a trace is incomplete, retain the underlying ordered
                // journal for replay and do not invent per-cycle before values.
                let memory = captured.map_or_else(Vec::new, |group| group.iter().map(byte_access).collect());
                writes = if captured.is_some() { &writes[count..] } else { &[] };
                memory
            }
            _ => Vec::new(),
        };
        let io_lanes = if kind.starts_with("io-") {
            (0..width).map(|byte| {
                let port = (address as u16).wrapping_add(u16::from(byte));
                let register = ppi_config.and_then(|config| config.register(port));
                let (device, outcome) = if let Some(reg) = register {
                    (Some(ppi::DEVICE), if reg == 3 && ppi_error.is_some() { "rejected" } else { "handled" })
                } else if parallel && (LPT..LPT+3).contains(&u32::from(port)) {
                    (Some("MartyPC LPT"), "handled")
                } else if cpu.bus().has_mapped_io_port(port) {
                    (Some("MartyPC 核心设备"), "outside-board")
                } else {
                    (None, "unmapped")
                };
                IoLane { port, lane: if port & 1 == 0 { "low" } else { "high" },
                    value: (value >> (8 * byte)) as u8, device, outcome }
            }).collect()
        } else { Vec::new() };
        let device = io_lanes.iter().find_map(|lane| lane.device);
        records.push(Access { kind, width, bhe: u8::from(!high), address, value,
            segment: format!("{:?}", data.a_type), memory, recorded, device, io_lanes });
    }
    records
}

type Reply<T> = tokio::sync::oneshot::Sender<Result<T, String>>;
enum Request {
    Compile(PathBuf, String, Setup, u32, Reply<Build>),
    Step(u32, Reply<Step>),
    Probe(u32, Reply<Probe>),
    Reset(u32, Reply<Probe>),
}
pub struct Workbench(mpsc::Sender<Request>);

impl Workbench {
    pub fn start() -> Self {
        let (sender, receiver) = mpsc::channel::<Request>();
        thread::spawn(move || {
            let mut bench: Option<Bench> = None;
            for request in receiver {
                match request {
                    Request::Compile(tool, source, setup, location, reply) => {
                        bench = None;
                        let result = assembler::assemble(&tool, &source).and_then(|result| {
                            let mut build = Build { diagnostics: result.diagnostics, format: result.format,
                                state: None, image_start: None, image_length: 0, points: vec![] };
                            if let Some(image) = result.image {
                                build.image_start = Some(image.address);
                                build.image_length = image.bytes.len();
                                build.points = image.symbols.values().cloned().collect();
                                let mut state = Bench::new(image, setup)?;
                                build.state = Some(state.probe(location));
                                bench = Some(state);
                            }
                            Ok(build)
                        });
                        let _ = reply.send(result);
                    }
                    Request::Step(location, reply) => {
                        let _ = reply.send(bench.as_mut().map(|b| b.execute(location)).ok_or("请先编译并装载。".into()));
                    }
                    Request::Probe(location, reply) => {
                        let _ = reply.send(bench.as_mut().map(|b| b.probe(location)).ok_or("请先编译并装载。".into()));
                    }
                    Request::Reset(location, reply) => {
                        let result = bench.as_ref().ok_or("请先编译并装载。".to_owned())
                            .and_then(|b| Bench::new(b.image.clone(), b.setup.clone())).map(|mut fresh| {
                                let state = fresh.probe(location);
                                bench = Some(fresh);
                                state
                            });
                        let _ = reply.send(result);
                    }
                }
            }
        });
        Self(sender)
    }

    async fn send<T>(&self, request: impl FnOnce(Reply<T>) -> Request) -> Result<T, String> {
        let (tx, rx) = tokio::sync::oneshot::channel();
        self.0.send(request(tx)).map_err(|_| "执行服务已关闭".to_owned())?;
        rx.await.map_err(|_| "执行服务未返回结果".to_owned())?
    }
}

fn tool_path(app: &tauri::AppHandle) -> Result<PathBuf, String> {
    let resource = app.path().resolve("JWasm.exe", BaseDirectory::Resource).map_err(|e| e.to_string())?;
    let adjacent = std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.join("JWasm.exe")));
    let packaged = [Some(resource), adjacent].into_iter().flatten().find(|candidate| candidate.is_file());
    #[cfg(debug_assertions)]
    let packaged = packaged.or_else(|| {
        let local = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/JWasm.exe");
        local.is_file().then_some(local)
    });
    packaged.ok_or("缺少 JWasm.exe 安装资源".into())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseGrade {
    passed: bool,
    diagnostics: Vec<Diagnostic>,
    cases: Vec<CourseCase>,
}

#[derive(Serialize)]
struct CourseCase {
    name: String,
    passed: bool,
    detail: String,
    steps: u64,
}

fn check_course_program(tool: &std::path::Path, exercise: &str, source: &str) -> Result<CourseGrade, String> {
    let vectors: &[(u16, u16)] = match exercise {
        "memory" => &[(0x5a, 0), (0xff, 0), (0, 0)],
        "add" => &[(0x7f, 1), (0xff, 1), (0x80, 0x80)],
        "xor" => &[(0x00ff, 0x5555), (0x1234, 0xffff), (0xf00f, 0x0000)],
        "segword" => &[(0x1000, 0x1234), (0x1050, 0xa55a), (0x1400, 0x0080)],
        _ => return Err("未知的课程练习".into()),
    };
    let assembly = assembler::assemble(tool, source)?;
    let mut grade = CourseGrade { passed: false, diagnostics: assembly.diagnostics, cases: vec![] };
    let Some(image) = assembly.image else { return Ok(grade); };
    for (index, &(left, right)) in vectors.iter().enumerate() {
        let offset = 0x0030 + index as u16;
        let location = if exercise == "segword" { (u32::from(left) << 4) + u32::from(offset) } else { 0x10030 };
        let setup = match exercise {
            "memory" => Setup {
                registers: [("ds".into(), 0x1000), ("bx".into(), 0x30)].into(),
                memory: vec![(location, left as u8)], ..Default::default()
            },
            "segword" => Setup {
                registers: [("ds".into(), left), ("bx".into(), offset)].into(),
                memory: vec![(location, right as u8), (location + 1, (right >> 8) as u8)], ..Default::default()
            },
            _ => Setup { registers: [("ax".into(), left), ("bx".into(), right)].into(), ..Default::default() }
        };
        let mut bench = Bench::new(image.clone(), setup)?;
        for _ in 0..96 {
            if !matches!(bench.status, "ready" | "paused") { break; }
            bench.execute(location);
        }
        let snapshot = bench.probe(location);
        let finished = snapshot.status == "halted";
        let al = snapshot.registers["ax"] as u8;
        let (name, observed, expected, matches) = match exercise {
            "memory" => {
                let goal = (left as u8).wrapping_add(1);
                let actual = bench.cpu.bus().peek_u8(location as usize).map_err(|e| format!("{e:?}"))?;
                (format!("[10030h] 初值 {left:02X}h"), format!("AL={al:02X}h · RAM={actual:02X}h"),
                    format!("AL={goal:02X}h · RAM={goal:02X}h"), al == goal && actual == goal)
            }
            "add" => {
                let sum = left + right;
                let goal = sum as u8;
                let carry = u16::from(sum > 255);
                let same_sign = (left ^ right) & 128 == 0;
                let overflow = u16::from(same_sign && (left ^ u16::from(goal)) & 128 != 0);
                let flags = snapshot.registers["flags"];
                (format!("AL={left:02X}h · BL={right:02X}h"),
                    format!("AL={al:02X}h · CF={} · OF={}", flags & 1, (flags >> 11) & 1),
                    format!("AL={goal:02X}h · CF={carry} · OF={overflow}"),
                    al == goal && flags & 1 == carry && (flags >> 11) & 1 == overflow)
            }
            "segword" => {
                let ax = snapshot.registers["ax"];
                (format!("DS:BX={left:04X}:{offset:04X} · {location:05X}h"),
                    format!("AX={ax:04X}h"), format!("AX={right:04X}h"), ax == right)
            }
            _ => {
                let ax = snapshot.registers["ax"];
                (format!("AX={left:04X}h · BX={right:04X}h"), format!("AX={ax:04X}h"),
                    format!("AX={:04X}h", left ^ right), ax == (left ^ right))
            }
        };
        let passed = finished && matches;
        let detail = if finished { format!("实测 {observed}，期望 {expected}") } else {
            format!("程序未在 96 步内以 HLT 正常结束。{}",
                snapshot.note.unwrap_or_else(|| format!("状态 {}", snapshot.status)))
        };
        grade.cases.push(CourseCase { name, passed, detail, steps: bench.sequence });
    }
    grade.passed = grade.cases.iter().all(|case| case.passed);
    Ok(grade)
}

#[tauri::command]
pub async fn grade_course_program(app: tauri::AppHandle, exercise: String, source: String) -> Result<CourseGrade, String> {
    let tool = tool_path(&app)?;
    tauri::async_runtime::spawn_blocking(move || check_course_program(&tool, &exercise, &source))
        .await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn bench_compile(app: tauri::AppHandle, bench: tauri::State<'_, Workbench>, source: String,
    setup: Setup, memory: u32) -> Result<Build, String> {
    let tool = tool_path(&app)?;
    bench.send(|reply| Request::Compile(tool, source, setup, memory, reply)).await
}

#[tauri::command]
pub async fn bench_step(bench: tauri::State<'_, Workbench>, memory: u32) -> Result<Step, String> {
    bench.send(|reply| Request::Step(memory, reply)).await
}

#[tauri::command]
pub async fn bench_probe(bench: tauri::State<'_, Workbench>, memory: u32) -> Result<Probe, String> {
    bench.send(|reply| Request::Probe(memory, reply)).await
}

#[tauri::command]
pub async fn bench_reset(bench: tauri::State<'_, Workbench>, memory: u32) -> Result<Probe, String> {
    bench.send(|reply| Request::Reset(memory, reply)).await
}

#[cfg(test)]
mod tests {
    use super::*;

    const DEMO: &str = "MOV AX,1000H\nMOV DS,AX\nMOV BX,0030H\nMOV AL,[BX]\nADD AL,1\nMOV [BX],AL\nHLT";
    pub(super) fn sample(source: &str, config: Setup) -> Bench {
        let tool = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/JWasm.exe");
        let assembly = assembler::assemble(&tool, source).unwrap();
        assert!(assembly.diagnostics.iter().all(|d| !d.error), "{:?}",
            assembly.diagnostics.iter().map(|d| &d.message).collect::<Vec<_>>());
        Bench::new(assembly.image.unwrap(), config).unwrap()
    }

    #[test]
    fn maps_and_executes_editable_program_and_reports_real_memory_and_lanes() {
        for (bx, value, add, output) in [(0x30, 0x5a, 1, 0x5b), (0x31, 0xa5, 3, 0xa8)] {
            let source = DEMO.replace("0030H", &format!("{bx:04X}H")).replace("AL,1", &format!("AL,{add}"));
            let address = 0x10000 + bx;
            let mut bench = sample(&source, Setup { memory: vec![(address, value)], ..Default::default() });
            let entries = (1..=7).map(|line| {
                let step = bench.execute(address);
                let entry = step.entry.unwrap_or_else(|| panic!("line {line}, {:x?}, {:?}", step.state.registers, step.state.note));
                assert_eq!(entry.line, Some(line), "{line}:{}", entry.instruction);
                entry
            }).collect::<Vec<_>>();
            let read = entries[3].access.iter().find(|a| a.kind == "read").unwrap();
            let write = entries[5].access.iter().find(|a| a.kind == "write").unwrap();
            assert_eq!((read.address, read.value, read.width), (address, value as u16, 1));
            assert_eq!((write.address, write.value, write.width), (address, output as u16, 1));
            assert!(read.recorded.len() >= 3);
            assert!(write.recorded.len() >= 3);
            assert_eq!((write.memory[0].before, write.memory[0].after), (value, output));
            assert_eq!(entries[6].after["ax"] & 255, output as u16);
            assert_eq!(bench.probe(address).status, "halted");
        }
    }

    #[test]
    fn lpt_state_and_stack_are_backed_by_the_marty_bus() {
        let mut bench = sample("MOV DX,0378H\nMOV AL,5AH\nOUT DX,AL\nPUSH AX\nXOR AX,AX\nPOP BX\nIN AL,DX\nHLT",
            Setup { parallel_port: true, ..Default::default() });
        for _ in 0..2 { bench.execute(0); }
        let output = bench.execute(0);
        assert_eq!(output.state.port_value, Some(0x5a));
        let io = output.entry.unwrap().access.into_iter().find(|a| a.kind == "io-write").unwrap();
        assert_eq!((io.address, io.value, io.device), (LPT, 0x5a, Some("MartyPC LPT")));
        let pushed = bench.execute(0);
        assert_eq!(pushed.state.stack[0].2, 0x5a);
        for _ in 0..2 { bench.execute(0); }
        let input = bench.execute(0);
        assert_eq!(input.state.registers["ax"], 0x5a);
        assert_eq!(input.state.registers["bx"], 0x5a);
    }

    #[test]
    fn loads_mz_sections_and_refuses_missing_dos_services() {
        let mut bench = sample("DATAS SEGMENT\nVALUE DB 5AH\nDATAS ENDS\nCODES SEGMENT\nASSUME CS:CODES,DS:DATAS\nSTART: MOV AX,DATAS\nMOV DS,AX\nMOV AL,VALUE\nINT 21H\nCODES ENDS\nEND START",
            Setup::default());
        for line in 6..=8 {
            assert_eq!(bench.execute(0).entry.unwrap().line, Some(line));
        }
        assert_eq!(bench.probe(0).registers["ax"] & 255, 0x5a);
        let halted = bench.execute(0).state;
        assert_eq!(halted.status, "error");
        assert!(halted.note.unwrap().contains("INT 21h"));
    }

    #[test]
    fn each_instruction_owns_only_its_own_observation_window() {
        let config = Setup { registers: [("ds".into(), 0x1000), ("bx".into(), 0x30)].into(),
            memory: vec![(0x10030, 0x5a)], ..Default::default() };
        let mut cpu = sample("MOV AL,[BX]\nINC AL\nMOV [BX],AL\nHLT", config);
        let [load, internal, store] = std::array::from_fn(|_| cpu.execute(0x10030).entry.unwrap());
        assert!(load.access.iter().any(|access| access.kind == "read" && access.address == 0x10030));
        assert!(internal.access.iter().all(|access| access.kind == "fetch"));
        assert!(store.access.iter().all(|access| access.kind == "fetch" || access.kind == "write"));
        assert!(store.access.iter().any(|access| access.kind == "write" && access.value == 0x5b));
    }

    #[test]
    fn ppi_read_write_use_the_native_bus_and_configured_ports() {
        for base in [0x300, 0x320] {
            let source = format!("MOV DX,{:04X}H\nMOV AL,82H\nOUT DX,AL\nMOV DX,{base:04X}H\nMOV AL,5AH\nOUT DX,AL\nMOV DX,{:04X}H\nIN AL,DX\nHLT", base+6, base+2);
            let config = Setup { ppi: Some(PpiConfig { base, switches: 0xa5 }), ..Default::default() };
            let mut bench = sample(&source, config);
            for _ in 0..7 { bench.execute(0); }
            let step = bench.execute(0);
            assert_eq!(step.state.registers["ax"] & 255, 0xa5);
            let ppi = step.state.ppi.unwrap();
            assert_eq!((ppi.control, ppi.latch[0], ppi.input_mask[1]), (0x82, 0x5a, 0xff));
            let entry = step.entry.unwrap();
            assert!(entry.access.iter().all(|event| event.kind == "fetch" || event.kind == "io-read"));
            let access = entry.access.iter().find(|event| event.kind == "io-read").unwrap();
            assert_eq!((access.address, access.value, access.device), (u32::from(base+2),0xa5,Some(ppi::DEVICE)));
        }
        let mut absent = sample("MOV DX,0300H\nOUT DX,AL\nHLT", Setup::default());
        absent.execute(0);
        let result = absent.execute(0);
        assert_eq!(result.state.status,"unsupported");
        assert!(result.entry.unwrap().access.iter().any(|access| access.kind == "io-write" && access.device.is_none()));
    }

    #[test]
    fn chapter_two_uses_exact_sources_and_checks_real_segment_words() {
        let default = "MOV AX,[2000H]\t;AX←DS:[2000H]";
        let explicit_es = "MOV AX,ES:[2000H];AX←ES:[2000H]";
        let explicit_ds = "MOV AX,DS:[2000H]";
        for (source, expected, address) in [
            (default, 0x2000, None), (explicit_es, 0x5678, Some(0x16000)), (explicit_ds, 0x1234, Some(0x12000)),
        ] {
            let setup = Setup { registers: [("ds".into(), 0x1000), ("es".into(), 0x1400)].into(),
                memory: vec![(0x12000, 0x34), (0x12001, 0x12), (0x16000, 0x78), (0x16001, 0x56)], ..Default::default() };
            let step = sample(source, setup).execute(0x12000);
            assert_eq!(step.state.registers["ax"], expected);
            assert_eq!(step.entry.unwrap().access.iter().find(|access| access.kind == "read").map(|access| access.address), address);
        }
        let tool = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/JWasm.exe");
        let passed = check_course_program(&tool, "segword", "MOV AX,[BX]\nHLT").unwrap();
        assert_eq!(passed.cases.len(), 3);
        assert!(passed.passed, "{:?}", passed.cases.iter().map(|case| &case.detail).collect::<Vec<_>>());
        assert!(!check_course_program(&tool, "segword", "MOV AX,1234H\nHLT").unwrap().passed);
    }

    #[test]
    fn classroom_catalog_verification() {
        let Some(input) = std::env::var_os("ACADEMY_CANDIDATES") else { return; };
        let output = std::env::var_os("ACADEMY_VERIFIED").expect("Missing ACADEMY_VERIFIED");
        #[derive(Deserialize)]
        struct Candidate { id: String, original: String, setup: Setup, curated: bool }
        let sources: Vec<Candidate> = serde_json::from_slice(&std::fs::read(input).unwrap()).unwrap();
        let tool = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("resources/JWasm.exe");
        let mut results = Vec::new();
        for candidate in sources {
            let outcome = assembler::assemble(&tool, &candidate.original).and_then(|result| {
                let image = result.image.ok_or_else(|| result.diagnostics.iter().find(|d| d.error)
                    .map_or_else(|| "JWasm 未返回映像".into(), |d| d.message.clone()))?;
                let mut bench = Bench::new(image, candidate.setup)?;
                for _ in 0..160 {
                    let outcome = bench.execute(0);
                    if !matches!(outcome.state.status, "ready" | "paused") {
                        if matches!(outcome.state.status, "halted" | "complete") && bench.sequence > 0 {
                            return Ok(outcome.state.registers);
                        }
                        return Err(outcome.state.note.unwrap_or_else(|| outcome.state.status.to_owned()));
                    }
                }
                Err("超过课堂候选验证步数".into())
            });
            if candidate.curated { assert!(outcome.is_ok(), "{}: {:?}", candidate.id, outcome); }
            results.push(match outcome {
                Ok(registers) => serde_json::json!({"id":candidate.id,"source":candidate.original,"passed":true,"registers":registers}),
                Err(note) => serde_json::json!({"id":candidate.id,"source":candidate.original,"passed":false,"note":note}),
            });
        }
        std::fs::write(output, serde_json::to_vec_pretty(&results).unwrap()).unwrap();
    }
}

#[cfg(test)]
#[path = "phase62_tests.rs"]
mod phase62_tests;
