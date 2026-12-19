//! Emails with copies, a reply address, files and an unsubscribe address, at each provider.

use crate::adapters::{self, Options, Outbound};
use crate::attachments::{File, MAX_BYTES, read};
use crate::dispatch;
use crate::mock_tests::{Reply, conn, mock, ok};
use portal_engine::config::portal_url;
use serde_json::{Value, json};

const STOP: &str = "https://marketing.example/u/1";

fn mail(options: Options) -> Outbound {
    Outbound::Message {
        to: "asha@example.com".into(),
        subject: "Your invoice".into(),
        body: "Hello".into(),
        template: None,
        params: vec![],
        options: options.into(),
    }
}

fn all() -> Options {
    Options {
        cc: vec!["c@example.com".into()],
        bcc: vec!["b@example.com".into()],
        reply_to: "help@example.com".into(),
        unsubscribe: STOP.into(),
        files: vec![File {
            name: "a.pdf".into(),
            mime: "application/pdf".into(),
            bytes: b"%PDF".to_vec(),
        }],
        ..Options::default()
    }
}

/// What the provider got, as JSON, or its raw body.
async fn posted(
    provider: &str,
    path: &'static str,
    config: Value,
    secrets: Value,
    reply: Reply,
) -> (Value, String) {
    let (ctx, seen) = mock(vec![(path, reply)]).await;
    let mut c = conn(provider, config, secrets);
    adapters::send(&ctx, &mut c, &mail(all())).await.unwrap();
    let s = seen.lock().unwrap().last().unwrap().clone();
    assert_eq!(s.path, path);
    (s.json(), s.body)
}

#[tokio::test]
async fn every_provider_gets_the_options_its_way() {
    let file = "JVBERg=="; // "%PDF"
    let from = json!({ "from_email": "hi@acme.com", "domain": "acme.com", "base_url": "https://postal.example" });
    let key = json!({ "api_key": "k", "server_token": "k" });
    let one = "List-Unsubscribe=One-Click";
    let angle = format!("<{STOP}>");

    let (m, _) = posted(
        "sendgrid",
        "/v3/mail/send",
        from.clone(),
        key.clone(),
        (202, Value::Null, vec![("x-message-id", "s1")]),
    )
    .await;
    assert_eq!(
        m["personalizations"][0]["cc"],
        json!([{ "email": "c@example.com" }])
    );
    assert_eq!(
        m["personalizations"][0]["bcc"],
        json!([{ "email": "b@example.com" }])
    );
    assert_eq!(m["reply_to"]["email"], "help@example.com");
    assert_eq!(
        m["headers"],
        json!({ "List-Unsubscribe": angle, "List-Unsubscribe-Post": one })
    );
    assert_eq!(
        m["attachments"],
        json!([{ "filename": "a.pdf", "type": "application/pdf", "content": file }])
    );

    let (m, _) = posted(
        "resend",
        "/emails",
        from.clone(),
        key.clone(),
        ok(json!({ "id": "r1" })),
    )
    .await;
    assert_eq!(
        (&m["cc"], &m["bcc"]),
        (&json!(["c@example.com"]), &json!(["b@example.com"]))
    );
    assert_eq!(m["headers"]["List-Unsubscribe"], angle);
    assert_eq!(m["attachments"][0]["filename"], "a.pdf");
    assert!(m.to_string().contains("help@example.com"));

    let (m, _) = posted(
        "brevo",
        "/v3/smtp/email",
        from.clone(),
        key.clone(),
        ok(json!({ "messageId": "<b1>" })),
    )
    .await;
    assert_eq!(
        (&m["cc"], &m["replyTo"]),
        (
            &json!([{ "email": "c@example.com" }]),
            &json!({ "email": "help@example.com" })
        )
    );
    assert_eq!(
        m["attachment"],
        json!([{ "name": "a.pdf", "content": file }])
    );

    let (m, _) = posted(
        "postmark",
        "/email",
        from.clone(),
        key.clone(),
        ok(json!({ "ErrorCode": 0, "MessageID": "p1" })),
    )
    .await;
    assert_eq!(
        (&m["Cc"], &m["Bcc"], &m["ReplyTo"]),
        (
            &json!("c@example.com"),
            &json!("b@example.com"),
            &json!("help@example.com")
        )
    );
    assert_eq!(
        m["Headers"][1],
        json!({ "Name": "List-Unsubscribe-Post", "Value": one })
    );
    assert_eq!(
        m["Attachments"][0],
        json!({ "Name": "a.pdf", "ContentType": "application/pdf", "Content": file })
    );

    let (m, _) = posted(
        "postal",
        "/api/v1/send/message",
        from.clone(),
        key.clone(),
        ok(json!({ "status": "success", "data": { "message_id": "q1" } })),
    )
    .await;
    assert_eq!(
        (&m["cc"], &m["reply_to"]),
        (&json!(["c@example.com"]), &json!("help@example.com"))
    );
    assert_eq!(m["attachments"][0]["data"], file);

    let (_, raw) = posted(
        "mailgun",
        "/v3/acme.com/messages",
        from,
        key,
        ok(json!({ "id": "<n1>" })),
    )
    .await;
    for part in [
        "name=\"cc\"\r\n\r\nc@example.com",
        "name=\"bcc\"\r\n\r\nb@example.com",
        "name=\"h:Reply-To\"\r\n\r\nhelp@example.com",
        "name=\"h:List-Unsubscribe\"",
        "name=\"attachment\"; filename=\"a.pdf\"\r\nContent-Type: application/pdf\r\n\r\n%PDF",
    ] {
        assert!(raw.contains(part), "{part}: {raw}");
    }
}

#[tokio::test]
async fn mailboxes_get_them_too() {
    use base64::Engine;
    let later = json!({ "access_token": "t", "expires_at": 9_999_999_999_i64 });
    let id = json!({ "client_id": "c" });
    let (m, _) = posted(
        "microsoft365",
        "/v1.0/me/sendMail",
        id.clone(),
        later.clone(),
        (202, Value::Null, vec![]),
    )
    .await;
    let m = &m["message"];
    assert_eq!(
        m["ccRecipients"],
        json!([{ "emailAddress": { "address": "c@example.com" } }])
    );
    assert_eq!(
        m["replyTo"][0]["emailAddress"]["address"],
        "help@example.com"
    );
    assert_eq!(
        m["attachments"][0]["@odata.type"],
        "#microsoft.graph.fileAttachment"
    );

    let (ctx, seen) = mock(vec![(
        "/gmail/v1/users/me/messages/send",
        ok(json!({ "id": "g1" })),
    )])
    .await;
    let mut c = conn("gmail", id, later);
    c.account.insert("name".into(), json!("me@acme.com"));
    adapters::send(&ctx, &mut c, &mail(all())).await.unwrap();
    let m = seen.lock().unwrap()[0].json();
    let raw = base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(m["raw"].as_str().unwrap())
        .unwrap();
    let raw = String::from_utf8(raw).unwrap();
    for line in [
        "Cc: c@example.com",
        "Bcc: b@example.com",
        "Reply-To: help@example.com",
        "List-Unsubscribe: <https://marketing.example/u/1>",
        "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
        "filename=\"a.pdf\"",
        "multipart/mixed",
    ] {
        assert!(raw.contains(line), "{line}: {raw}");
    }

    let mut c = conn(
        "mailflare",
        json!({ "base_url": "https://m.example" }),
        json!({ "api_key": "k" }),
    );
    let e = adapters::send(&ctx, &mut c, &mail(all()))
        .await
        .unwrap_err();
    assert!(e.contains("no CC"), "{e}");
}

#[test]
fn reads_the_options_of_a_request() {
    let plan = |more: Value| {
        let mut v = json!({ "channel": "email", "recipient": "asha@example.com", "subject": "Hi", "body": "Hello" });
        v.as_object_mut()
            .unwrap()
            .extend(more.as_object().unwrap().clone());
        dispatch::plan("communications", "messages", v.as_object().unwrap()).map(|p| {
            match p.outbound {
                Outbound::Message { options, .. } => *options,
                other => panic!("{other:?}"),
            }
        })
    };
    let o = plan(json!({ "cc": "Asha <c@example.com>, d@example.com; C@example.com", "bcc": ["b@example.com"], "replyTo": "help@example.com",
        "attachments": [{ "url": "https://x.example/a" }, "https://x.example/b"], "unsubscribeUrl": STOP })).unwrap();
    assert_eq!(o.cc, ["c@example.com", "d@example.com"]);
    assert_eq!(
        (o.bcc, o.reply_to.as_str()),
        (vec!["b@example.com".to_owned()], "help@example.com")
    );
    assert_eq!(o.links, ["https://x.example/a", "https://x.example/b"]);
    assert_eq!(o.unsubscribe, STOP);
    assert_eq!(
        plan(json!({ "attachments": "[\"https://x.example/a\"]" }))
            .unwrap()
            .links
            .len(),
        1
    );
    assert_eq!(
        plan(json!({ "attachments": "https://x.example/a\n\nhttps://x.example/b" }))
            .unwrap()
            .links
            .len(),
        2
    );
    for (bad, why) in [
        (
            json!({ "cc": "nobody" }),
            "CC: \"nobody\" is not an email address.",
        ),
        (json!({ "bcc": "a@example.com\r\nX-Evil: 1" }), "BCC"),
        (
            json!({ "replyTo": "a@example.com, b@example.com" }),
            "one address",
        ),
        (json!({ "unsubscribeUrl": "http://x.example" }), "https://"),
    ] {
        let e = plan(bad).unwrap_err();
        assert!(e.contains(why), "{e}");
    }
}

#[tokio::test]
async fn attaches_only_files_of_the_platform() {
    // The first portal of a process decides what the addresses of portals look like, so it starts before they are read.
    let portal = crate::inbound_tests::harness(crate::http::Ctx::local()).await;
    let (ctx, _) = mock(vec![
        (
            "/api/f/a",
            (
                200,
                json!("hello"),
                vec![
                    ("content-disposition", "attachment; filename=\"a.txt\""),
                    ("content-type", "text/plain; charset=utf-8"),
                ],
            ),
        ),
        ("/api/f/big", ok(json!("x".repeat(MAX_BYTES)))),
        ("/api/f/gone", (404, Value::Null, vec![])),
    ])
    .await;
    let at = |p: &str| format!("{}/api/f/{p}", portal_url("uploads"));
    let got = read(&ctx, &[at("a")]).await.unwrap();
    assert_eq!(
        (
            got[0].name.as_str(),
            got[0].mime.as_str(),
            got[0].bytes.len()
        ),
        ("a.txt", "text/plain", 5)
    );
    assert_eq!(format!("{:?}", got[0]), "a.txt (text/plain, 5 bytes)");
    for (links, why) in [
        (vec![at("big")], "larger than 7 MB"),
        (vec![at("gone")], "answered 404"),
        (
            vec!["https://169.254.169.254/api/latest".to_owned()],
            "not a file of this platform",
        ),
        (vec![at("a"); 11], "at most 10"),
    ] {
        let e = read(&ctx, &links).await.unwrap_err();
        assert!(e.contains(why), "{e}");
    }
    portal.drop().await;
}
