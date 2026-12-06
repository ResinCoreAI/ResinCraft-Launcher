//! Mods and plugins on an FMCH server. The launcher picks a set that fits the server (versions, dependencies, no
//! client-only mods); ResinCraft Relay downloads the files from Modrinth or CurseForge, sends them to the server over
//! SFTP (so the player's internet isn't used) and deletes its copy once they're sent. Only files ResinCraft installed
//! are listed or removed. The relay side doesn't exist yet: `MockClient` answers these for now (mock.rs).

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Addon {
    pub project_id: String,
    pub title: String,
    pub version: String,
    /// "modrinth", "curseforge", … (the UI's AddonSource).
    pub source: String,
    pub file: String,
    pub icon_url: Option<String>,
    /// Installed because these need it.
    pub required_by: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct AddonHit {
    pub project_id: String,
    pub title: String,
    pub description: String,
    pub author: String,
    pub downloads: u64,
    pub source: String,
    pub icon_url: Option<String>,
    pub url: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct PlanFile {
    pub project_id: String,
    pub title: String,
    pub version: String,
    pub file: String,
    pub size: u64,
    pub source: String,
    pub required_by: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Skipped {
    pub title: String,
    /// "clientOnly" or "noVersion".
    pub reason: String,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Plan {
    pub add: Vec<PlanFile>,
    pub remove: Vec<PlanFile>,
    pub skipped: Vec<Skipped>,
    /// Bytes the relay sends.
    pub bytes: u64,
    /// The server stops while files change and starts again after.
    pub restart: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum JobStage {
    Queued,
    Stopping,
    Sending,
    Removing,
    Starting,
    Done,
    Failed,
}

impl JobStage {
    pub fn finished(self) -> bool {
        matches!(self, JobStage::Done | JobStage::Failed)
    }
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Job {
    pub id: String,
    pub server_id: String,
    pub stage: JobStage,
    /// Files sent so far / to send.
    pub done: u32,
    pub total: u32,
    /// Files to remove.
    pub removing: u32,
    pub restart: bool,
    pub bytes: u64,
    pub total_bytes: u64,
    /// The file being sent.
    pub current: Option<String>,
    /// An error code the UI translates (servers.fmch.error.<code>) when failed.
    pub error: Option<String>,
}
