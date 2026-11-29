use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
pub struct SystemSpecs {
    pub total_ram_bytes: u64,
    pub available_ram_bytes: u64,
    pub cpu_brand: String,
    pub physical_cores: usize,
    pub logical_cores: usize,
    pub gpu_name: Option<String>,
    pub gpu_vram_bytes: Option<u64>,
    pub npu_available: bool,
    pub npu_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ConfigLimits {
    pub max_num_tokens: u32,
    pub max_output_tokens: u32,
    pub threads: u32,
    pub backends: Vec<String>,
}

pub fn compute_config_limits(specs: &SystemSpecs) -> ConfigLimits {
    let ram_gib = specs.total_ram_bytes / (1024 * 1024 * 1024);
    let max_output_tokens = if ram_gib < 8 {
        2_048
    } else if ram_gib < 16 {
        4_096
    } else if ram_gib < 32 {
        8_192
    } else {
        32_768
    };
    let mut backends = vec!["cpu".to_string()];
    if specs.gpu_name.is_some() {
        backends.push("gpu".to_string());
    }
    if specs.npu_available {
        backends.push("npu".to_string());
    }

    ConfigLimits {
        max_num_tokens: max_output_tokens,
        max_output_tokens,
        threads: specs.logical_cores.clamp(1, 64) as u32,
        backends,
    }
}
