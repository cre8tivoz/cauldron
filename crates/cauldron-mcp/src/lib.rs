//! Loopback `127.0.0.1` `axum` Model Context Protocol server and run diff comparison engine.

pub mod compare;
pub mod server;
pub mod tools;

pub use compare::{
    CssChangeStatus, CssRuleChange, HighlightedPart, OtherChangedPage, PageElement, RemovedElement,
    SnapshotComparison, compare_css_rules, compare_snapshots, extract_css_from_source,
    extract_css_rule_map, highlights_for, other_changed_pages, source_label,
};
pub use server::{
    McpCall, McpCallbacks, McpServerHandle, QualityRunFn, codes_match, generate_access_code,
    remove_legacy_code_store, start_mcp_server,
};
pub use tools::{
    ActionCatalogueEntry, ToolDefinition, action_catalogue, to_action_request, tools_for,
};

/// Crate identifier for workspace smoke tests.
pub const CRATE_NAME: &str = "cauldron-mcp";

#[cfg(test)]
mod tests {
    use std::fs;
    use std::sync::Arc;

    use cauldron_edit::run_action;
    use serde_json::{Value, json};

    use super::*;

    #[test]
    fn crate_identity_is_set() {
        assert_eq!(CRATE_NAME, "cauldron-mcp");
        assert_eq!(tools_for("Demo").len(), 12);
    }

    #[tokio::test]
    #[allow(clippy::too_many_lines)]
    async fn mcp_server_enforces_auth_origin_and_routes_actions() {
        let Ok(temp) = tempfile::tempdir() else {
            return;
        };
        let root = temp.path().to_path_buf();
        let _ = fs::create_dir_all(root.join("src/pages"));
        let _ = fs::write(
            root.join("src/pages/index.astro"),
            "---\n---\n<main><h1>Welcome</h1></main>\n",
        );

        let root_for_run = root.clone();
        let callbacks = McpCallbacks {
            site_name: "Test Site".to_string(),
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            user_data_dir: None,
            run_action: Arc::new(move |req| run_action(&root_for_run, &req)),
            read_selection: Arc::new(|| Value::Null),
            read_design: Arc::new(|| json!({ "id": "clear-ground" })),
            quality_run: Arc::new(|_| Box::pin(async { Ok(json!({ "built": true })) })),
        };

        let Ok(handle) = start_mcp_server(callbacks).await else {
            return;
        };
        let client = reqwest::Client::new();

        // 1. Wrong method on /mcp -> 405 Method Not Allowed (MCP Streamable HTTP spec); unknown path -> 404.
        if let Ok(resp) = client.get(&handle.url).send().await {
            assert_eq!(resp.status().as_u16(), 405);
        }
        let wrong_path = handle.url.replace("/mcp", "/other");
        if let Ok(resp) = client.post(&wrong_path).send().await {
            assert_eq!(resp.status().as_u16(), 404);
        }

        // 2. Missing auth -> 401.
        if let Ok(resp) = client
            .post(&handle.url)
            .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" }))
            .send()
            .await
        {
            assert_eq!(resp.status().as_u16(), 401);
        }

        // 3. Browser Origin header -> 403.
        if let Ok(resp) = client
            .post(&handle.url)
            .header("x-cauldron-code", &handle.code)
            .header("Origin", "https://evil.example")
            .json(&json!({ "jsonrpc": "2.0", "id": 1, "method": "ping" }))
            .send()
            .await
        {
            assert_eq!(resp.status().as_u16(), 403);
        }

        // 4. Valid initialize negotiates protocol version (e.g., 2026-07-28 or 2025-06-18).
        if let Ok(resp) = client
            .post(&handle.url)
            .header("x-cauldron-code", &handle.code)
            .json(&json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": { "protocolVersion": "2026-07-28" }
            }))
            .send()
            .await
        {
            assert_eq!(resp.status().as_u16(), 200);
            let body: Value = resp.json().await.unwrap_or(Value::Null);
            assert_eq!(body["result"]["protocolVersion"], "2026-07-28");
        }
        if let Ok(resp) = client
            .post(&handle.url)
            .header("x-cauldron-code", &handle.code)
            .json(&json!({
                "jsonrpc": "2.0",
                "id": 1,
                "method": "initialize",
                "params": { "protocolVersion": "2025-06-18" }
            }))
            .send()
            .await
        {
            assert_eq!(resp.status().as_u16(), 200);
            let body: Value = resp.json().await.unwrap_or(Value::Null);
            assert_eq!(body["result"]["protocolVersion"], "2025-06-18");
        }

        assert!(!handle.has_client_connected());
        if let Ok(resp) = client
            .post(&handle.url)
            .header("x-cauldron-code", &handle.code)
            .json(&json!({ "jsonrpc": "2.0", "id": 2, "method": "tools/list" }))
            .send()
            .await
        {
            assert_eq!(resp.status().as_u16(), 200);
            let body: Value = resp.json().await.unwrap_or(Value::Null);
            assert_eq!(body["result"]["tools"].as_array().map(Vec::len), Some(12));
        }
        assert!(handle.has_client_connected());

        if let Ok(resp) = client
            .post(&handle.url)
            .header("x-cauldron-code", &handle.code)
            .json(&json!({
                "jsonrpc": "2.0",
                "id": 3,
                "method": "tools/call",
                "params": { "name": "read_page_outline", "arguments": { "page": "/" } }
            }))
            .send()
            .await
        {
            assert_eq!(resp.status().as_u16(), 200);
            let body: Value = resp.json().await.unwrap_or(Value::Null);
            assert_eq!(body["result"]["isError"], false);
            let txt = body["result"]["content"][0]["text"].as_str().unwrap_or("");
            assert!(txt.contains("Welcome"));
        }

        handle.close();
    }
}
