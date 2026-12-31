//! The battery of this PC.

use windows::Devices::Power::Battery;
use windows::Foundation::{EventHandler, TypedEventHandler};
use windows::System::Power::{BatteryStatus, EnergySaverStatus, PowerManager, PowerSupplyStatus};
use windows::core::{IInspectable, Result};

use super::contract::Power;

/// Windows says a huge number while it has no estimate.
const LONGEST_ESTIMATE: u32 = 2 * 24 * 60;

fn minutes(minutes: f64) -> Option<u32> {
    // Less than half a minute is no useful answer either.
    (minutes.is_finite() && minutes >= 0.5 && minutes < f64::from(LONGEST_ESTIMATE)).then(|| minutes.round() as u32)
}

fn minutes_until_empty(ticks: i64) -> Option<u32> {
    minutes(ticks as f64 / 600_000_000.0)
}

/// From milliwatt-hours and milliwatts.
fn minutes_until_full(full: i32, now: i32, rate: i32) -> Option<u32> {
    (rate > 0 && full > now).then(|| f64::from(full - now) / f64::from(rate) * 60.0).and_then(minutes)
}

fn time_to_charge() -> Option<u32> {
    let report = Battery::AggregateBattery().and_then(|battery| battery.GetReport()).ok()?;
    let full = report.FullChargeCapacityInMilliwattHours().and_then(|value| value.Value()).ok()?;
    let now = report.RemainingCapacityInMilliwattHours().and_then(|value| value.Value()).ok()?;
    let rate = report.ChargeRateInMilliwatts().and_then(|value| value.Value()).ok()?;
    minutes_until_full(full, now, rate)
}

/// `None` on a PC without a battery.
pub fn read() -> Result<Option<Power>> {
    let status = PowerManager::BatteryStatus()?;
    if status == BatteryStatus::NotPresent {
        return Ok(None);
    }
    let charging = status == BatteryStatus::Charging;
    let plugged_in = PowerManager::PowerSupplyStatus()? != PowerSupplyStatus::NotPresent;
    let minutes_left = if charging {
        time_to_charge()
    } else if plugged_in {
        None
    } else {
        PowerManager::RemainingDischargeTime().ok().and_then(|time| minutes_until_empty(time.Duration))
    };
    Ok(Some(Power {
        level: PowerManager::RemainingChargePercent()?.clamp(0, 100) as u8,
        charging,
        plugged_in,
        saver: PowerManager::EnergySaverStatus()? == EnergySaverStatus::On,
        minutes_left,
    }))
}

/// The call that ends an event.
type Remove = fn(i64) -> Result<()>;

/// Calls back when anything about the power changes.
pub struct Watch {
    tokens: Vec<(i64, Remove)>,
    battery: Option<(Battery, i64)>,
}

impl Watch {
    pub fn start(changed: impl Fn() + Clone + Send + 'static) -> Self {
        let handler = || {
            let changed = changed.clone();
            EventHandler::<IInspectable>::new(move |_, _| {
                changed();
                Ok(())
            })
        };
        let events: [(_, Remove); 5] = [
            (PowerManager::BatteryStatusChanged(&handler()), PowerManager::RemoveBatteryStatusChanged),
            (PowerManager::PowerSupplyStatusChanged(&handler()), PowerManager::RemovePowerSupplyStatusChanged),
            (
                PowerManager::RemainingChargePercentChanged(&handler()),
                PowerManager::RemoveRemainingChargePercentChanged,
            ),
            (
                PowerManager::RemainingDischargeTimeChanged(&handler()),
                PowerManager::RemoveRemainingDischargeTimeChanged,
            ),
            (PowerManager::EnergySaverStatusChanged(&handler()), PowerManager::RemoveEnergySaverStatusChanged),
        ];
        let tokens: Vec<_> = events.into_iter().filter_map(|(token, remove)| Some((token.ok()?, remove))).collect();
        if tokens.len() < 5 {
            log::warn!("some changes of the power will not be noticed");
        }
        // Only needed for the charging speed.
        let battery = Battery::AggregateBattery().ok().and_then(|battery| {
            let changed = changed.clone();
            let handler = TypedEventHandler::new(move |_, _| {
                changed();
                Ok(())
            });
            let token = battery.ReportUpdated(&handler).ok()?;
            Some((battery, token))
        });
        Self { tokens, battery }
    }
}

impl Drop for Watch {
    fn drop(&mut self) {
        for (token, remove) in self.tokens.drain(..) {
            let _ = remove(token);
        }
        if let Some((battery, token)) = self.battery.take() {
            let _ = battery.RemoveReportUpdated(token);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn estimates_are_only_shown_when_they_are_estimates() {
        assert_eq!(minutes_until_empty(90 * 600_000_000), Some(90));
        assert_eq!(minutes_until_empty(0), None);
        assert_eq!(minutes_until_empty(-5), None);
        assert_eq!(minutes_until_empty(i64::MAX), None);
        assert_eq!(minutes_until_full(50_000, 25_000, 25_000), Some(60));
        assert_eq!(minutes_until_full(50_000, 50_000, 25_000), None);
        assert_eq!(minutes_until_full(50_000, 25_000, 0), None);
        assert_eq!(minutes_until_full(50_000, 25_000, -900), None);
        assert_eq!(minutes_until_full(50_000, 10_000, 1), None);
    }
}
