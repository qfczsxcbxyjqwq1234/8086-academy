use marty_core::{
    cpu_common::{builder::CpuBuilder, Cpu, CpuAddress, CpuOption, CpuType, Register16},
    cpu_validator::{BusCycle, BusState},
};
use serde::Serialize;

const CS: u16 = 0x1000;
const IP: u16 = 0x0100;
const DS: u16 = 0x1000;
const CODE: [u8; 2] = [0x8a, 0x07];
const DEMO_RAM: [(usize, u8); 2] = [(0x10030, 0x5a), (0x10031, 0xa5)];

#[derive(Serialize)]
pub struct Snapshot {
    cs: u16,
    ip: u16,
    ds: u16,
    bx: u16,
    ax: u16,
    al: u8,
    flags: u16,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capture {
    phase: String,
    tick: u32,
    address: u32,
    bus_state: String,
    data_bus: u16,
    high_byte_enabled: bool,
    memory_read_command_low: bool,
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MemoryRead {
    engine: &'static str,
    bytes: [u8; 2],
    before: Snapshot,
    after: Snapshot,
    address: u32,
    value: u8,
    ram: [(usize, u8); 2],
    capture: Vec<Capture>,
}

fn snapshot(cpu: &mut impl Cpu) -> Snapshot {
    let ax = cpu.get_register16(Register16::AX);
    Snapshot {
        cs: cpu.get_register16(Register16::CS),
        ip: cpu.get_ip(),
        ds: cpu.get_register16(Register16::DS),
        bx: cpu.get_register16(Register16::BX),
        ax,
        al: ax as u8,
        flags: cpu.get_flags(),
    }
}

fn run_read(odd: bool) -> Result<MemoryRead, String> {
    let mut cpu = CpuBuilder::new()
        .with_cpu_type(CpuType::Intel8086)
        .build()
        .map_err(|error| error.to_string())?;
    cpu.set_reset_vector(CpuAddress::Segmented(CS, IP));
    cpu.reset();
    cpu.set_option(CpuOption::EnableWaitStates(false));
    cpu.set_register16(Register16::DS, DS);
    cpu.set_register16(Register16::BX, if odd { 0x0031 } else { 0x0030 });
    cpu.set_register16(Register16::AX, 0x1200);
    cpu.set_flags(0x0002);

    for (i, byte) in CODE.iter().enumerate() {
        cpu.bus_mut()
            .write_u8(((CS as usize) << 4) + IP as usize + i, *byte, 0)
            .map_err(|error| format!("Program RAM: {error:?}"))?;
    }
    for (address, byte) in DEMO_RAM {
        cpu.bus_mut()
            .write_u8(address, byte, 0)
            .map_err(|error| format!("Data RAM: {error:?}"))?;
    }
    let before = snapshot(&mut cpu);
    cpu.step(false)
        .and_then(|_| cpu.step_finish(None))
        .map_err(|error| format!("8086 step: {error:?}"))?;
    let after = snapshot(&mut cpu);
    let cycles = cpu.get_cycle_states();
    let start = cycles.iter().position(|cycle| {
        cycle.t_state == BusCycle::T1 && cycle.b_state == BusState::MEMR
    }).ok_or("MartyPC did not emit a memory-read bus cycle")?;
    let rows: Vec<_> = cycles[start..].iter().take(4).collect();
    if rows.len() != 4 || rows.iter().map(|row| row.t_state).ne([
        BusCycle::T1, BusCycle::T2, BusCycle::T3, BusCycle::T4,
    ]) {
        return Err("Incomplete ready-state T1–T4 memory trace".into());
    }
    let address = rows[0].addr;
    let high = rows[0].bhe;
    if (address & 1 != 0) != high || rows[2].mrdc {
        return Err("Unexpected byte-bank selection or inactive memory read".into());
    }
    let value = if high { (rows[2].data_bus >> 8) as u8 } else { rows[2].data_bus as u8 };
    if after.al != value {
        return Err("AL differs from the observed data bus".into());
    }
    let capture = rows.into_iter().map(|cycle| Capture {
        phase: format!("{:?}", cycle.t_state),
        tick: cycle.n,
        address: cycle.addr,
        bus_state: format!("{:?}", cycle.b_state),
        data_bus: cycle.data_bus,
        high_byte_enabled: cycle.bhe,
        memory_read_command_low: !cycle.mrdc,
    }).collect();
    let mut ram = DEMO_RAM;
    for (address, value) in &mut ram {
        *value = cpu.bus().peek_u8(*address).map_err(|error| format!("Data RAM: {error:?}"))?;
    }
    Ok(MemoryRead { engine: "MartyPC Intel8086", bytes: CODE, before, after, address, value, ram, capture })
}

#[tauri::command]
pub async fn execute_memory_read(odd: bool) -> Result<MemoryRead, String> {
    tauri::async_runtime::spawn_blocking(move || run_read(odd))
        .await
        .map_err(|error| error.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_correct_physical_byte_on_both_data_lanes() {
        for (odd, address, value, bus_word, mask) in [
            (false, 0x10030, 0x5a, 0x005a, 0x00ff), (true, 0x10031, 0xa5, 0xa500, 0xff00),
        ] {
            let read = run_read(odd).unwrap();
            assert_eq!(read.before.cs, 0x1000);
            assert_eq!(read.before.ip, 0x100);
            assert_eq!(read.after.ip, 0x102);
            assert_eq!(read.address, address);
            assert_eq!(read.after.ax, 0x1200 | value as u16);
            assert_eq!(read.value, value);
            assert_eq!(read.capture[0].high_byte_enabled, odd);
            assert_eq!(read.capture[2].data_bus & mask, bus_word);
        }
    }
}
