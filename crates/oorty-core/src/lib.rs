pub mod brand;
pub mod config;
pub mod device;
pub mod error;
pub mod telemetry;

pub use brand::{
    parse_deep_link, resolve_or_migrate_data_dir, resolve_or_migrate_data_dir_in, ParsedDeepLink,
    DEFAULT_GITHUB_REPO, LEGACY_DATA_DIR, LEGACY_URI_SCHEMES, MIGRATED_SENTINEL_FILE,
    PRIMARY_DATA_DIR, PRIMARY_URI_SCHEME, SUPPORT_EMAIL,
};
pub use config::{get_app_data_dir, get_home_dir, load_config, save_config, AppConfig};
pub use device::get_or_create_device_id;
pub use error::{OortyError, Result};
pub use telemetry::init_logging;
