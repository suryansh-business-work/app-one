//! Uploaded pictures looked at by the model, which is played by `ai_reply`.

use super::*;
use crate::scan::waiting;

const PNG: &[u8] = b"\x89PNG\r\n\x1a\n\0\0\0\rIHDR\0\0\0\x01\0\0\0\x01\x08\x06\0\0\0\x1f\x15\xc4\x89\0\0\0\rIDATx\x9cc\xf8\xcf\xc0\xf0\x1f\0\x05\0\x01\xff\x89\x99=\x1d\0\0\0\0IEND\xaeB`\x82";

impl World {
    /// A check that waits, with the picture Asha uploaded.
    async fn waits(&self, name: &str, bytes: &[u8]) -> String {
        let path = format!("/api/o/{ORG}/files");
        let (s, f) = self.h.upload(&path, name, bytes, Some(&self.asha)).await;
        assert_eq!(s, StatusCode::CREATED, "{f}");
        let image =
            json!({ "id": f["id"], "name": f["name"], "mime": f["mime"], "size": f["size"] });
        let check = json!({ "fileName": name, "image": image, "uploadedBy": "asha@acme.com" });
        self.seed("checks", check).await
    }

    async fn check(&self, id: &str) -> Value {
        let path = format!("/m/checks/{id}");
        self.get(&self.admin, &path).await.1["values"].clone()
    }
}

#[tokio::test]
async fn looks_at_waiting_pictures_and_again_when_asked() {
    let w = world_with_events().await;
    let id = w.waits("shop.png", PNG).await;
    let said = r#"{"risk":"medium","summary":"A card may be seen."}"#;
    let (round, _) = tokio::join!(
        waiting(w.h.records.clone()),
        w.h.ai_reply(ORG, Ok(said), 80)
    );
    round.unwrap();
    let seen = w.check(&id).await;
    assert_eq!(
        (
            &seen["status"],
            &seen["risk"],
            &seen["action"],
            &seen["model"]
        ),
        (
            &json!("completed"),
            &json!("medium"),
            &json!("flagged"),
            &json!("test-model")
        ),
        "{seen}"
    );
    waiting(w.h.records.clone()).await.unwrap();

    let again = format!("/checks/{id}/look");
    assert_eq!(
        w.post(&w.asha, &again, json!({})).await.0,
        StatusCode::FORBIDDEN
    );
    let said = r#"{"risk":"low","summary":"Only a shop front."}"#;
    let ((s, seen), _) = tokio::join!(
        w.post(&w.admin, &again, json!({})),
        w.h.ai_reply(ORG, Ok(said), 80)
    );
    assert_eq!(s, StatusCode::OK, "{seen}");
    assert_eq!(seen["values"]["action"], "allowed");

    let settle = format!("/checks/{id}/settle");
    let (_, blocked) = w.post(&w.admin, &settle, json!({ "allow": false })).await;
    assert_eq!(blocked["values"]["action"], "blocked");
    let mut app = w.h.mcp_as(ORG, "dev@acme.com", true).await;
    let args =
        json!({ "org": ORG, "id": id, "allow": true, "reason": "Looked at it", "confirm": true });
    let done = app.call("settle_upload_check", args).await.unwrap();
    assert_eq!(done["action"], "allowed");
    w.h.drop().await;
}

#[tokio::test]
async fn never_guesses_a_risk() {
    let w = world_with_events().await;
    let odd = w.waits("odd.png", PNG).await;
    let (round, _) = tokio::join!(
        waiting(w.h.records.clone()),
        w.h.ai_reply(ORG, Ok("It looks fine to me."), 80)
    );
    round.unwrap();
    let seen = w.check(&odd).await;
    assert_eq!(
        (&seen["status"], &seen["risk"], &seen["action"]),
        (&json!("failed"), &json!("pending"), &json!("none"))
    );
    let (round, _) = tokio::join!(
        async {
            w.post(&w.admin, &format!("/checks/{odd}/look"), json!({}))
                .await
        },
        w.h.ai_reply(ORG, Err("The provider is down."), 0)
    );
    let error = round.1["values"]["error"].as_str().unwrap().to_owned();
    assert!(error.contains("provider is down"), "{error}");

    // Nothing to look at: a person is told, and the schedule leaves it alone.
    let bare = json!({ "fileName": "a.png" });
    let bare = w.seed("checks", bare).await;
    let (s, e) = w
        .post(&w.admin, &format!("/checks/{bare}/look"), json!({}))
        .await;
    assert_eq!(s, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(e["error"].as_str().unwrap().contains("no picture"), "{e}");
    let moving = w.waits("party.gif", b"GIF89a\x01\0\x01\0\0\0\0;").await;
    waiting(w.h.records.clone()).await.unwrap();
    assert_eq!(w.check(&bare).await["status"], "pending");
    let skipped = w.check(&moving).await;
    assert_eq!(skipped["status"], "skipped", "{skipped}");
    assert!(skipped["error"].as_str().unwrap().contains("Only PNG"));
    w.h.drop().await;
}
