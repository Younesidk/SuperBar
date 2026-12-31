//! Windows callbacks that only carry one pointer. The pointer is a number here, looked up in a table: a callback that
//! comes a moment too late finds nothing, instead of memory that was freed.

use std::collections::BTreeMap;
use std::ffi::c_void;
use std::sync::{Arc, Mutex, PoisonError};

type Call = Arc<dyn Fn(u32) + Send + Sync>;

static LISTENERS: Mutex<(usize, BTreeMap<usize, Call>)> = Mutex::new((0, BTreeMap::new()));

/// Listens until it is dropped.
pub struct Listener(usize);

impl Listener {
    pub fn new(call: impl Fn(u32) + Send + Sync + 'static) -> Self {
        let mut listeners = LISTENERS.lock().unwrap_or_else(PoisonError::into_inner);
        listeners.0 += 1;
        let number = listeners.0;
        listeners.1.insert(number, Arc::new(call));
        Self(number)
    }

    pub fn context(&self) -> *mut c_void {
        self.0 as *mut c_void
    }
}

impl Drop for Listener {
    fn drop(&mut self) {
        LISTENERS.lock().unwrap_or_else(PoisonError::into_inner).1.remove(&self.0);
    }
}

/// For the callback itself: tells whoever registered this context.
pub fn call(context: *const c_void, value: u32) {
    let listener = LISTENERS.lock().unwrap_or_else(PoisonError::into_inner).1.get(&(context as usize)).cloned();
    if let Some(listener) = listener {
        listener(value);
    }
}

#[cfg(test)]
mod tests {
    use std::sync::mpsc::channel;

    use super::*;

    #[test]
    fn a_late_callback_is_harmless() {
        let (out, seen) = channel();
        let listener = Listener::new(move |value| out.send(value).unwrap());
        let context = listener.context();
        call(context, 7);
        drop(listener);
        call(context, 8);
        assert_eq!(seen.iter().collect::<Vec<_>>(), [7]);
    }
}
