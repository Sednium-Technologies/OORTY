use flate2::read::GzDecoder;
use flate2::write::GzEncoder;
use flate2::Compression;
use hmac::{Hmac, Mac};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::BTreeMap;
use std::io::{Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};

type HmacSha256 = Hmac<Sha256>;

pub const MAGIC_V3: &[u8; 4] = b"AIF\x03";
pub const MAGIC_V4: &[u8; 4] = b"AIF\x04";
const HEADER_PREFIX_LEN: usize = 40; // 4B magic + 4B len + 32B header_mac
const MAX_HEADER_BYTES: usize = 32 * 1024 * 1024;

#[derive(Debug, Clone)]
pub struct DerivedKeys {
    pub enc_key: [u8; 32],
    pub mac_key: [u8; 32],
}

/// Derives separate encryption and MAC keys from a 32-byte master key using SHA-256.
pub fn derive_keys(master_key: &[u8; 32]) -> DerivedKeys {
    let mut enc_hasher = Sha256::new();
    enc_hasher.update(master_key);
    enc_hasher.update(b"encryption_key");
    let enc_key: [u8; 32] = enc_hasher.finalize().into();

    let mut mac_hasher = Sha256::new();
    mac_hasher.update(master_key);
    mac_hasher.update(b"mac_key");
    let mac_key: [u8; 32] = mac_hasher.finalize().into();

    DerivedKeys { enc_key, mac_key }
}

pub fn compute_hmac(mac_key: &[u8; 32], data: &[u8]) -> [u8; 32] {
    let mut mac = HmacSha256::new_from_slice(mac_key)
        .expect("HMAC-SHA256 supports arbitrary key lengths");
    mac.update(data);
    mac.finalize().into_bytes().into()
}

pub fn constant_time_eq(a: &[u8], b: &[u8]) -> bool {
    if a.len() != b.len() {
        return false;
    }
    let mut diff = 0u8;
    for (x, y) in a.iter().zip(b.iter()) {
        diff |= x ^ y;
    }
    diff == 0
}

pub fn compress_gzip(data: &[u8]) -> std::io::Result<Vec<u8>> {
    let mut encoder = GzEncoder::new(Vec::new(), Compression::default());
    encoder.write_all(data)?;
    encoder.finish()
}

pub fn decompress_gzip(data: &[u8]) -> std::io::Result<Vec<u8>> {
    let mut decoder = GzDecoder::new(data);
    let mut out = Vec::new();
    decoder.read_to_end(&mut out)?;
    Ok(out)
}

/// Pure-Rust RFC 8439 ChaCha20 stream cipher starting at counter = 0u32 for AIF v4 parity.
pub struct ChaCha20Cipher {
    key: [u8; 32],
    nonce: [u8; 12],
}

impl ChaCha20Cipher {
    pub fn new(key: [u8; 32], nonce: [u8; 12]) -> Self {
        Self { key, nonce }
    }

    #[inline(always)]
    fn quarter_round(state: &mut [u32; 16], a: usize, b: usize, c: usize, d: usize) {
        state[a] = state[a].wrapping_add(state[b]);
        state[d] ^= state[a];
        state[d] = state[d].rotate_left(16);
        state[c] = state[c].wrapping_add(state[d]);
        state[b] ^= state[c];
        state[b] = state[b].rotate_left(12);
        state[a] = state[a].wrapping_add(state[b]);
        state[d] ^= state[a];
        state[d] = state[d].rotate_left(8);
        state[c] = state[c].wrapping_add(state[d]);
        state[b] ^= state[c];
        state[b] = state[b].rotate_left(7);
    }

    pub fn encrypt_decrypt(&self, data: &[u8]) -> Vec<u8> {
        let mut out = Vec::with_capacity(data.len());
        let mut key_words = [0u32; 8];
        for (i, kw) in key_words.iter_mut().enumerate() {
            *kw = u32::from_le_bytes([
                self.key[i * 4],
                self.key[i * 4 + 1],
                self.key[i * 4 + 2],
                self.key[i * 4 + 3],
            ]);
        }
        let nonce_words = [
            u32::from_le_bytes([self.nonce[0], self.nonce[1], self.nonce[2], self.nonce[3]]),
            u32::from_le_bytes([self.nonce[4], self.nonce[5], self.nonce[6], self.nonce[7]]),
            u32::from_le_bytes([self.nonce[8], self.nonce[9], self.nonce[10], self.nonce[11]]),
        ];

        let mut counter = 0u32;
        let mut offset = 0;

        while offset < data.len() {
            let mut state = [
                0x61707865, 0x3320646e, 0x79622d32, 0x6b206574, key_words[0], key_words[1],
                key_words[2], key_words[3], key_words[4], key_words[5], key_words[6], key_words[7],
                counter, nonce_words[0], nonce_words[1], nonce_words[2],
            ];
            let initial = state;

            for _ in 0..10 {
                Self::quarter_round(&mut state, 0, 4, 8, 12);
                Self::quarter_round(&mut state, 1, 5, 9, 13);
                Self::quarter_round(&mut state, 2, 6, 10, 14);
                Self::quarter_round(&mut state, 3, 7, 11, 15);
                Self::quarter_round(&mut state, 0, 5, 10, 15);
                Self::quarter_round(&mut state, 1, 6, 11, 12);
                Self::quarter_round(&mut state, 2, 7, 8, 13);
                Self::quarter_round(&mut state, 3, 4, 9, 14);
            }

            for i in 0..16 {
                state[i] = state[i].wrapping_add(initial[i]);
            }

            let mut key_stream = [0u8; 64];
            for i in 0..16 {
                let bytes = state[i].to_le_bytes();
                key_stream[i * 4..i * 4 + 4].copy_from_slice(&bytes);
            }

            let chunk_len = std::cmp::min(64, data.len() - offset);
            for i in 0..chunk_len {
                out.push(data[offset + i] ^ key_stream[i]);
            }

            offset += chunk_len;
            counter = counter.wrapping_add(1);
        }

        out
    }
}

/// Legacy V3 stream cipher for reading AIF\x03 files.
pub struct V3StreamCipher {
    state: [u8; 256],
}

impl V3StreamCipher {
    pub fn new(key: &[u8]) -> Self {
        let mut hasher = Sha256::new();
        hasher.update(key);
        let h = hasher.finalize();
        let mut state = [0u8; 256];
        for (i, item) in state.iter_mut().enumerate() {
            *item = i as u8;
        }
        let mut j: usize = 0;
        for i in 0..256 {
            j = (j + state[i] as usize + h[i % h.len()] as usize) % 256;
            state.swap(i, j);
        }
        Self { state }
    }

    pub fn encrypt_decrypt(&self, data: &[u8]) -> Vec<u8> {
        let mut state = self.state;
        let mut i: usize = 0;
        let mut j: usize = 0;
        let mut out = Vec::with_capacity(data.len());
        for &byte in data {
            i = (i + 1) % 256;
            j = (j + state[i] as usize) % 256;
            state.swap(i, j);
            let t = (state[i] as usize + state[j] as usize) % 256;
            let k = state[t];
            out.push(byte ^ k);
        }
        out
    }
}

pub fn derive_block_key(enc_key: &[u8; 32], salt: &[u8; 16]) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(enc_key);
    hasher.update(salt);
    hasher.finalize().into()
}

pub fn encrypt_block_v4(
    enc_key: &[u8; 32],
    plaintext: &[u8],
) -> std::io::Result<(Vec<u8>, [u8; 16])> {
    let mut salt = [0u8; 16];
    rand::rng().fill_bytes(&mut salt);
    let block_key = derive_block_key(enc_key, &salt);
    let mut nonce = [0u8; 12];
    nonce.copy_from_slice(&salt[0..12]);
    let cipher = ChaCha20Cipher::new(block_key, nonce);
    let compressed = compress_gzip(plaintext)?;
    let ciphertext = cipher.encrypt_decrypt(&compressed);
    Ok((ciphertext, salt))
}

pub fn decrypt_block_v4(
    enc_key: &[u8; 32],
    salt: &[u8; 16],
    ciphertext: &[u8],
) -> std::io::Result<Vec<u8>> {
    let block_key = derive_block_key(enc_key, salt);
    let mut nonce = [0u8; 12];
    nonce.copy_from_slice(&salt[0..12]);
    let cipher = ChaCha20Cipher::new(block_key, nonce);
    let decrypted = cipher.encrypt_decrypt(ciphertext);
    decompress_gzip(&decrypted)
}

pub fn decrypt_block_v3(
    enc_key: &[u8; 32],
    salt: &[u8; 16],
    ciphertext: &[u8],
) -> std::io::Result<Vec<u8>> {
    let block_key = derive_block_key(enc_key, salt);
    let cipher = V3StreamCipher::new(&block_key);
    let decrypted = cipher.encrypt_decrypt(ciphertext);
    decompress_gzip(&decrypted)
}

pub fn sanitize_identifier(s: &str) -> String {
    s.chars()
        .map(|c| {
            if c.is_alphanumeric() || c == '-' || c == '_' {
                c
            } else {
                '_'
            }
        })
        .collect()
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum OrbitalRing {
    #[serde(rename = "INT16_CORE")]
    Int16Core,
    #[serde(rename = "INT8_RING")]
    Int8Ring,
    #[serde(rename = "INT2_CRUST")]
    Int2Crust,
}

impl OrbitalRing {
    pub fn from_importance(importance: f64) -> Self {
        if importance >= 0.7 {
            OrbitalRing::Int16Core
        } else if importance >= 0.3 {
            OrbitalRing::Int8Ring
        } else {
            OrbitalRing::Int2Crust
        }
    }

    pub fn as_str(&self) -> &'static str {
        match self {
            OrbitalRing::Int16Core => "INT16_CORE",
            OrbitalRing::Int8Ring => "INT8_RING",
            OrbitalRing::Int2Crust => "INT2_CRUST",
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BlockEntry {
    pub ring: OrbitalRing,
    pub offset: u64,
    pub size: u64,
    pub salt: String,
    pub mac_tag: String,
    pub importance: f64,
    pub timestamp: i64,
    #[serde(default)]
    pub topic_tags: Vec<String>,
    #[serde(default)]
    pub metadata: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GraphLink {
    pub source: String,
    pub target: String,
    pub relationship: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub parent_file_hash: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AifHeader {
    pub format_version: String,
    pub project_id: String,
    pub model_id: String,
    #[serde(default)]
    pub global_metadata: serde_json::Value,
    pub block_index_map: BTreeMap<String, BlockEntry>,
    #[serde(default)]
    pub graph_links: Vec<GraphLink>,
}

pub type BlockMap = BTreeMap<String, (serde_json::Value, BlockEntry)>;

#[derive(Debug)]
pub enum AifError {
    Io(std::io::Error),
    Json(serde_json::Error),
    Integrity(String),
    NotFound(String),
    Format(String),
}

impl std::fmt::Display for AifError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            AifError::Io(e) => write!(f, "IO Error: {}", e),
            AifError::Json(e) => write!(f, "JSON Error: {}", e),
            AifError::Integrity(s) => write!(f, "Integrity Error: {}", s),
            AifError::NotFound(s) => write!(f, "Not Found: {}", s),
            AifError::Format(s) => write!(f, "Format Error: {}", s),
        }
    }
}

impl std::error::Error for AifError {}
impl From<std::io::Error> for AifError {
    fn from(e: std::io::Error) -> Self {
        AifError::Io(e)
    }
}
impl From<serde_json::Error> for AifError {
    fn from(e: serde_json::Error) -> Self {
        AifError::Json(e)
    }
}

/// Stop-words and helper-word pruning for INT8_RING.
pub fn prune_helper_words(text: &str) -> String {
    let stop_words = [
        "the", "a", "an", "and", "or", "but", "is", "are", "was", "were", "to", "of", "in", "on",
        "at", "for",
    ];
    let filtered: Vec<&str> = text
        .split_whitespace()
        .filter(|w| {
            let clean: String = w.chars().filter(|c| c.is_alphanumeric()).collect();
            let lower = clean.to_lowercase();
            !stop_words.contains(&lower.as_str()) || clean.chars().all(|c| c.is_numeric())
        })
        .collect();
    filtered.join(" ")
}

/// Gist and deep summary generator for INT2_CRUST.
pub fn deep_summary(text: &str) -> String {
    let trimmed = text.trim();
    let max_chars = 50;
    if trimmed.chars().count() <= max_chars {
        format!("[INT2 Deep Summary]: {}", trimmed)
    } else {
        let prefix: String = trimmed.chars().take(max_chars).collect();
        format!("[INT2 Deep Summary]: {}...", prefix)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AifBlockSummary {
    pub id: String,
    pub ring: OrbitalRing,
    pub importance: f64,
    pub timestamp: i64,
    pub size: u64,
    pub offset: u64,
    pub topic_tags: Vec<String>,
    pub metadata: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AifInspectResult {
    pub path: String,
    pub format_version: String,
    pub project_id: String,
    pub model_id: String,
    pub global_metadata: serde_json::Value,
    pub ring_counts: BTreeMap<String, usize>,
    pub block_count: usize,
    pub blocks: Vec<AifBlockSummary>,
    pub graph_links: Vec<GraphLink>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AifDecryptedBlock {
    pub id: String,
    pub entry: AifBlockSummary,
    pub data: serde_json::Value,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub text: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    pub tags: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AifSearchMatch {
    pub id: String,
    pub ring: OrbitalRing,
    pub importance: f64,
    pub timestamp: i64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub summary: Option<String>,
    pub tags: Vec<String>,
    pub preview: String,
    pub data: serde_json::Value,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AifAppendNoteRequest {
    pub path: String,
    pub summary: String,
    #[serde(default)]
    pub content: Option<String>,
    pub importance: f64,
    #[serde(default)]
    pub tags: Vec<String>,
    #[serde(default)]
    pub project_id: Option<String>,
    #[serde(default)]
    pub model_id: Option<String>,
}

struct ParsedEnvelope {
    is_v4: bool,
    header_len: usize,
    header_mac: [u8; 32],
    header_json_bytes: Vec<u8>,
}

fn read_raw_envelope(file: &mut std::fs::File) -> Result<ParsedEnvelope, AifError> {
    let file_len = file.metadata()?.len() as usize;
    if file_len < HEADER_PREFIX_LEN {
        return Err(AifError::Format(
            "File shorter than 40-byte AIF header prefix".into(),
        ));
    }
    let mut magic = [0u8; 4];
    file.read_exact(&mut magic)?;
    let is_v4 = magic == *MAGIC_V4;
    let is_v3 = magic == *MAGIC_V3;
    if !is_v4 && !is_v3 {
        return Err(AifError::Format(format!("Unsupported magic: {:?}", magic)));
    }

    let mut len_bytes = [0u8; 4];
    file.read_exact(&mut len_bytes)?;
    let header_len = u32::from_be_bytes(len_bytes) as usize;
    if header_len > MAX_HEADER_BYTES || HEADER_PREFIX_LEN.saturating_add(header_len) > file_len {
        return Err(AifError::Format(format!(
            "Invalid AIF header length: {}",
            header_len
        )));
    }

    let mut header_mac = [0u8; 32];
    file.read_exact(&mut header_mac)?;

    let mut header_json_bytes = vec![0u8; header_len];
    file.read_exact(&mut header_json_bytes)?;

    Ok(ParsedEnvelope {
        is_v4,
        header_len,
        header_mac,
        header_json_bytes,
    })
}

fn verify_and_parse_header(
    envelope: &ParsedEnvelope,
    keys: &DerivedKeys,
) -> Result<AifHeader, AifError> {
    let computed_header_mac = compute_hmac(&keys.mac_key, &envelope.header_json_bytes);
    if !constant_time_eq(&computed_header_mac, &envelope.header_mac) {
        return Err(AifError::Integrity(
            "Header HMAC verification failed: tampered header or invalid key".into(),
        ));
    }
    Ok(serde_json::from_slice(&envelope.header_json_bytes)?)
}

fn read_and_decrypt_block_from_file(
    file: &mut std::fs::File,
    envelope: &ParsedEnvelope,
    header: &AifHeader,
    block_id: &str,
    keys: &DerivedKeys,
) -> Result<(serde_json::Value, BlockEntry), AifError> {
    let entry = header
        .block_index_map
        .get(block_id)
        .ok_or_else(|| AifError::NotFound(format!("Block '{}' not found in file", block_id)))?
        .clone();

    let payload_start = HEADER_PREFIX_LEN as u64 + envelope.header_len as u64;
    file.seek(SeekFrom::Start(payload_start + entry.offset))?;

    let mut ciphertext = vec![0u8; entry.size as usize];
    file.read_exact(&mut ciphertext)?;

    let salt_bytes = hex::decode(&entry.salt)
        .map_err(|e| AifError::Integrity(format!("Invalid salt hex: {}", e)))?;
    let expected_mac = hex::decode(&entry.mac_tag)
        .map_err(|e| AifError::Integrity(format!("Invalid mac tag hex: {}", e)))?;

    let mut mac_input = Vec::with_capacity(salt_bytes.len() + ciphertext.len());
    mac_input.extend_from_slice(&salt_bytes);
    mac_input.extend_from_slice(&ciphertext);
    let computed_mac = compute_hmac(&keys.mac_key, &mac_input);

    if !constant_time_eq(&computed_mac, &expected_mac) {
        return Err(AifError::Integrity(format!(
            "Block '{}' HMAC validation failed: tampered ciphertext or wrong key",
            block_id
        )));
    }

    if salt_bytes.len() != 16 {
        return Err(AifError::Integrity("Invalid salt size".into()));
    }
    let mut salt_arr = [0u8; 16];
    salt_arr.copy_from_slice(&salt_bytes);

    let plaintext = if envelope.is_v4 {
        decrypt_block_v4(&keys.enc_key, &salt_arr, &ciphertext)?
    } else {
        decrypt_block_v3(&keys.enc_key, &salt_arr, &ciphertext)?
    };

    let data: serde_json::Value = serde_json::from_slice(&plaintext)?;
    Ok((data, entry))
}

pub fn write_file_v4(
    file_path: &Path,
    mut header: AifHeader,
    blocks: &BlockMap,
    keys: &DerivedKeys,
) -> Result<usize, AifError> {
    header.format_version = "AIF_V4".to_string();
    let mut payload_bytes = Vec::new();
    let mut new_block_map = BTreeMap::new();

    for (b_id, (val, entry)) in blocks {
        let val_bytes = serde_json::to_vec(val)?;
        let (ciphertext, salt) = encrypt_block_v4(&keys.enc_key, &val_bytes)?;

        let mut mac_input = Vec::with_capacity(16 + ciphertext.len());
        mac_input.extend_from_slice(&salt);
        mac_input.extend_from_slice(&ciphertext);
        let block_mac = compute_hmac(&keys.mac_key, &mac_input);

        let mut updated_entry = entry.clone();
        updated_entry.offset = payload_bytes.len() as u64;
        updated_entry.size = ciphertext.len() as u64;
        updated_entry.salt = hex::encode(salt);
        updated_entry.mac_tag = hex::encode(block_mac);

        payload_bytes.extend_from_slice(&ciphertext);
        new_block_map.insert(b_id.clone(), updated_entry);
    }

    header.block_index_map = new_block_map;
    let header_json = serde_json::to_vec(&header)?;
    let header_len = header_json.len() as u32;
    let header_mac = compute_hmac(&keys.mac_key, &header_json);

    let mut out_bytes = Vec::with_capacity(HEADER_PREFIX_LEN + header_json.len() + payload_bytes.len());
    out_bytes.extend_from_slice(MAGIC_V4);
    out_bytes.extend_from_slice(&header_len.to_be_bytes());
    out_bytes.extend_from_slice(&header_mac);
    out_bytes.extend_from_slice(&header_json);
    out_bytes.extend_from_slice(&payload_bytes);

    if let Some(parent) = file_path.parent() {
        if !parent.as_os_str().is_empty() {
            std::fs::create_dir_all(parent)?;
        }
    }

    let tmp_path = PathBuf::from(format!("{}.tmp", file_path.display()));
    {
        let mut tmp_file = std::fs::File::create(&tmp_path)?;
        tmp_file.write_all(&out_bytes)?;
        tmp_file.sync_all()?;
    }
    std::fs::rename(&tmp_path, file_path)?;
    Ok(out_bytes.len())
}

fn read_key_file(path: &Path) -> Option<[u8; 32]> {
    let bytes = std::fs::read(path).ok()?;
    if bytes.len() == 32 {
        let mut key = [0u8; 32];
        key.copy_from_slice(&bytes);
        Some(key)
    } else {
        None
    }
}

fn write_key_file_0600(path: &Path, key: &[u8; 32]) -> Result<(), AifError> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    std::fs::write(path, key)?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o600))?;
    }
    Ok(())
}

fn entry_summary(entry: &BlockEntry) -> Option<String> {
    entry
        .metadata
        .get("summary")
        .and_then(|v| v.as_str())
        .map(str::to_string)
        .or_else(|| {
            entry
                .metadata
                .get("status")
                .and_then(|v| v.as_str())
                .map(str::to_string)
        })
}

fn to_block_summary(id: &str, entry: &BlockEntry) -> AifBlockSummary {
    AifBlockSummary {
        id: id.to_string(),
        ring: entry.ring,
        importance: entry.importance,
        timestamp: entry.timestamp,
        size: entry.size,
        offset: entry.offset,
        topic_tags: entry.topic_tags.clone(),
        metadata: entry.metadata.clone(),
        summary: entry_summary(entry),
    }
}

fn build_inspect_result(file_path: &Path, header: &AifHeader) -> AifInspectResult {
    let mut ring_counts = BTreeMap::new();
    ring_counts.insert("INT16_CORE".to_string(), 0usize);
    ring_counts.insert("INT8_RING".to_string(), 0usize);
    ring_counts.insert("INT2_CRUST".to_string(), 0usize);

    let mut blocks = Vec::with_capacity(header.block_index_map.len());
    for (id, entry) in &header.block_index_map {
        *ring_counts
            .entry(entry.ring.as_str().to_string())
            .or_insert(0) += 1;
        blocks.push(to_block_summary(id, entry));
    }
    blocks.sort_by(|a, b| b.timestamp.cmp(&a.timestamp).then_with(|| b.id.cmp(&a.id)));

    AifInspectResult {
        path: file_path.to_string_lossy().to_string(),
        format_version: header.format_version.clone(),
        project_id: header.project_id.clone(),
        model_id: header.model_id.clone(),
        global_metadata: header.global_metadata.clone(),
        ring_counts,
        block_count: blocks.len(),
        blocks,
        graph_links: header.graph_links.clone(),
    }
}

/// Sovereign native `.ai` AIF v4.1 store.
#[derive(Debug, Clone)]
pub struct AifStore {
    fixed_master_key: Option<[u8; 32]>,
    home_dir_override: Option<PathBuf>,
}

impl Default for AifStore {
    fn default() -> Self {
        Self::new()
    }
}

impl AifStore {
    pub fn new() -> Self {
        Self {
            fixed_master_key: None,
            home_dir_override: None,
        }
    }

    pub fn with_master_key(master_key: [u8; 32]) -> Self {
        Self {
            fixed_master_key: Some(master_key),
            home_dir_override: None,
        }
    }

    pub fn with_home_dir(home_dir: PathBuf) -> Self {
        Self {
            fixed_master_key: None,
            home_dir_override: Some(home_dir),
        }
    }

    fn home_dir(&self) -> Option<PathBuf> {
        self.home_dir_override
            .clone()
            .or_else(oorty_core::get_home_dir)
    }

    fn key_candidate_paths(
        &self,
        project_id: Option<&str>,
        model_id: Option<&str>,
    ) -> Vec<PathBuf> {
        let mut paths = Vec::new();
        if let Some(home) = self.home_dir() {
            let gemini_keys = home.join(".gemini").join("ai-format").join("keys");
            let oorty_keys = home.join(".oorty").join("aif");
            if let (Some(proj), Some(mdl)) = (project_id, model_id) {
                let fname = format!(
                    "{}__{}.key",
                    sanitize_identifier(proj),
                    sanitize_identifier(mdl)
                );
                paths.push(gemini_keys.join(&fname));
                paths.push(oorty_keys.join(&fname));
            }
            paths.push(gemini_keys.join("aif_device.key"));
            paths.push(oorty_keys.join("aif_device.key"));
        }
        if let (Some(proj), Some(mdl)) = (project_id, model_id) {
            let fname = format!(
                "{}__{}.key",
                sanitize_identifier(proj),
                sanitize_identifier(mdl)
            );
            paths.push(PathBuf::from(".agents").join("ai-format").join("keys").join(fname));
        }
        paths.push(
            PathBuf::from(".agents")
                .join("ai-format")
                .join("keys")
                .join("aif_device.key"),
        );
        paths
    }

    /// Resolves the raw 32-byte device/project master key, checking:
    /// 1. `<sanitize(project)>__<sanitize(model)>.key`
    /// 2. `~/.gemini/ai-format/keys/aif_device.key`
    /// 3. `~/.oorty/aif/aif_device.key`
    /// Or creates `~/.oorty/aif/aif_device.key` with `0600` permissions on Unix.
    pub fn resolve_device_master_key(
        &self,
        project_id: Option<&str>,
        model_id: Option<&str>,
    ) -> Result<[u8; 32], AifError> {
        if let Some(master) = self.fixed_master_key {
            return Ok(master);
        }

        for candidate in self.key_candidate_paths(project_id, model_id) {
            if candidate.exists() {
                if let Some(key) = read_key_file(&candidate) {
                    return Ok(key);
                }
            }
        }

        let target_path = if let Some(home) = self.home_dir() {
            home.join(".oorty").join("aif").join("aif_device.key")
        } else {
            PathBuf::from(".oorty").join("aif").join("aif_device.key")
        };

        let mut master = [0u8; 32];
        rand::rng().fill_bytes(&mut master);
        write_key_file_0600(&target_path, &master)?;
        Ok(master)
    }

    /// Resolves device/project master keys, checking:
    /// 1. `<sanitize(project)>__<sanitize(model)>.key`
    /// 2. `~/.gemini/ai-format/keys/aif_device.key`
    /// 3. `~/.oorty/aif/aif_device.key`
    /// Or creates `~/.oorty/aif/aif_device.key` with `0600` permissions on Unix.
    pub fn resolve_device_keys(
        &self,
        project_id: Option<&str>,
        model_id: Option<&str>,
    ) -> Result<DerivedKeys, AifError> {
        let master = self.resolve_device_master_key(project_id, model_id)?;
        Ok(derive_keys(&master))
    }

    fn resolve_keys_for_envelope(
        &self,
        envelope: &ParsedEnvelope,
    ) -> Result<(DerivedKeys, AifHeader), AifError> {
        if let Some(master) = self.fixed_master_key {
            let keys = derive_keys(&master);
            let header = verify_and_parse_header(envelope, &keys)?;
            return Ok((keys, header));
        }

        let unverified_header: Option<AifHeader> =
            serde_json::from_slice(&envelope.header_json_bytes).ok();
        let proj = unverified_header.as_ref().map(|h| h.project_id.as_str());
        let mdl = unverified_header.as_ref().map(|h| h.model_id.as_str());

        let mut last_integrity_err = None;
        for candidate in self.key_candidate_paths(proj, mdl) {
            if let Some(master) = read_key_file(&candidate) {
                let keys = derive_keys(&master);
                match verify_and_parse_header(envelope, &keys) {
                    Ok(header) => return Ok((keys, header)),
                    Err(err @ AifError::Integrity(_)) => {
                        last_integrity_err = Some(err);
                    }
                    Err(other) => return Err(other),
                }
            }
        }

        if let Some(err) = last_integrity_err {
            return Err(err);
        }

        let keys = self.resolve_device_keys(proj, mdl)?;
        let header = verify_and_parse_header(envelope, &keys)?;
        Ok((keys, header))
    }

    pub fn inspect_header(&self, file_path: &Path) -> Result<AifInspectResult, AifError> {
        let mut file = std::fs::File::open(file_path)?;
        let envelope = read_raw_envelope(&mut file)?;
        let (_keys, header) = self.resolve_keys_for_envelope(&envelope)?;
        Ok(build_inspect_result(file_path, &header))
    }

    pub fn read_block(
        &self,
        file_path: &Path,
        block_id: &str,
    ) -> Result<AifDecryptedBlock, AifError> {
        let mut file = std::fs::File::open(file_path)?;
        let envelope = read_raw_envelope(&mut file)?;
        let (keys, header) = self.resolve_keys_for_envelope(&envelope)?;
        let (data, entry) =
            read_and_decrypt_block_from_file(&mut file, &envelope, &header, block_id, &keys)?;
        let text = data.get("text").and_then(|v| v.as_str()).map(str::to_string);
        let summary = data
            .get("summary")
            .and_then(|v| v.as_str())
            .map(str::to_string)
            .or_else(|| entry_summary(&entry));
        let tags = data
            .get("tags")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|t| t.as_str().map(str::to_string))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_else(|| entry.topic_tags.clone());

        Ok(AifDecryptedBlock {
            id: block_id.to_string(),
            entry: to_block_summary(block_id, &entry),
            data,
            text,
            summary,
            tags,
        })
    }

    pub fn read_all_blocks(&self, file_path: &Path) -> Result<(AifHeader, BlockMap), AifError> {
        let mut file = std::fs::File::open(file_path)?;
        let envelope = read_raw_envelope(&mut file)?;
        let (keys, header) = self.resolve_keys_for_envelope(&envelope)?;
        let mut blocks = BTreeMap::new();
        for b_id in header.block_index_map.keys() {
            let pair =
                read_and_decrypt_block_from_file(&mut file, &envelope, &header, b_id, &keys)?;
            blocks.insert(b_id.clone(), pair);
        }
        Ok((header, blocks))
    }

    #[allow(clippy::too_many_arguments)]
    pub fn append_note(
        &self,
        file_path: &Path,
        summary: &str,
        content: Option<&str>,
        importance: f64,
        tags: Vec<String>,
        project_id: Option<&str>,
        model_id: Option<&str>,
    ) -> Result<AifInspectResult, AifError> {
        let clamped_importance = importance.clamp(0.0, 1.0);
        let ring = OrbitalRing::from_importance(clamped_importance);
        let raw_text = content
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .unwrap_or_else(|| summary.trim());
        let processed_text = match ring {
            OrbitalRing::Int16Core => raw_text.to_string(),
            OrbitalRing::Int8Ring => prune_helper_words(raw_text),
            OrbitalRing::Int2Crust => deep_summary(raw_text),
        };

        let clean_tags: Vec<String> = tags
            .into_iter()
            .map(|t| t.trim().to_string())
            .filter(|t| !t.is_empty())
            .collect();

        let (header, blocks, keys) = if file_path.exists() {
            let mut file = std::fs::File::open(file_path)?;
            let envelope = read_raw_envelope(&mut file)?;
            let (keys, header) = self.resolve_keys_for_envelope(&envelope)?;
            let mut blocks = BTreeMap::new();
            for b_id in header.block_index_map.keys() {
                let pair =
                    read_and_decrypt_block_from_file(&mut file, &envelope, &header, b_id, &keys)?;
                blocks.insert(b_id.clone(), pair);
            }
            (header, blocks, keys)
        } else {
            let proj = project_id
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .unwrap_or_else(|| {
                    file_path
                        .file_stem()
                        .and_then(|s| s.to_str())
                        .filter(|s| !s.is_empty())
                        .unwrap_or("default_project")
                        .to_string()
                });
            let mdl = model_id
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or("oorty_desktop")
                .to_string();
            let keys = self.resolve_device_keys(Some(&proj), Some(&mdl))?;
            let header = AifHeader {
                format_version: "AIF_V4".to_string(),
                project_id: proj,
                model_id: mdl,
                global_metadata: serde_json::json!({
                    "created_at": chrono::Utc::now().to_rfc3339()
                }),
                block_index_map: BTreeMap::new(),
                graph_links: Vec::new(),
            };
            (header, BTreeMap::new(), keys)
        };

        let now = chrono::Utc::now();
        let mut block_id = format!("note_{}_{}", now.timestamp_millis(), blocks.len());
        let mut suffix = blocks.len();
        while blocks.contains_key(&block_id) {
            suffix += 1;
            block_id = format!("note_{}_{}", now.timestamp_millis(), suffix);
        }

        let entry = BlockEntry {
            ring,
            offset: 0,
            size: 0,
            salt: String::new(),
            mac_tag: String::new(),
            importance: clamped_importance,
            timestamp: now.timestamp(),
            topic_tags: clean_tags.clone(),
            metadata: serde_json::json!({ "summary": summary }),
        };

        let val = serde_json::json!({
            "summary": summary,
            "text": processed_text,
            "tags": clean_tags,
        });

        self.upsert_block_with_state(file_path, header, blocks, &keys, &block_id, val, entry)
    }

    pub fn upsert_block(
        &self,
        file_path: &Path,
        block_id: &str,
        val: serde_json::Value,
        entry: BlockEntry,
        project_id: Option<&str>,
        model_id: Option<&str>,
    ) -> Result<AifInspectResult, AifError> {
        let (header, blocks, keys) = if file_path.exists() {
            let mut file = std::fs::File::open(file_path)?;
            let envelope = read_raw_envelope(&mut file)?;
            let (keys, header) = self.resolve_keys_for_envelope(&envelope)?;
            let mut blocks = BTreeMap::new();
            for b_id in header.block_index_map.keys() {
                let pair =
                    read_and_decrypt_block_from_file(&mut file, &envelope, &header, b_id, &keys)?;
                blocks.insert(b_id.clone(), pair);
            }
            (header, blocks, keys)
        } else {
            let proj = project_id.unwrap_or("default_project").to_string();
            let mdl = model_id.unwrap_or("oorty_desktop").to_string();
            let keys = self.resolve_device_keys(Some(&proj), Some(&mdl))?;
            let header = AifHeader {
                format_version: "AIF_V4".to_string(),
                project_id: proj,
                model_id: mdl,
                global_metadata: serde_json::json!({
                    "created_at": chrono::Utc::now().to_rfc3339()
                }),
                block_index_map: BTreeMap::new(),
                graph_links: Vec::new(),
            };
            (header, BTreeMap::new(), keys)
        };

        self.upsert_block_with_state(file_path, header, blocks, &keys, block_id, val, entry)
    }

    #[allow(clippy::too_many_arguments)]
    fn upsert_block_with_state(
        &self,
        file_path: &Path,
        header: AifHeader,
        mut blocks: BlockMap,
        keys: &DerivedKeys,
        block_id: &str,
        val: serde_json::Value,
        entry: BlockEntry,
    ) -> Result<AifInspectResult, AifError> {
        blocks.insert(block_id.to_string(), (val, entry));
        write_file_v4(file_path, header, &blocks, keys)?;
        self.inspect_header(file_path)
    }

    pub fn search_blocks(
        &self,
        file_path: &Path,
        query: &str,
    ) -> Result<Vec<AifSearchMatch>, AifError> {
        let q_lower = query.trim().to_lowercase();
        let (_header, blocks) = self.read_all_blocks(file_path)?;
        let mut matches = Vec::new();

        for (b_id, (val, entry)) in blocks {
            let tag_match = q_lower.is_empty()
                || entry
                    .topic_tags
                    .iter()
                    .any(|t| t.to_lowercase().contains(&q_lower));
            let summary = entry_summary(&entry);
            let summary_match = q_lower.is_empty()
                || summary
                    .as_ref()
                    .map(|s| s.to_lowercase().contains(&q_lower))
                    .unwrap_or(false);
            let text_match = q_lower.is_empty() || val.to_string().to_lowercase().contains(&q_lower);

            if tag_match || summary_match || text_match {
                let preview = val
                    .get("text")
                    .and_then(|t| t.as_str())
                    .map(|s| s.chars().take(160).collect())
                    .unwrap_or_else(|| val.to_string().chars().take(160).collect());
                matches.push(AifSearchMatch {
                    id: b_id,
                    ring: entry.ring,
                    importance: entry.importance,
                    timestamp: entry.timestamp,
                    summary,
                    tags: entry.topic_tags,
                    preview,
                    data: val,
                });
            }
        }

        matches.sort_by(|a, b| {
            b.importance
                .partial_cmp(&a.importance)
                .unwrap_or(std::cmp::Ordering::Equal)
                .then_with(|| b.timestamp.cmp(&a.timestamp))
        });
        Ok(matches)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY_HEX: &str = "a87239a66fe6cfe8d8326c148635316d624aaf9c6d9a05fd0b8c26ada3ed5b6b";
    const AI_B64: &str = "QUlGBAAAAyXcWuYZ6ukZDYLF4DND/x2M7mU52ujIEhn6NR9OF4Cvr3siZm9ybWF0X3ZlcnNpb24iOiJBSUZfVjQiLCJwcm9qZWN0X2lkIjoiZ29sZGVuX3Byb2oiLCJtb2RlbF9pZCI6ImdvbGRlbl9tb2RlbCIsImdsb2JhbF9tZXRhZGF0YSI6eyJjcmVhdGVkX2F0IjoiMjAyNi0xMS0yNVQxMDozODoxNS4yNjM2ODc4MjUrMDA6MDAifSwiYmxvY2tfaW5kZXhfbWFwIjp7Im5vdGVfMTc5NTYwMzA5NTI3MF8wIjp7InJpbmciOiJJTlQxNl9DT1JFIiwib2Zmc2V0IjowLCJzaXplIjo5NCwic2FsdCI6Ijc3YzgyYTBkZDM5NDNjZGE0M2JiZTlkMmFkMGRlMGYxIiwibWFjX3RhZyI6IjAzYTliODQ3YTAyNTg2NGU5YzRjZWZiMzQxMTllZDkzMjkzODY2OTBjMzllYzBmY2Q4ZTIzMWU3NzY0NGE0YTUiLCJpbXBvcnRhbmNlIjowLjksInRpbWVzdGFtcCI6MTc5NTYwMzA5NSwidG9waWNfdGFncyI6WyJhcmNoIiwiZ29sZGVuIl0sIm1ldGFkYXRhIjp7InN1bW1hcnkiOiJDb3JlIGludmFyaWFudCBnb2xkZW4gYmxvY2sifX0sIm5vdGVfMTc5NTYwMzA5NTI3Nl8xIjp7InJpbmciOiJJTlQ4X1JJTkciLCJvZmZzZXQiOjk0LCJzaXplIjo5Nywic2FsdCI6ImM0YjZmZGM4ODY5NmQ1MjYxZWZmZTQyODEzY2Y4YTU2IiwibWFjX3RhZyI6IjBjZjEyMGZmMWY1YTFkNmY1MTA2NDQ2ZTE0Yzc3YzdmN2UzOGYwNTFjYjI4NDY5YzE3NTViYjEyNmJmZDBkMDkiLCJpbXBvcnRhbmNlIjowLjQ1LCJ0aW1lc3RhbXAiOjE3OTU2MDMwOTUsInRvcGljX3RhZ3MiOlsiaW1wbCJdLCJtZXRhZGF0YSI6eyJzdW1tYXJ5IjoiVGhlIHF1aWNrIGJyb3duIGZveCBpcyBpbiB0aGUgcmluZyJ9fX0sImdyYXBoX2xpbmtzIjpbXX2O0teNXWXBdSnSqVe4zU4LSaNw8uO7rCYP1zij/C9XTrzowzVMjwryNcNB/sPZBuJHWup5JGxhR6I1K0baYnPKtj+cWZXcl4/a7PSIa7XuZPOtR5kiKlWU9Q8g30x2AMy1eF7iE8BdTk1wwKIECxG/5HxSe8kTyLTxvAeHAZtnZrmnfxMn8yqNcw/zzhnu4AyL/ng8zDnGTc3h/grgvCn3OqG5oDfBHo1DuuHl+H5ndIuajWjgo1iYddAH8qEI8w==";

    fn decode_b64(input: &str) -> Vec<u8> {
        let mut out = Vec::with_capacity(input.len() * 3 / 4);
        let mut buf = 0u32;
        let mut bits = 0u8;
        for b in input.bytes() {
            let val = match b {
                b'A'..=b'Z' => b - b'A',
                b'a'..=b'z' => b - b'a' + 26,
                b'0'..=b'9' => b - b'0' + 52,
                b'+' => 62,
                b'/' => 63,
                b'=' => break,
                b'\r' | b'\n' | b' ' => continue,
                _ => panic!("invalid base64 byte: {}", b),
            };
            buf = (buf << 6) | (val as u32);
            bits += 6;
            if bits >= 8 {
                bits -= 8;
                out.push(((buf >> bits) & 0xFF) as u8);
            }
        }
        out
    }

    fn golden_key() -> [u8; 32] {
        let bytes = hex::decode(KEY_HEX).expect("valid hex key");
        let mut key = [0u8; 32];
        key.copy_from_slice(&bytes);
        key
    }

    #[test]
    fn golden_vector_decodes_both_orbital_blocks() {
        let temp_dir = std::env::temp_dir().join(format!(
            "oorty_aif_golden_{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&temp_dir).unwrap();
        let file_path = temp_dir.join("golden.ai");
        std::fs::write(&file_path, decode_b64(AI_B64)).unwrap();

        let store = AifStore::with_master_key(golden_key());
        let inspected = store.inspect_header(&file_path).expect("inspect header");
        assert_eq!(inspected.format_version, "AIF_V4");
        assert_eq!(inspected.project_id, "golden_proj");
        assert_eq!(inspected.model_id, "golden_model");
        assert_eq!(inspected.block_count, 2);
        assert_eq!(inspected.ring_counts.get("INT16_CORE"), Some(&1));
        assert_eq!(inspected.ring_counts.get("INT8_RING"), Some(&1));
        assert_eq!(inspected.ring_counts.get("INT2_CRUST"), Some(&0));

        let b0 = store
            .read_block(&file_path, "note_1795603095270_0")
            .expect("decrypt block 0");
        assert_eq!(b0.entry.ring, OrbitalRing::Int16Core);
        assert!((b0.entry.importance - 0.9).abs() < 1e-9);
        assert_eq!(b0.summary.as_deref(), Some("Core invariant golden block"));
        assert_eq!(b0.tags, vec!["arch", "golden"]);

        let b1 = store
            .read_block(&file_path, "note_1795603095276_1")
            .expect("decrypt block 1");
        assert_eq!(b1.entry.ring, OrbitalRing::Int8Ring);
        assert!((b1.entry.importance - 0.45).abs() < 1e-9);
        assert_eq!(
            b1.summary.as_deref(),
            Some("The quick brown fox is in the ring")
        );
        assert_eq!(b1.tags, vec!["impl"]);
        assert_eq!(b1.text.as_deref(), Some("quick brown fox ring"));

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn tamper_rejection_on_header_mac_and_block_mac() {
        let temp_dir = std::env::temp_dir().join(format!(
            "oorty_aif_tamper_{}",
            uuid::Uuid::new_v4()
        ));
        std::fs::create_dir_all(&temp_dir).unwrap();
        let raw = decode_b64(AI_B64);

        let store = AifStore::with_master_key(golden_key());

        // 1. Tamper header MAC (byte 10 inside 8..40)
        let bad_hmac_path = temp_dir.join("bad_hmac.ai");
        let mut bad_hmac = raw.clone();
        bad_hmac[10] ^= 0xFF;
        std::fs::write(&bad_hmac_path, &bad_hmac).unwrap();
        assert!(matches!(
            store.inspect_header(&bad_hmac_path),
            Err(AifError::Integrity(_))
        ));

        // 2. Tamper header JSON (byte 50)
        let bad_hdr_path = temp_dir.join("bad_hdr.ai");
        let mut bad_hdr = raw.clone();
        bad_hdr[50] ^= 0x01;
        std::fs::write(&bad_hdr_path, &bad_hdr).unwrap();
        assert!(matches!(
            store.inspect_header(&bad_hdr_path),
            Err(AifError::Integrity(_))
        ));

        // 3. Tamper block ciphertext (last byte of payload)
        let bad_blk_path = temp_dir.join("bad_blk.ai");
        let mut bad_blk = raw.clone();
        let last = bad_blk.len() - 1;
        bad_blk[last] ^= 0x5A;
        std::fs::write(&bad_blk_path, &bad_blk).unwrap();
        assert!(store.inspect_header(&bad_blk_path).is_ok());
        assert!(matches!(
            store.read_block(&bad_blk_path, "note_1795603095276_1"),
            Err(AifError::Integrity(_))
        ));

        // 4. Wrong master key rejected
        let wrong_store = AifStore::with_master_key([0x11u8; 32]);
        let valid_path = temp_dir.join("valid.ai");
        std::fs::write(&valid_path, &raw).unwrap();
        assert!(matches!(
            wrong_store.inspect_header(&valid_path),
            Err(AifError::Integrity(_))
        ));

        let _ = std::fs::remove_dir_all(&temp_dir);
    }

    #[test]
    fn atomic_write_and_read_roundtrip_and_key_resolution() {
        let temp_dir = std::env::temp_dir().join(format!(
            "oorty_aif_roundtrip_{}",
            uuid::Uuid::new_v4()
        ));
        let home_dir = temp_dir.join("home");
        std::fs::create_dir_all(&home_dir).unwrap();
        let ai_path = temp_dir.join("workspace.ai");

        let store = AifStore::with_home_dir(home_dir.clone());
        let first = store
            .append_note(
                &ai_path,
                "Core architecture invariant",
                Some("Always rewrite full AIF v4 container atomically"),
                0.92,
                vec!["arch".into(), "atomic".into()],
                Some("oorty_test"),
                Some("rust_codec"),
            )
            .expect("append core note");
        assert_eq!(first.block_count, 1);
        assert_eq!(first.ring_counts.get("INT16_CORE"), Some(&1));

        // Verify .oorty/aif/aif_device.key was created with 0600 on Unix
        let device_key_path = home_dir.join(".oorty").join("aif").join("aif_device.key");
        assert!(device_key_path.exists());
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(&device_key_path)
                .unwrap()
                .permissions()
                .mode()
                & 0o777;
            assert_eq!(mode, 0o600);
        }

        // Verify no leftover .tmp file
        let tmp_path = PathBuf::from(format!("{}.tmp", ai_path.display()));
        assert!(!tmp_path.exists());

        // Append INT8_RING and INT2_CRUST notes so header_len shifts payload_start
        store
            .append_note(
                &ai_path,
                "The helper words in a ring note",
                Some("The quick test for the ring"),
                0.50,
                vec!["ring".into()],
                None,
                None,
            )
            .expect("append ring note");

        let third = store
            .append_note(
                &ai_path,
                "Crust summary",
                Some("This is a transient observation that gets summarized in the crust ring"),
                0.15,
                vec!["crust".into()],
                None,
                None,
            )
            .expect("append crust note");

        assert_eq!(third.block_count, 3);
        assert_eq!(third.ring_counts.get("INT16_CORE"), Some(&1));
        assert_eq!(third.ring_counts.get("INT8_RING"), Some(&1));
        assert_eq!(third.ring_counts.get("INT2_CRUST"), Some(&1));
        assert!(!tmp_path.exists());

        // All blocks decrypt and verify cleanly after header_len shifted
        let (_hdr, all) = store.read_all_blocks(&ai_path).expect("read all blocks");
        assert_eq!(all.len(), 3);

        let ring_matches = store.search_blocks(&ai_path, "quick").expect("search");
        assert_eq!(ring_matches.len(), 1);
        assert_eq!(ring_matches[0].ring, OrbitalRing::Int8Ring);
        assert_eq!(
            ring_matches[0].data.get("text").and_then(|v| v.as_str()),
            Some("quick test ring")
        );

        let crust_matches = store.search_blocks(&ai_path, "crust").expect("search crust");
        assert_eq!(crust_matches.len(), 1);
        assert!(crust_matches[0]
            .data
            .get("text")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .starts_with("[INT2 Deep Summary]: "));

        let _ = std::fs::remove_dir_all(&temp_dir);
    }
}
