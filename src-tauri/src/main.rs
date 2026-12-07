#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod commands;
mod protocol;

use afm_core::db::AfmDb;
use commands::AppState;
use tauri::{Emitter, Manager};

fn extract_target_from_args(args: &[String]) -> Option<String> {
    args.iter()
        .skip(1)
        .find(|a| !a.starts_with('-') && std::path::Path::new(a).exists())
        .cloned()
}

fn main() {
    let db = AfmDb::open_default().expect("Failed to initialize SQLite cache");
    let args: Vec<String> = std::env::args().collect();
    let initial_file = extract_target_from_args(&args);

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_window_state::Builder::default().build())
        .plugin(tauri_plugin_single_instance::init(|app, argv, _cwd| {
            if let Some(win) = app.get_webview_window("main") {
                let _ = win.unminimize();
                let _ = win.set_focus();
            }
            if let Some(target) = extract_target_from_args(&argv) {
                let _ = app.emit("media:openTarget", target);
            }
        }))
        .manage(AppState::new(db, initial_file))
        .register_uri_scheme_protocol("local-resource", |_ctx, req| {
            protocol::handle_local_resource(req)
        })
        .invoke_handler(tauri::generate_handler![
            commands::list_dir_stream,
            commands::watch_dir,
            commands::search_fuzzy_index,
            commands::request_thumbnails_batch,
            commands::get_drives,
            commands::get_drives_with_space,
            commands::get_quick_access,
            commands::read_image_base64,
            commands::read_text_file,
            commands::read_doc_preview,
            commands::select_folder,
            commands::dialog_open_folder,
            commands::dialog_open_file,
            commands::save_snapshot,
            commands::open_in_explorer,
            commands::open_external,
            commands::get_initial_file,
            commands::get_video_metadata,
            commands::get_video_duration,
            commands::register_default_viewer,
            commands::check_default_status,
            commands::unregister_default_viewer,
            commands::open_windows_default_apps_settings,
            commands::parse_psd,
            commands::parse_prproj,
            commands::analyze_afm_folder,
            commands::set_afm_stage,
            commands::generate_premiere_project,
            commands::get_subfolders_preflight,
            commands::prproj_get_template_status,
            commands::prproj_scan_subfolders,
            commands::prproj_scan,
            commands::prproj_generate,
            commands::prproj_generate_relink_manifest,
            commands::open_one_tap,
            commands::send_to_title_adder,
            commands::open_separate_player,
            commands::get_task_tracker_stats,
            commands::verify_backup_sync,
            commands::separate_photos_and_videos,
            commands::dispatch_ambient_event,
            commands::get_disk_health,
            commands::create_folder,
            commands::create_file,
            commands::rename_item,
            commands::batch_rename,
            commands::undo_batch_rename,
            commands::get_sibling_media_files,
            commands::quick_look,
            commands::is_quick_look_available,
            commands::delete_items,
            commands::clipboard_paste,
            commands::duplicate_item,
            commands::get_items_by_paths,
            commands::get_file_tags,
            commands::set_file_tag,
            commands::load_user_profile,
            commands::get_initial_dual_sync,
            commands::clear_initial_dual_sync,
            commands::deep_search_dir,
            commands::list_archive_contents,
            commands::extract_archive,
            commands::open_in_terminal,
            commands::set_os_clipboard_files,
            commands::get_os_clipboard_files,
            commands::check_paste_conflicts,
            commands::clipboard_paste_with_options,
            commands::undo_last_file_op,
            commands::open_with_dialog,
            commands::open_recycle_bin,
            commands::empty_recycle_bin,
            commands::get_folder_stats_recursive,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Anything File Manager");
}
