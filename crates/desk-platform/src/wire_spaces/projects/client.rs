use super::{CreateProject, EditProject, Project};
use crate::{ErrorKind, Platform, PlatformError, Result, http::encode, spaces::space_path};
use desk_sys::net::Method;
use serde::{Deserialize, Serialize};
use serde_json::json;

pub(super) fn space_root(id: &str) -> Result<String> {
    if id.is_empty()
        || id.len() > 128
        || !id.as_bytes()[0].is_ascii_alphanumeric()
        || !id
            .bytes()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, b'-' | b'_'))
    {
        return Err(PlatformError::new(
            ErrorKind::Invalid,
            "Choose a valid space.",
        ));
    }
    Ok(space_path(id))
}
pub(super) fn project_path(space: &str, code: &str) -> Result<String> {
    if !valid_code(code) {
        return Err(PlatformError::new(
            ErrorKind::Invalid,
            "Choose a valid project code.",
        ));
    }
    Ok(format!("{}/projects/{}", space_root(space)?, encode(code)))
}
pub(super) fn valid_code(code: &str) -> bool {
    (2..=10).contains(&code.len())
        && code.as_bytes()[0].is_ascii_uppercase()
        && code
            .bytes()
            .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
}

#[derive(Debug, Serialize)]
pub struct ProjectList {
    pub projects: Vec<Project>,
    pub can_create: Option<bool>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum ProjectCollection {
    List(Vec<Project>),
    Page {
        #[serde(alias = "projects")]
        items: Vec<Project>,
        can_create: Option<bool>,
    },
}
#[derive(Deserialize)]
#[serde(untagged)]
enum Created {
    Wrapped { project: Project },
    Direct(Project),
}

impl Platform {
    pub fn space_projects(&self, space: &str) -> Result<ProjectList> {
        let path = format!("{}/projects", space_root(space)?);
        let list = self.read(Method::Get, &path, None, "space projects")?;
        let (projects, can_create) = match list {
            ProjectCollection::List(rows) => (rows, None),
            ProjectCollection::Page { items, can_create } => (items, can_create),
        };
        Ok(ProjectList {
            projects,
            can_create,
        })
    }
    pub fn space_project(&self, space: &str, code: &str) -> Result<Project> {
        self.read(
            Method::Get,
            &project_path(space, code)?,
            None,
            "space project",
        )
    }
    pub fn create_space_project(&self, space: &str, new: &CreateProject) -> Result<Project> {
        let path = format!("{}/projects", space_root(space)?);
        let result = self.read(Method::Post, &path, Some(&json!(new)), "created project")?;
        Ok(match result {
            Created::Wrapped { project } | Created::Direct(project) => project,
        })
    }
    pub fn edit_space_project(
        &self,
        space: &str,
        code: &str,
        edit: &EditProject,
    ) -> Result<Project> {
        self.read(
            Method::Patch,
            &project_path(space, code)?,
            Some(&json!(edit)),
            "updated project",
        )
    }
    pub fn close_space_project(&self, space: &str, code: &str, revision: u64) -> Result<Project> {
        self.read(
            Method::Post,
            &format!("{}/close", project_path(space, code)?),
            Some(&json!({"expected_revision":revision})),
            "closed project",
        )
    }
}
