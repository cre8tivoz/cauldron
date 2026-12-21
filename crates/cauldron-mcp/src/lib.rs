//! Loopback `127.0.0.1` Model Context Protocol HTTP server routing external
//! agent tool calls through Cauldron's hash-checked action pipeline.
//!
//! Populated in Milestone 4 (`rusty-cauldron-m4-agents`).

/// Workspace crate identifier used by integration sanity checks.
pub const CRATE_NAME: &str = "cauldron-mcp";

#[cfg(test)]
mod tests {
    use super::CRATE_NAME;

    #[test]
    fn crate_identity_is_set() {
        assert_eq!(CRATE_NAME, "cauldron-mcp");
    }
}
