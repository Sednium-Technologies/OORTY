use crate::error::{OortyError, Result};
use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

pub const PRIMARY_URI_SCHEME: &str = "oorty";
pub const LEGACY_URI_SCHEMES: [&str; 1] = ["zcode"];
pub const PRIMARY_DATA_DIR: &str = ".oorty";
pub const LEGACY_DATA_DIR: &str = ".zcode";
pub const MIGRATED_SENTINEL_FILE: &str = ".migrated-from-zcode";
pub const DEFAULT_GITHUB_REPO: &str = "Sednium-Technologies/OORTY";
pub const SUPPORT_EMAIL: &str = "support@sednium.com";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedDeepLink {
    pub scheme: String,
    pub is_legacy_scheme: bool,
    pub route: String,
    pub params: BTreeMap<String, String>,
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            if let (Some(hi), Some(lo)) = (
                (bytes[i + 1] as char).to_digit(16),
                (bytes[i + 2] as char).to_digit(16),
            ) {
                out.push(((hi << 4) | lo) as u8);
                i += 3;
                continue;
            }
        } else if bytes[i] == b'+' {
            out.push(b' ');
            i += 1;
            continue;
        }
        out.push(bytes[i]);
        i += 1;
    }
    String::from_utf8_lossy(&out).into_owned()
}

pub fn parse_deep_link(raw_url: &str) -> Option<ParsedDeepLink> {
    let trimmed = raw_url.trim();
    let colon_idx = trimmed.find(':')?;
    let scheme = trimmed[..colon_idx].to_ascii_lowercase();
    let is_legacy_scheme = LEGACY_URI_SCHEMES.contains(&scheme.as_str());
    if scheme != PRIMARY_URI_SCHEME && !is_legacy_scheme {
        return None;
    }

    let after_colon = &trimmed[colon_idx + 1..];
    let rest = after_colon.strip_prefix("//").unwrap_or(after_colon);
    let without_fragment = rest.split('#').next().unwrap_or(rest);
    let (route_raw, query_raw) = match without_fragment.split_once('?') {
        Some((r, q)) => (r, Some(q)),
        None => (without_fragment, None),
    };

    let route = route_raw.trim_matches('/').to_string();
    let mut params = BTreeMap::new();
    if let Some(query) = query_raw {
        for pair in query.split('&') {
            if pair.is_empty() {
                continue;
            }
            let (k, v) = match pair.split_once('=') {
                Some((k, v)) => (percent_decode(k), percent_decode(v)),
                None => (percent_decode(pair), String::new()),
            };
            if !k.is_empty() {
                params.insert(k, v);
            }
        }
    }

    Some(ParsedDeepLink {
        scheme,
        is_legacy_scheme,
        route,
        params,
    })
}

fn copy_dir_recursive_no_overwrite(src: &Path, dst: &Path) -> Result<()> {
    fs::create_dir_all(dst)?;
    for entry in fs::read_dir(src)? {
        let entry = entry?;
        let file_type = entry.file_type()?;
        if file_type.is_symlink() {
            continue;
        }
        let target = dst.join(entry.file_name());
        if file_type.is_dir() {
            copy_dir_recursive_no_overwrite(&entry.path(), &target)?;
        } else if file_type.is_file() && !target.exists() {
            fs::copy(entry.path(), &target)?;
        }
    }
    Ok(())
}

pub fn resolve_or_migrate_data_dir_in(base_dir: &Path) -> Result<PathBuf> {
    let primary = base_dir.join(PRIMARY_DATA_DIR);
    let legacy = base_dir.join(LEGACY_DATA_DIR);
    let sentinel = primary.join(MIGRATED_SENTINEL_FILE);

    if sentinel.exists() {
        return Ok(primary);
    }

    let primary_missing_or_empty = match fs::read_dir(&primary) {
        Ok(mut entries) => entries.next().is_none(),
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => true,
        Err(err) => return Err(err.into()),
    };

    if primary_missing_or_empty && legacy.is_dir() {
        copy_dir_recursive_no_overwrite(&legacy, &primary)?;
        fs::write(&sentinel, "migrated\n")?;
    } else if !primary.exists() {
        fs::create_dir_all(&primary)?;
    }

    Ok(primary)
}

pub fn resolve_or_migrate_data_dir() -> Result<PathBuf> {
    let home = dirs::home_dir()
        .ok_or_else(|| OortyError::Config("Cannot determine user home directory".into()))?;
    resolve_or_migrate_data_dir_in(&home)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_test_dir(prefix: &str) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("{prefix}-{}", uuid::Uuid::new_v4()));
        fs::create_dir_all(&dir).expect("create temp test dir");
        dir
    }

    #[test]
    fn brand_constants_match_sednium_identity() {
        assert_eq!(PRIMARY_URI_SCHEME, "oorty");
        assert_eq!(LEGACY_URI_SCHEMES, ["zcode"]);
        assert_eq!(PRIMARY_DATA_DIR, ".oorty");
        assert_eq!(LEGACY_DATA_DIR, ".zcode");
        assert_eq!(DEFAULT_GITHUB_REPO, "Sednium-Technologies/OORTY");
        assert_eq!(SUPPORT_EMAIL, "support@sednium.com");
    }

    #[test]
    fn parse_deep_link_accepts_primary_and_legacy_schemes() {
        let primary = parse_deep_link("oorty://oauth/callback?state=s1&code=c2#frag")
            .expect("parse oorty link");
        assert_eq!(primary.scheme, "oorty");
        assert!(!primary.is_legacy_scheme);
        assert_eq!(primary.route, "oauth/callback");
        assert_eq!(primary.params.get("state").map(String::as_str), Some("s1"));
        assert_eq!(primary.params.get("code").map(String::as_str), Some("c2"));

        let legacy = parse_deep_link("ZCODE:///workspace/open?path=%2Ftmp%2Fmy%20repo")
            .expect("parse legacy zcode link");
        assert_eq!(legacy.scheme, "zcode");
        assert!(legacy.is_legacy_scheme);
        assert_eq!(legacy.route, "workspace/open");
        assert_eq!(
            legacy.params.get("path").map(String::as_str),
            Some("/tmp/my repo")
        );

        assert!(parse_deep_link("https://oorty.sednium.com/oauth/callback").is_none());
        assert!(parse_deep_link("not a url").is_none());
    }

    #[test]
    fn resolve_or_migrate_data_dir_migrates_once_and_preserves_idempotency() {
        let base = temp_test_dir("oorty-brand-migrate");
        let legacy = base.join(LEGACY_DATA_DIR);
        fs::create_dir_all(legacy.join("v2")).expect("create legacy dir");
        fs::write(legacy.join("v2").join("setting.json"), "{\"theme\":\"dark\"}")
            .expect("write legacy setting");

        let resolved = resolve_or_migrate_data_dir_in(&base).expect("first resolve");
        assert_eq!(resolved, base.join(PRIMARY_DATA_DIR));
        assert!(resolved.join(MIGRATED_SENTINEL_FILE).exists());
        assert_eq!(
            fs::read_to_string(resolved.join("v2").join("setting.json")).expect("read migrated"),
            "{\"theme\":\"dark\"}"
        );

        fs::write(resolved.join("v2").join("setting.json"), "{\"theme\":\"light\"}")
            .expect("update primary");
        fs::write(legacy.join("v2").join("extra.txt"), "should-not-copy")
            .expect("add late legacy file");

        let second = resolve_or_migrate_data_dir_in(&base).expect("second resolve");
        assert_eq!(second, resolved);
        assert_eq!(
            fs::read_to_string(second.join("v2").join("setting.json")).expect("read primary"),
            "{\"theme\":\"light\"}"
        );
        assert!(!second.join("v2").join("extra.txt").exists());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn resolve_or_migrate_data_dir_creates_fresh_primary_when_legacy_absent() {
        let base = temp_test_dir("oorty-brand-fresh");
        let resolved = resolve_or_migrate_data_dir_in(&base).expect("fresh resolve");
        assert!(resolved.is_dir());
        assert!(!resolved.join(MIGRATED_SENTINEL_FILE).exists());
        let _ = fs::remove_dir_all(&base);
    }
}
