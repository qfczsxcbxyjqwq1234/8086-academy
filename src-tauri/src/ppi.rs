use marty_core::bus::{BusInterface, DeviceRunTimeUnit, IoDevice};
use marty_core::cpu_common::LogicAnalyzer;
use serde::{Deserialize, Serialize};
use std::sync::{Arc, Mutex};

pub const DEVICE: &str = "8255A Mode 0";

#[derive(Clone, Deserialize)]
pub struct PpiConfig {
    pub base: u16,
    #[serde(default)]
    pub switches: u8,
}

impl PpiConfig {
    pub fn register(&self, port: u16) -> Option<usize> {
        let offset = port.checked_sub(self.base)?;
        (offset <= 6 && offset % 2 == 0).then_some(usize::from(offset / 2))
    }
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PpiState {
    pub control: u8,
    pub latch: [u8; 3],
    pub inputs: [u8; 3],
    pub input_mask: [u8; 3],
    pub error: Option<&'static str>,
}

pub type SharedPpi = Arc<Mutex<PpiState>>;

impl PpiState {
    pub fn install(bus: &mut BusInterface, config: &PpiConfig) -> Result<SharedPpi, String> {
        if config.base & 7 != 0 {
            return Err("8255A 基址须按 8 对齐，并为四个偶地址寄存器留出范围。".into());
        }
        let device = Arc::new(Mutex::new(Self {
            control: 0x9b, latch: [0; 3], inputs: [0xff, config.switches, 0xff],
            input_mask: [0xff; 3], error: None,
        }));
        for reg in 0..4 {
            let port = config.base + reg as u16 * 2;
            bus.attach_extension_port(port, Box::new(PpiPort { reg, device: Arc::clone(&device) }))
                .map_err(|port| format!("8255A 端口 {port:04X}h 与其他设备冲突。"))?;
        }
        Ok(device)
    }
    fn read(&mut self, reg: usize) -> u8 {
        if reg == 3 {
            self.error = Some("8255A 控制寄存器为写入寄存器。");
            return 0xff;
        }
        let mask = self.input_mask[reg];
        (self.latch[reg] & !mask) | (self.inputs[reg] & mask)
    }
    fn write(&mut self, reg: usize, value: u8) {
        if reg < 3 {
            self.latch[reg] = value;
        } else if value & 0x80 == 0 {
            let bit = 1 << ((value >> 1) & 7);
            self.latch[2] = if value & 1 != 0 { self.latch[2] | bit } else { self.latch[2] & !bit };
        } else if value & 0x64 != 0 {
            self.error = Some("所选 8255A 教学板支持 Mode 0 和 BSR。Mode 1 / 2 需要握手模型。");
        } else {
            self.control = value;
            self.latch = [0; 3];
            let full_mask = |bit| if value & bit != 0 { 0xff } else { 0 };
            self.input_mask = [full_mask(0x10), full_mask(2), (full_mask(8) & 0xf0) | (full_mask(1) & 0xf)];
        }
    }
}

struct PpiPort { reg: usize, device: SharedPpi }
impl IoDevice for PpiPort {
    fn read_u8(&mut self, _port: u16, _delta: DeviceRunTimeUnit) -> u8 {
        self.device.lock().unwrap().read(self.reg)
    }
    fn write_u8(&mut self, _port: u16, value: u8, _bus: Option<&mut BusInterface>, _delta: DeviceRunTimeUnit,
        _analyzer: Option<&mut LogicAnalyzer>) {
        self.device.lock().unwrap().write(self.reg, value);
    }
    fn port_list(&self) -> Vec<(String, u16)> { Vec::new() }
}
