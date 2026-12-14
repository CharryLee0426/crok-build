//! The GLM Coding Plan's endpoints and models.
//!
//! A subscription is bought on z.ai or on bigmodel.cn. The two sites keep separate
//! accounts and keys, and each serves the plan from its own coding endpoint; the
//! general `/api/paas/v4` endpoint does not draw on a plan's quota.
//! The plan has no model list to fetch, so its models are named here.
//! See https://docs.z.ai/devpack/overview.

/// z.ai, for subscriptions bought outside mainland China.
pub const GLM_BASE_URL: &str = "https://api.z.ai/api/coding/paas/v4";
/// bigmodel.cn, for subscriptions bought in mainland China.
pub const GLM_CN_BASE_URL: &str = "https://open.bigmodel.cn/api/coding/paas/v4";

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct GlmModel {
    /// The id sent on the wire.
    pub id: &'static str,
    pub name: &'static str,
    pub context_window: u64,
    pub max_output_tokens: u32,
    pub supports_images: bool,
}

/// Every plan tier includes both. Older ids (`glm-5.2`, `glm-4.7`, ...) are routed to one of these by the service.
pub const MODELS: [GlmModel; 2] = [
    GlmModel {
        id: "glm-5.3",
        name: "GLM-5.3",
        context_window: 1_000_000,
        max_output_tokens: 131_072,
        supports_images: false,
    },
    GlmModel {
        id: "glm-5.3-flash",
        name: "GLM-5.3 Flash",
        context_window: 1_000_000,
        max_output_tokens: 131_072,
        supports_images: true,
    },
];

pub fn model(id: &str) -> Option<&'static GlmModel> {
    MODELS.iter().find(|model| model.id == id)
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;
    use std::time::SystemTime;

    use super::*;
    use crate::pricing::{PriceList, listed_price};

    /// Models are found by their exact wire id only.
    #[test]
    fn models_are_found_by_exact_id() {
        for listed in &MODELS {
            assert_eq!(model(listed.id), Some(listed));
        }
        assert_eq!(model("GLM-5.3"), None);
        assert_eq!(model("glm-5.2"), None);
        assert_eq!(model(""), None);
        assert_eq!(
            MODELS.iter().map(|m| m.id).collect::<HashSet<_>>().len(),
            MODELS.len()
        );
        assert_eq!(
            model("glm-5.3-flash").map(|m| m.supports_images),
            Some(true)
        );
        assert_eq!(model("glm-5.3").map(|m| m.supports_images), Some(false));
    }

    /// Output fits in the window, and every model is priced on the GLM list that both
    /// endpoints map to.
    #[test]
    fn every_model_is_sized_and_priced() {
        for url in [GLM_BASE_URL, GLM_CN_BASE_URL] {
            assert_eq!(PriceList::for_base_url(url), Some(PriceList::Glm), "{url}");
        }
        for m in &MODELS {
            assert!(
                u64::from(m.max_output_tokens) <= m.context_window,
                "{}",
                m.id
            );
            assert!(!m.name.is_empty());
            let on_list = listed_price(Some(PriceList::Glm), m.id, SystemTime::now());
            assert!(on_list.is_some(), "{}", m.id);
            assert_eq!(listed_price(None, m.id, SystemTime::now()), on_list);
        }
    }
}
