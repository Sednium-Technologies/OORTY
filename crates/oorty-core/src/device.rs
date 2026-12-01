use crate::config::get_app_data_dir;
use crate::error::Result;
use std::fs;
use uuid::Uuid;

pub fn get_or_create_device_id() -> Result<String> {
    let device_file = get_app_data_dir()?.join("device_id");
    if device_file.exists() {
        if let Ok(id) = fs::read_to_string(&device_file) {
            let trimmed = id.trim().to_string();
            if !trimmed.is_empty() {
                return Ok(trimmed);
            }
        }
    }

    let uuid_str = Uuid::new_v4().to_string();
    let device_id = format!("oorty-{}", &uuid_str[..18]);
    let _ = fs::write(&device_file, &device_id);
    Ok(device_id)
}
