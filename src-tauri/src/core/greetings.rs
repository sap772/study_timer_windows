use crate::core::models::StudySettings;
use chrono::{DateTime, Local, Timelike, Utc};
use rand::seq::SliceRandom;
use std::collections::{HashMap, HashSet};

pub fn greeting_period(date: DateTime<Utc>) -> &'static str {
    let hour = date.with_timezone(&Local).hour();
    match hour {
        5..=11 => "morning",
        12..=16 => "afternoon",
        17..=21 => "evening",
        _ => "night",
    }
}

pub fn variations(period: &str) -> Vec<&'static str> {
    let everyday = [
        "Hi{name}.",
        "Hey{name}.",
        "Hello{name}.",
        "Hey there{name}.",
        "Good to see you{name}.",
        "Nice to see you{name}.",
        "What’s the plan{name}?",
        "Where shall we start{name}?",
        "What’s on the list{name}?",
        "What’s first{name}?",
    ];
    let timely: [&'static str; 15] = match period {
        "morning" => [
            "Good morning{name}.",
            "Morning{name}.",
            "How’s your morning{name}?",
            "A morning session{name}?",
            "Some morning study{name}?",
            "What’s on this morning{name}?",
            "What’s first this morning{name}?",
            "What are we learning this morning{name}?",
            "What’s the morning plan{name}?",
            "Where shall we begin today{name}?",
            "Ready for a morning session{name}?",
            "Time for some morning study{name}?",
            "Good to see you this morning{name}.",
            "Morning plans{name}?",
            "Starting the day here{name}?",
        ],
        "afternoon" => [
            "Good afternoon{name}.",
            "Afternoon{name}.",
            "How’s your afternoon{name}?",
            "An afternoon session{name}?",
            "Some afternoon study{name}?",
            "What’s on this afternoon{name}?",
            "What’s first this afternoon{name}?",
            "What are we learning this afternoon{name}?",
            "What’s the afternoon plan{name}?",
            "Where shall we start this afternoon{name}?",
            "Ready for an afternoon session{name}?",
            "Time for some afternoon study{name}?",
            "Good to see you this afternoon{name}.",
            "What’s on your study list{name}?",
            "Let’s get started{name}.",
        ],
        "evening" => [
            "Good evening{name}.",
            "Evening{name}.",
            "How’s your evening{name}?",
            "An evening session{name}?",
            "Some evening study{name}?",
            "What’s on this evening{name}?",
            "What’s first this evening{name}?",
            "What are we learning this evening{name}?",
            "What’s the evening plan{name}?",
            "Where shall we start tonight{name}?",
            "Ready for an evening session{name}?",
            "Time for some evening study{name}?",
            "Good to see you this evening{name}.",
            "What are we working on tonight{name}?",
            "Let’s settle in{name}.",
        ],
        _ => [
            "A night session{name}?",
            "Some late-night study{name}?",
            "What’s on for tonight{name}?",
            "Good to see you tonight{name}.",
            "Here for a night session{name}?",
            "What are we studying tonight{name}?",
            "Where shall we start tonight{name}?",
            "What’s first tonight{name}?",
            "What’s on the list tonight{name}?",
            "What’s the plan tonight{name}?",
            "A late session{name}?",
            "Some study tonight{name}?",
            "Ready to begin{name}?",
            "What would you like to work on{name}?",
            "Let’s make a start{name}.",
        ],
    };
    let mut all = Vec::with_capacity(25);
    all.extend_from_slice(&everyday);
    all.extend_from_slice(&timely);
    all
}

pub fn next_greeting(settings: &mut StudySettings, date: DateTime<Utc>) -> String {
    let period = greeting_period(date);
    let templates = variations(period);
    let mut queues: HashMap<String, Vec<usize>> =
        settings.greeting_queues.clone().unwrap_or_default();
    let mut seen = HashSet::new();
    let mut remaining: Vec<usize> = queues
        .get(period)
        .cloned()
        .unwrap_or_default()
        .into_iter()
        .filter(|&i| i < templates.len() && seen.insert(i))
        .collect();
    if remaining.is_empty() {
        remaining = (0..templates.len()).collect();
        let mut rng = rand::thread_rng();
        remaining.shuffle(&mut rng);
    }
    if remaining.first().copied() == settings.last_greeting_index && remaining.len() > 1 {
        remaining.swap(0, 1);
    }
    let index = remaining.remove(0);
    queues.insert(period.to_string(), remaining);
    settings.greeting_queues = Some(queues);
    settings.last_greeting_index = Some(index);
    let name = settings.greeting_name();
    let replacement = if name.is_empty() {
        String::new()
    } else {
        format!(", {}", name)
    };
    templates[index].replace("{name}", &replacement)
}
