use crate::core::models::{local_date_key, TimeSample};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};

pub const REST_DURATION_SECONDS: f64 = 7200.0;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StudyDayContext {
    pub key: String,
    #[serde(default)]
    pub rest_started_at: Option<DateTime<Utc>>,
    #[serde(skip)]
    continuous_rest_start: Option<f64>,
}

impl StudyDayContext {
    pub fn new(date: DateTime<Utc>) -> Self {
        Self {
            key: local_date_key(date),
            rest_started_at: None,
            continuous_rest_start: None,
        }
    }

    pub fn begin_rest(&mut self, sample: TimeSample) {
        if self.rest_started_at.is_some() {
            return;
        }
        self.rest_started_at = Some(sample.date);
        self.continuous_rest_start = Some(sample.continuous);
    }

    pub fn begin_studying(&mut self) {
        self.rest_started_at = None;
        self.continuous_rest_start = None;
    }

    pub fn recover(&mut self) {
        self.continuous_rest_start = None;
    }

    pub fn remaining_rest(&self, sample: TimeSample) -> Option<f64> {
        let rest_started = self.rest_started_at?;
        let elapsed = match self.continuous_rest_start {
            Some(c) => sample.continuous - c,
            None => (sample.date - rest_started).num_milliseconds() as f64 / 1000.0,
        };
        Some((REST_DURATION_SECONDS - elapsed.max(0.0)).max(0.0))
    }

    pub fn advance(&mut self, sample: TimeSample) -> bool {
        if self.continuous_rest_start.is_none() {
            if let Some(rest_started) = self.rest_started_at {
                let elapsed = ((sample.date - rest_started).num_milliseconds() as f64 / 1000.0)
                    .clamp(0.0, REST_DURATION_SECONDS);
                self.continuous_rest_start = Some(sample.continuous - elapsed);
            }
        }
        let current_key = local_date_key(sample.date);
        if current_key > self.key && self.remaining_rest(sample) == Some(0.0) {
            self.key = current_key;
            return true;
        }
        false
    }
}
