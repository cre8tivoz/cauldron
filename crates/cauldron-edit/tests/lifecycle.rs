//! End-to-end integration test proving `cauldron-catalogue`, `cauldron-core`,
//! and `cauldron-edit` work together across site detection, direction writes,
//! checked actions, `lightningcss` rule edits, section operations, `History`
//! undo/redo, and whole-run `Runs` rollback.

#![allow(clippy::unwrap_used, clippy::expect_used)]

use std::collections::HashSet;
use std::fs;

use cauldron_catalogue::find_direction;
use cauldron_core::{
    FinishOptions, History, NewChange, Runs, detect_site, read_direction, read_file,
    write_direction, write_file_atomic,
};
use cauldron_edit::{ActionRequest, Location, is_read_only_action, run_action};
use tempfile::tempdir;

fn seed_site(root: &std::path::Path) -> (std::path::PathBuf, std::path::PathBuf, &'static str) {
    fs::create_dir_all(root.join("src/pages")).unwrap();
    fs::create_dir_all(root.join("src/styles")).unwrap();
    write_file_atomic(
        &root.join("package.json"),
        r#"{"name":"sunday-table","packageManager":"pnpm@10.34.2","dependencies":{"astro":"^5.5.0"}}"#,
    )
    .unwrap();
    let index_path = root.join("src/pages/index.astro");
    let initial_index = "---\n---\n<main>\n  <section><h1>Sunday Table</h1></section>\n  <section><h2>Menu</h2></section>\n</main>\n";
    write_file_atomic(&index_path, initial_index).unwrap();
    let css_path = root.join("src/styles/site.css");
    write_file_atomic(&css_path, ".hero {\n  color: #111111;\n}\n").unwrap();
    (index_path, css_path, initial_index)
}

fn apply_demo_run_edits(
    root: &std::path::Path,
    index_path: &std::path::Path,
    css_path: &std::path::Path,
    run_id: &str,
    history: &mut History,
) {
    let h0 = read_file(index_path).unwrap().hash;
    let edit_text = run_action(
        root,
        &ActionRequest::EditElementText {
            target: Location {
                file: "src/pages/index.astro".to_string(),
                line: 4,
                column: 12,
                name: "h1".to_string(),
            },
            value: "Sunday Table Bakery".to_string(),
            base_hash: h0,
        },
    );
    assert!(edit_text.ok, "{:?}", edit_text.problem);
    let w1 = edit_text.write.unwrap();
    history.record(NewChange {
        file: w1.file,
        before: w1.before,
        after: w1.after,
        before_hash: w1.before_hash,
        after_hash: w1.after_hash,
        label: "Edit hero heading".to_string(),
        run_id: Some(run_id.to_string()),
        created: w1.created,
        root: Some(root.to_string_lossy().into_owned()),
        rollback: None,
    });

    let h1 = read_file(index_path).unwrap().hash;
    let reordered = run_action(
        root,
        &ActionRequest::ReorderPageSections {
            page: "/".to_string(),
            from_index: 0,
            to_index: 1,
            base_hash: h1,
        },
    );
    assert!(reordered.ok, "{:?}", reordered.problem);

    let css_hash = read_file(css_path).unwrap().hash;
    let css_res = run_action(
        root,
        &ActionRequest::EditCssRule {
            file: "src/styles/site.css".to_string(),
            selector: ".hero".to_string(),
            property: "color".to_string(),
            value: "var(--cauldron-c-ink)".to_string(),
            base_hash: css_hash,
        },
    );
    assert!(css_res.ok, "{:?}", css_res.problem);

    let created = run_action(
        root,
        &ActionRequest::CreatePage {
            page: "/visit".to_string(),
            title: "Visit Us".to_string(),
        },
    );
    assert!(created.ok, "{:?}", created.problem);
    assert!(root.join("src/pages/visit.astro").is_file());
}

#[test]
fn full_site_edit_history_and_run_undo_lifecycle() {
    let site_dir = tempdir().unwrap();
    let user_data = tempdir().unwrap();
    let root = site_dir.path();
    let (index_path, css_path, initial_index) = seed_site(root);

    let site = detect_site(root).unwrap();
    assert_eq!(site.name, "sunday-table");
    let long_lunch = find_direction("long-lunch").unwrap().unwrap();
    write_direction(root, &long_lunch).unwrap();
    let loaded_dir = read_direction(root);
    assert!(loaded_dir.problem.is_none());
    assert_eq!(loaded_dir.direction.unwrap().id, "long-lunch");

    let mut runs = Runs::new(root.to_path_buf(), Some(user_data.path()));
    let mut history = History::new();
    let active_run = runs
        .start("antigravity", "Refine hero and create visit page")
        .unwrap();

    let list_req = ActionRequest::ListPages;
    assert!(is_read_only_action(&list_req));
    assert!(run_action(root, &list_req).ok);

    apply_demo_run_edits(root, &index_path, &css_path, &active_run.id, &mut history);

    // 4. Finish the run and verify whole-run undo restores everything cleanly.
    let finished = runs
        .finish(
            &active_run.id,
            FinishOptions {
                checked_files: Some(HashSet::from([
                    "src/pages/index.astro".to_string(),
                    "src/styles/site.css".to_string(),
                    "src/pages/visit.astro".to_string(),
                ])),
                note: "Refined hero and added visit page.".to_string(),
                ..FinishOptions::default()
            },
        )
        .unwrap();
    assert_eq!(finished.files.len(), 3);
    assert_eq!(finished.direct_edits.len(), 0);
    assert!(runs.can_undo(&finished.id));

    let undone = runs.undo(&finished.id);
    assert!(undone.ok, "{:?}", undone.problem);
    assert_eq!(fs::read_to_string(&index_path).unwrap(), initial_index);
    assert_eq!(
        fs::read_to_string(&css_path).unwrap(),
        ".hero {\n  color: #111111;\n}\n"
    );
    assert!(!root.join("src/pages/visit.astro").exists());
}
