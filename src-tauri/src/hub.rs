//! The one place state passes through on its way to the UI. It remembers the latest message of every topic, so a
//! window that opens later gets a complete picture, and it drops messages that change nothing.

use std::collections::BTreeMap;
use std::sync::{Arc, Mutex, PoisonError};

use serde::Serialize;
use serde_json::Value;
use tauri::{AppHandle, Emitter, Wry};

use crate::contract::{IslandState, STATE_EVENT, Signal, StateMessage};

#[derive(Clone)]
pub struct Hub {
    app: AppHandle<Wry>,
    latest: Arc<Mutex<BTreeMap<String, Value>>>,
}

impl Hub {
    pub fn new(app: AppHandle<Wry>) -> Self {
        Self { app, latest: Arc::default() }
    }

    pub fn publish(&self, message: StateMessage) {
        let topic = match &message {
            StateMessage::Settings(_) => "settings".to_owned(),
            StateMessage::Theme(_) => "theme".to_owned(),
            StateMessage::Dock(_) => "dock".to_owned(),
            StateMessage::Update(_) => "update".to_owned(),
            StateMessage::Island(island) => format!("island:{}", island.id),
            StateMessage::Signal(_) => String::new(),
        };
        let value = match serde_json::to_value(message) {
            Ok(value) => value,
            Err(e) => return log::error!("state for '{topic}' cannot be sent: {e}"),
        };
        if !topic.is_empty() {
            let mut latest = self.latest.lock().unwrap_or_else(PoisonError::into_inner);
            if latest.get(&topic) == Some(&value) {
                return;
            }
            latest.insert(topic, value.clone());
        }
        if let Err(e) = self.app.emit(STATE_EVENT, value) {
            log::warn!("a state message was not delivered: {e}");
        }
    }

    pub fn signal(&self, signal: Signal) {
        self.publish(StateMessage::Signal(signal));
    }

    pub fn island(&self, id: &'static str) -> Publisher {
        Publisher { hub: self.clone(), id }
    }

    pub fn snapshot(&self) -> Vec<Value> {
        self.latest.lock().unwrap_or_else(PoisonError::into_inner).values().cloned().collect()
    }
}

/// What a provider gets: it can publish its own island's state and nothing else.
#[derive(Clone)]
pub struct Publisher {
    hub: Hub,
    id: &'static str,
}

impl Publisher {
    pub fn publish(&self, state: &impl Serialize) {
        match serde_json::to_value(state) {
            Ok(data) => self.hub.publish(StateMessage::Island(IslandState { id: self.id.to_owned(), data })),
            Err(e) => log::error!("the state of '{}' cannot be sent: {e}", self.id),
        }
    }

    /// The island has nothing to say any more (switched off).
    pub fn clear(&self) {
        self.publish(&Value::Null);
    }
}
