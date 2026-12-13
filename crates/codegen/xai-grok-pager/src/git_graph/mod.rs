//! `/git-graph`: a full-screen, read-only view of the repository's commit graph.
//!
//! The overlay asks for work through [`Request`]s; the app runs each off the UI thread with
//! [`run`] and hands the [`Response`] back to the overlay, which drops any it no longer wants.

pub mod data;
pub mod layout;
pub mod tui;

use std::path::PathBuf;

pub use data::Scope;

/// Git work the overlay needs done off the UI thread.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Request {
    /// Read the graph for the repository containing `cwd`.
    Load {
        cwd: PathBuf,
        scope: Scope,
        limit: usize,
        /// Echoed back so a superseded load is ignored.
        generation: u64,
    },
    /// Read the paths one commit changed.
    Files {
        root: PathBuf,
        hash: String,
        parents: Vec<String>,
    },
}

#[derive(Debug)]
pub enum Response {
    Loaded {
        generation: u64,
        result: Result<Box<data::GraphData>, String>,
    },
    Files {
        root: PathBuf,
        hash: String,
        result: Result<Vec<data::FileStat>, String>,
    },
}

impl Request {
    /// The response reporting that this request could not run.
    pub fn fail(&self, error: String) -> Response {
        match self {
            Self::Load { generation, .. } => Response::Loaded {
                generation: *generation,
                result: Err(error),
            },
            Self::Files { root, hash, .. } => Response::Files {
                root: root.clone(),
                hash: hash.clone(),
                result: Err(error),
            },
        }
    }
}

/// Runs a request; blocking, so call it from a blocking task.
pub fn run(request: Request) -> Response {
    match request {
        Request::Load {
            cwd,
            scope,
            limit,
            generation,
        } => Response::Loaded {
            generation,
            result: data::load(&cwd, scope, limit).map(Box::new),
        },
        Request::Files {
            root,
            hash,
            parents,
        } => {
            let result = data::load_files(&root, &hash, &parents);
            Response::Files { root, hash, result }
        }
    }
}

#[cfg(test)]
mod integration_tests;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_failed_load_answers_its_own_generation() {
        let request = Request::Load {
            cwd: PathBuf::from("/nowhere"),
            scope: Scope::All,
            limit: 10,
            generation: 7,
        };
        let Response::Loaded { generation, result } = request.fail("no git".into()) else {
            panic!("a load fails as Loaded");
        };
        assert_eq!(generation, 7);
        assert_eq!(result.err().as_deref(), Some("no git"));
    }

    #[test]
    fn a_failed_file_list_names_its_commit() {
        let request = Request::Files {
            root: PathBuf::from("/repo"),
            hash: "abc123".into(),
            parents: vec!["def456".into()],
        };
        let Response::Files { root, hash, result } = request.fail("gone".into()) else {
            panic!("a file list fails as Files");
        };
        assert_eq!(root, PathBuf::from("/repo"));
        assert_eq!(hash, "abc123");
        assert_eq!(result.err().as_deref(), Some("gone"));
    }

    #[test]
    fn files_of_a_commit_outside_a_repository_is_an_error() {
        let dir = tempfile::tempdir().unwrap();
        let Response::Files { hash, result, .. } = run(Request::Files {
            root: dir.path().to_path_buf(),
            hash: "0123456789abcdef0123456789abcdef01234567".into(),
            parents: Vec::new(),
        }) else {
            panic!("Files answers Files");
        };
        assert_eq!(hash, "0123456789abcdef0123456789abcdef01234567");
        assert!(result.is_err(), "{result:?}");
    }
}
