use marty_core::cpu_common::{builder::CpuBuilder, Cpu, CpuAddress, CpuOption, CpuType, Register16};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::BTreeMap, env, fs};

#[derive(Deserialize)]
struct Test {
    id: String,
    setup: Setup,
    expected: Expected,
    bytes: Vec<u8>,
}

#[derive(Deserialize)]
struct Setup {
    registers: BTreeMap<String, u16>,
    flags: u16,
    memory: Vec<(usize, u8)>,
    ports: Vec<(u16, u8, u16)>,
}

#[derive(Deserialize)]
struct Expected {
    registers: BTreeMap<String, u16>,
    flags: FlagChecks,
    memory: Vec<Vec<usize>>,
    ip: u16,
}

#[derive(Deserialize)]
struct FlagChecks {
    mask: u16,
    value: u16,
}

const REGISTERS: [(&str, Register16); 11] = [
    ("ax", Register16::AX), ("bx", Register16::BX), ("cx", Register16::CX),
    ("dx", Register16::DX), ("si", Register16::SI), ("di", Register16::DI),
    ("bp", Register16::BP), ("sp", Register16::SP), ("ss", Register16::SS),
    ("ds", Register16::DS), ("es", Register16::ES),
];

fn run(mut test: Test) -> Value {
    let open_bus = !test.setup.ports.is_empty();
    if open_bus {
        // This independent probe uses an unconnected port. The PCjs fixture
        // tests device-provided values, which this probe cannot inject.
        let (_, width, _) = test.setup.ports[0];
        let initial_ax = test.setup.registers.get("ax").copied().unwrap_or(0);
        let expected_ax = if width == 8 { (initial_ax & 0xff00) | 0x00ff } else { 0xffff };
        test.expected.registers.insert("ax".into(), expected_ax);
    }
    let mut cpu = CpuBuilder::new().with_cpu_type(CpuType::Intel8086).build().unwrap();
    cpu.set_reset_vector(CpuAddress::Segmented(0x0100, 0x0100));
    cpu.reset();
    cpu.set_option(CpuOption::EnableWaitStates(false));
    for (lookup, register) in REGISTERS {
        let default = match lookup { "ss" => 0x3000, "sp" => 0x0100, _ => 0 };
        cpu.set_register16(register, *test.setup.registers.get(lookup).unwrap_or(&default));
    }
    cpu.set_flags(test.setup.flags);
    for (i, &byte) in test.bytes.iter().enumerate() {
        cpu.bus_mut().write_u8(0x1100 + i, byte, 0).unwrap();
    }
    for (address, byte) in test.setup.memory {
        cpu.bus_mut().write_u8(address, byte, 0).unwrap();
    }
    if let Err(error) = cpu.step(false).and_then(|_| cpu.step_finish(None)) {
        return json!({"id": test.id, "status": "fail", "errors": [format!("{error:?}")]});
    }
    let mut observed: BTreeMap<&str, u16> = REGISTERS.into_iter()
        .map(|(key, register)| (key, cpu.get_register16(register))).collect();
    observed.insert("cs", cpu.get_register16(Register16::CS));
    observed.insert("ip", cpu.get_ip());
    let flags = cpu.get_flags();
    let mut errors = Vec::new();
    test.expected.registers.insert("ip".into(), test.expected.ip);
    for (key, expected) in test.expected.registers {
        if observed[key.as_str()] != expected {
            errors.push(format!("{key}: expected {expected:04x}, saw {:04x}", observed[key.as_str()]));
        }
    }
    if flags & test.expected.flags.mask != test.expected.flags.value {
        errors.push(format!("FLAGS: expected {:04x} under mask {:04x}, saw {:04x}",
            test.expected.flags.value, test.expected.flags.mask, flags));
    }
    for check in test.expected.memory {
        let address = check[0];
        let expected = check[1] as u8;
        let mask = check.get(2).copied().unwrap_or(0xff) as u8;
        let actual = cpu.bus().peek_u8(address).unwrap();
        if actual & mask != expected & mask {
            errors.push(format!("RAM[{address:05x}]: expected {expected:02x}, saw {actual:02x}"));
        }
    }
    let cycles: Vec<Value> = cpu.get_cycle_states().iter().map(|cycle| json!({
        "tick":cycle.n, "address":cycle.addr, "phase":format!("{:?}",cycle.t_state),
        "state":format!("{:?}",cycle.b_state), "data":cycle.data_bus, "ale":cycle.ale,
        "bhe":cycle.bhe, "mrdc":cycle.mrdc, "mwtc":cycle.mwtc, "iorc":cycle.iorc, "iowc":cycle.iowc,
    })).collect();
    json!({"id": test.id, "status": if errors.is_empty() {if open_bus {"open-bus"} else {"pass"}} else {"fail"},
        "errors":errors, "registers":observed, "flags":flags, "cycles":cycles,
        "reason": if open_bus {Some("No attached device; used input FFh / FFFFh")} else {None}})
}

fn main() {
    let mut args = env::args().skip(1);
    let input = args.next().expect("compiled fixtures path");
    let output = args.next().expect("result path");
    let cases: Vec<Test> = serde_json::from_str(&fs::read_to_string(input).unwrap()).unwrap();
    let results: Vec<_> = cases.into_iter().map(run).collect();
    for item in &results {
        if item["status"] != "pass" {
            eprintln!("{} {} {} {}", item["id"], item["status"], item["errors"], item["reason"]);
        }
    }
    for status in ["pass", "open-bus", "fail"] {
        eprintln!("{status} {}", results.iter().filter(|value| value["status"] == status).count());
    }
    fs::write(output, serde_json::to_vec_pretty(&results).unwrap()).unwrap();
}
