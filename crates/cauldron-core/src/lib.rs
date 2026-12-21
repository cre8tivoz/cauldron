//! Core engine types for Cauldron: projects, atomic hash-checked file writes,
//! multi-file undo history, run ledger, and recovery drafts.
//!
//! Populated in Milestone 2 (`rusty-cauldron-m2-core-engine`).

/// Workspace crate identifier used by integration sanity checks.
pub const CRATE_NAME: &str = "cauldron-core";

#[cfg(test)]
mod tests {
    use super::CRATE_NAME;

    #[test]
    fn crate_identity_is_set() {
        assert_eq!(CRATE_NAME, "cauldron-core");
    }
}
