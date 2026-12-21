//! Measured site quality checks, contrast/taste verification, Astro build
//! runner, and static/git publishing for Cauldron.
//!
//! Populated in Milestone 3 (`rusty-cauldron-m3-tauri-shell`).

/// Workspace crate identifier used by integration sanity checks.
pub const CRATE_NAME: &str = "cauldron-quality";

#[cfg(test)]
mod tests {
    use super::CRATE_NAME;

    #[test]
    fn crate_identity_is_set() {
        assert_eq!(CRATE_NAME, "cauldron-quality");
    }
}
