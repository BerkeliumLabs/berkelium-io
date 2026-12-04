use serde::Serialize;
use tokio::sync::broadcast;

use crate::models::ModelProgressEvent;
use crate::prereqs::BootstrapEvent;
use crate::state::{LogEntry, ModelJobStatus, ProxyStatus};

pub const DEFAULT_EVENT_BUS_CAPACITY: usize = 512;

#[derive(Debug, Clone, Serialize)]
#[serde(tag = "event", content = "payload")]
pub enum ServerEvent {
    #[serde(rename = "litert-log")]
    LitertLog(LogEntry),
    #[serde(rename = "proxy-status")]
    ProxyStatus(ProxyStatus),
    #[serde(rename = "model-progress")]
    ModelProgress(ModelProgressEvent),
    #[serde(rename = "model-complete")]
    ModelComplete(ModelJobStatus),
    #[serde(rename = "bootstrap-event")]
    Bootstrap(BootstrapEvent),
}

#[derive(Clone)]
pub struct EventBus {
    tx: broadcast::Sender<ServerEvent>,
}

impl EventBus {
    pub fn new(capacity: usize) -> Self {
        let (tx, _) = broadcast::channel(capacity.max(1));
        Self { tx }
    }

    pub fn emit(&self, event: ServerEvent) {
        let _ = self.tx.send(event);
    }

    pub fn subscribe(&self) -> broadcast::Receiver<ServerEvent> {
        self.tx.subscribe()
    }
}

impl Default for EventBus {
    fn default() -> Self {
        Self::new(DEFAULT_EVENT_BUS_CAPACITY)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn emit_without_subscribers_does_not_panic() {
        let bus = EventBus::new(16);
        bus.emit(ServerEvent::ProxyStatus(ProxyStatus::default()));
    }

    #[test]
    fn multiple_subscribers_receive_tagged_json_events() {
        let bus = EventBus::new(16);
        let mut rx1 = bus.subscribe();
        let mut rx2 = bus.subscribe();

        bus.emit(ServerEvent::ProxyStatus(ProxyStatus::default()));

        let ev1 = rx1.try_recv().expect("subscriber 1 should receive event");
        let ev2 = rx2.try_recv().expect("subscriber 2 should receive event");

        let json1 = serde_json::to_value(&ev1).unwrap();
        let json2 = serde_json::to_value(&ev2).unwrap();
        assert_eq!(json1["event"], "proxy-status");
        assert_eq!(json1["payload"]["port"], 9379);
        assert_eq!(json1, json2);
    }
}
