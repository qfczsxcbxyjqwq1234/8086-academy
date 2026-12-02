use serde::Serialize;
use std::{
    collections::{BTreeMap, HashMap},
    fs::{self, File},
    io::{self, Read},
    os::windows::{io::{AsRawHandle, FromRawHandle, OwnedHandle}, process::CommandExt},
    path::Path,
    process::{Command, Stdio},
    sync::atomic::{AtomicU64, Ordering},
    thread,
    time::{Duration, Instant},
};

use windows_sys::Win32::System::JobObjects::{
    AssignProcessToJobObject, CreateJobObjectW, SetInformationJobObject, JobObjectExtendedLimitInformation,
    JOBOBJECT_EXTENDED_LIMIT_INFORMATION, JOB_OBJECT_LIMIT_ACTIVE_PROCESS, JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE,
    JOB_OBJECT_LIMIT_PROCESS_MEMORY,
};

const MAX_IMAGE: usize = 0xff00;
const MAX_LISTING: usize = 4 * 1024 * 1024;
const MAX_LOG: usize = 1024 * 1024;

pub const LOAD_SEG: u16 = 0x1000;
static JOB: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Serialize)]
pub struct Diagnostic {
    pub line: Option<usize>,
    pub error: bool,
    pub message: String,
}

#[derive(Clone, Serialize)]
pub struct SourcePoint {
    pub address: u32,
    pub line: usize,
    pub data: bool,
}

#[derive(Clone)]
pub struct Image {
    pub address: u32,
    pub bytes: Vec<u8>,
    pub cs: u16,
    pub ip: u16,
    pub ss: u16,
    pub sp: u16,
    pub symbols: BTreeMap<u32, SourcePoint>,
}

pub struct Assembly {
    pub image: Option<Image>,
    pub diagnostics: Vec<Diagnostic>,
    pub format: &'static str,
}

struct JobDirectory(std::path::PathBuf);
impl Drop for JobDirectory {
    fn drop(&mut self) { let _ = fs::remove_dir_all(&self.0); }
}

fn limited_job() -> io::Result<OwnedHandle> {
    let raw = unsafe { CreateJobObjectW(std::ptr::null(), std::ptr::null()) };
    if raw.is_null() { return Err(io::Error::last_os_error()); }
    let job = unsafe { OwnedHandle::from_raw_handle(raw) };
    let mut limits = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
    limits.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_ACTIVE_PROCESS
        | JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE | JOB_OBJECT_LIMIT_PROCESS_MEMORY;
    limits.BasicLimitInformation.ActiveProcessLimit = 1;
    limits.ProcessMemoryLimit = 128 * 1024 * 1024;
    let ok = unsafe {
        SetInformationJobObject(job.as_raw_handle(), JobObjectExtendedLimitInformation,
            (&limits as *const JOBOBJECT_EXTENDED_LIMIT_INFORMATION).cast(),
            std::mem::size_of_val(&limits) as u32)
    };
    if ok == 0 { return Err(io::Error::last_os_error()); }
    Ok(job)
}

fn read_bounded(path: &Path, limit: usize) -> Result<Vec<u8>, String> {
    let name = path.file_name().unwrap_or_default().to_string_lossy();
    let file = File::open(path).map_err(|e| format!("读取 {name} 失败: {e}"))?;
    let mut bytes = Vec::new();
    file.take(limit as u64 + 1).read_to_end(&mut bytes).map_err(|e| format!("读取 {name} 失败: {e}"))?;
    if bytes.len() > limit { return Err(format!("{name} 超过 {limit} 字节限制")); }
    Ok(bytes)
}

fn run_jwasm(tool: &Path, path: &Path, mz: bool) -> Result<bool, String> {
    let log = File::create(path.join("assembler.log")).map_err(|e| e.to_string())?;
    let limits = limited_job().map_err(|e| format!("无法建立 JWasm 任务限制: {e}"))?;
    let mut job = Command::new(tool);
    job.current_dir(path).creation_flags(0x08000000).env_clear()
        .env("TEMP", path).env("TMP", path).stdin(Stdio::null());
    if let Some(system_root) = std::env::var_os("SystemRoot") { job.env("SystemRoot", system_root); }
    job
        .args([if mz { "-mz" } else { "-bin" }, "-0", "-fpc", "-q", "-e30",
            "-Sa", "-Fl=source.lst", "-Fosource.img", "source.asm"])
        .stdout(Stdio::from(log.try_clone().map_err(|e| e.to_string())?))
        .stderr(Stdio::from(log));
    let mut child = job.spawn().map_err(|e| format!("无法启动 JWasm 2.21: {e}"))?;
    let assigned = unsafe { AssignProcessToJobObject(limits.as_raw_handle(), child.as_raw_handle()) };
    if assigned == 0 {
        let error = io::Error::last_os_error();
        // Very short assemblies can exit before the parent assigns the process.
        if let Ok(Some(status)) = child.try_wait() { return Ok(status.success()); }
        let _ = child.kill();
        let _ = child.wait();
        return Err(format!("无法限制 JWasm 子进程: {error}"));
    }
    let start = Instant::now();
    loop {
        if let Some(status) = child.try_wait().map_err(|e| e.to_string())? {
            return Ok(status.success());
        }
        for (name, limit) in [("assembler.log", MAX_LOG), ("source.lst", MAX_LISTING), ("source.img", MAX_IMAGE)] {
            if fs::metadata(path.join(name)).is_ok_and(|info| info.len() > limit as u64) {
                let _ = child.kill();
                let _ = child.wait();
                return Err(format!("{name} 超过 {limit} 字节限制"));
            }
        }
        if start.elapsed() > Duration::from_secs(4) {
            let _ = child.kill();
            let _ = child.wait();
            return Err("JWasm 超过 4 秒的编译时限".into());
        }
        thread::sleep(Duration::from_millis(12));
    }
}

fn tokens(line: &str) -> Vec<String> {
    line.split(';').next().unwrap_or_default().split_whitespace()
        .map(|piece| piece.to_ascii_uppercase()).collect()
}

pub fn assemble(tool: &Path, source: &str) -> Result<Assembly, String> {
    if source.len() > 96_000 || source.lines().count() > 6000 {
        return Err("代码超过 96 KB 或 6000 行".into());
    }
    let mut has_segments = false;
    let mut tiny = false;
    let mut existing_origin = false;
    let mut has_end = false;
    let mut diagnostics = Vec::new();
    for (index, line) in source.lines().enumerate() {
        let fields = tokens(line);
        let first = fields.first().map(String::as_str).unwrap_or("");
        let second = fields.get(1).map(String::as_str).unwrap_or("");
        tiny |= first == ".MODEL" && second.trim_end_matches(',') == "TINY";
        has_segments |= first == ".MODEL" || second == "SEGMENT" || first == ".CODE";
        existing_origin |= first == "ORG";
        has_end |= first == "END";
        if [".186", ".286", ".286P", ".386", ".386P", ".486", ".486P", ".586", ".586P",
            ".686", ".686P", ".8087", ".287", ".387", ".MMX", ".XMM", ".X64",
            "INCLUDE", "INCBIN", "INCLUDELIB", ".LIST", ".NOLIST"].contains(&first) {
            diagnostics.push(Diagnostic { line: Some(index + 1), error: true,
                message: format!("{first} 不适用于此独立 8086 实验环境") });
        }
    }
    let mz = has_segments && !tiny;
    let format = if mz { "MASM · MZ" } else { "MASM · flat 16-bit" };
    if !diagnostics.is_empty() { return Ok(Assembly { image: None, diagnostics, format }); }
    let mut prefix = vec![".8086"];
    if !has_segments { prefix.extend([".model tiny", ".code"]); }
    if !mz && !has_segments && !existing_origin { prefix.push("org 100h"); }
    let prelude = prefix.len();
    let material = format!("{}\n{}\n{}", prefix.join("\n"), source.trim_end_matches(['\r', '\n']),
        if has_end { "" } else { "end\n" });
    let dir = std::env::temp_dir().join(format!("academy8086-{}-{}", std::process::id(),
        JOB.fetch_add(1, Ordering::Relaxed)));
    fs::create_dir(&dir).map_err(|e| e.to_string())?;
    let guard = JobDirectory(dir);
    fs::write(guard.0.join("source.asm"), material.as_bytes()).map_err(|e| e.to_string())?;
    let ok = run_jwasm(tool, &guard.0, mz)?;
    let log_bytes = read_bounded(&guard.0.join("assembler.log"), MAX_LOG)?;
    let log = String::from_utf8_lossy(&log_bytes);
    for l in log.lines() {
        if !l.contains("Error ") && !l.contains("Warning ") { continue; }
        let line = l.split_once("source.asm(").and_then(|(_, rhs)| rhs.split_once(')'))
            .and_then(|(n, _)| n.parse::<usize>().ok())
            .and_then(|n| n.checked_sub(prelude)).filter(|n| *n > 0 && *n <= source.lines().count());
        diagnostics.push(Diagnostic { line, error: l.contains("Error "), message: l.trim().to_owned() });
    }
    if !ok {
        if !diagnostics.iter().any(|d| d.error) {
            diagnostics.push(Diagnostic { line: None, error: true, message: log.trim().to_owned() });
        }
        return Ok(Assembly { image: None, diagnostics, format });
    }
    let listing = read_bounded(&guard.0.join("source.lst"), MAX_LISTING)?;
    let image_bytes = read_bounded(&guard.0.join("source.img"), MAX_IMAGE)?;
    let image = load_image(image_bytes, &String::from_utf8_lossy(&listing), source, mz, prelude).map_err(|reason| format!("映像装载失败: {reason}"))?;
    Ok(Assembly { image: Some(image), diagnostics, format })
}

fn is_data_definition(words: &[String]) -> bool {
    let is_directive = |word: &str| matches!(word,
        "DB" | "DW" | "DD" | "DQ" | "DT" | "BYTE" | "WORD" | "DWORD" | "QWORD" | "TBYTE");
    match words {
        [first, ..] if is_directive(first) => true,
        [_, directive, rest @ ..] if is_directive(directive) => {
            // MASM also accepts an unpunctuated data label (e.g. table DW 17).
            // A size specifier followed by PTR belongs to an instruction operand.
            !rest.first().is_some_and(|word| word == "PTR")
        }
        _ => false,
    }
}

fn map_listing(listing: &str) -> HashMap<String, (usize, u32)> {
    listing.split("Binary Map:").nth(1).unwrap_or_default().lines().skip(4)
        .take_while(|line| !line.starts_with("------"))
        .filter_map(|line| {
            let values: Vec<&str> = line.split_whitespace().collect();
            if values.len() != 5 { return None; }
            let file = usize::from_str_radix(values[1], 16).ok()?;
            let rva = u32::from_str_radix(values[2], 16).ok()?;
            Some((values[0].to_ascii_uppercase(), (file, rva)))
        }).collect()
}

fn load_image(mut bytes: Vec<u8>, listing: &str, source: &str, mz: bool, prelude: usize) -> Result<Image, String> {
    if bytes.is_empty() || bytes.len() > MAX_IMAGE { return Err("只接受 1 至 FF00h 字节的实验程序".into()); }
    let segments = map_listing(listing);
    let base = u32::from(LOAD_SEG) << 4;
    let address;
    let (cs, ip, ss, sp);
    if mz {
        let word = |data: &[u8], at: usize| data.get(at..at+2).map(|v| u16::from_le_bytes([v[0], v[1]]))
            .ok_or_else(|| "MZ 文件头或重定位项不完整".to_owned());
        if !bytes.starts_with(b"MZ") { return Err("缺少 MZ 文件头".into()); }
        let header = usize::from(word(&bytes, 8)?) * 16;
        let relocation = usize::from(word(&bytes, 0x18)?);
        for n in 0..usize::from(word(&bytes, 6)?) {
            let offset = usize::from(word(&bytes, relocation + n*4)?);
            let seg = usize::from(word(&bytes, relocation + n*4 + 2)?);
            let at = header + seg*16 + offset;
            let value = word(&bytes, at)?.wrapping_add(LOAD_SEG);
            bytes[at..at+2].copy_from_slice(&value.to_le_bytes());
        }
        cs = LOAD_SEG.wrapping_add(word(&bytes, 0x16)?);
        ip = word(&bytes, 0x14)?;
        let stack = word(&bytes, 0x10)?;
        (ss, sp) = if stack == 0 { (LOAD_SEG, 0xfffe) }
            else { (LOAD_SEG.wrapping_add(word(&bytes, 0x0e)?), stack) };
        if header >= bytes.len() { return Err("MZ 程序体为空".into()); }
        bytes.drain(..header);
        address = base;
    } else {
        let origin = segments.values().filter(|(file, _)| *file == 0).map(|(_, rva)| *rva)
            .min().unwrap_or(0x100);
        if origin + bytes.len() as u32 > 0x10000 { return Err("平面映像超过 64 KiB 段".into()); }
        address = base + origin;
        (cs, ip, ss, sp) = (LOAD_SEG, origin as u16, LOAD_SEG, 0xfffe);
    }
    let source_lines: Vec<_> = source.lines().map(str::trim).collect();
    let mut source_cursor = 0;
    let mut current_segment = "_TEXT".to_owned();
    let mut symbols = BTreeMap::new();
    let mut wrapper_rows = prelude;
    for row in listing.lines().skip(2).take_while(|r| !r.contains("Binary Map:")) {
        if row.len() < 32 || !row.is_char_boundary(32) { continue; }
        let (object, original) = row.split_at(32);
        let original = original.trim();
        if original.is_empty() || object.trim_end().ends_with('*') { continue; }
        let words = tokens(original);
        let first = words.first().map(String::as_str).unwrap_or("");
        let second = words.get(1).map(String::as_str).unwrap_or("");
        if second == "SEGMENT" { current_segment = first.to_owned(); }
        if first == ".CODE" { current_segment = if second.is_empty() { "_TEXT" } else { second }.to_owned(); }
        if first == ".DATA" { current_segment = "_DATA".to_owned(); }
        if first == ".DATA?" { current_segment = "_BSS".to_owned(); }
        if first == ".STACK" { current_segment = "STACK".to_owned(); }
        if wrapper_rows > 0 { wrapper_rows -= 1; continue; }
        let Some(relative) = source_lines.get(source_cursor..)
            .and_then(|lines| lines.iter().position(|line| *line == original)) else { continue };
        let line = source_cursor + relative + 1;
        source_cursor = line;
        let mut machine = object.split_whitespace();
        let Some(offset) = machine.next().and_then(|a| u32::from_str_radix(a, 16).ok()) else { continue };
        if machine.next().is_none() { continue; }
        let segment_offset = segments.get(&current_segment).map(|(_, value)| *value).unwrap_or(0);
        let physical = base + if mz { segment_offset + offset } else { offset };
        let statement = original.split_once(':').filter(|(label, _)| {
            let label = label.trim();
            !label.is_empty() && !label.contains(char::is_whitespace)
        }).map_or(original, |(_, statement)| statement);
        let data = is_data_definition(&tokens(statement));
        if image_contains(address, bytes.len(), physical) {
            symbols.insert(physical, SourcePoint { address: physical, line, data });
        }
    }
    let entry = source.lines().map(tokens).find(|fields| fields.first().is_some_and(|word| word == "END"))
        .and_then(|words| words.get(1).cloned());
    let ip = if !mz {
        entry.and_then(|label| symbols_table_offset(listing, &label)).filter(|off|
            image_contains(address, bytes.len(), base + u32::from(*off))).unwrap_or(ip)
    } else { ip };
    if !image_contains(address, bytes.len(), ((u32::from(cs) << 4) + u32::from(ip)) & 0xfffff) {
        return Err("入口地址不在程序映像中".into());
    }
    Ok(Image { address, bytes, cs, ip, ss, sp, symbols })
}

fn symbols_table_offset(listing: &str, label: &str) -> Option<u16> {
    listing.split("Symbols:").last()?.lines().find_map(|row| {
        let columns: Vec<_> = row.split_whitespace().filter(|v| *v != ".").collect();
        if !columns.first()?.eq_ignore_ascii_case(label) { return None; }
        columns.iter().skip(1).find_map(|v| {
            let h = v.trim_end_matches(['h', 'H']);
            (h.len() >= 4).then(|| u16::from_str_radix(h, 16).ok()).flatten()
        })
    })
}

fn image_contains(start: u32, len: usize, address: u32) -> bool {
    (start..start + len as u32).contains(&address)
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn output_reader_enforces_the_byte_budget() {
        let dir = std::env::temp_dir().join(format!("academy-read-test-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let dir = JobDirectory(dir);
        let p = dir.0.join("source.lst");
        fs::write(&p, b"12345").unwrap();
        assert_eq!(read_bounded(&p, 5).unwrap(), b"12345");
        assert!(read_bounded(&p, 4).unwrap_err().contains("超过"));
    }
}
