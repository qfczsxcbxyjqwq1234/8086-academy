use std::{ffi::OsString, fs::{self, OpenOptions}, io::{self, Write},
    os::windows::{ffi::{OsStrExt, OsStringExt}, process::CommandExt},
    path::{Component, Path, PathBuf}, process::Command, sync::atomic::{AtomicU64, Ordering}};
use windows_sys::Win32::Storage::FileSystem::{MoveFileExW, MOVEFILE_REPLACE_EXISTING, MOVEFILE_WRITE_THROUGH};
use windows_sys::Win32::UI::Controls::Dialogs::{
    CommDlgExtendedError, GetSaveFileNameW, OFN_EXPLORER, OFN_HIDEREADONLY, OFN_NOCHANGEDIR,
    OFN_OVERWRITEPROMPT, OFN_PATHMUSTEXIST, OPENFILENAMEW,
};

fn powershell(script: &str) -> Command {
    let mut command = Command::new("powershell.exe");
    command.creation_flags(0x08000000)
        .args(["-NoLogo", "-NoProfile", "-STA", "-Command", script]);
    command
}

#[tauri::command]
pub async fn save_source(window: tauri::WebviewWindow, name: String, source: String) -> Result<Option<String>, String> {
    if source.len() > 384_000 { return Err("文件超过 384 KB".into()); }
    let owner = window.hwnd().map_err(|e| e.to_string())?.0 as usize;
    tauri::async_runtime::spawn_blocking(move || {
        let display_name = Path::new(&name).file_name().and_then(|p| p.to_str()).unwrap_or("program.asm");
        let Some(path) = save_dialog(owner, display_name)? else { return Ok(None); };
        atomic_write(&path, source.as_bytes()).map_err(|e| format!("保存失败: {e}"))?;
        Ok(Some(path.to_string_lossy().into_owned()))
    }).await.map_err(|e| e.to_string())?
}

static SAVE_ID: AtomicU64 = AtomicU64::new(0);

struct PendingSave(PathBuf);

impl Drop for PendingSave {
    fn drop(&mut self) { let _ = fs::remove_file(&self.0); }
}

fn atomic_write(path: &Path, bytes: &[u8]) -> io::Result<()> {
    let parent = path.parent().filter(|dir| !dir.as_os_str().is_empty()).unwrap_or(Path::new("."));
    let (pending, mut file) = loop {
        let scratch = parent.join(format!(".academy8086-{}-{}.tmp",
            std::process::id(), SAVE_ID.fetch_add(1, Ordering::Relaxed)));
        match OpenOptions::new().write(true).create_new(true).open(&scratch) {
            Ok(file) => break (PendingSave(scratch), file),
            Err(error) if error.kind() == io::ErrorKind::AlreadyExists => continue,
            Err(error) => return Err(error),
        }
    };
    file.write_all(bytes)?;
    file.sync_all()?;
    drop(file);
    let wide = |path: &Path| path.as_os_str().encode_wide().chain([0]).collect::<Vec<_>>();
    let old = wide(&pending.0);
    let new = wide(path);
    // Both paths are in one directory. Disallow a copy/delete fallback.
    let result = unsafe { MoveFileExW(old.as_ptr(), new.as_ptr(),
        MOVEFILE_REPLACE_EXISTING | MOVEFILE_WRITE_THROUGH) };
    if result == 0 { return Err(io::Error::last_os_error()); }
    Ok(())
}

fn save_dialog(owner: usize, title: &str) -> Result<Option<PathBuf>, String> {
    let utf16 = |text: &str| text.encode_utf16().chain([0]).collect::<Vec<_>>();
    let caption = utf16("8086 Academy - Save Assembly");
    let filter = utf16("Assembly (*.asm)\0*.asm\0");
    let extension = utf16("asm");
    let mut name = vec![0u16; 32_768];
    for (target, code_unit) in name.iter_mut().take(255).zip(title.encode_utf16()) {
        *target = code_unit;
    }
    let mut params = OPENFILENAMEW {
        lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
        hwndOwner: owner as _,
        lpstrFilter: filter.as_ptr(),
        nFilterIndex: 1,
        lpstrFile: name.as_mut_ptr(),
        nMaxFile: name.len() as u32,
        lpstrTitle: caption.as_ptr(),
        lpstrDefExt: extension.as_ptr(),
        Flags: OFN_EXPLORER | OFN_NOCHANGEDIR | OFN_OVERWRITEPROMPT | OFN_HIDEREADONLY | OFN_PATHMUSTEXIST,
        ..Default::default()
    };
    // The dialog receives a live owner and UTF-16 buffers that outlive the modal call.
    if unsafe { GetSaveFileNameW(&mut params) } == 0 {
        let error = unsafe { CommDlgExtendedError() };
        return if error == 0 { Ok(None) } else { Err(format!("Windows 保存对话框错误 {error:X}h")) };
    }
    let end = name.iter().position(|&code_unit| code_unit == 0).unwrap_or(name.len());
    Ok(Some(PathBuf::from(OsString::from_wide(&name[..end]))))
}

#[tauri::command]
pub async fn open_course_page(file: String, page: u16) -> Result<(), String> {
    let mut parts = Path::new(&file).components();
    if !matches!(parts.next(), Some(Component::Normal(_))) || parts.next().is_some() ||
        !file.ends_with(".ppt") || page == 0 {
        return Err("课件文件名或页码无效".into());
    }
    let root = std::env::var("ACADEMY_COURSE_DIR")
        .map_err(|_| "未设置环境变量 ACADEMY_COURSE_DIR".to_string())?;
    let path = Path::new(&root).join(file);
    if !path.is_file() { return Err(format!("原课件未在 {root} 找到")); }
    tauri::async_runtime::spawn_blocking(move || {
        let result = powershell(
            "$ErrorActionPreference='Stop'; $app=New-Object -ComObject PowerPoint.Application; \
             $deck=$app.Presentations.Open($env:ACADEMY_SOURCE_PPT,-1,0,-1); \
             $window=$deck.Windows.Item(1); $window.Activate(); \
             $window.View.GotoSlide([int]$env:ACADEMY_SOURCE_PAGE)"
        ).env("ACADEMY_SOURCE_PPT", path).env("ACADEMY_SOURCE_PAGE", page.to_string())
            .output().map_err(|e| e.to_string())?;
        if !result.status.success() { return Err("PowerPoint 未能定位原始幻灯片".into()); }
        Ok(())
    }).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn local_course_transcript() -> Result<Option<String>, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let executable = std::env::current_exe().map_err(|e| e.to_string())?;
        let Some(dir) = executable.parent() else { return Ok(None); };
        let path = dir.join("PPT-index.local.json");
        match std::fs::metadata(&path) {
            Ok(info) if info.is_file() && info.len() <= 6_000_000 =>
                std::fs::read_to_string(path).map(Some).map_err(|e| e.to_string()),
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Ok(None),
            _ => Err("本地课件文字索引过大或不可读取".into()),
        }
    }).await.map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::os::windows::fs::OpenOptionsExt;

    #[test]
    fn atomic_save_creates_replaces_and_preserves_a_busy_target() {
        let dir = std::env::temp_dir().join(format!("academy-save-test-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        let target = dir.join("实验.asm");
        atomic_write(&target, b"old").unwrap();
        atomic_write(&target, b"updated").unwrap();
        let locked = OpenOptions::new().read(true).share_mode(1).open(&target).unwrap();
        assert!(atomic_write(&target, b"must not replace").is_err());
        assert_eq!(fs::read(&target).unwrap(), b"updated");
        assert_eq!(fs::read_dir(&dir).unwrap().count(), 1);
        drop(locked);
        fs::remove_file(&target).unwrap();
        fs::remove_dir(&dir).unwrap();
    }
}
