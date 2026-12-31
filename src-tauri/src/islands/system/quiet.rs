//! Do not disturb, read only.
//!
//! `SHQueryUserNotificationState` does not know about it. The toast manager does, since Windows 11, with an event.

use windows::Foundation::TypedEventHandler;
use windows::UI::Notifications::{ToastNotificationManager, ToastNotificationManagerForUser, ToastNotificationMode};
use windows::core::Result;

pub struct Quiet {
    manager: ToastNotificationManagerForUser,
    token: Option<i64>,
}

impl Quiet {
    pub fn watch(changed: impl Fn() + Send + 'static) -> Result<Self> {
        let manager = ToastNotificationManager::GetDefault()?;
        let handler = TypedEventHandler::new(move |_, _| {
            changed();
            Ok(())
        });
        let token = manager.NotificationModeChanged(&handler).ok();
        Ok(Self { manager, token })
    }

    /// `None` when this Windows does not say.
    pub fn is_on(&self) -> Option<bool> {
        self.manager.NotificationMode().ok().map(|mode| mode != ToastNotificationMode::Unrestricted)
    }
}

impl Drop for Quiet {
    fn drop(&mut self) {
        if let Some(token) = self.token {
            let _ = self.manager.RemoveNotificationModeChanged(token);
        }
    }
}
