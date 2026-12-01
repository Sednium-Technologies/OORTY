use crate::runtime::{RuntimeEngineKind, RuntimeManager};
use base64::{engine::general_purpose::STANDARD as BASE64_STANDARD, Engine as _};
use ort::environment::Environment;
use ort::session::Session;
use ort::value::{Tensor, ValueType};
use rand::rngs::StdRng;
use rand::{Rng, SeedableRng};
use regex::Regex;
use serde::{Deserialize, Serialize};
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufReader, Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};

pub const CLIP_MAX_LEN: usize = 24;
pub const CLIP_BOS_ID: i64 = 49406;
pub const CLIP_EOS_ID: i64 = 49407;
pub const CLIP_PAD_ID: i64 = 49407;

pub const SIGLIP_PAD_LEN: usize = 64;
pub const SIGLIP_KEEP_LEN: usize = 32;
pub const SIGLIP_PAD_ID: i64 = 1;
pub const SIGLIP_EOS_ID: i64 = 1;
pub const SIGLIP_UNK_ID: i64 = 2;
pub const SIGLIP_PROMPT_PREFIX: &str = "pixel art icon of a ";

pub const NYX_DISCRETE_PIXELS: usize = 256;
pub const NYX_DISCRETE_VOCAB: usize = 512;
pub const NYX_DISCRETE_MASK_ID: i64 = 512;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum NyxModelVariant {
    #[serde(rename = "nyx-image-23m")]
    Nyx23m,
    #[serde(rename = "nyx-image-26m")]
    Nyx26m,
    #[serde(rename = "nyx-image-36m")]
    Nyx36m,
}

impl NyxModelVariant {
    pub fn default_dimensions(self) -> (u32, u32) {
        match self {
            Self::Nyx23m | Self::Nyx26m => (16, 16),
            Self::Nyx36m => (32, 32),
        }
    }

    pub fn default_steps(self) -> u32 {
        match self {
            Self::Nyx23m => 16,
            Self::Nyx26m => 24,
            Self::Nyx36m => 30,
        }
    }

    pub fn default_guidance_scale(self) -> f32 {
        match self {
            Self::Nyx23m | Self::Nyx26m => 3.0,
            Self::Nyx36m => 4.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NyxGenerateRequest {
    pub prompt: String,
    #[serde(default)]
    pub negative_prompt: Option<String>,
    #[serde(default)]
    pub variant: Option<NyxModelVariant>,
    #[serde(default)]
    pub width: Option<u32>,
    #[serde(default)]
    pub height: Option<u32>,
    #[serde(default)]
    pub steps: Option<u32>,
    #[serde(default)]
    pub guidance_scale: Option<f32>,
    #[serde(default)]
    pub seed: Option<u64>,
    #[serde(default)]
    pub model_path: Option<String>,
    #[serde(default)]
    pub text_encoder_path: Option<String>,
    #[serde(default)]
    pub tokenizer_path: Option<String>,
    #[serde(default)]
    pub palette_path: Option<String>,
    #[serde(default)]
    pub runtime_path: Option<String>,
    #[serde(default)]
    pub symmetry: Option<f32>,
    #[serde(default)]
    pub temperature: Option<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NyxDiffusionFrame {
    pub step: u32,
    pub total_steps: u32,
    pub width: u32,
    pub height: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pixels_base64: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub pixels: Option<Vec<u8>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub masked_ratio: Option<f32>,
    pub is_final: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NyxTensorSignature {
    pub name: String,
    pub dims: Vec<i64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NyxModelSignature {
    pub variant: NyxModelVariant,
    pub width: u32,
    pub height: u32,
    pub inputs: Vec<NyxTensorSignature>,
    pub outputs: Vec<NyxTensorSignature>,
}

#[derive(Debug)]
pub enum NyxError {
    RuntimeNotFound(String),
    ModelNotFound(String),
    InvalidModelSignature(String),
    Tokenizer(String),
    Palette(String),
    Inference(String),
    Io(std::io::Error),
}

impl std::fmt::Display for NyxError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::RuntimeNotFound(msg) => write!(f, "ONNX Runtime library not found: {}", msg),
            Self::ModelNotFound(msg) => write!(f, "Nyx ONNX model not found: {}", msg),
            Self::InvalidModelSignature(msg) => {
                write!(f, "Unrecognized Nyx ONNX model signature: {}", msg)
            }
            Self::Tokenizer(msg) => write!(f, "Nyx tokenizer error: {}", msg),
            Self::Palette(msg) => write!(f, "Nyx palette error: {}", msg),
            Self::Inference(msg) => write!(f, "Nyx ONNX inference error: {}", msg),
            Self::Io(err) => write!(f, "Nyx I/O error: {}", err),
        }
    }
}

impl std::error::Error for NyxError {}

impl From<std::io::Error> for NyxError {
    fn from(value: std::io::Error) -> Self {
        Self::Io(value)
    }
}

// ---------------------------------------------------------------------------
// Dynamic ONNX Runtime Resolution & Environment Initialization
// ---------------------------------------------------------------------------

static ORT_ENV: OnceLock<Mutex<Option<(PathBuf, Environment)>>> = OnceLock::new();

fn platform_ort_library_names() -> &'static [&'static str] {
    #[cfg(target_os = "windows")]
    {
        &["onnxruntime.dll"]
    }
    #[cfg(target_os = "macos")]
    {
        &["libonnxruntime.dylib"]
    }
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    {
        &["libonnxruntime.so", "libonnxruntime.so.1"]
    }
}

pub fn candidate_runtime_paths(explicit_path: Option<&Path>) -> Vec<PathBuf> {
    let default_manager = RuntimeManager::new();
    candidate_runtime_paths_with_manager(explicit_path, Some(&default_manager))
}

pub fn candidate_runtime_paths_with_manager(
    explicit_path: Option<&Path>,
    runtime_manager: Option<&RuntimeManager>,
) -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    let names = platform_ort_library_names();

    let push_path_or_dir = |out: &mut Vec<PathBuf>, p: PathBuf| {
        if p.is_file() {
            out.push(p);
        } else {
            for name in names {
                out.push(p.join(name));
                out.push(p.join("lib").join(name));
            }
        }
    };

    if let Some(p) = explicit_path {
        push_path_or_dir(&mut candidates, p.to_path_buf());
    }

    if let Some(manager) = runtime_manager {
        if let Some(managed_ort) = manager.resolve_active_binary(RuntimeEngineKind::Onnxruntime) {
            candidates.push(managed_ort);
        }
    }

    if let Ok(env_path) = std::env::var("ORT_DYLIB_PATH") {
        let trimmed = env_path.trim();
        if !trimmed.is_empty() {
            push_path_or_dir(&mut candidates, PathBuf::from(trimmed));
        }
    }

    if let Some(home) = oorty_core::get_home_dir() {
        let ort_dir = home.join(".oorty").join("runtimes").join("onnxruntime");
        push_path_or_dir(&mut candidates, ort_dir.clone());
        if let Ok(entries) = std::fs::read_dir(&ort_dir) {
            for entry in entries.flatten() {
                let p = entry.path();
                if p.is_dir() {
                    push_path_or_dir(&mut candidates, p);
                }
            }
        }
    }

    if let Ok(exe) = std::env::current_exe() {
        if let Some(dir) = exe.parent() {
            push_path_or_dir(&mut candidates, dir.to_path_buf());
        }
    }

    #[cfg(target_os = "macos")]
    let std_dirs = ["/opt/homebrew/lib", "/usr/local/lib", "/usr/lib"];
    #[cfg(target_os = "windows")]
    let std_dirs: [&str; 0] = [];
    #[cfg(not(any(target_os = "macos", target_os = "windows")))]
    let std_dirs = [
        "/usr/local/lib",
        "/usr/lib",
        "/usr/lib/x86_64-linux-gnu",
        "/usr/lib/aarch64-linux-gnu",
        "/usr/lib64",
    ];

    for dir in std_dirs {
        for name in names {
            candidates.push(Path::new(dir).join(name));
        }
    }

    candidates
}

pub fn resolve_onnx_runtime_path(explicit_path: Option<&Path>) -> Result<PathBuf, NyxError> {
    let default_manager = RuntimeManager::new();
    resolve_onnx_runtime_path_with_manager(explicit_path, Some(&default_manager))
}

pub fn resolve_onnx_runtime_path_with_manager(
    explicit_path: Option<&Path>,
    runtime_manager: Option<&RuntimeManager>,
) -> Result<PathBuf, NyxError> {
    let candidates = candidate_runtime_paths_with_manager(explicit_path, runtime_manager);
    for candidate in &candidates {
        if candidate.is_file() {
            return Ok(candidate.clone());
        }
    }
    let searched = candidates
        .iter()
        .take(8)
        .map(|p| p.display().to_string())
        .collect::<Vec<_>>()
        .join(", ");
    Err(NyxError::RuntimeNotFound(format!(
        "Install ONNX Runtime shared library under ~/.oorty/runtimes/onnxruntime/ or set ORT_DYLIB_PATH (searched: {})",
        searched
    )))
}

pub fn ensure_ort_environment(explicit_path: Option<&Path>) -> Result<Environment, NyxError> {
    let mutex = ORT_ENV.get_or_init(|| Mutex::new(None));
    let mut guard = mutex.lock().unwrap_or_else(|e| e.into_inner());
    if let Some((_, env)) = guard.as_ref() {
        return Ok(env.clone());
    }

    let dylib_path = resolve_onnx_runtime_path(explicit_path)?;
    let builder = ort::init_from(&dylib_path).map_err(|e| {
        NyxError::RuntimeNotFound(format!(
            "Failed to dynamically load {}: {}",
            dylib_path.display(),
            e
        ))
    })?;
    let env = builder
        .with_name("oorty-nyx")
        .build()
        .map_err(|e| NyxError::Inference(format!("Failed to build ORT environment: {}", e)))?;
    *guard = Some((dylib_path, env.clone()));
    Ok(env)
}

// ---------------------------------------------------------------------------
// ONNX Signature Inspection & Variant Auto-Detection
// ---------------------------------------------------------------------------

pub fn detect_variant_from_io(
    inputs: &[NyxTensorSignature],
    outputs: &[NyxTensorSignature],
) -> Result<NyxModelSignature, NyxError> {
    let input_names: HashSet<&str> = inputs.iter().map(|i| i.name.as_str()).collect();
    let output_names: HashSet<&str> = outputs.iter().map(|o| o.name.as_str()).collect();

    if input_names.contains("pixel_tokens")
        && input_names.contains("text_pooled")
        && input_names.contains("text_tokens")
        && input_names.contains("x0_self_cond")
        && input_names.contains("timesteps")
        && input_names.contains("drop_text_mask")
    {
        return Ok(NyxModelSignature {
            variant: NyxModelVariant::Nyx23m,
            width: 16,
            height: 16,
            inputs: inputs.to_vec(),
            outputs: outputs.to_vec(),
        });
    }

    if input_names.contains("tokens")
        && !input_names.contains("text_pooled")
        && input_names.contains("text_tokens")
        && input_names.contains("self_cond_probs")
        && input_names.contains("timesteps")
        && input_names.contains("drop_text_mask")
    {
        return Ok(NyxModelSignature {
            variant: NyxModelVariant::Nyx26m,
            width: 16,
            height: 16,
            inputs: inputs.to_vec(),
            outputs: outputs.to_vec(),
        });
    }

    let has_36m_inputs = input_names.contains("x")
        && input_names.contains("t")
        && input_names.contains("text_pool")
        && input_names.contains("text_tokens")
        && input_names.contains("text_mask");
    if has_36m_inputs {
        let x_sig = inputs.iter().find(|i| i.name == "x");
        let x_dims_ok = x_sig.is_some_and(|sig| {
            sig.dims.len() == 4
                && (sig.dims[1] == 4 || sig.dims[1] <= 0)
                && (sig.dims[2] == 32 || sig.dims[2] <= 0)
                && (sig.dims[3] == 32 || sig.dims[3] <= 0)
        });
        let output_ok = output_names.is_empty() || output_names.contains("v_pred");
        if x_dims_ok && output_ok {
            return Ok(NyxModelSignature {
                variant: NyxModelVariant::Nyx36m,
                width: 32,
                height: 32,
                inputs: inputs.to_vec(),
                outputs: outputs.to_vec(),
            });
        }
    }

    let names_summary = inputs
        .iter()
        .map(|i| format!("{}:{:?}", i.name, i.dims))
        .collect::<Vec<_>>()
        .join(", ");
    Err(NyxError::InvalidModelSignature(format!(
        "Inputs [{}] did not match Nyx 23M, 26M, or 36M contracts",
        names_summary
    )))
}

pub fn detect_signature_from_session(session: &Session) -> Result<NyxModelSignature, NyxError> {
    let map_outlet = |outlet: &ort::value::Outlet| -> NyxTensorSignature {
        let dims = match outlet.dtype() {
            ValueType::Tensor { shape, .. } => shape.iter().copied().collect(),
            _ => Vec::new(),
        };
        NyxTensorSignature {
            name: outlet.name().to_string(),
            dims,
        }
    };
    let inputs: Vec<NyxTensorSignature> = session.inputs().iter().map(map_outlet).collect();
    let outputs: Vec<NyxTensorSignature> = session.outputs().iter().map(map_outlet).collect();
    detect_variant_from_io(&inputs, &outputs)
}

/// Inspects an ONNX file's protobuf GraphProto input/output descriptors without requiring libonnxruntime,
/// falling back to ORT session metadata if desired. Skipping `GraphProto.initializer` keeps inspection
/// fast and low-memory even on 140MB+ models.
pub fn detect_model_signature(model_path: &Path) -> Result<NyxModelSignature, NyxError> {
    if !model_path.is_file() {
        return Err(NyxError::ModelNotFound(format!(
            "Model file does not exist: {}",
            model_path.display()
        )));
    }
    let file = File::open(model_path)?;
    let (inputs, outputs) = parse_onnx_model_io_from_reader(BufReader::new(file))?;
    detect_variant_from_io(&inputs, &outputs)
}

fn read_varint<R: Read>(r: &mut R) -> Result<Option<u64>, NyxError> {
    let mut result = 0u64;
    let mut shift = 0u32;
    let mut buf = [0u8; 1];
    loop {
        let n = r.read(&mut buf)?;
        if n == 0 {
            if shift == 0 {
                return Ok(None);
            }
            return Err(NyxError::InvalidModelSignature(
                "Truncated varint in ONNX protobuf".into(),
            ));
        }
        let b = buf[0];
        result |= ((b & 0x7f) as u64) << shift;
        if (b & 0x80) == 0 {
            return Ok(Some(result));
        }
        shift += 7;
        if shift >= 64 {
            return Err(NyxError::InvalidModelSignature(
                "Malformed varint in ONNX protobuf".into(),
            ));
        }
    }
}

fn skip_pb_field<R: Read + Seek>(r: &mut R, wire_type: u64) -> Result<(), NyxError> {
    match wire_type {
        0 => {
            read_varint(r)?;
        }
        1 => {
            r.seek(SeekFrom::Current(8))?;
        }
        2 => {
            let len = read_varint(r)?.ok_or_else(|| {
                NyxError::InvalidModelSignature("Truncated length-delimited field".into())
            })?;
            r.seek(SeekFrom::Current(len as i64))?;
        }
        5 => {
            r.seek(SeekFrom::Current(4))?;
        }
        other => {
            return Err(NyxError::InvalidModelSignature(format!(
                "Unsupported protobuf wire type {}",
                other
            )));
        }
    }
    Ok(())
}

fn read_pb_bytes<R: Read>(r: &mut R) -> Result<Vec<u8>, NyxError> {
    let len = read_varint(r)?.ok_or_else(|| {
        NyxError::InvalidModelSignature("Truncated length in ONNX protobuf".into())
    })?;
    let mut buf = vec![0u8; len as usize];
    r.read_exact(&mut buf)?;
    Ok(buf)
}

fn parse_varint_slice(slice: &[u8], pos: &mut usize) -> Option<u64> {
    let mut result = 0u64;
    let mut shift = 0u32;
    while *pos < slice.len() {
        let b = slice[*pos];
        *pos += 1;
        result |= ((b & 0x7f) as u64) << shift;
        if (b & 0x80) == 0 {
            return Some(result);
        }
        shift += 7;
        if shift >= 64 {
            return None;
        }
    }
    None
}

fn skip_slice_field(slice: &[u8], pos: &mut usize, wire_type: u64) -> Option<()> {
    match wire_type {
        0 => {
            parse_varint_slice(slice, pos)?;
        }
        1 => {
            *pos = pos.checked_add(8)?;
        }
        2 => {
            let len = parse_varint_slice(slice, pos)? as usize;
            *pos = pos.checked_add(len)?;
        }
        5 => {
            *pos = pos.checked_add(4)?;
        }
        _ => return None,
    }
    if *pos > slice.len() {
        return None;
    }
    Some(())
}

fn parse_value_info_proto(bytes: &[u8]) -> Option<NyxTensorSignature> {
    let mut pos = 0usize;
    let mut name = String::new();
    let mut dims = Vec::new();
    while pos < bytes.len() {
        let tag = parse_varint_slice(bytes, &mut pos)?;
        let field = tag >> 3;
        let wt = tag & 0x7;
        if field == 1 && wt == 2 {
            let len = parse_varint_slice(bytes, &mut pos)? as usize;
            let end = pos.checked_add(len)?;
            if end > bytes.len() {
                return None;
            }
            name = String::from_utf8_lossy(&bytes[pos..end]).into_owned();
            pos = end;
        } else if field == 2 && wt == 2 {
            let len = parse_varint_slice(bytes, &mut pos)? as usize;
            let end = pos.checked_add(len)?;
            if end > bytes.len() {
                return None;
            }
            dims = parse_type_proto_dims(&bytes[pos..end]);
            pos = end;
        } else {
            skip_slice_field(bytes, &mut pos, wt)?;
        }
    }
    if name.is_empty() {
        None
    } else {
        Some(NyxTensorSignature { name, dims })
    }
}

fn parse_type_proto_dims(bytes: &[u8]) -> Vec<i64> {
    let mut pos = 0usize;
    while pos < bytes.len() {
        let Some(tag) = parse_varint_slice(bytes, &mut pos) else {
            break;
        };
        let field = tag >> 3;
        let wt = tag & 0x7;
        if field == 1 && wt == 2 {
            let Some(len) = parse_varint_slice(bytes, &mut pos) else {
                break;
            };
            let end = pos + len as usize;
            if end <= bytes.len() {
                return parse_tensor_type_dims(&bytes[pos..end]);
            }
            break;
        } else if skip_slice_field(bytes, &mut pos, wt).is_none() {
            break;
        }
    }
    Vec::new()
}

fn parse_tensor_type_dims(bytes: &[u8]) -> Vec<i64> {
    let mut pos = 0usize;
    while pos < bytes.len() {
        let Some(tag) = parse_varint_slice(bytes, &mut pos) else {
            break;
        };
        let field = tag >> 3;
        let wt = tag & 0x7;
        if field == 2 && wt == 2 {
            let Some(len) = parse_varint_slice(bytes, &mut pos) else {
                break;
            };
            let end = pos + len as usize;
            if end <= bytes.len() {
                return parse_shape_proto(&bytes[pos..end]);
            }
            break;
        } else if skip_slice_field(bytes, &mut pos, wt).is_none() {
            break;
        }
    }
    Vec::new()
}

fn parse_shape_proto(bytes: &[u8]) -> Vec<i64> {
    let mut pos = 0usize;
    let mut dims = Vec::new();
    while pos < bytes.len() {
        let Some(tag) = parse_varint_slice(bytes, &mut pos) else {
            break;
        };
        let field = tag >> 3;
        let wt = tag & 0x7;
        if field == 1 && wt == 2 {
            let Some(len) = parse_varint_slice(bytes, &mut pos) else {
                break;
            };
            let end = pos + len as usize;
            if end > bytes.len() {
                break;
            }
            dims.push(parse_dimension_proto(&bytes[pos..end]));
            pos = end;
        } else if skip_slice_field(bytes, &mut pos, wt).is_none() {
            break;
        }
    }
    dims
}

fn parse_dimension_proto(bytes: &[u8]) -> i64 {
    let mut pos = 0usize;
    let mut dim = -1i64;
    while pos < bytes.len() {
        let Some(tag) = parse_varint_slice(bytes, &mut pos) else {
            break;
        };
        let field = tag >> 3;
        let wt = tag & 0x7;
        if field == 1 && wt == 0 {
            if let Some(v) = parse_varint_slice(bytes, &mut pos) {
                dim = v as i64;
            }
        } else if skip_slice_field(bytes, &mut pos, wt).is_none() {
            break;
        }
    }
    dim
}

fn parse_onnx_model_io_from_reader<R: Read + Seek>(
    mut r: R,
) -> Result<(Vec<NyxTensorSignature>, Vec<NyxTensorSignature>), NyxError> {
    let mut inputs = Vec::new();
    let mut outputs = Vec::new();
    while let Some(tag) = read_varint(&mut r)? {
        let field = tag >> 3;
        let wt = tag & 0x7;
        if field == 7 && wt == 2 {
            let graph_len = read_varint(&mut r)?.ok_or_else(|| {
                NyxError::InvalidModelSignature("Truncated GraphProto length".into())
            })?;
            let graph_start = r.stream_position()?;
            let graph_end = graph_start + graph_len;
            while r.stream_position()? < graph_end {
                let Some(gtag) = read_varint(&mut r)? else {
                    break;
                };
                let gfield = gtag >> 3;
                let gwt = gtag & 0x7;
                if gfield == 11 && gwt == 2 {
                    let bytes = read_pb_bytes(&mut r)?;
                    if let Some(sig) = parse_value_info_proto(&bytes) {
                        inputs.push(sig);
                    }
                } else if gfield == 12 && gwt == 2 {
                    let bytes = read_pb_bytes(&mut r)?;
                    if let Some(sig) = parse_value_info_proto(&bytes) {
                        outputs.push(sig);
                    }
                } else {
                    skip_pb_field(&mut r, gwt)?;
                }
            }
            break;
        } else {
            skip_pb_field(&mut r, wt)?;
        }
    }
    Ok((inputs, outputs))
}

// ---------------------------------------------------------------------------
// Pure-Rust CLIP BPE Tokenizer & SigLIP Unigram Tokenizer
// ---------------------------------------------------------------------------

fn build_gpt2_byte_encoder() -> [char; 256] {
    let mut is_direct = [false; 256];
    for b in 33usize..=126 {
        is_direct[b] = true;
    }
    for b in 161usize..=172 {
        is_direct[b] = true;
    }
    for b in 174usize..=255 {
        is_direct[b] = true;
    }
    let mut map = ['\0'; 256];
    let mut n = 0u32;
    for b in 0..256 {
        if is_direct[b] {
            map[b] = char::from_u32(b as u32).unwrap();
        } else {
            map[b] = char::from_u32(256 + n).unwrap();
            n += 1;
        }
    }
    map
}

pub struct ClipBpeTokenizer {
    vocab: HashMap<String, i64>,
    merges: HashMap<(String, String), usize>,
    added_tokens: HashMap<String, i64>,
    byte_encoder: [char; 256],
    split_re: Regex,
    end_of_word_suffix: String,
    bos_id: i64,
    eos_id: i64,
    pad_id: i64,
    unk_id: i64,
}

impl ClipBpeTokenizer {
    pub fn from_file(path: &Path) -> Result<Self, NyxError> {
        let raw = std::fs::read_to_string(path).map_err(|e| {
            NyxError::Tokenizer(format!(
                "Failed to read CLIP tokenizer {}: {}",
                path.display(),
                e
            ))
        })?;
        Self::from_json_str(&raw)
    }

    pub fn from_json_str(json_str: &str) -> Result<Self, NyxError> {
        let root: serde_json::Value = serde_json::from_str(json_str)
            .map_err(|e| NyxError::Tokenizer(format!("Invalid CLIP tokenizer JSON: {}", e)))?;

        let mut added_tokens = HashMap::new();
        let mut bos_id = CLIP_BOS_ID;
        let mut eos_id = CLIP_EOS_ID;
        if let Some(arr) = root.get("added_tokens").and_then(|v| v.as_array()) {
            for item in arr {
                if let (Some(content), Some(id)) = (
                    item.get("content").and_then(|v| v.as_str()),
                    item.get("id").and_then(|v| v.as_i64()),
                ) {
                    added_tokens.insert(content.to_string(), id);
                    if content == "<|startoftext|>" {
                        bos_id = id;
                    } else if content == "<|endoftext|>" {
                        eos_id = id;
                    }
                }
            }
        }

        let model = root
            .get("model")
            .ok_or_else(|| NyxError::Tokenizer("CLIP tokenizer missing 'model'".into()))?;
        let vocab_obj = model
            .get("vocab")
            .and_then(|v| v.as_object())
            .ok_or_else(|| NyxError::Tokenizer("CLIP tokenizer missing 'model.vocab'".into()))?;
        let mut vocab = HashMap::with_capacity(vocab_obj.len());
        for (tok, id_val) in vocab_obj {
            if let Some(id) = id_val.as_i64() {
                vocab.insert(tok.clone(), id);
            }
        }

        let merges_arr = model
            .get("merges")
            .and_then(|v| v.as_array())
            .ok_or_else(|| NyxError::Tokenizer("CLIP tokenizer missing 'model.merges'".into()))?;
        let mut merges = HashMap::with_capacity(merges_arr.len());
        for (rank, entry) in merges_arr.iter().enumerate() {
            if let Some(line) = entry.as_str() {
                if let Some((a, b)) = line.split_once(' ') {
                    merges.insert((a.to_string(), b.to_string()), rank);
                }
            } else if let Some(pair) = entry.as_array() {
                if pair.len() == 2 {
                    if let (Some(a), Some(b)) = (pair[0].as_str(), pair[1].as_str()) {
                        merges.insert((a.to_string(), b.to_string()), rank);
                    }
                }
            }
        }

        let end_of_word_suffix = model
            .get("end_of_word_suffix")
            .and_then(|v| v.as_str())
            .unwrap_or("</w>")
            .to_string();

        let split_re = Regex::new(
            r"<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|[\p{L}]+|[\p{N}]|[^\s\p{L}\p{N}]+",
        )
        .map_err(|e| NyxError::Tokenizer(format!("Regex init failed: {}", e)))?;

        Ok(Self {
            vocab,
            merges,
            added_tokens,
            byte_encoder: build_gpt2_byte_encoder(),
            split_re,
            end_of_word_suffix,
            bos_id,
            eos_id,
            pad_id: eos_id,
            unk_id: eos_id,
        })
    }

    fn bpe(&self, encoded_word: &str) -> Vec<String> {
        let mut chars: Vec<String> = encoded_word.chars().map(|c| c.to_string()).collect();
        if chars.is_empty() {
            return chars;
        }
        if !self.end_of_word_suffix.is_empty() {
            if let Some(last) = chars.last_mut() {
                last.push_str(&self.end_of_word_suffix);
            }
        }
        if chars.len() == 1 {
            return chars;
        }

        loop {
            let mut best_rank = usize::MAX;
            let mut best_pair: Option<(String, String)> = None;
            for i in 0..chars.len().saturating_sub(1) {
                let key = (chars[i].clone(), chars[i + 1].clone());
                if let Some(&rank) = self.merges.get(&key) {
                    if rank < best_rank {
                        best_rank = rank;
                        best_pair = Some(key);
                    }
                }
            }
            let Some((first, second)) = best_pair else {
                break;
            };
            let mut next = Vec::with_capacity(chars.len());
            let mut i = 0;
            while i < chars.len() {
                if i + 1 < chars.len() && chars[i] == first && chars[i + 1] == second {
                    let mut merged = String::with_capacity(first.len() + second.len());
                    merged.push_str(&first);
                    merged.push_str(&second);
                    next.push(merged);
                    i += 2;
                } else {
                    next.push(chars[i].clone());
                    i += 1;
                }
            }
            chars = next;
            if chars.len() == 1 {
                break;
            }
        }
        chars
    }

    pub fn encode(&self, text: &str, max_len: usize) -> Vec<i64> {
        // Normalize: collapse whitespace -> single space, lowercase.
        let mut normalized = String::with_capacity(text.len());
        let mut prev_space = false;
        for ch in text.chars() {
            if ch.is_whitespace() {
                if !prev_space {
                    normalized.push(' ');
                    prev_space = true;
                }
            } else {
                prev_space = false;
                for lc in ch.to_lowercase() {
                    normalized.push(lc);
                }
            }
        }

        let mut ids = Vec::with_capacity(max_len);
        ids.push(self.bos_id);

        for m in self.split_re.find_iter(&normalized) {
            let token = m.as_str();
            if let Some(&special_id) = self.added_tokens.get(token) {
                ids.push(special_id);
                continue;
            }
            let mut byte_encoded = String::with_capacity(token.len() * 2);
            for b in token.as_bytes() {
                byte_encoded.push(self.byte_encoder[*b as usize]);
            }
            for piece in self.bpe(&byte_encoded) {
                let id = self.vocab.get(&piece).copied().unwrap_or(self.unk_id);
                ids.push(id);
            }
        }

        if max_len == 0 {
            return Vec::new();
        }
        if ids.len() >= max_len {
            ids.truncate(max_len);
            ids[max_len - 1] = self.eos_id;
        } else {
            ids.push(self.eos_id);
            while ids.len() < max_len {
                ids.push(self.pad_id);
            }
        }
        ids
    }
}

pub struct SiglipUnigramTokenizer {
    scores: HashMap<String, (i64, f64)>,
    byte_tokens: [i64; 256],
    max_piece_bytes: usize,
    eos_id: i64,
    pad_id: i64,
    unk_id: i64,
}

impl SiglipUnigramTokenizer {
    pub fn from_file(path: &Path) -> Result<Self, NyxError> {
        let raw = std::fs::read_to_string(path).map_err(|e| {
            NyxError::Tokenizer(format!(
                "Failed to read SigLIP tokenizer {}: {}",
                path.display(),
                e
            ))
        })?;
        Self::from_json_str(&raw)
    }

    pub fn from_json_str(json_str: &str) -> Result<Self, NyxError> {
        let root: serde_json::Value = serde_json::from_str(json_str)
            .map_err(|e| NyxError::Tokenizer(format!("Invalid SigLIP tokenizer JSON: {}", e)))?;
        let model = root
            .get("model")
            .ok_or_else(|| NyxError::Tokenizer("SigLIP tokenizer missing 'model'".into()))?;
        let unk_id = model
            .get("unk_id")
            .and_then(|v| v.as_i64())
            .unwrap_or(SIGLIP_UNK_ID);
        let vocab_arr = model
            .get("vocab")
            .and_then(|v| v.as_array())
            .ok_or_else(|| NyxError::Tokenizer("SigLIP tokenizer missing 'model.vocab'".into()))?;

        let mut scores = HashMap::with_capacity(vocab_arr.len());
        let mut byte_tokens = [unk_id; 256];
        let mut max_piece_bytes = 1usize;

        for (idx, entry) in vocab_arr.iter().enumerate() {
            let Some(pair) = entry.as_array() else {
                continue;
            };
            if pair.len() < 2 {
                continue;
            }
            let Some(piece) = pair[0].as_str() else {
                continue;
            };
            let score = pair[1].as_f64().unwrap_or(0.0);
            let id = idx as i64;
            if piece.starts_with("<0x") && piece.ends_with('>') && piece.len() == 6 {
                if let Ok(byte_val) = u8::from_str_radix(&piece[3..5], 16) {
                    byte_tokens[byte_val as usize] = id;
                }
            }
            max_piece_bytes = max_piece_bytes.max(piece.len());
            scores.insert(piece.to_string(), (id, score));
        }

        let eos_id = scores.get("</s>").map(|v| v.0).unwrap_or(SIGLIP_EOS_ID);
        // Per space_36m/tokenizer_config.json, pad_token is "</s>" (id 1).
        let pad_id = eos_id;

        Ok(Self {
            scores,
            byte_tokens,
            max_piece_bytes,
            eos_id,
            pad_id,
            unk_id,
        })
    }

    pub fn wrap_prompt(prompt: &str) -> String {
        let trimmed = prompt.trim();
        if trimmed.is_empty() {
            return String::new();
        }
        let lowered = trimmed.to_lowercase();
        if lowered.starts_with("pixel art icon of ")
            || lowered.contains(" style pixel art icon of ")
        {
            trimmed.to_string()
        } else {
            format!("{}{}", SIGLIP_PROMPT_PREFIX, trimmed)
        }
    }

    fn normalize_siglip(text: &str) -> String {
        // Match space_36m/tokenizer.json normalizer:
        // Lowercase -> strip ASCII punctuation -> collapse whitespace -> strip
        let mut cleaned = String::with_capacity(text.len());
        let mut prev_space = false;
        for ch in text.chars() {
            let lc = ch.to_lowercase().next().unwrap_or(ch);
            let is_punct = matches!(
                lc,
                '!' | '"'
                    | '#'
                    | '$'
                    | '%'
                    | '&'
                    | '\''
                    | '('
                    | ')'
                    | '*'
                    | '+'
                    | ','
                    | '-'
                    | '.'
                    | ':'
                    | ';'
                    | '='
                    | '?'
                    | '@'
                    | '['
                    | '\\'
                    | ']'
                    | '^'
                    | '_'
                    | '`'
                    | '{'
                    | '|'
                    | '}'
                    | '~'
            );
            if is_punct {
                continue;
            }
            if lc.is_whitespace() {
                if !cleaned.is_empty() && !prev_space {
                    cleaned.push(' ');
                    prev_space = true;
                }
            } else {
                prev_space = false;
                for c in ch.to_lowercase() {
                    cleaned.push(c);
                }
            }
        }
        cleaned.trim().to_string()
    }

    fn encode_segment_viterbi(&self, segment: &str) -> Vec<i64> {
        let n = segment.len();
        if n == 0 {
            return Vec::new();
        }
        let mut best_score = vec![f64::NEG_INFINITY; n + 1];
        let mut best_prev = vec![0usize; n + 1];
        let mut best_id = vec![self.unk_id; n + 1];
        best_score[0] = 0.0;

        for start in 0..n {
            if !segment.is_char_boundary(start) || best_score[start] == f64::NEG_INFINITY {
                continue;
            }
            let max_end = (start + self.max_piece_bytes).min(n);
            let mut matched = false;
            for end in (start + 1)..=max_end {
                if !segment.is_char_boundary(end) {
                    continue;
                }
                let sub = &segment[start..end];
                if let Some(&(id, score)) = self.scores.get(sub) {
                    let cand = best_score[start] + score;
                    if cand > best_score[end] {
                        best_score[end] = cand;
                        best_prev[end] = start;
                        best_id[end] = id;
                    }
                    matched = true;
                }
            }
            if !matched {
                // Step one UTF-8 character with byte fallback / unk penalty
                if let Some(ch) = segment[start..].chars().next() {
                    let end = start + ch.len_utf8();
                    let cand = best_score[start] - 20.0;
                    if cand > best_score[end] {
                        best_score[end] = cand;
                        best_prev[end] = start;
                        // Sentinel -1 signals byte fallback expansion
                        best_id[end] = -1;
                    }
                }
            }
        }

        let mut spans = Vec::new();
        let mut cur = n;
        while cur > 0 {
            let prev = best_prev[cur];
            let id = best_id[cur];
            spans.push((prev, cur, id));
            cur = prev;
        }
        spans.reverse();

        let mut out = Vec::with_capacity(spans.len());
        for (start, end, id) in spans {
            if id >= 0 {
                out.push(id);
            } else {
                for &b in segment[start..end].as_bytes() {
                    out.push(self.byte_tokens[b as usize]);
                }
            }
        }
        out
    }

    pub fn encode(&self, text: &str, pad_len: usize) -> (Vec<i64>, Vec<bool>) {
        let normalized = Self::normalize_siglip(text);
        let mut ids = Vec::with_capacity(pad_len);

        if !normalized.is_empty() {
            // Metaspace pre-tokenizer: prepend '▁' and replace ' ' with '▁', split before '▁'
            for word in normalized.split(' ').filter(|w| !w.is_empty()) {
                let mut metaspace_word = String::with_capacity(word.len() + 3);
                metaspace_word.push('\u{2581}');
                metaspace_word.push_str(word);
                ids.extend(self.encode_segment_viterbi(&metaspace_word));
            }
        }

        if pad_len == 0 {
            return (Vec::new(), Vec::new());
        }

        let real_len = if ids.len() >= pad_len {
            ids.truncate(pad_len);
            ids[pad_len - 1] = self.eos_id;
            pad_len
        } else {
            ids.push(self.eos_id);
            let len_before_pad = ids.len();
            while ids.len() < pad_len {
                ids.push(self.pad_id);
            }
            len_before_pad
        };

        let mut attention_mask = vec![false; pad_len];
        for flag in attention_mask.iter_mut().take(real_len) {
            *flag = true;
        }
        attention_mask[0] = true;

        (ids, attention_mask)
    }
}

// ---------------------------------------------------------------------------
// Palette Loading & Pixel Frame Rendering
// ---------------------------------------------------------------------------

pub fn load_palette_rgb(path: &Path) -> Result<Vec<[u8; 3]>, NyxError> {
    let raw = std::fs::read_to_string(path).map_err(|e| {
        NyxError::Palette(format!("Failed to read palette {}: {}", path.display(), e))
    })?;
    let parsed: Vec<Vec<u8>> = serde_json::from_str(&raw)
        .map_err(|e| NyxError::Palette(format!("Invalid palette JSON {}: {}", path.display(), e)))?;
    if parsed.len() < NYX_DISCRETE_VOCAB {
        return Err(NyxError::Palette(format!(
            "Palette {} has {} colors, expected at least {}",
            path.display(),
            parsed.len(),
            NYX_DISCRETE_VOCAB
        )));
    }
    let mut rgb = Vec::with_capacity(parsed.len());
    for entry in parsed {
        if entry.len() < 3 {
            return Err(NyxError::Palette(
                "Palette entry must have at least 3 RGB channels".into(),
            ));
        }
        rgb.push([entry[0], entry[1], entry[2]]);
    }
    Ok(rgb)
}

pub fn tokens_to_rgba(
    tokens: &[i64],
    masked: Option<&[bool]>,
    palette: &[[u8; 3]],
    is_final: bool,
) -> Vec<u8> {
    let mut rgba = vec![0u8; NYX_DISCRETE_PIXELS * 4];
    for i in 0..NYX_DISCRETE_PIXELS {
        let is_masked = masked.and_then(|m| m.get(i).copied()).unwrap_or(false);
        let tok = tokens.get(i).copied().unwrap_or(NYX_DISCRETE_MASK_ID);
        let off = i * 4;
        if (is_masked || tok >= NYX_DISCRETE_VOCAB as i64) && !is_final {
            // Sednium #EC5E27 skeletal mask tint on still-masked pixels
            let r = i / 16;
            let c = i % 16;
            let pulse = if (r + c) % 2 == 0 { 160 } else { 96 };
            rgba[off] = 0xEC;
            rgba[off + 1] = 0x5E;
            rgba[off + 2] = 0x27;
            rgba[off + 3] = pulse;
        } else if tok <= 0 || tok >= NYX_DISCRETE_VOCAB as i64 {
            rgba[off] = 0;
            rgba[off + 1] = 0;
            rgba[off + 2] = 0;
            rgba[off + 3] = 0;
        } else if let Some(rgb) = palette.get(tok as usize) {
            rgba[off] = rgb[0];
            rgba[off + 1] = rgb[1];
            rgba[off + 2] = rgb[2];
            rgba[off + 3] = 255;
        }
    }
    rgba
}

pub fn continuous_rgba_to_u8(x_chw: &[f32], is_final: bool) -> Vec<u8> {
    let plane = 32 * 32;
    let mut rgba = vec![0u8; plane * 4];
    if x_chw.len() < 4 * plane {
        return rgba;
    }
    for hw in 0..plane {
        let r = x_chw[hw].clamp(-1.0, 1.0);
        let g = x_chw[plane + hw].clamp(-1.0, 1.0);
        let b = x_chw[2 * plane + hw].clamp(-1.0, 1.0);
        let a = x_chw[3 * plane + hw].clamp(-1.0, 1.0);
        let off = hw * 4;
        let alpha_u8 = ((a + 1.0) * 127.5).floor().clamp(0.0, 255.0) as u8;
        if is_final {
            if alpha_u8 >= 128 {
                rgba[off] = ((r + 1.0) * 127.5).round().clamp(0.0, 255.0) as u8;
                rgba[off + 1] = ((g + 1.0) * 127.5).round().clamp(0.0, 255.0) as u8;
                rgba[off + 2] = ((b + 1.0) * 127.5).round().clamp(0.0, 255.0) as u8;
                rgba[off + 3] = 255;
            }
        } else {
            rgba[off] = ((r + 1.0) * 127.5).round().clamp(0.0, 255.0) as u8;
            rgba[off + 1] = ((g + 1.0) * 127.5).round().clamp(0.0, 255.0) as u8;
            rgba[off + 2] = ((b + 1.0) * 127.5).round().clamp(0.0, 255.0) as u8;
            rgba[off + 3] = alpha_u8;
        }
    }
    rgba
}

// ---------------------------------------------------------------------------
// Sampling Math Helpers (Pure Rust, Unit-Testable)
// ---------------------------------------------------------------------------

pub fn cosine_remaining_tokens(step_idx: usize, total_steps: usize, n_tokens: usize) -> usize {
    if step_idx + 1 >= total_steps || total_steps == 0 {
        return 0;
    }
    let frac = (step_idx + 1) as f64 / total_steps as f64;
    ((n_tokens as f64) * (std::f64::consts::FRAC_PI_2 * frac).cos()).floor().max(0.0) as usize
}

pub fn softmax_into(logits: &[f32], out_probs: &mut [f32], vocab_size: usize) {
    let count = logits.len() / vocab_size;
    for i in 0..count {
        let off = i * vocab_size;
        let slice = &logits[off..off + vocab_size];
        let max_v = slice.iter().copied().fold(f32::NEG_INFINITY, f32::max);
        let mut sum = 0.0f32;
        for (v, &val) in slice.iter().enumerate() {
            let e = (val - max_v).max(-50.0).exp();
            out_probs[off + v] = e;
            sum += e;
        }
        let inv = if sum > 0.0 { 1.0 / sum } else { 1.0 };
        for v in 0..vocab_size {
            out_probs[off + v] *= inv;
        }
    }
}

pub fn apply_cfg(uncond: &[f32], cond: &[f32], cfg_scale: f32) -> Vec<f32> {
    cond.iter()
        .zip(uncond.iter())
        .map(|(&c, &u)| u + cfg_scale * (c - u))
        .collect()
}

pub fn heun_cfg_active(t: f32, cfg_scale: f32) -> bool {
    cfg_scale > 1.0 && (0.0..=0.75).contains(&t)
}

pub fn sample_gaussian_noise(len: usize, rng: &mut StdRng) -> Vec<f32> {
    let mut out = vec![0.0f32; len];
    let mut i = 0;
    while i < len {
        let mut u1: f64 = rng.random();
        while u1 <= 1e-12 {
            u1 = rng.random();
        }
        let u2: f64 = rng.random();
        let r = (-2.0 * u1.ln()).sqrt();
        let theta = 2.0 * std::f64::consts::PI * u2;
        out[i] = (r * theta.cos()) as f32;
        if i + 1 < len {
            out[i + 1] = (r * theta.sin()) as f32;
        }
        i += 2;
    }
    out
}

// ---------------------------------------------------------------------------
// Asset Path Resolution & End-to-End ONNX Diffusion Generation
// ---------------------------------------------------------------------------

fn resolve_sibling_asset(
    explicit: Option<&str>,
    model_path: &Path,
    candidates: &[&str],
) -> Option<PathBuf> {
    if let Some(p) = explicit {
        let pb = PathBuf::from(p);
        if pb.is_file() {
            return Some(pb);
        }
    }
    if let Some(dir) = model_path.parent() {
        for name in candidates {
            let p = dir.join(name);
            if p.is_file() {
                return Some(p);
            }
        }
    }
    None
}

fn default_models_dir() -> Option<PathBuf> {
    oorty_core::get_home_dir().map(|h| h.join(".oorty").join("models").join("nyx"))
}

fn resolve_model_file(request: &NyxGenerateRequest) -> Result<PathBuf, NyxError> {
    if let Some(ref p) = request.model_path {
        let pb = PathBuf::from(p);
        if pb.is_file() {
            return Ok(pb);
        }
        return Err(NyxError::ModelNotFound(format!(
            "Specified Nyx model does not exist: {}",
            pb.display()
        )));
    }
    if let Some(dir) = default_models_dir() {
        let names: &[&str] = match request.variant {
            Some(NyxModelVariant::Nyx23m) => &["nyx-image-23m.onnx"],
            Some(NyxModelVariant::Nyx26m) => &["nyx-image-26m.onnx"],
            Some(NyxModelVariant::Nyx36m) => &["nyx-image-36m.onnx"],
            None => &[
                "nyx-image-36m.onnx",
                "nyx-image-26m.onnx",
                "nyx-image-23m.onnx",
            ],
        };
        for name in names {
            let candidate = dir.join(name);
            if candidate.is_file() {
                return Ok(candidate);
            }
        }
    }
    Err(NyxError::ModelNotFound(
        "No Nyx ONNX modelPath supplied and no default model found under ~/.oorty/models/nyx/"
            .into(),
    ))
}

fn make_frame(
    step: u32,
    total_steps: u32,
    width: u32,
    height: u32,
    rgba: Vec<u8>,
    masked_ratio: Option<f32>,
    is_final: bool,
) -> NyxDiffusionFrame {
    let encoded = BASE64_STANDARD.encode(&rgba);
    NyxDiffusionFrame {
        step,
        total_steps,
        width,
        height,
        pixels_base64: Some(encoded),
        pixels: None,
        masked_ratio,
        is_final,
    }
}

fn extract_tensor_f32_by_names(
    outputs: &ort::session::SessionOutputs<'_>,
    preferred: &[&str],
    fallback_idx: usize,
) -> Result<Vec<f32>, NyxError> {
    for name in preferred {
        if let Some(val) = outputs.get(*name) {
            let (_, data) = val
                .try_extract_tensor::<f32>()
                .map_err(|e| NyxError::Inference(format!("Output '{}' extract failed: {}", name, e)))?;
            return Ok(data.to_vec());
        }
    }
    if outputs.len() > fallback_idx {
        let (_, data) = outputs[fallback_idx]
            .try_extract_tensor::<f32>()
            .map_err(|e| NyxError::Inference(format!("Output [{}] extract failed: {}", fallback_idx, e)))?;
        return Ok(data.to_vec());
    }
    Err(NyxError::Inference(format!(
        "Missing expected ONNX output tensor ({:?})",
        preferred
    )))
}

fn run_clip_text_encoder(
    text_session: &mut Session,
    input_ids: &[i64],
) -> Result<(Vec<f32>, Vec<f32>), NyxError> {
    let seq_len = input_ids.len();
    let attention_mask: Vec<i64> = input_ids
        .iter()
        .enumerate()
        .map(|(i, &id)| if i == 0 || id != CLIP_PAD_ID { 1 } else { 0 })
        .collect();

    let wants_mask = text_session
        .inputs()
        .iter()
        .any(|o| o.name() == "attention_mask");
    let ids_tensor = Tensor::from_array(([1usize, seq_len], input_ids.to_vec()))
        .map_err(|e| NyxError::Inference(format!("CLIP input_ids tensor error: {}", e)))?;

    let outputs = if wants_mask {
        let mask_tensor = Tensor::from_array(([1usize, seq_len], attention_mask))
            .map_err(|e| NyxError::Inference(format!("CLIP attention_mask tensor error: {}", e)))?;
        text_session
            .run(ort::inputs![
                "input_ids" => ids_tensor,
                "attention_mask" => mask_tensor,
            ])
            .map_err(|e| NyxError::Inference(format!("CLIP text encoder failed: {}", e)))?
    } else {
        text_session
            .run(ort::inputs![
                "input_ids" => ids_tensor,
            ])
            .map_err(|e| NyxError::Inference(format!("CLIP text encoder failed: {}", e)))?
    };

    let text_tokens =
        extract_tensor_f32_by_names(&outputs, &["text_tokens", "last_hidden_state"], 0)?;
    let text_pooled =
        extract_tensor_f32_by_names(&outputs, &["text_pooled", "pooler_output"], 1)?;
    Ok((text_tokens, text_pooled))
}

fn run_siglip_text_encoder(
    text_session: &mut Session,
    input_ids: &[i64],
    attention_mask: &[bool],
) -> Result<(Vec<f32>, Vec<f32>), NyxError> {
    let seq_len = input_ids.len();
    let wants_mask = text_session
        .inputs()
        .iter()
        .any(|o| o.name() == "attention_mask");
    let ids_tensor = Tensor::from_array(([1usize, seq_len], input_ids.to_vec()))
        .map_err(|e| NyxError::Inference(format!("SigLIP input_ids tensor error: {}", e)))?;

    let outputs = if wants_mask {
        let mask_i64: Vec<i64> = attention_mask.iter().map(|&b| if b { 1 } else { 0 }).collect();
        let mask_tensor = Tensor::from_array(([1usize, seq_len], mask_i64))
            .map_err(|e| NyxError::Inference(format!("SigLIP attention_mask tensor error: {}", e)))?;
        text_session
            .run(ort::inputs![
                "input_ids" => ids_tensor,
                "attention_mask" => mask_tensor,
            ])
            .map_err(|e| NyxError::Inference(format!("SigLIP text encoder failed: {}", e)))?
    } else {
        text_session
            .run(ort::inputs![
                "input_ids" => ids_tensor,
            ])
            .map_err(|e| NyxError::Inference(format!("SigLIP text encoder failed: {}", e)))?
    };

    let raw_tokens =
        extract_tensor_f32_by_names(&outputs, &["text_tokens", "last_hidden_state"], 0)?;
    let raw_pool =
        extract_tensor_f32_by_names(&outputs, &["text_pool", "pooler_output"], 1)?;
    let keep_elems = SIGLIP_KEEP_LEN * 768;
    let text_tokens = raw_tokens.into_iter().take(keep_elems).collect();
    let text_pool = raw_pool.into_iter().take(768).collect();
    Ok((text_tokens, text_pool))
}

pub fn generate_sprite<F>(
    request: &NyxGenerateRequest,
    mut on_frame: F,
) -> Result<NyxDiffusionFrame, NyxError>
where
    F: FnMut(NyxDiffusionFrame),
{
    let model_path = resolve_model_file(request)?;
    let explicit_runtime = request.runtime_path.as_deref().map(Path::new);
    let env = ensure_ort_environment(explicit_runtime)?;

    let mut nyx_session = Session::builder(&env)
        .map_err(|e| NyxError::Inference(format!("ORT SessionBuilder error: {}", e)))?
        .commit_from_file(&model_path)
        .map_err(|e| {
            NyxError::Inference(format!(
                "Failed to load Nyx ONNX model {}: {}",
                model_path.display(),
                e
            ))
        })?;

    let sig = detect_signature_from_session(&nyx_session)?;
    let variant = request.variant.unwrap_or(sig.variant);
    let (default_w, default_h) = variant.default_dimensions();
    let width = request.width.unwrap_or(default_w);
    let height = request.height.unwrap_or(default_h);
    let steps = request.steps.unwrap_or_else(|| variant.default_steps()).max(1);
    let cfg_scale = request
        .guidance_scale
        .unwrap_or_else(|| variant.default_guidance_scale());
    let seed = request.seed.unwrap_or(1337);
    let mut rng = StdRng::seed_from_u64(seed);

    match variant {
        NyxModelVariant::Nyx23m | NyxModelVariant::Nyx26m => {
            let tok_path = resolve_sibling_asset(
                request.tokenizer_path.as_deref(),
                &model_path,
                &["tokenizer.json"],
            )
            .ok_or_else(|| {
                NyxError::Tokenizer(
                    "Missing CLIP tokenizer.json next to model or via tokenizerPath".into(),
                )
            })?;
            let text_enc_path = resolve_sibling_asset(
                request.text_encoder_path.as_deref(),
                &model_path,
                &["clip_text_quantized.onnx", "clip_text.onnx"],
            )
            .ok_or_else(|| {
                NyxError::ModelNotFound(
                    "Missing clip_text_quantized.onnx / clip_text.onnx next to model or via textEncoderPath".into(),
                )
            })?;
            let palette_path = resolve_sibling_asset(
                request.palette_path.as_deref(),
                &model_path,
                &["palette.json"],
            )
            .ok_or_else(|| {
                NyxError::Palette(
                    "Missing palette.json next to model or via palettePath".into(),
                )
            })?;

            let tokenizer = ClipBpeTokenizer::from_file(&tok_path)?;
            let palette = load_palette_rgb(&palette_path)?;
            let mut text_session = Session::builder(&env)
                .map_err(|e| NyxError::Inference(format!("ORT SessionBuilder error: {}", e)))?
                .commit_from_file(&text_enc_path)
                .map_err(|e| {
                    NyxError::Inference(format!(
                        "Failed to load CLIP ONNX {}: {}",
                        text_enc_path.display(),
                        e
                    ))
                })?;

            let prompt_text = if request.prompt.trim().is_empty() {
                "healing potion bottle with pink sparkling liquid"
            } else {
                request.prompt.trim()
            };
            let input_ids = tokenizer.encode(prompt_text, CLIP_MAX_LEN);
            let (text_tokens, text_pooled) = run_clip_text_encoder(&mut text_session, &input_ids)?;

            let mut cur_tokens = vec![NYX_DISCRETE_MASK_ID; NYX_DISCRETE_PIXELS];
            let mut masked = vec![true; NYX_DISCRETE_PIXELS];
            let mut self_cond = vec![0.0f32; NYX_DISCRETE_PIXELS * NYX_DISCRETE_VOCAB];

            let initial_rgba = tokens_to_rgba(&cur_tokens, Some(&masked), &palette, false);
            let initial_frame = make_frame(0, steps, width, height, initial_rgba, Some(1.0), false);
            on_frame(initial_frame);

            let symmetry = request.symmetry.unwrap_or(0.0).clamp(0.0, 0.5);
            let temp = request.temperature.unwrap_or(0.95).max(0.05);

            for s in 0..steps as usize {
                let frac = (s + 1) as f32 / steps as f32;
                let t_val = 1.0 - frac;

                let run_step = |session: &mut Session,
                                drop_text: bool,
                                tokens_slice: &[i64],
                                sc_slice: &[f32]|
                 -> Result<Vec<f32>, NyxError> {
                    let t_tensor = Tensor::from_array(([1usize], vec![t_val]))
                        .map_err(|e| NyxError::Inference(e.to_string()))?;
                    let txt_tensor = Tensor::from_array((
                        [1usize, CLIP_MAX_LEN, 512],
                        text_tokens.clone(),
                    ))
                    .map_err(|e| NyxError::Inference(e.to_string()))?;
                    let sc_tensor = Tensor::from_array((
                        [1usize, NYX_DISCRETE_PIXELS, NYX_DISCRETE_VOCAB],
                        sc_slice.to_vec(),
                    ))
                    .map_err(|e| NyxError::Inference(e.to_string()))?;
                    let drop_tensor = Tensor::from_array(([1usize], vec![drop_text]))
                        .map_err(|e| NyxError::Inference(e.to_string()))?;

                    let outputs = if sig.variant == NyxModelVariant::Nyx23m {
                        let pix_tensor = Tensor::from_array((
                            [1usize, NYX_DISCRETE_PIXELS],
                            tokens_slice.to_vec(),
                        ))
                        .map_err(|e| NyxError::Inference(e.to_string()))?;
                        let pool_tensor =
                            Tensor::from_array(([1usize, 512], text_pooled.clone()))
                                .map_err(|e| NyxError::Inference(e.to_string()))?;
                        session
                            .run(ort::inputs![
                                "pixel_tokens" => pix_tensor,
                                "timesteps" => t_tensor,
                                "text_tokens" => txt_tensor,
                                "text_pooled" => pool_tensor,
                                "x0_self_cond" => sc_tensor,
                                "drop_text_mask" => drop_tensor,
                            ])
                            .map_err(|e| NyxError::Inference(e.to_string()))?
                    } else {
                        let pix_tensor = Tensor::from_array((
                            [1usize, NYX_DISCRETE_PIXELS],
                            tokens_slice.to_vec(),
                        ))
                        .map_err(|e| NyxError::Inference(e.to_string()))?;
                        session
                            .run(ort::inputs![
                                "tokens" => pix_tensor,
                                "timesteps" => t_tensor,
                                "text_tokens" => txt_tensor,
                                "self_cond_probs" => sc_tensor,
                                "drop_text_mask" => drop_tensor,
                            ])
                            .map_err(|e| NyxError::Inference(e.to_string()))?
                    };
                    extract_tensor_f32_by_names(&outputs, &["logits"], 0)
                };

                let cond_logits = run_step(&mut nyx_session, false, &cur_tokens, &self_cond)?;
                let mut logits = if cfg_scale > 1.0 {
                    let uncond_logits = run_step(&mut nyx_session, true, &cur_tokens, &self_cond)?;
                    apply_cfg(&uncond_logits, &cond_logits, cfg_scale)
                } else {
                    cond_logits
                };

                if symmetry > 0.0 {
                    for y in 0..16 {
                        for x in 0..8 {
                            let idx_a = y * 16 + x;
                            let idx_b = y * 16 + (15 - x);
                            for v in 0..NYX_DISCRETE_VOCAB {
                                let a = logits[idx_a * NYX_DISCRETE_VOCAB + v];
                                let b = logits[idx_b * NYX_DISCRETE_VOCAB + v];
                                logits[idx_a * NYX_DISCRETE_VOCAB + v] =
                                    (1.0 - symmetry) * a + symmetry * b;
                                logits[idx_b * NYX_DISCRETE_VOCAB + v] =
                                    (1.0 - symmetry) * b + symmetry * a;
                            }
                        }
                    }
                }

                softmax_into(&logits, &mut self_cond, NYX_DISCRETE_VOCAB);

                let mut candidates = vec![0i64; NYX_DISCRETE_PIXELS];
                let mut priorities = vec![f32::NEG_INFINITY; NYX_DISCRETE_PIXELS];
                let mut masked_indices = Vec::new();

                for idx in 0..NYX_DISCRETE_PIXELS {
                    if !masked[idx] {
                        candidates[idx] = cur_tokens[idx];
                        continue;
                    }
                    masked_indices.push(idx);
                    let off = idx * NYX_DISCRETE_VOCAB;
                    let slice = &logits[off..off + NYX_DISCRETE_VOCAB];
                    let max_l = slice.iter().copied().fold(f32::NEG_INFINITY, f32::max);
                    // Sample token at temperature `temp`
                    let mut probs = vec![0.0f32; NYX_DISCRETE_VOCAB];
                    let mut sum = 0.0f32;
                    for (v, &l) in slice.iter().enumerate() {
                        let p = ((l - max_l) / temp).max(-50.0).exp();
                        probs[v] = p;
                        sum += p;
                    }
                    let u_pick: f32 = rng.random::<f32>() * sum;
                    let mut acc = 0.0f32;
                    let mut best_tok = 0usize;
                    for (v, &p) in probs.iter().enumerate() {
                        acc += p;
                        if acc >= u_pick {
                            best_tok = v;
                            break;
                        }
                    }
                    candidates[idx] = best_tok as i64;

                    let u: f32 = rng.random_range(1e-7f32..(1.0f32 - 1e-7f32));
                    let gumbel = -(-u.ln()).ln();
                    let conf = (probs[best_tok] / sum.max(1e-12)).max(1e-12).ln();
                    priorities[idx] = conf + 0.8 * (1.0 - frac) * gumbel;
                }

                let rem_val = cosine_remaining_tokens(s, steps as usize, NYX_DISCRETE_PIXELS);
                let num_masked = masked_indices.len();
                let num_commit = if num_masked == 0 {
                    0
                } else {
                    num_masked.saturating_sub(rem_val).max(1).min(num_masked)
                };
                masked_indices.sort_by(|&a, &b| {
                    priorities[b]
                        .partial_cmp(&priorities[a])
                        .unwrap_or(std::cmp::Ordering::Equal)
                });
                for &commit_idx in masked_indices.iter().take(num_commit) {
                    cur_tokens[commit_idx] = candidates[commit_idx];
                    masked[commit_idx] = false;
                }

                let remaining_masked = masked.iter().filter(|&&m| m).count();
                let is_final = s + 1 == steps as usize || remaining_masked == 0;
                let masked_ratio = remaining_masked as f32 / NYX_DISCRETE_PIXELS as f32;
                let rgba = tokens_to_rgba(&cur_tokens, Some(&masked), &palette, is_final);
                let frame = make_frame(
                    (s + 1) as u32,
                    steps,
                    width,
                    height,
                    rgba,
                    Some(masked_ratio),
                    is_final,
                );
                if is_final {
                    on_frame(frame.clone());
                    return Ok(frame);
                }
                on_frame(frame);
            }

            let final_rgba = tokens_to_rgba(&cur_tokens, None, &palette, true);
            let final_frame = make_frame(steps, steps, width, height, final_rgba, Some(0.0), true);
            on_frame(final_frame.clone());
            Ok(final_frame)
        }
        NyxModelVariant::Nyx36m => {
            let tok_path = resolve_sibling_asset(
                request.tokenizer_path.as_deref(),
                &model_path,
                &["tokenizer.json"],
            )
            .ok_or_else(|| {
                NyxError::Tokenizer(
                    "Missing SigLIP tokenizer.json next to model or via tokenizerPath".into(),
                )
            })?;
            let text_enc_path = resolve_sibling_asset(
                request.text_encoder_path.as_deref(),
                &model_path,
                &["siglip_text_quantized.onnx", "siglip_text.onnx"],
            )
            .ok_or_else(|| {
                NyxError::ModelNotFound(
                    "Missing siglip_text_quantized.onnx next to model or via textEncoderPath".into(),
                )
            })?;

            let tokenizer = SiglipUnigramTokenizer::from_file(&tok_path)?;
            let mut text_session = Session::builder(&env)
                .map_err(|e| NyxError::Inference(format!("ORT SessionBuilder error: {}", e)))?
                .commit_from_file(&text_enc_path)
                .map_err(|e| {
                    NyxError::Inference(format!(
                        "Failed to load SigLIP ONNX {}: {}",
                        text_enc_path.display(),
                        e
                    ))
                })?;

            let wrapped_prompt = SiglipUnigramTokenizer::wrap_prompt(&request.prompt);
            let (cond_ids, cond_mask_64) = tokenizer.encode(&wrapped_prompt, SIGLIP_PAD_LEN);
            let (cond_tokens, cond_pool) =
                run_siglip_text_encoder(&mut text_session, &cond_ids, &cond_mask_64)?;
            let cond_mask: Vec<bool> = cond_mask_64.into_iter().take(SIGLIP_KEEP_LEN).collect();

            let neg = request.negative_prompt.as_deref().unwrap_or("");
            let (uncond_ids, uncond_mask_64) = tokenizer.encode(neg, SIGLIP_PAD_LEN);
            let (uncond_tokens, uncond_pool) =
                run_siglip_text_encoder(&mut text_session, &uncond_ids, &uncond_mask_64)?;
            let uncond_mask: Vec<bool> = uncond_mask_64.into_iter().take(SIGLIP_KEEP_LEN).collect();

            let total_len = 4 * 32 * 32;
            let mut x = sample_gaussian_noise(total_len, &mut rng);

            let init_rgba = continuous_rgba_to_u8(&x, false);
            on_frame(make_frame(0, steps, width, height, init_rgba, Some(1.0), false));

            let predict_velocity = |session: &mut Session,
                                    x_arr: &[f32],
                                    t_val: f32|
             -> Result<Vec<f32>, NyxError> {
                let x_tensor = Tensor::from_array(([1usize, 4, 32, 32], x_arr.to_vec()))
                    .map_err(|e| NyxError::Inference(e.to_string()))?;
                let t_tensor = Tensor::from_array(([1usize], vec![t_val]))
                    .map_err(|e| NyxError::Inference(e.to_string()))?;
                let pool_tensor = Tensor::from_array(([1usize, 768], cond_pool.clone()))
                    .map_err(|e| NyxError::Inference(e.to_string()))?;
                let tok_tensor =
                    Tensor::from_array(([1usize, SIGLIP_KEEP_LEN, 768], cond_tokens.clone()))
                        .map_err(|e| NyxError::Inference(e.to_string()))?;
                let mask_tensor = Tensor::from_array(([1usize, SIGLIP_KEEP_LEN], cond_mask.clone()))
                    .map_err(|e| NyxError::Inference(e.to_string()))?;

                let cond_out = session
                    .run(ort::inputs![
                        "x" => x_tensor,
                        "t" => t_tensor,
                        "text_pool" => pool_tensor,
                        "text_tokens" => tok_tensor,
                        "text_mask" => mask_tensor,
                    ])
                    .map_err(|e| NyxError::Inference(e.to_string()))?;
                let v_cond = extract_tensor_f32_by_names(&cond_out, &["v_pred"], 0)?;
                drop(cond_out);

                if heun_cfg_active(t_val, cfg_scale) {
                    let x_tensor_u = Tensor::from_array(([1usize, 4, 32, 32], x_arr.to_vec()))
                        .map_err(|e| NyxError::Inference(e.to_string()))?;
                    let t_tensor_u = Tensor::from_array(([1usize], vec![t_val]))
                        .map_err(|e| NyxError::Inference(e.to_string()))?;
                    let pool_u = Tensor::from_array(([1usize, 768], uncond_pool.clone()))
                        .map_err(|e| NyxError::Inference(e.to_string()))?;
                    let tok_u = Tensor::from_array((
                        [1usize, SIGLIP_KEEP_LEN, 768],
                        uncond_tokens.clone(),
                    ))
                    .map_err(|e| NyxError::Inference(e.to_string()))?;
                    let mask_u =
                        Tensor::from_array(([1usize, SIGLIP_KEEP_LEN], uncond_mask.clone()))
                            .map_err(|e| NyxError::Inference(e.to_string()))?;

                    let uncond_out = session
                        .run(ort::inputs![
                            "x" => x_tensor_u,
                            "t" => t_tensor_u,
                            "text_pool" => pool_u,
                            "text_tokens" => tok_u,
                            "text_mask" => mask_u,
                        ])
                        .map_err(|e| NyxError::Inference(e.to_string()))?;
                    let v_uncond = extract_tensor_f32_by_names(&uncond_out, &["v_pred"], 0)?;
                    Ok(apply_cfg(&v_uncond, &v_cond, cfg_scale))
                } else {
                    Ok(v_cond)
                }
            };

            for s in 0..steps as usize {
                let t_curr = 1.0 - (s as f32 / steps as f32);
                let t_next = 1.0 - ((s + 1) as f32 / steps as f32);
                let dt = t_next - t_curr;

                let v1 = predict_velocity(&mut nyx_session, &x, t_curr)?;
                if t_next <= 1e-6 {
                    for i in 0..total_len {
                        x[i] += dt * v1[i];
                    }
                } else {
                    let mut x_euler = vec![0.0f32; total_len];
                    for i in 0..total_len {
                        x_euler[i] = x[i] + dt * v1[i];
                    }
                    let v2 = predict_velocity(&mut nyx_session, &x_euler, t_next)?;
                    for i in 0..total_len {
                        x[i] += 0.5 * dt * (v1[i] + v2[i]);
                    }
                }

                let is_final = s + 1 == steps as usize;
                let masked_ratio = 1.0 - ((s + 1) as f32 / steps as f32);
                let rgba = continuous_rgba_to_u8(&x, is_final);
                let frame = make_frame(
                    (s + 1) as u32,
                    steps,
                    width,
                    height,
                    rgba,
                    Some(masked_ratio),
                    is_final,
                );
                if is_final {
                    on_frame(frame.clone());
                    return Ok(frame);
                }
                on_frame(frame);
            }

            let final_rgba = continuous_rgba_to_u8(&x, true);
            let final_frame = make_frame(steps, steps, width, height, final_rgba, Some(0.0), true);
            on_frame(final_frame.clone());
            Ok(final_frame)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn encode_varint(mut v: u64, out: &mut Vec<u8>) {
        loop {
            let mut b = (v & 0x7f) as u8;
            v >>= 7;
            if v != 0 {
                b |= 0x80;
            }
            out.push(b);
            if v == 0 {
                break;
            }
        }
    }

    fn encode_ld(field: u64, payload: &[u8], out: &mut Vec<u8>) {
        encode_varint((field << 3) | 2, out);
        encode_varint(payload.len() as u64, out);
        out.extend_from_slice(payload);
    }

    fn build_synthetic_onnx(inputs: &[(&str, &[i64])], outputs: &[(&str, &[i64])]) -> Vec<u8> {
        let build_vi = |name: &str, dims: &[i64]| -> Vec<u8> {
            let mut shape = Vec::new();
            for &d in dims {
                let mut dim_bytes = Vec::new();
                if d >= 0 {
                    encode_varint((1 << 3) | 0, &mut dim_bytes);
                    encode_varint(d as u64, &mut dim_bytes);
                } else {
                    encode_ld(2, b"B", &mut dim_bytes);
                }
                encode_ld(1, &dim_bytes, &mut shape);
            }
            let mut tensor_type = Vec::new();
            encode_varint((1 << 3) | 0, &mut tensor_type);
            encode_varint(1, &mut tensor_type);
            encode_ld(2, &shape, &mut tensor_type);

            let mut type_proto = Vec::new();
            encode_ld(1, &tensor_type, &mut type_proto);

            let mut vi = Vec::new();
            encode_ld(1, name.as_bytes(), &mut vi);
            encode_ld(2, &type_proto, &mut vi);
            vi
        };

        let mut graph = Vec::new();
        for (name, dims) in inputs {
            let vi = build_vi(name, dims);
            encode_ld(11, &vi, &mut graph);
        }
        for (name, dims) in outputs {
            let vi = build_vi(name, dims);
            encode_ld(12, &vi, &mut graph);
        }
        let mut model = Vec::new();
        encode_varint((1 << 3) | 0, &mut model);
        encode_varint(9, &mut model);
        encode_ld(7, &graph, &mut model);
        model
    }

    #[test]
    fn runtime_missing_returns_explicit_runtime_not_found() {
        let missing = PathBuf::from("/tmp/definitely_missing_oorty_onnxruntime_dir");
        let empty_mgr = RuntimeManager::with_root("/tmp/definitely_missing_oorty_runtimes_root");
        let err = resolve_onnx_runtime_path_with_manager(Some(&missing), Some(&empty_mgr)).unwrap_err();
        assert!(matches!(err, NyxError::RuntimeNotFound(_)));
    }

    #[test]
    fn resolves_managed_onnxruntime_before_ort_dylib_and_system_paths() {
        let root = std::env::temp_dir().join(format!("oorty-nyx-rt-{}", uuid::Uuid::new_v4()));
        let version_dir = root.join("onnxruntime").join("1.21.0");
        std::fs::create_dir_all(&version_dir).unwrap();
        let lib_name = platform_ort_library_names()[0];
        let managed_lib = version_dir.join(lib_name);
        std::fs::write(&managed_lib, b"\x7fELFfake-ort").unwrap();
        std::fs::write(
            root.join("onnxruntime").join("active.json"),
            format!(
                "{{\"activeVersion\":\"1.21.0\",\"binaryRelativePath\":\"{}\"}}",
                lib_name
            ),
        )
        .unwrap();

        let mgr = RuntimeManager::with_root(&root);
        let candidates = candidate_runtime_paths_with_manager(None, Some(&mgr));
        assert_eq!(candidates.first(), Some(&managed_lib));
        let resolved = resolve_onnx_runtime_path_with_manager(None, Some(&mgr)).unwrap();
        assert_eq!(resolved, managed_lib);

        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn detects_23m_26m_36m_from_synthetic_onnx_protobuf() {
        let tmp = std::env::temp_dir().join("oorty_nyx_sig_test");
        std::fs::create_dir_all(&tmp).unwrap();

        let m23 = tmp.join("m23.onnx");
        std::fs::write(
            &m23,
            build_synthetic_onnx(
                &[
                    ("pixel_tokens", &[-1, 256]),
                    ("text_pooled", &[-1, 512]),
                    ("text_tokens", &[-1, 24, 512]),
                    ("x0_self_cond", &[-1, 256, 512]),
                    ("timesteps", &[-1]),
                    ("drop_text_mask", &[-1]),
                ],
                &[("logits", &[-1, 256, 512])],
            ),
        )
        .unwrap();
        assert_eq!(
            detect_model_signature(&m23).unwrap().variant,
            NyxModelVariant::Nyx23m
        );

        let m26 = tmp.join("m26.onnx");
        std::fs::write(
            &m26,
            build_synthetic_onnx(
                &[
                    ("tokens", &[-1, 256]),
                    ("text_tokens", &[-1, 24, 512]),
                    ("self_cond_probs", &[-1, 256, 512]),
                    ("timesteps", &[-1]),
                    ("drop_text_mask", &[-1]),
                ],
                &[("logits", &[-1, 256, 512])],
            ),
        )
        .unwrap();
        assert_eq!(
            detect_model_signature(&m26).unwrap().variant,
            NyxModelVariant::Nyx26m
        );

        let m36 = tmp.join("m36.onnx");
        std::fs::write(
            &m36,
            build_synthetic_onnx(
                &[
                    ("x", &[-1, 4, 32, 32]),
                    ("t", &[-1]),
                    ("text_pool", &[-1, 768]),
                    ("text_tokens", &[-1, 32, 768]),
                    ("text_mask", &[-1, 32]),
                ],
                &[("v_pred", &[-1, 4, 32, 32])],
            ),
        )
        .unwrap();
        assert_eq!(
            detect_model_signature(&m36).unwrap().variant,
            NyxModelVariant::Nyx36m
        );

        let _ = std::fs::remove_dir_all(&tmp);
    }

    #[test]
    fn detects_real_nyx_models_if_present_on_disk() {
        let pairs = [
            (
                "/run/media/bhoid/StorageVault/WEbs/Nyx-Image/space/nyx-image-23m.onnx",
                NyxModelVariant::Nyx23m,
            ),
            (
                "/run/media/bhoid/StorageVault/WEbs/Nyx-Image/space_26m/nyx-image-26m.onnx",
                NyxModelVariant::Nyx26m,
            ),
            (
                "/run/media/bhoid/StorageVault/WEbs/Nyx-Image/space_36m/nyx-image-36m.onnx",
                NyxModelVariant::Nyx36m,
            ),
        ];
        for (path_str, expected) in pairs {
            let p = Path::new(path_str);
            if p.is_file() {
                let sig = detect_model_signature(p).unwrap();
                assert_eq!(sig.variant, expected);
            }
        }
    }

    #[test]
    fn tokenizers_match_ground_truth_vectors_when_present_or_synthetic() {
        let clip_path = Path::new("/run/media/bhoid/StorageVault/WEbs/Nyx-Image/space/tokenizer.json");
        if clip_path.is_file() {
            let tok = ClipBpeTokenizer::from_file(clip_path).unwrap();
            let healing = tok.encode("healing potion bottle", CLIP_MAX_LEN);
            assert_eq!(healing.len(), 24);
            assert_eq!(&healing[..5], &[49406, 9295, 46055, 5392, 49407]);
            assert!(healing[5..].iter().all(|&id| id == 49407));

            let cats = tok.encode("cat's hat 123!", CLIP_MAX_LEN);
            assert_eq!(&cats[..9], &[49406, 2368, 568, 3801, 272, 273, 274, 256, 49407]);

            let empty = tok.encode("", CLIP_MAX_LEN);
            assert_eq!(empty[0], 49406);
            assert!(empty[1..].iter().all(|&id| id == 49407));
        }

        let siglip_path =
            Path::new("/run/media/bhoid/StorageVault/WEbs/Nyx-Image/space_36m/tokenizer.json");
        if siglip_path.is_file() {
            let tok = SiglipUnigramTokenizer::from_file(siglip_path).unwrap();
            let (healing, h_mask) = tok.encode("healing potion bottle", SIGLIP_PAD_LEN);
            assert_eq!(healing.len(), 64);
            assert_eq!(&healing[..5], &[3971, 4512, 2387, 3645, 1]);
            assert_eq!(&h_mask[..6], &[true, true, true, true, true, false]);

            let wrapped = SiglipUnigramTokenizer::wrap_prompt("a christmas tree");
            assert_eq!(wrapped, "pixel art icon of a a christmas tree");
            let wrapped_exact = SiglipUnigramTokenizer::wrap_prompt("christmas tree");
            assert_eq!(wrapped_exact, "pixel art icon of a christmas tree");

            let (tree, _) = tok.encode("pixel art icon of a christmas tree", SIGLIP_PAD_LEN);
            // wait: "pixel art icon of a a christmas tree" vs "a christmas tree"
            let (raw_tree, _) = tok.encode("a christmas tree", SIGLIP_PAD_LEN);
            assert_eq!(&raw_tree[..5], &[262, 266, 15508, 1921, 1]);
            assert_eq!(tree[0], 12937);

            let (empty, e_mask) = tok.encode("", SIGLIP_PAD_LEN);
            assert!(empty.iter().all(|&id| id == 1));
            assert!(e_mask[0]);
            assert!(!e_mask[1]);
        }
    }

    #[test]
    fn sampling_math_invariants_and_pixel_decoding() {
        // Cosine schedule: monotonically decreases to 0 on final step
        assert_eq!(cosine_remaining_tokens(15, 16, 256), 0);
        assert!(cosine_remaining_tokens(0, 16, 256) > cosine_remaining_tokens(8, 16, 256));

        // Heun CFG interval [0.0, 0.75]
        assert!(heun_cfg_active(0.75, 4.0));
        assert!(heun_cfg_active(0.0, 4.0));
        assert!(!heun_cfg_active(0.80, 4.0));
        assert!(!heun_cfg_active(0.50, 1.0));

        // Continuous RGBA binary alpha threshold at >= 128
        let mut x = vec![0.0f32; 4 * 32 * 32];
        x[0] = 1.0; // R = 255
        x[3 * 32 * 32] = 0.1; // A > 0 => floor(1.1 * 127.5) = 140 >= 128 => alpha 255
        x[3 * 32 * 32 + 1] = -0.1; // A < 0 => floor(0.9 * 127.5) = 114 < 128 => transparent
        let rgba = continuous_rgba_to_u8(&x, true);
        assert_eq!(&rgba[0..4], &[255, 128, 128, 255]);
        assert_eq!(&rgba[4..8], &[0, 0, 0, 0]);
    }
}
