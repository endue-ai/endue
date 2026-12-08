//! Files passed to the Codex CLI. Commas delimit paths in --image, so such paths need aliases.

use desk_sys::{Error, ErrorCode};
use std::{fs, path::PathBuf};
use tempfile::{Builder, TempDir};

#[derive(Default)]
pub(crate) struct Images {
    paths: Vec<PathBuf>,
    staged: Option<TempDir>,
}

impl Images {
    pub(crate) fn prepare(files: Vec<PathBuf>) -> Result<Self, Error> {
        let mut images = Self::default();
        for file in files {
            let extension = file
                .extension()
                .and_then(|ext| ext.to_str())
                .map(str::to_ascii_lowercase)
                .filter(|ext| matches!(ext.as_str(), "png" | "jpg" | "jpeg" | "webp"));
            let readable = file
                .metadata()
                .is_ok_and(|meta| meta.is_file() && meta.len() > 0);
            let Some(extension) = extension.filter(|_| readable) else {
                return Err(Error::new(
                    ErrorCode::InvalidParams,
                    format!(
                        "{} is not an available PNG, JPEG or WebP image",
                        file.display()
                    ),
                ));
            };
            let path = if file.to_string_lossy().contains(',') {
                let temp = if let Some(temp) = &mut images.staged {
                    temp
                } else {
                    let temp = Builder::new().prefix("endue-codex-images-").tempdir()?;
                    if temp.path().to_string_lossy().contains(',') {
                        return Err(Error::new(
                            ErrorCode::InvalidParams,
                            "The temporary image folder contains a comma",
                        ));
                    }
                    images.staged.insert(temp)
                };
                let alias = temp
                    .path()
                    .join(format!("{}.{}", images.paths.len(), extension));
                fs::copy(&file, &alias).map_err(|err| Error::io(&err, file.display()))?;
                alias
            } else {
                file
            };
            images.paths.push(path);
        }
        Ok(images)
    }

    pub(crate) fn paths(&self) -> &[PathBuf] {
        &self.paths
    }
}
