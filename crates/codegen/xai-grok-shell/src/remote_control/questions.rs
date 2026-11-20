//! The agent's questions (`ask_user_question`) on the relay: what a question request looks like there, and how an
//! answer from a phone, the web or another computer becomes the agent's answer (`relay/DESIGN.md` §2, "Questions from
//! any device").
//!
//! The request reaches a front end as the `x.ai/ask_user_question` ext method ([`QUESTION_METHOD`]). The relay shows
//! it as a pending request of kind `question`; a device answers with `commands:answer`, whose `text` the bridge reads
//! here: `"skip"`, or `{"answers": [{question, selected, text?}]}`.

use crok_remote::types::{
    PendingInteraction, PendingOption, PendingQuestion, PendingQuestionOption, now_ms,
};
use indexmap::IndexMap;
use serde_json::{Value, json};
use std::collections::HashMap;
use xai_grok_tools::implementations::grok_build::ask_user_question::{
    AskUserQuestionExtResponse, QuestionAnnotation,
};

use super::transcript::shorten;

/// The ext method the agent asks its front end questions with.
pub(crate) const QUESTION_METHOD: &str = "x.ai/ask_user_question";

/// The relay keeps at most this many questions of at most this many choices (`bridge:setPending`).
const MAX_QUESTIONS: usize = 8;
const MAX_OPTIONS: usize = 12;
/// Lengths the relay keeps; the bridge cuts first, so an answer names exactly what was shown.
const QUESTION_MAX: usize = 1_000;
const LABEL_MAX: usize = 200;
const DESCRIPTION_MAX: usize = 1_000;
const TITLE_MAX: usize = 300;
const DETAIL_MAX: usize = 2_000;

/// What the person typed is the answer's notes; "Other" stands for it in the answers, as the computer's own card does.
const OTHER: &str = "Other";

/// Whether an ext method is the agent asking questions (over stdio its name may start with `_`).
pub(crate) fn is_question_method(method: &str) -> bool {
    method.trim_start_matches('_') == QUESTION_METHOD
}

/// A question as asked, and as the relay shows it (cut to the relay's lengths).
#[derive(Clone, Debug)]
pub(crate) struct AskedQuestion {
    pub(crate) text: String,
    pub(crate) shown: String,
    /// `(label as asked, label as shown)`.
    pub(crate) options: Vec<(String, String)>,
}

/// A question request as the relay shows it, and the questions as asked (to read answers back).
pub(crate) struct QuestionRequest {
    pub(crate) tool_call_id: String,
    pub(crate) pending: PendingInteraction,
    pub(crate) asked: Vec<AskedQuestion>,
}

/// The pending request for an `x.ai/ask_user_question` request's params (`{sessionId, toolCallId, questions}`); `None`
/// when it asks nothing.
pub(crate) fn question_request(params: &Value, number: u64) -> Option<QuestionRequest> {
    let tool_call_id = params
        .get("toolCallId")
        .and_then(Value::as_str)?
        .to_string();
    let mut asked = Vec::new();
    let mut questions = Vec::new();
    for question in params
        .get("questions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .take(MAX_QUESTIONS)
    {
        let Some(text) = question.get("question").and_then(Value::as_str) else {
            continue;
        };
        let shown = shorten(text, QUESTION_MAX);
        let mut options = Vec::new();
        let mut shown_options = Vec::new();
        for option in question
            .get("options")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .take(MAX_OPTIONS)
        {
            let Some(label) = option.get("label").and_then(Value::as_str) else {
                continue;
            };
            let shown_label = shorten(label, LABEL_MAX);
            let description = option
                .get("description")
                .and_then(Value::as_str)
                .filter(|d| !d.trim().is_empty())
                .map(|d| shorten(d, DESCRIPTION_MAX));
            options.push((label.to_string(), shown_label.clone()));
            shown_options.push(PendingQuestionOption {
                label: shown_label,
                description,
            });
        }
        let multi_select = question
            .get("multiSelect")
            .or_else(|| question.get("multi_select"))
            .and_then(Value::as_bool)
            .unwrap_or(false);
        questions.push(PendingQuestion {
            question: shown.clone(),
            multi_select,
            options: shown_options,
        });
        asked.push(AskedQuestion {
            text: text.to_string(),
            shown,
            options,
        });
    }
    if questions.is_empty() {
        return None;
    }
    let title = match questions.as_slice() {
        [only] => only.question.clone(),
        many => format!("{} questions from Crok", many.len()),
    };
    // For clients that predate questions: every question and its choices, in words.
    let detail = questions
        .iter()
        .map(|q| {
            let choices: Vec<&str> = q.options.iter().map(|o| o.label.as_str()).collect();
            if choices.is_empty() {
                q.question.clone()
            } else {
                format!("{}\n  {}", q.question, choices.join(" · "))
            }
        })
        .collect::<Vec<_>>()
        .join("\n");
    Some(QuestionRequest {
        pending: PendingInteraction {
            id: format!("{tool_call_id}#{number}"),
            kind: "question".into(),
            title: shorten(&title, TITLE_MAX),
            detail: Some(shorten(&detail, DETAIL_MAX)),
            tool_kind: None,
            options: vec![PendingOption {
                option_id: "skip".into(),
                name: "Skip".into(),
                kind: "reject_once".into(),
            }],
            questions: Some(questions),
            at: now_ms(),
        },
        tool_call_id,
        asked,
    })
}

/// The agent's answer for a device's `commands:answer` text: `"skip"` (or anything unreadable) is a cancel; answers
/// keep the questions and labels as asked, and the person's words as notes ("Other" when there is no pick).
pub(crate) fn response_for_relay_answer(
    text: &str,
    asked: &[AskedQuestion],
) -> AskUserQuestionExtResponse {
    #[derive(serde::Deserialize)]
    struct Answer {
        question: String,
        #[serde(default)]
        selected: Vec<String>,
        #[serde(default)]
        text: Option<String>,
    }
    #[derive(serde::Deserialize)]
    struct Answers {
        answers: Vec<Answer>,
    }
    let Ok(Answers { answers }) = serde_json::from_str::<Answers>(text) else {
        return AskUserQuestionExtResponse::Cancelled;
    };
    let mut by_question: IndexMap<String, Vec<String>> = IndexMap::new();
    let mut annotations: HashMap<String, QuestionAnnotation> = HashMap::new();
    // In the order asked, whatever order the device sent.
    for question in asked {
        let Some(answer) = answers.iter().find(|a| a.question == question.shown) else {
            continue;
        };
        let selected: Vec<String> = question
            .options
            .iter()
            .filter(|(_, shown)| answer.selected.iter().any(|s| s == shown))
            .map(|(label, _)| label.clone())
            .collect();
        let notes = answer
            .text
            .as_deref()
            .map(str::trim)
            .filter(|t| !t.is_empty())
            .map(str::to_owned);
        if selected.is_empty() && notes.is_none() {
            continue;
        }
        by_question.insert(
            question.text.clone(),
            if selected.is_empty() {
                vec![OTHER.to_string()]
            } else {
                selected
            },
        );
        if let Some(notes) = notes {
            annotations.insert(
                question.text.clone(),
                QuestionAnnotation {
                    preview: None,
                    notes: Some(notes),
                },
            );
        }
    }
    if by_question.is_empty() {
        return AskUserQuestionExtResponse::Cancelled;
    }
    AskUserQuestionExtResponse::Accepted {
        answers: by_question,
        annotations: (!annotations.is_empty()).then_some(annotations),
    }
}

/// The `x.ai/ask_user_question` request a front end gets for a question request of another computer's session (the
/// relay's `pending`), so it asks the way it asks its own.
pub(crate) fn front_end_request(session_id: &str, tool_call_id: &str, pending: &Value) -> Value {
    let questions: Vec<Value> = pending
        .get("questions")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .map(|q| {
            json!({
                "question": q.get("question").and_then(Value::as_str).unwrap_or_default(),
                "multiSelect": q.get("multiSelect").and_then(Value::as_bool).unwrap_or(false),
                "options": q.get("options").and_then(Value::as_array).into_iter().flatten().map(|o| json!({
                    "label": o.get("label").and_then(Value::as_str).unwrap_or_default(),
                    "description": o.get("description").and_then(Value::as_str).unwrap_or_default(),
                })).collect::<Vec<_>>(),
            })
        })
        .collect();
    json!({
        "sessionId": session_id,
        "toolCallId": tool_call_id,
        "questions": questions,
        "mode": "default",
    })
}

/// A front end's answer to such a request, as `commands:answer` takes it: `("answer", answers)`, or `("skip", None)`
/// for a cancel or anything else. "Other" with notes is the person's own words, unless "Other" is one of the choices.
pub(crate) fn relay_answer_for_response(
    response: &Value,
    pending: &Value,
) -> (&'static str, Option<Value>) {
    let Ok(AskUserQuestionExtResponse::Accepted {
        answers,
        annotations,
    }) = serde_json::from_value::<AskUserQuestionExtResponse>(response.clone())
    else {
        return ("skip", None);
    };
    let labels_of = |question: &str| -> Vec<String> {
        pending
            .get("questions")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .find(|q| q.get("question").and_then(Value::as_str) == Some(question))
            .and_then(|q| q.get("options").and_then(Value::as_array))
            .into_iter()
            .flatten()
            .filter_map(|o| o.get("label").and_then(Value::as_str).map(str::to_owned))
            .collect()
    };
    let mut out = Vec::new();
    for (question, selected) in &answers {
        let labels = labels_of(question);
        let picked: Vec<&String> = selected.iter().filter(|s| labels.contains(s)).collect();
        let notes = annotations
            .as_ref()
            .and_then(|a| a.get(question))
            .and_then(|a| a.notes.as_deref())
            .map(str::trim)
            .filter(|n| !n.is_empty());
        if picked.is_empty() && notes.is_none() {
            continue;
        }
        out.push(match notes {
            Some(notes) => json!({ "question": question, "selected": picked, "text": notes }),
            None => json!({ "question": question, "selected": picked }),
        });
    }
    if out.is_empty() {
        ("skip", None)
    } else {
        ("answer", Some(Value::Array(out)))
    }
}

/// The ext response that tells the agent the person skipped.
pub(crate) fn skipped() -> AskUserQuestionExtResponse {
    AskUserQuestionExtResponse::Cancelled
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params() -> Value {
        json!({
            "sessionId": "s1",
            "toolCallId": "call_9",
            "mode": "default",
            "questions": [
                { "question": "Which color?", "multiSelect": null, "options": [
                    { "label": "Red (Recommended)", "description": "Warm" },
                    { "label": "Blue", "description": "" },
                ]},
                { "question": "Which sizes?", "multiSelect": true, "options": [
                    { "label": "Small", "description": "S" },
                    { "label": "Large", "description": "L" },
                ]},
            ],
        })
    }

    #[test]
    fn a_question_request_shows_every_question_and_a_skip_for_older_clients() {
        let request = question_request(&params(), 3).unwrap();
        assert_eq!(request.tool_call_id, "call_9");
        let pending = &request.pending;
        assert_eq!(pending.id, "call_9#3");
        assert_eq!(pending.kind, "question");
        assert_eq!(pending.title, "2 questions from Crok");
        assert_eq!(
            pending.detail.as_deref(),
            Some("Which color?\n  Red (Recommended) · Blue\nWhich sizes?\n  Small · Large")
        );
        assert_eq!(pending.options.len(), 1);
        assert_eq!(pending.options[0].option_id, "skip");
        let questions = pending.questions.as_ref().unwrap();
        assert!(!questions[0].multi_select);
        assert!(questions[1].multi_select);
        assert_eq!(questions[0].options[0].description.as_deref(), Some("Warm"));
        assert_eq!(questions[0].options[1].description, None);
        let wire = serde_json::to_value(pending).unwrap();
        assert_eq!(wire["questions"][1]["multiSelect"], true);
        assert_eq!(wire["questions"][0]["options"][1].get("description"), None);
    }

    #[test]
    fn one_question_is_its_own_title_and_nothing_asked_is_no_request() {
        let mut one = params();
        one["questions"].as_array_mut().unwrap().truncate(1);
        assert_eq!(
            question_request(&one, 1).unwrap().pending.title,
            "Which color?"
        );
        assert!(question_request(&json!({ "toolCallId": "c", "questions": [] }), 1).is_none());
        assert!(question_request(&json!({ "questions": [{ "question": "Q" }] }), 1).is_none());
    }

    #[test]
    fn a_relay_answer_becomes_the_agents_answer_in_the_order_asked() {
        let request = question_request(&params(), 1).unwrap();
        let text = json!({ "answers": [
            { "question": "Which sizes?", "selected": ["Large", "Small", "Huge"] },
            { "question": "Which color?", "selected": [], "text": "  Green, please " },
        ]})
        .to_string();
        let response =
            serde_json::to_value(response_for_relay_answer(&text, &request.asked)).unwrap();
        assert_eq!(response["outcome"], "accepted");
        assert_eq!(
            response["answers"],
            json!({ "Which color?": ["Other"], "Which sizes?": ["Small", "Large"] })
        );
        assert_eq!(
            response["annotations"]["Which color?"]["notes"],
            "Green, please"
        );
        assert_eq!(
            response["answers"]
                .as_object()
                .unwrap()
                .keys()
                .next()
                .unwrap(),
            "Which color?"
        );
    }

    #[test]
    fn skip_or_nothing_usable_is_a_cancel() {
        let request = question_request(&params(), 1).unwrap();
        for text in [
            "skip".to_string(),
            "not json".to_string(),
            json!({ "answers": [{ "question": "Which color?", "selected": ["Purple"] }] })
                .to_string(),
            json!({ "answers": [{ "question": "Unknown?", "selected": ["Blue"] }] }).to_string(),
        ] {
            let response =
                serde_json::to_value(response_for_relay_answer(&text, &request.asked)).unwrap();
            assert_eq!(response["outcome"], "cancelled", "{text}");
        }
    }

    #[test]
    fn long_labels_are_answered_with_the_labels_as_asked() {
        let long = "x".repeat(LABEL_MAX + 50);
        let request = question_request(
            &json!({ "toolCallId": "c", "questions": [{ "question": "Q", "options": [{ "label": long }] }] }),
            1,
        )
        .unwrap();
        let shown = request.pending.questions.as_ref().unwrap()[0].options[0]
            .label
            .clone();
        assert_eq!(shown.chars().count(), LABEL_MAX);
        let text = json!({ "answers": [{ "question": "Q", "selected": [shown] }] }).to_string();
        let response =
            serde_json::to_value(response_for_relay_answer(&text, &request.asked)).unwrap();
        assert_eq!(response["answers"]["Q"][0], long);
    }

    #[test]
    fn a_front_end_asks_another_computers_question_like_its_own() {
        let pending =
            serde_json::to_value(question_request(&params(), 1).unwrap().pending).unwrap();
        let request = front_end_request("relay:abc", "call_9", &pending);
        assert_eq!(request["sessionId"], "relay:abc");
        assert_eq!(request["toolCallId"], "call_9");
        assert_eq!(request["mode"], "default");
        // The front end parses it as the agent's own request.
        let typed: xai_grok_tools::implementations::grok_build::ask_user_question::AskUserQuestionExtRequest =
            serde_json::from_value(request).unwrap();
        assert_eq!(typed.questions.len(), 2);
        assert_eq!(typed.questions[1].multi_select, Some(true));
        assert_eq!(typed.questions[0].options[0].description, "Warm");
    }

    #[test]
    fn a_front_ends_answer_goes_to_the_relay_with_its_own_words() {
        let pending =
            serde_json::to_value(question_request(&params(), 1).unwrap().pending).unwrap();
        let accepted = json!({
            "outcome": "accepted",
            "answers": { "Which color?": ["Other"], "Which sizes?": ["Small"] },
            "annotations": { "Which color?": { "notes": "Green" } },
        });
        let (option, answers) = relay_answer_for_response(&accepted, &pending);
        assert_eq!(option, "answer");
        assert_eq!(
            answers.unwrap(),
            json!([
                { "question": "Which color?", "selected": [], "text": "Green" },
                { "question": "Which sizes?", "selected": ["Small"] },
            ])
        );
        for other in [
            json!({ "outcome": "cancelled" }),
            json!({ "outcome": "skip_interview" }),
            json!(null),
        ] {
            assert_eq!(relay_answer_for_response(&other, &pending), ("skip", None));
        }
    }
}
