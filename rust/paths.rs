use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub app_dir: PathBuf,
    pub settings: PathBuf,
    pub analytics_database: PathBuf,
    pub litert_config: PathBuf,
    pub litert_config_managed: PathBuf,
}

impl AppPaths {
    pub fn resolve() -> Option<Self> {
        let data_dir = dirs::data_dir()?;
        let app_dir = data_dir.join(".berkeliumlabs").join("io");
        let litert_config = dirs::home_dir()?
            .join(".litert-lm")
            .join("config.json");
        let litert_config_managed = app_dir.join("config.json");

        Some(Self {
            app_dir: app_dir.clone(),
            settings: app_dir.join("settings.json"),
            analytics_database: app_dir.join("analytics.duckdb"),
            litert_config,
            litert_config_managed,
        })
    }

    pub fn create_directories(&self) -> std::io::Result<()> {
        std::fs::create_dir_all(&self.app_dir)?;
        if let Some(parent) = self.litert_config.parent() {
            std::fs::create_dir_all(parent)?;
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn app_paths_share_the_userdata_directory() {
        let Some(paths) = AppPaths::resolve() else {
            return;
        };
        assert_eq!(paths.settings.parent(), paths.analytics_database.parent());
        assert_eq!(paths.settings.parent(), paths.litert_config_managed.parent());
        assert_eq!(
            paths.litert_config_managed.file_name().and_then(|n| n.to_str()),
            Some("config.json")
        );
    }
}
