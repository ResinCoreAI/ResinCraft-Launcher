//! Shared foundation used by every feature group: context, events/tasks, HTTP + downloads,
//! paths, settings, instances, OS integration and the IPC router.

pub mod art;
pub mod automemory;
pub mod autobackup;
pub mod backup;
pub mod backup_prar;
pub mod backupfiles;
pub mod memory;
pub mod ctx;
pub mod events;
pub mod fsutil;
pub mod gamelib;
pub mod instances;
pub mod net;
pub mod paths;
pub mod router;
pub mod settings;
pub mod shell;
pub mod shortcut;
pub mod storage;
pub mod text;
pub mod types;

pub use router::Args;
