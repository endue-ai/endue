//! app.json validation against specs/app v0 (the schemas embedded in desk-bridge).

use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::OnceLock;

use desk_bridge::{AppManifest, SCHEMAS, ThemePackage};
use serde_json::{Value, json};

const MANIFEST_ID: &str = "https://endue.ai/specs/app/v0/app.schema.json";
/// The longest name of a field, in bytes: what is wrong in the field says the name each time.
const NAME_MAX: usize = 256;

/// Every schema embedded in desk-bridge (bridge, app and init), for `$ref`s between them.
#[expect(
    clippy::expect_used,
    reason = "the schemas come with the build, whatever the desk is given"
)]
pub(crate) fn schema_registry() -> &'static jsonschema::Registry<'static> {
    static REGISTRY: OnceLock<jsonschema::Registry<'static>> = OnceLock::new();
    REGISTRY.get_or_init(|| {
        let resources = SCHEMAS.iter().map(|(id, text)| {
            let value: Value = serde_json::from_str(text).expect("embedded schema is JSON");
            ((*id).to_owned(), value)
        });
        jsonschema::Registry::new()
            .extend(resources)
            .and_then(|builder| builder.prepare())
            .expect("embedded schemas form a registry")
    })
}

/// The validator of the embedded schema at `uri`.
#[expect(
    clippy::expect_used,
    reason = "the schemas come with the build, whatever the desk is given"
)]
pub(crate) fn schema_validator(uri: &str) -> jsonschema::Validator {
    jsonschema::options()
        .with_registry(schema_registry())
        .should_validate_formats(false)
        .build(&json!({ "$ref": uri }))
        .expect("an embedded schema compiles")
}

fn validator() -> &'static jsonschema::Validator {
    static VALIDATOR: OnceLock<jsonschema::Validator> = OnceLock::new();
    VALIDATOR.get_or_init(|| schema_validator(MANIFEST_ID))
}

/// Validate the app folder `dir`: app.json must match the schema, its entry, when it has one
/// (policy apps have none), must exist, and so must a theme's font and image files and a native
/// app's program for this platform.
/// Returns every problem found, each prefixed with where it is.
pub fn validate_dir(dir: &Path) -> Result<AppManifest, Vec<String>> {
    let text = fs::read_to_string(dir.join("app.json"))
        .map_err(|e| vec![format!("app.json: cannot be read: {e}")])?;
    validate(dir, &text)
}

/// [`validate_dir`], of the app folder `dir` whose app.json is `text`.
pub(crate) fn validate(dir: &Path, text: &str) -> Result<AppManifest, Vec<String>> {
    let value: Value =
        serde_json::from_str(text).map_err(|e| vec![format!("app.json: not valid JSON: {e}")])?;
    if let Some(name) = long_name(&value) {
        let start: String = name.chars().take(32).collect();
        let problem = format!("app.json: the name {start}… is longer than {NAME_MAX} bytes");
        return Err(vec![problem]);
    }
    let problems: Vec<String> = validator()
        .iter_errors(&value)
        .map(|error| format!("app.json{}: {error}", error.instance_path()))
        .collect();
    if !problems.is_empty() {
        return Err(problems);
    }
    let manifest: AppManifest = serde_json::from_value(value)
        .map_err(|e| vec![format!("app.json: does not match the manifest type: {e}")])?;
    if let Some(theme) = &manifest.theme {
        let problems = theme_assets(dir, theme);
        if !problems.is_empty() {
            return Err(problems);
        }
    }
    if let Some(native) = &manifest.native {
        let problems = crate::native::problems(dir, native);
        if !problems.is_empty() {
            return Err(problems);
        }
    }
    let Some(entry) = manifest.entry.as_deref() else {
        return Ok(manifest);
    };
    match inside(dir, entry) {
        Some(file) if file.is_file() => Ok(manifest),
        _ => Err(vec![format!("app.json: entry {entry} does not exist")]),
    }
}

fn long_name(value: &Value) -> Option<&str> {
    match value {
        Value::Object(fields) => fields.iter().find_map(|(name, value)| {
            let long = (name.len() > NAME_MAX).then_some(name.as_str());
            long.or_else(|| long_name(value))
        }),
        Value::Array(items) => items.iter().find_map(long_name),
        _ => None,
    }
}

/// A theme asset's size limit, and all of one theme's together (docs/ko/theme-requirements.md TH-09).
pub const THEME_ASSET_MAX: u64 = 2 << 20;
pub const THEME_ASSETS_MAX: u64 = 8 << 20;

/// A theme's font and image files: each inside the folder, a file, and within the size limits. The
/// schema already holds their extensions to .woff2 and .png, .jpg, .jpeg or .webp.
fn theme_assets(dir: &Path, theme: &ThemePackage) -> Vec<String> {
    let fonts = theme
        .r#type
        .iter()
        .flat_map(|t| t.fonts.iter().flatten())
        .map(|font| ("theme.type.fonts", font.src.as_str()));
    let images = [("light", &theme.light), ("dark", &theme.dark)]
        .into_iter()
        .filter_map(|(scheme, variant)| {
            let image = variant.as_ref()?.backdrop.as_ref()?.image.as_deref()?;
            Some((
                if scheme == "light" {
                    "theme.light.backdrop"
                } else {
                    "theme.dark.backdrop"
                },
                image,
            ))
        });
    let mut problems = Vec::new();
    let mut total = 0;
    for (place, path) in fonts.chain(images) {
        let size = inside(dir, path).and_then(|file| fs::metadata(file).ok());
        match size {
            Some(meta) if meta.is_file() => {
                total += meta.len();
                if meta.len() > THEME_ASSET_MAX {
                    problems.push(format!(
                        "app.json: {place}: {path} is {} bytes, over the {THEME_ASSET_MAX} a theme asset may have",
                        meta.len()
                    ));
                }
            }
            _ => problems.push(format!("app.json: {place}: {path} does not exist")),
        }
    }
    if total > THEME_ASSETS_MAX {
        problems.push(format!(
            "app.json: theme: its assets are {total} bytes, over the {THEME_ASSETS_MAX} a theme may bring"
        ));
    }
    problems
}

/// `dir` joined with the relative `path`, or `None` when the path is absolute or climbs out.
pub fn inside(dir: &Path, path: &str) -> Option<PathBuf> {
    if path.contains('\\') {
        return None;
    }
    let mut out = dir.to_path_buf();
    for component in Path::new(path).components() {
        match component {
            Component::Normal(part) => out.push(part),
            Component::CurDir => {}
            Component::ParentDir | Component::RootDir | Component::Prefix(_) => return None,
        }
    }
    Some(out)
}

/// An id for a folder whose manifest has none: `local.<folder>`, lowercased and dashed.
pub fn fallback_id(dir: &Path) -> String {
    let folder = dir
        .file_name()
        .map(|n| n.to_string_lossy().to_lowercase())
        .unwrap_or_default();
    let cleaned: String = folder
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect();
    let trimmed = cleaned.trim_matches('-');
    let body = if trimmed.is_empty() { "app" } else { trimmed };
    let body = if body.starts_with(|c: char| c.is_ascii_digit()) {
        format!("p{body}")
    } else {
        body.to_owned()
    };
    format!("local.{body}")
}
