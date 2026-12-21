use base64::{engine::general_purpose::STANDARD, Engine};
use ring::signature::{UnparsedPublicKey, ED25519};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::{collections::HashMap, sync::LazyLock};
use time::{format_description::well_known::Rfc3339, OffsetDateTime};

static CATALOG: LazyLock<HashMap<String, String>> = LazyLock::new(|| {
    serde_json::from_str(include_str!("catalog.json")).expect("catálogo de permissões")
});
static PUBLIC: LazyLock<Vec<u8>> = LazyLock::new(|| {
    STANDARD
        .decode("2D/rho+B9PU9Gojxs/W1omjvZJnJZmvK3tIrCix25hs=")
        .expect("chave pública")
});
pub(super) const TTL: i64 = 30 * 86400;
#[derive(Default, Clone, Copy)]
pub(super) struct Rights {
    pub vip: bool,
    pub community: bool,
    pub issued: i64,
}
impl Rights {
    pub fn allows(self, key: &str, now: i64) -> bool {
        let fresh = self.issued > 0 && (now - TTL..=now + 60).contains(&self.issued);
        match CATALOG.get(key).map(String::as_str) {
            Some("free") => true,
            Some("vip") => fresh && self.vip,
            Some("community") => fresh && (self.vip || self.community),
            _ => false,
        }
    }
}
// A ordem dos campos é a mesma do JSON.stringify no portal.
#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Claims {
    user_id: String,
    plan: String,
    has_community_feedback: bool,
    updated_at: String,
}
pub(super) fn verify(data: &Value, user: &str, now: i64) -> Option<Rights> {
    verify_with(data, user, now, &PUBLIC)
}
fn verify_with(data: &Value, user: &str, now: i64, key: &[u8]) -> Option<Rights> {
    let claims: Claims = serde_json::from_value(data.clone()).ok()?;
    if user.is_empty() || user != claims.user_id || !matches!(claims.plan.as_str(), "VIP" | "FREE")
    {
        return None;
    }
    let issued = OffsetDateTime::parse(&claims.updated_at, &Rfc3339)
        .ok()?
        .unix_timestamp();
    if issued <= 0 || !(now - TTL..=now + 60).contains(&issued) {
        return None;
    }
    let sig = STANDARD.decode(data["_sig"].as_str()?).ok()?;
    UnparsedPublicKey::new(&ED25519, key)
        .verify(&serde_json::to_vec(&claims).ok()?, &sig)
        .ok()?;
    Some(Rights {
        vip: claims.plan == "VIP",
        community: claims.has_community_feedback,
        issued,
    })
}
#[cfg(test)]
mod tests {
    use super::*;
    use ring::signature::{Ed25519KeyPair, KeyPair};
    use serde_json::json;
    fn fixture() -> (Value, Ed25519KeyPair) {
        let key = Ed25519KeyPair::from_seed_unchecked(&[7; 32]).unwrap();
        let raw = r#"{"userId":"test","plan":"VIP","hasCommunityFeedback":false,"updatedAt":"2025-01-01T00:00:00.000Z"}"#;
        let mut value: Value = serde_json::from_str(raw).unwrap();
        value["_sig"] = json!(STANDARD.encode(key.sign(raw.as_bytes())));
        (value, key)
    }
    const NOW: i64 = 1735689600;
    #[test]
    fn signed_identity_and_expiration() {
        let (mut v, k) = fixture();
        let key = k.public_key().as_ref();
        assert!(verify(&v, "test", NOW).is_none());
        assert!(verify_with(&v, "other", NOW, key).is_none());
        assert!(verify_with(&v, "test", NOW + TTL + 1, key).is_none());
        assert!(verify_with(&v, "test", NOW - 61, key).is_none());
        let r = verify_with(&v, "test", NOW, key).unwrap();
        assert!(r.allows("memory.advanced_tuning", NOW));
        assert!(!r.allows("memory.advanced_tuning", NOW + TTL + 1));
        v["hasCommunityFeedback"] = json!(true);
        assert!(verify_with(&v, "test", NOW, key).is_none());
    }
    #[test]
    fn tiers() {
        let r = Rights {
            community: true,
            issued: NOW,
            ..Default::default()
        };
        assert!(r.allows("community.memory_ram", NOW));
        assert!(!r.allows("memory.advanced_tuning", NOW));
        assert!(!r.allows("unknown", NOW));
        assert!(Rights::default().allows("memory.compression", NOW));
    }
    #[test]
    #[ignore = "benchmark local"]
    fn benchmark() {
        let (v, k) = fixture();
        let mut times = vec![];
        for n in 0..25 {
            let start = std::time::Instant::now();
            for _ in 0..200 {
                assert!(verify_with(&v, "test", NOW, k.public_key().as_ref())
                    .unwrap()
                    .allows("memory.advanced_tuning", NOW))
            }
            if n >= 4 {
                times.push(start.elapsed().as_secs_f64() * 5000.)
            }
        }
        times.sort_by(f64::total_cmp);
        println!("Rust mediana {} us", times[10])
    }
}
