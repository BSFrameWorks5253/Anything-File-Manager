use std::io::{Read, Seek, SeekFrom};
use std::path::PathBuf;
use tauri::http::{header, Request, Response, StatusCode};

fn percent_decode(input: &str) -> String {
    let mut out = Vec::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(h), Some(l)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((h << 4) | l) as u8);
                i += 3;
                continue;
            }
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

fn parse_byte_range(range_header: &str, total_len: u64) -> Option<(u64, u64)> {
    let spec = range_header.strip_prefix("bytes=")?;
    let (start_str, end_str) = spec.split_once('-')?;
    if total_len == 0 {
        return None;
    }
    if start_str.is_empty() {
        let suffix: u64 = end_str.parse().ok()?;
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len - 1));
    }
    let start: u64 = start_str.parse().ok()?;
    let end: u64 = if end_str.is_empty() {
        total_len - 1
    } else {
        end_str.parse::<u64>().ok()?.min(total_len - 1)
    };
    if start > end || start >= total_len {
        return None;
    }
    Some((start, end))
}

pub fn handle_local_resource(req: Request<Vec<u8>>) -> Response<Vec<u8>> {
    let raw_path = percent_decode(req.uri().path().trim_start_matches('/'));
    if raw_path.contains('\0') {
        return Response::builder()
            .status(StatusCode::BAD_REQUEST)
            .body(vec![])
            .unwrap();
    }

    let path = PathBuf::from(&raw_path);
    let Ok(mut file) = std::fs::File::open(&path) else {
        return Response::builder()
            .status(StatusCode::NOT_FOUND)
            .body(vec![])
            .unwrap();
    };

    let total_len = file.metadata().map(|m| m.len()).unwrap_or(0);
    let mime = mime_guess::from_path(&path)
        .first_or_octet_stream()
        .to_string();

    if let Some(range_hdr) = req.headers().get(header::RANGE).and_then(|v| v.to_str().ok()) {
        if let Some((start, end)) = parse_byte_range(range_hdr, total_len) {
            let chunk_len = (end - start + 1).min(1024 * 1024); // Cap 1MB per range chunk
            let actual_end = start + chunk_len - 1;
            let mut buf = vec![0u8; chunk_len as usize];
            if file.seek(SeekFrom::Start(start)).is_ok() && file.read_exact(&mut buf).is_ok() {
                return Response::builder()
                    .status(StatusCode::PARTIAL_CONTENT)
                    .header(header::CONTENT_TYPE, mime)
                    .header(header::ACCEPT_RANGES, "bytes")
                    .header(
                        header::CONTENT_RANGE,
                        format!("bytes {}-{}/{}", start, actual_end, total_len),
                    )
                    .header(header::CONTENT_LENGTH, chunk_len.to_string())
                    .body(buf)
                    .unwrap();
            }
        }
    }

    let mut full = Vec::new();
    let _ = file.read_to_end(&mut full);
    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, mime)
        .header(header::ACCEPT_RANGES, "bytes")
        .header(header::CONTENT_LENGTH, full.len().to_string())
        .body(full)
        .unwrap()
}
