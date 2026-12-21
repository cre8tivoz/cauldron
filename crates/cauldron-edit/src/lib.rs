//! AST-backed CSS (`lightningcss`) and span-accurate Astro/HTML editing engine
//! for Cauldron.
//!
//! Populated in Milestone 2 (`rusty-cauldron-m2-core-engine`).

/// Workspace crate identifier used by integration sanity checks.
pub const CRATE_NAME: &str = "cauldron-edit";

#[cfg(test)]
mod tests {
    use super::CRATE_NAME;

    #[test]
    fn crate_identity_is_set() {
        assert_eq!(CRATE_NAME, "cauldron-edit");
    }
}
