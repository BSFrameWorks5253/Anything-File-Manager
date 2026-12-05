use base64::Engine;
use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use quick_xml::events::Event;
use quick_xml::Reader;
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PsdLayerItem {
    pub id: usize,
    pub name: String,
    pub left: i32,
    pub top: i32,
    pub right: i32,
    pub bottom: i32,
    pub width: i32,
    pub height: i32,
    pub opacity: f32,
    pub blend_mode: String,
    pub is_hidden: bool,
    pub is_group: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub children: Option<Vec<PsdLayerItem>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PsdParseResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub width: u32,
    pub height: u32,
    pub color_mode: String,
    pub depth: u16,
    pub layers: Vec<PsdLayerItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub composite_url: Option<String>,
    pub layer_count: usize,
    pub has_thumbnail: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PremiereClipItem {
    pub id: String,
    pub name: String,
    pub start_frame: i64,
    pub end_frame: i64,
    pub in_frame: i64,
    pub out_frame: i64,
    pub duration_frames: i64,
    pub start_sec: f64,
    pub end_sec: f64,
    pub duration_sec: f64,
    pub in_sec: f64,
    pub out_sec: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved_local_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub media_url: Option<String>,
    pub is_offline: bool,
    pub track_index: usize,
    pub media_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PremiereTrack {
    pub track_index: usize,
    pub label: String,
    #[serde(rename = "type")]
    pub track_type: String,
    pub clips: Vec<PremiereClipItem>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PremiereMarker {
    pub name: String,
    pub comment: String,
    pub in_frame: i64,
    pub out_frame: i64,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PremiereSequence {
    pub id: String,
    pub name: String,
    pub duration_frames: i64,
    pub duration_sec: f64,
    pub timebase: f64,
    pub width: u32,
    pub height: u32,
    pub video_tracks: Vec<PremiereTrack>,
    pub audio_tracks: Vec<PremiereTrack>,
    pub markers: Vec<PremiereMarker>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PremiereAssetItem {
    pub id: String,
    pub name: String,
    pub file_path: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resolved_path: Option<String>,
    pub is_offline: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file_size: Option<u64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PremiereProjectParseResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
    pub project_name: String,
    pub sequences: Vec<PremiereSequence>,
    pub assets: Vec<PremiereAssetItem>,
}

/// Fast binary extractor for Photoshop embedded JPEG preview (8BIM Resource 1033/1036).
pub fn extract_psd_embedded_jpeg(buf: &[u8]) -> Option<String> {
    if buf.len() < 34 || &buf[0..4] != b"8BPS" {
        return None;
    }
    let color_mode_len = u32::from_be_bytes([buf[26], buf[27], buf[28], buf[29]]) as usize;
    let mut offset = 30 + color_mode_len;
    if offset + 4 > buf.len() {
        return None;
    }
    let image_res_len = u32::from_be_bytes([buf[offset], buf[offset + 1], buf[offset + 2], buf[offset + 3]]) as usize;
    offset += 4;
    let end_res = (offset + image_res_len).min(buf.len());

    while offset + 12 <= end_res {
        if &buf[offset..offset + 4] != b"8BIM" {
            break;
        }
        offset += 4;
        let res_id = u16::from_be_bytes([buf[offset], buf[offset + 1]]);
        offset += 2;

        let name_len = buf[offset] as usize;
        offset += 1 + name_len;
        if offset % 2 != 0 {
            offset += 1;
        }
        if offset + 4 > buf.len() {
            break;
        }
        let res_size = u32::from_be_bytes([buf[offset], buf[offset + 1], buf[offset + 2], buf[offset + 3]]) as usize;
        offset += 4;

        if (res_id == 1033 || res_id == 1036) && res_size > 28 {
            let jpeg_start = offset + 28;
            let jpeg_len = res_size - 28;
            if jpeg_start + jpeg_len <= buf.len() {
                let jpeg_buf = &buf[jpeg_start..jpeg_start + jpeg_len];
                if jpeg_buf.len() > 3 && jpeg_buf[0] == 0xFF && jpeg_buf[1] == 0xD8 {
                    let b64 = base64::engine::general_purpose::STANDARD.encode(jpeg_buf);
                    return Some(format!("data:image/jpeg;base64,{}", b64));
                }
            }
        }

        offset += res_size;
        if offset % 2 != 0 {
            offset += 1;
        }
    }
    None
}

pub fn parse_psd(file_path: &str) -> PsdParseResult {
    let Ok(bytes) = fs::read(file_path) else {
        return PsdParseResult {
            ok: false,
            error: Some("File not found".into()),
            width: 0,
            height: 0,
            color_mode: "RGB".into(),
            depth: 8,
            layers: vec![],
            composite_url: None,
            layer_count: 0,
            has_thumbnail: false,
        };
    };

    let embedded_thumb = extract_psd_embedded_jpeg(&bytes);

    match psd::Psd::from_bytes(&bytes) {
        Ok(psd_doc) => {
            let width = psd_doc.width();
            let height = psd_doc.height();
            let color_mode = format!("{:?}", psd_doc.color_mode());
            let depth = psd_doc.depth() as u16;

            let layers: Vec<PsdLayerItem> = psd_doc
                .layers()
                .iter()
                .enumerate()
                .map(|(idx, layer)| PsdLayerItem {
                    id: idx + 1,
                    name: layer.name().to_string(),
                    left: layer.layer_left(),
                    top: layer.layer_top(),
                    right: layer.layer_right(),
                    bottom: layer.layer_bottom(),
                    width: (layer.layer_right() - layer.layer_left()).max(0),
                    height: (layer.layer_bottom() - layer.layer_top()).max(0),
                    opacity: layer.opacity() as f32 / 255.0,
                    blend_mode: format!("{:?}", layer.blend_mode()),
                    is_hidden: !layer.visible(),
                    is_group: false,
                    children: None,
                })
                .collect();

            let composite_url = embedded_thumb.or_else(|| {
                let rgba = psd_doc.rgba();
                if rgba.is_empty() || width == 0 || height == 0 {
                    return None;
                }
                let img = image::RgbaImage::from_raw(width, height, rgba)?;
                let dyn_img = image::DynamicImage::ImageRgba8(img);
                let resized = if width > 1920 || height > 1920 {
                    dyn_img.thumbnail(1920, 1920)
                } else {
                    dyn_img
                };
                let mut cursor = std::io::Cursor::new(Vec::new());
                resized.write_to(&mut cursor, image::ImageFormat::WebP).ok()?;
                let b64 = base64::engine::general_purpose::STANDARD.encode(cursor.into_inner());
                Some(format!("data:image/webp;base64,{}", b64))
            });

            let layer_count = layers.len();
            let has_thumbnail = composite_url.is_some();

            PsdParseResult {
                ok: true,
                error: None,
                width,
                height,
                color_mode,
                depth,
                layers,
                composite_url,
                layer_count,
                has_thumbnail,
            }
        }
        Err(e) => PsdParseResult {
            ok: embedded_thumb.is_some(),
            error: if embedded_thumb.is_some() {
                None
            } else {
                Some(format!("PSD parse error: {:?}", e))
            },
            width: if bytes.len() > 22 {
                u32::from_be_bytes([bytes[18], bytes[19], bytes[20], bytes[21]])
            } else {
                0
            },
            height: if bytes.len() > 18 {
                u32::from_be_bytes([bytes[14], bytes[15], bytes[16], bytes[17]])
            } else {
                0
            },
            color_mode: "RGB".into(),
            depth: 8,
            layers: vec![],
            has_thumbnail: embedded_thumb.is_some(),
            composite_url: embedded_thumb,
            layer_count: 0,
        },
    }
}

pub fn read_prproj_xml(file_path: &str) -> Result<String, String> {
    let raw = fs::read(file_path).map_err(|e| e.to_string())?;
    if raw.len() >= 2 && raw[0] == 0x1f && raw[1] == 0x8b {
        let mut decoder = GzDecoder::new(&raw[..]);
        let mut xml = String::new();
        decoder.read_to_string(&mut xml).map_err(|e| e.to_string())?;
        Ok(xml)
    } else {
        Ok(String::from_utf8_lossy(&raw).into_owned())
    }
}

pub fn parse_prproj(file_path: &str) -> PremiereProjectParseResult {
    let project_name = Path::new(file_path)
        .file_stem()
        .map(|s| s.to_string_lossy().into_owned())
        .unwrap_or_else(|| "Untitled".into());

    let xml = match read_prproj_xml(file_path) {
        Ok(x) => x,
        Err(e) => {
            return PremiereProjectParseResult {
                ok: false,
                error: Some(e),
                project_name,
                sequences: vec![],
                assets: vec![],
            };
        }
    };

    let mut reader = Reader::from_str(&xml);
    reader.config_mut().trim_text(true);

    let mut assets: Vec<PremiereAssetItem> = Vec::new();
    let mut sequences: Vec<PremiereSequence> = Vec::new();
    let mut seen_paths = HashSet::new();
    let mut current_tag = String::new();
    let mut seq_idx = 0usize;
    let mut asset_idx = 0usize;

    let mut buf = Vec::new();
    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) => {
                current_tag = String::from_utf8_lossy(e.name().as_ref()).into_owned();
                if current_tag.eq_ignore_ascii_case("Sequence") {
                    seq_idx += 1;
                    let name = e
                        .attributes()
                        .flatten()
                        .find(|a| a.key.as_ref().eq_ignore_ascii_case(b"Name"))
                        .map(|a| String::from_utf8_lossy(&a.value).into_owned())
                        .unwrap_or_else(|| format!("Sequence {}", seq_idx));
                    sequences.push(PremiereSequence {
                        id: format!("seq-{}", seq_idx),
                        name,
                        duration_frames: 0,
                        duration_sec: 0.0,
                        timebase: 25.0,
                        width: 1920,
                        height: 1080,
                        video_tracks: vec![],
                        audio_tracks: vec![],
                        markers: vec![],
                    });
                }
            }
            Ok(Event::Text(e)) => {
                let txt = String::from_utf8_lossy(e.as_ref()).into_owned();
                if matches!(current_tag.as_str(), "FilePath" | "ActualMediaFilePath" | "pathurl") && !txt.trim().is_empty() {
                    let clean = txt.trim().trim_start_matches("file://localhost/").trim_start_matches("file:///").replace("%20", " ");
                    if seen_paths.insert(clean.clone()) {
                        asset_idx += 1;
                        let p = Path::new(&clean);
                        let exists = p.exists();
                        let file_size = if exists { fs::metadata(p).ok().map(|m| m.len()) } else { None };
                        let name = p.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_else(|| clean.clone());
                        assets.push(PremiereAssetItem {
                            id: format!("asset-{}", asset_idx),
                            name,
                            file_path: clean.clone(),
                            resolved_path: if exists { Some(clean) } else { None },
                            is_offline: !exists,
                            file_size,
                        });
                    }
                } else if current_tag.eq_ignore_ascii_case("Name") && !sequences.is_empty() && sequences.last().unwrap().name.starts_with("Sequence ") {
                    if let Some(last) = sequences.last_mut() {
                        if !txt.trim().is_empty() {
                            last.name = txt.trim().to_string();
                        }
                    }
                }
            }
            Ok(Event::Eof) => break,
            Err(_) => break,
            _ => {}
        }
        buf.clear();
    }

    PremiereProjectParseResult {
        ok: true,
        error: None,
        project_name,
        sequences,
        assets,
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubfolderPreflightItem {
    pub name: String,
    pub path: String,
    pub clip_count: usize,
    pub total_bytes: u64,
    pub has_prproj: bool,
    pub cameramen: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SubfoldersPreflightResult {
    pub ok: bool,
    pub folder_path: String,
    pub subfolders: Vec<SubfolderPreflightItem>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrprojGenerateResult {
    pub ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub prproj_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub xml_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub manifest_path: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub created_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub clip_count: Option<usize>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

fn is_video_ext(ext: &str) -> bool {
    matches!(
        ext.to_lowercase().as_str(),
        "mp4" | "mov" | "avi" | "mkv" | "mts" | "m2ts" | "mxf" | "wmv" | "flv" | "webm" | "m4v"
            | "mpg" | "mpeg" | "3gp" | "braw" | "r3d" | "ts" | "insv"
    )
}

pub fn get_subfolders_preflight(folder_path: &str) -> SubfoldersPreflightResult {
    let root = Path::new(folder_path);
    let Ok(entries) = fs::read_dir(root) else {
        return SubfoldersPreflightResult {
            ok: false,
            folder_path: folder_path.to_string(),
            subfolders: vec![],
            error: Some("Cannot read directory".into()),
        };
    };

    let dirs: Vec<PathBuf> = entries
        .filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.is_dir())
        .collect();

    let subfolders: Vec<SubfolderPreflightItem> = dirs
        .par_iter()
        .map(|dir| {
            let mut clip_count = 0usize;
            let mut total_bytes = 0u64;
            let mut has_prproj = false;
            let mut cams = HashSet::new();

            for entry in WalkDir::new(dir).into_iter().filter_map(|e| e.ok()) {
                let p = entry.path();
                if p.is_dir() {
                    if let Some(name) = p.file_name().and_then(|n| n.to_str()) {
                        let up = name.to_uppercase();
                        if up.starts_with("CAM") {
                            cams.insert(up);
                        }
                    }
                } else if let Some(ext) = p.extension().and_then(|e| e.to_str()) {
                    let lower = ext.to_lowercase();
                    if lower == "prproj" {
                        has_prproj = true;
                    } else if is_video_ext(&lower) {
                        clip_count += 1;
                        total_bytes += entry.metadata().map(|m| m.len()).unwrap_or(0);
                    }
                }
            }

            let mut cameramen: Vec<String> = cams.into_iter().collect();
            cameramen.sort();

            SubfolderPreflightItem {
                name: dir
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default(),
                path: dir.to_string_lossy().into_owned(),
                clip_count,
                total_bytes,
                has_prproj,
                cameramen,
            }
        })
        .collect();

    SubfoldersPreflightResult {
        ok: true,
        folder_path: folder_path.to_string(),
        subfolders,
        error: None,
    }
}

fn escape_xml(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

pub fn generate_premiere_project(
    folder_path: &str,
    project_name: Option<&str>,
    width: u32,
    height: u32,
    fps: u32,
    on_progress: impl Fn(&str, u8),
) -> PrprojGenerateResult {
    on_progress("Scanning video clips...", 15);
    let root = Path::new(folder_path);
    if !root.exists() {
        return PrprojGenerateResult {
            ok: false,
            prproj_path: None,
            xml_path: None,
            manifest_path: None,
            created_count: None,
            clip_count: None,
            error: Some("Folder does not exist".into()),
        };
    }

    let mut clips: Vec<PathBuf> = WalkDir::new(root)
        .into_iter()
        .filter_map(|e| e.ok())
        .map(|e| e.path().to_path_buf())
        .filter(|p| {
            p.is_file()
                && p.extension()
                    .and_then(|e| e.to_str())
                    .map(is_video_ext)
                    .unwrap_or(false)
        })
        .collect();
    clips.sort();

    on_progress("Building XMEML & .prproj timeline...", 55);
    let base_name = project_name
        .filter(|s| !s.trim().is_empty())
        .map(|s| s.to_string())
        .unwrap_or_else(|| {
            root.file_name()
                .map(|n| n.to_string_lossy().into_owned())
                .unwrap_or_else(|| "AFM_Project".into())
        });

    let mut clip_xml = String::new();
    let mut cursor_frame = 0i64;
    let default_clip_frames = (fps as i64) * 5;

    for (idx, clip) in clips.iter().enumerate() {
        let clip_name = clip
            .file_name()
            .map(|n| n.to_string_lossy().into_owned())
            .unwrap_or_default();
        let path_url = format!(
            "file://localhost/{}",
            clip.to_string_lossy().replace('\\', "/").replace(' ', "%20")
        );
        let end_frame = cursor_frame + default_clip_frames;
        clip_xml.push_str(&format!(
            "          <clipitem id=\"clipitem-{}\">\n            <name>{}</name>\n            <duration>{}</duration>\n            <start>{}</start>\n            <end>{}</end>\n            <in>0</in>\n            <out>{}</out>\n            <file id=\"file-{}\"><name>{}</name><pathurl>{}</pathurl></file>\n          </clipitem>\n",
            idx + 1,
            escape_xml(&clip_name),
            default_clip_frames,
            cursor_frame,
            end_frame,
            default_clip_frames,
            idx + 1,
            escape_xml(&clip_name),
            escape_xml(&path_url)
        ));
        cursor_frame = end_frame;
    }

    let xml_content = format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE xmeml>\n<xmeml version=\"4\">\n  <sequence id=\"sequence-1\">\n    <name>{}</name>\n    <duration>{}</duration>\n    <rate><timebase>{}</timebase><ntsc>FALSE</ntsc></rate>\n    <media>\n      <video>\n        <format><samplecharacteristics><width>{}</width><height>{}</height></samplecharacteristics></format>\n        <track>\n{}        </track>\n      </video>\n    </media>\n  </sequence>\n</xmeml>\n",
        escape_xml(&base_name),
        cursor_frame,
        fps,
        width,
        height,
        clip_xml
    );

    let xml_path = root.join(format!("{}.xml", base_name));
    if let Err(e) = fs::write(&xml_path, xml_content.as_bytes()) {
        return PrprojGenerateResult {
            ok: false,
            prproj_path: None,
            xml_path: None,
            manifest_path: None,
            created_count: None,
            clip_count: None,
            error: Some(e.to_string()),
        };
    }

    on_progress("Compressing .prproj archive...", 80);
    let prproj_path = root.join(format!("{}.prproj", base_name));
    let prproj_res = (|| -> std::io::Result<()> {
        let out_file = fs::File::create(&prproj_path)?;
        let mut encoder = GzEncoder::new(out_file, Compression::default());
        encoder.write_all(xml_content.as_bytes())?;
        encoder.finish()?;
        Ok(())
    })();

    if let Err(e) = prproj_res {
        return PrprojGenerateResult {
            ok: false,
            prproj_path: None,
            xml_path: Some(xml_path.to_string_lossy().into_owned()),
            manifest_path: None,
            created_count: None,
            clip_count: Some(clips.len()),
            error: Some(e.to_string()),
        };
    }

    on_progress("Writing relink manifest...", 95);
    let manifest_path = root.join(format!("{}.relink.json", base_name));
    let manifest: HashMap<&str, serde_json::Value> = [
        ("projectName", serde_json::json!(base_name)),
        ("clipCount", serde_json::json!(clips.len())),
        (
            "clips",
            serde_json::json!(clips
                .iter()
                .map(|p| p.to_string_lossy().into_owned())
                .collect::<Vec<_>>()),
        ),
    ]
    .into_iter()
    .collect();
    let _ = fs::write(
        &manifest_path,
        serde_json::to_string_pretty(&manifest).unwrap_or_default(),
    );

    on_progress("Done", 100);
    PrprojGenerateResult {
        ok: true,
        prproj_path: Some(prproj_path.to_string_lossy().into_owned()),
        xml_path: Some(xml_path.to_string_lossy().into_owned()),
        manifest_path: Some(manifest_path.to_string_lossy().into_owned()),
        created_count: Some(1),
        clip_count: Some(clips.len()),
        error: None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_prproj_generate_and_parse_roundtrip() {
        let tmp = std::env::temp_dir().join(format!("afm_prproj_test_{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&tmp).unwrap();
        let clip = tmp.join("CAM_A_001.mp4");
        fs::write(&clip, b"fake mp4").unwrap();

        let res = generate_premiere_project(
            &tmp.to_string_lossy(),
            Some("TestShoot"),
            1920,
            1080,
            25,
            |_, _| {},
        );
        assert!(res.ok);
        assert_eq!(res.clip_count, Some(1));
        let prproj = res.prproj_path.unwrap();
        assert!(Path::new(&prproj).exists());

        let parsed = parse_prproj(&prproj);
        assert!(parsed.ok);
        assert_eq!(parsed.project_name, "TestShoot");
        assert_eq!(parsed.sequences.len(), 1);

        let _ = fs::remove_dir_all(&tmp);
    }
}
