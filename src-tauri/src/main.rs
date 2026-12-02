#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod memory_lab;
mod assembler;
mod workbench;
mod ppi;
mod local_files;

fn main() {
    tauri::Builder::default()
        .manage(workbench::Workbench::start())
        .invoke_handler(tauri::generate_handler![memory_lab::execute_memory_read,
            workbench::bench_compile, workbench::bench_step, workbench::bench_probe, workbench::bench_reset,
            workbench::grade_course_program, local_files::save_source, local_files::open_course_page,
            local_files::local_course_transcript])
        .run(tauri::generate_context!())
        .expect("Could not start 8086 Academy");
}
