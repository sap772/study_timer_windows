use crate::core::{PauseReason, TimeSample};
use chrono::Utc;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

/// Monotonic dual-clock adapter:
/// - `awake` excludes system sleep (`QueryUnbiasedInterruptTime` on Windows)
/// - `continuous` includes system sleep (`QueryInterruptTime` on Windows)
pub struct SystemStudyClock {
    awake_origin: f64,
    continuous_origin: f64,
}

impl SystemStudyClock {
    pub fn new() -> Self {
        Self {
            awake_origin: raw_awake_seconds(),
            continuous_origin: raw_continuous_seconds(),
        }
    }

    pub fn sample(&self) -> TimeSample {
        TimeSample::new(
            Utc::now(),
            (raw_awake_seconds() - self.awake_origin).max(0.0),
            Some((raw_continuous_seconds() - self.continuous_origin).max(0.0)),
        )
    }
}

#[cfg(windows)]
fn raw_awake_seconds() -> f64 {
    use windows_sys::Win32::System::WindowsProgramming::QueryUnbiasedInterruptTime;
    let mut ticks: u64 = 0;
    unsafe {
        if QueryUnbiasedInterruptTime(&mut ticks) != 0 {
            return (ticks as f64) / 10_000_000.0;
        }
    }
    raw_continuous_seconds()
}

#[cfg(windows)]
fn raw_continuous_seconds() -> f64 {
    use windows_sys::Win32::System::WindowsProgramming::QueryInterruptTime;
    let mut ticks: u64 = 0;
    unsafe {
        QueryInterruptTime(&mut ticks);
    }
    (ticks as f64) / 10_000_000.0
}

#[cfg(not(windows))]
fn raw_awake_seconds() -> f64 {
    use std::sync::OnceLock;
    use std::time::Instant;
    static ORIGIN: OnceLock<Instant> = OnceLock::new();
    ORIGIN.get_or_init(Instant::now).elapsed().as_secs_f64()
}

#[cfg(not(windows))]
fn raw_continuous_seconds() -> f64 {
    raw_awake_seconds()
}

#[derive(Debug, Clone)]
pub struct DeviceFlags {
    pub lid_closed: Arc<AtomicBool>,
    pub screen_asleep: Arc<AtomicBool>,
    pub screen_locked: Arc<AtomicBool>,
    pub session_inactive: Arc<AtomicBool>,
    pub lid_present: Arc<AtomicBool>,
    pub lid_monitor_failed: Arc<AtomicBool>,
}

impl DeviceFlags {
    pub fn new() -> Self {
        Self {
            lid_closed: Arc::new(AtomicBool::new(false)),
            screen_asleep: Arc::new(AtomicBool::new(false)),
            screen_locked: Arc::new(AtomicBool::new(false)),
            session_inactive: Arc::new(AtomicBool::new(false)),
            lid_present: Arc::new(AtomicBool::new(false)),
            lid_monitor_failed: Arc::new(AtomicBool::new(false)),
        }
    }

    pub fn can_start(&self) -> bool {
        !(self.lid_present.load(Ordering::Relaxed)
            && self.lid_monitor_failed.load(Ordering::Relaxed))
            && !self.lid_closed.load(Ordering::Relaxed)
            && !self.screen_asleep.load(Ordering::Relaxed)
            && !self.screen_locked.load(Ordering::Relaxed)
            && !self.session_inactive.load(Ordering::Relaxed)
    }

    pub fn blocking_message(&self) -> Option<&'static str> {
        if self.lid_present.load(Ordering::Relaxed)
            && self.lid_monitor_failed.load(Ordering::Relaxed)
        {
            return Some(
                "Lid monitoring couldn’t start on this laptop. Tracking is disabled for safety.",
            );
        }
        if self.lid_closed.load(Ordering::Relaxed) {
            return Some("Open your laptop to start studying.");
        }
        if self.screen_locked.load(Ordering::Relaxed)
            || self.session_inactive.load(Ordering::Relaxed)
        {
            return Some("Unlock your PC to resume studying.");
        }
        if self.screen_asleep.load(Ordering::Relaxed) {
            return Some("Wake your display to resume studying.");
        }
        None
    }
}

/// Returns seconds since the last keyboard/mouse input event via Win32 `GetLastInputInfo`.
/// Never installs a keylogger or reads keystrokes/mouse coordinates.
#[cfg(windows)]
pub fn idle_seconds() -> f64 {
    use windows_sys::Win32::System::SystemInformation::GetTickCount;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{GetLastInputInfo, LASTINPUTINFO};
    unsafe {
        let mut info = LASTINPUTINFO {
            cbSize: std::mem::size_of::<LASTINPUTINFO>() as u32,
            dwTime: 0,
        };
        if GetLastInputInfo(&mut info) == 0 {
            return 0.0;
        }
        let now = GetTickCount();
        let diff_ms = now.wrapping_sub(info.dwTime);
        (diff_ms as f64) / 1000.0
    }
}

#[cfg(not(windows))]
pub fn idle_seconds() -> f64 {
    0.0
}

type DeviceEventCallback = Arc<Mutex<Option<Box<dyn Fn(Option<PauseReason>) + Send + Sync>>>>;

pub struct DeviceMonitor {
    pub flags: DeviceFlags,
    on_event: DeviceEventCallback,
}

impl DeviceMonitor {
    pub fn start(callback: impl Fn(Option<PauseReason>) + Send + Sync + 'static) -> Self {
        let flags = DeviceFlags::new();
        let on_event: DeviceEventCallback = Arc::new(Mutex::new(Some(Box::new(callback))));
        spawn_win32_listener(flags.clone(), on_event.clone());
        Self { flags, on_event }
    }

    pub fn idle_seconds(&self) -> f64 {
        idle_seconds()
    }

    #[allow(dead_code)]
    pub fn stop(&self) {
        if let Ok(mut guard) = self.on_event.lock() {
            *guard = None;
        }
    }
}

#[cfg(windows)]
fn spawn_win32_listener(flags: DeviceFlags, on_event: DeviceEventCallback) {
    use std::sync::OnceLock;
    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::System::LibraryLoader::GetModuleHandleW;
    use windows_sys::Win32::System::Power::{
        GetPwrCapabilities, RegisterPowerSettingNotification, POWERBROADCAST_SETTING,
        SYSTEM_POWER_CAPABILITIES,
    };
    use windows_sys::Win32::System::RemoteDesktop::{
        WTSRegisterSessionNotification, NOTIFY_FOR_THIS_SESSION,
    };
    use windows_sys::Win32::System::SystemServices::{
        GUID_CONSOLE_DISPLAY_STATE, GUID_LIDSWITCH_STATE_CHANGE,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        CreateWindowExW, DefWindowProcW, DispatchMessageW, GetMessageW, RegisterClassW,
        TranslateMessage, DEVICE_NOTIFY_WINDOW_HANDLE, MSG, PBT_APMRESUMEAUTOMATIC,
        PBT_APMSUSPEND, PBT_POWERSETTINGCHANGE, WM_POWERBROADCAST, WM_WTSSESSION_CHANGE,
        WNDCLASSW, WTS_CONSOLE_CONNECT, WTS_CONSOLE_DISCONNECT, WTS_SESSION_LOCK,
        WTS_SESSION_UNLOCK,
    };

    // Distinguish laptops (with a physical lid) from desktop PCs (no lid).
    unsafe {
        let mut caps: SYSTEM_POWER_CAPABILITIES = std::mem::zeroed();
        if GetPwrCapabilities(&mut caps) != 0 {
            flags.lid_present.store(caps.LidPresent != 0, Ordering::Relaxed);
        }
    }

    struct ListenerState {
        flags: DeviceFlags,
        on_event: DeviceEventCallback,
    }

    static LISTENER_STATE: OnceLock<ListenerState> = OnceLock::new();
    let _ = LISTENER_STATE.set(ListenerState {
        flags: flags.clone(),
        on_event,
    });

    fn emit_event(reason: Option<PauseReason>) {
        if let Some(state) = LISTENER_STATE.get() {
            if let Ok(guard) = state.on_event.lock() {
                if let Some(cb) = guard.as_ref() {
                    cb(reason);
                }
            }
        }
    }

    unsafe extern "system" fn wnd_proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
    ) -> LRESULT {
        if let Some(state) = LISTENER_STATE.get() {
            if msg == WM_POWERBROADCAST {
                let event = wparam as u32;
                if event == PBT_APMSUSPEND {
                    emit_event(Some(PauseReason::SystemSleep));
                } else if event == PBT_APMRESUMEAUTOMATIC {
                    // Never auto-resume on wake.
                } else if event == PBT_POWERSETTINGCHANGE && lparam != 0 {
                    let setting = &*(lparam as *const POWERBROADCAST_SETTING);
                    if setting.DataLength >= 1 {
                        let data_val = setting.Data[0];
                        if setting.PowerSetting.data1 == GUID_LIDSWITCH_STATE_CHANGE.data1
                            && setting.PowerSetting.data2 == GUID_LIDSWITCH_STATE_CHANGE.data2
                            && setting.PowerSetting.data3 == GUID_LIDSWITCH_STATE_CHANGE.data3
                            && setting.PowerSetting.data4 == GUID_LIDSWITCH_STATE_CHANGE.data4
                        {
                            let closed = data_val == 0;
                            let was_closed = state.flags.lid_closed.swap(closed, Ordering::Relaxed);
                            if closed {
                                emit_event(Some(PauseReason::LidClosed));
                            } else if was_closed {
                                // Never auto-resume on lid open; refresh UI availability.
                                emit_event(None);
                            }
                        } else if setting.PowerSetting.data1 == GUID_CONSOLE_DISPLAY_STATE.data1
                            && setting.PowerSetting.data2 == GUID_CONSOLE_DISPLAY_STATE.data2
                            && setting.PowerSetting.data3 == GUID_CONSOLE_DISPLAY_STATE.data3
                            && setting.PowerSetting.data4 == GUID_CONSOLE_DISPLAY_STATE.data4
                        {
                            let off = data_val == 0;
                            let was_off = state.flags.screen_asleep.swap(off, Ordering::Relaxed);
                            if off {
                                emit_event(Some(PauseReason::ScreenOff));
                            } else if was_off {
                                // Never auto-resume on display wake; refresh UI availability.
                                emit_event(None);
                            }
                        }
                    }
                }
            } else if msg == WM_WTSSESSION_CHANGE {
                match wparam as u32 {
                    WTS_SESSION_LOCK => {
                        state.flags.screen_locked.store(true, Ordering::Relaxed);
                        emit_event(Some(PauseReason::ScreenLocked));
                    }
                    WTS_SESSION_UNLOCK => {
                        if state.flags.screen_locked.swap(false, Ordering::Relaxed) {
                            emit_event(None);
                        }
                    }
                    WTS_CONSOLE_DISCONNECT => {
                        state.flags.session_inactive.store(true, Ordering::Relaxed);
                        emit_event(Some(PauseReason::SessionInactive));
                    }
                    WTS_CONSOLE_CONNECT => {
                        if state.flags.session_inactive.swap(false, Ordering::Relaxed) {
                            emit_event(None);
                        }
                    }
                    _ => {}
                }
            }
        }
        DefWindowProcW(hwnd, msg, wparam, lparam)
    }

    std::thread::spawn(move || unsafe {
        let class_name: Vec<u16> = "StudyDeviceMonitorClass\0".encode_utf16().collect();
        let hinstance = GetModuleHandleW(std::ptr::null());
        let wc = WNDCLASSW {
            style: 0,
            lpfnWndProc: Some(wnd_proc),
            cbClsExtra: 0,
            cbWndExtra: 0,
            hInstance: hinstance,
            hIcon: std::ptr::null_mut(),
            hCursor: std::ptr::null_mut(),
            hbrBackground: std::ptr::null_mut(),
            lpszMenuName: std::ptr::null(),
            lpszClassName: class_name.as_ptr(),
        };
        RegisterClassW(&wc);
        let hwnd = CreateWindowExW(
            0,
            class_name.as_ptr(),
            class_name.as_ptr(),
            0,
            0,
            0,
            0,
            0,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            hinstance,
            std::ptr::null(),
        );
        if hwnd.is_null() {
            flags.lid_monitor_failed.store(true, Ordering::Relaxed);
            emit_event(None);
            return;
        }
        let lid_handle = RegisterPowerSettingNotification(
            hwnd,
            &GUID_LIDSWITCH_STATE_CHANGE,
            DEVICE_NOTIFY_WINDOW_HANDLE,
        );
        if lid_handle == 0 {
            flags.lid_monitor_failed.store(true, Ordering::Relaxed);
            emit_event(None);
        }
        let _ = RegisterPowerSettingNotification(
            hwnd,
            &GUID_CONSOLE_DISPLAY_STATE,
            DEVICE_NOTIFY_WINDOW_HANDLE,
        );
        let _ = WTSRegisterSessionNotification(hwnd, NOTIFY_FOR_THIS_SESSION);

        let mut msg: MSG = std::mem::zeroed();
        while GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0) > 0 {
            TranslateMessage(&msg);
            DispatchMessageW(&msg);
        }
    });
}

#[cfg(not(windows))]
fn spawn_win32_listener(_flags: DeviceFlags, _on_event: DeviceEventCallback) {}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_pc_is_not_blocked_if_lid_monitor_fails() {
        let flags = DeviceFlags::new();
        flags.lid_present.store(false, Ordering::Relaxed);
        flags.lid_monitor_failed.store(true, Ordering::Relaxed);
        assert!(flags.can_start());
        assert_eq!(flags.blocking_message(), None);
    }

    #[test]
    fn laptop_is_blocked_if_lid_monitor_fails_or_lid_closed_or_locked() {
        let flags = DeviceFlags::new();
        flags.lid_present.store(true, Ordering::Relaxed);
        flags.lid_monitor_failed.store(true, Ordering::Relaxed);
        assert!(!flags.can_start());
        assert!(flags.blocking_message().is_some());

        flags.lid_monitor_failed.store(false, Ordering::Relaxed);
        assert!(flags.can_start());

        flags.lid_closed.store(true, Ordering::Relaxed);
        assert!(!flags.can_start());
        assert_eq!(
            flags.blocking_message(),
            Some("Open your laptop to start studying.")
        );

        flags.lid_closed.store(false, Ordering::Relaxed);
        flags.screen_locked.store(true, Ordering::Relaxed);
        assert!(!flags.can_start());
        assert_eq!(
            flags.blocking_message(),
            Some("Unlock your PC to resume studying.")
        );
    }
}
