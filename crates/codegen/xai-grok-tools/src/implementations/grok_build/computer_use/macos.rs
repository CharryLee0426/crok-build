//! macOS desktop automation backend: ScreenCapture, Accessibility (`AXUIElement`),
//! background `CGEventPostToPid`, Drive HID `CGEventPost`, password-manager & secure-field
//! redaction, Private-mode process binding, and listen-only `CGEventTap` (Esc×2 kill switch
//! & user-takeover detection).
//!
//! Preserves all existing public functions and constants required by `phone_use/iphone.rs`.
//! Architecture and safety invariants adapted from Freefall (MIT License,
//! Copyright (c) 2026 Freefall contributors).

use std::ffi::{c_char, c_void};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use image::{DynamicImage, GenericImage as _, Rgba};

use super::elements::{
    DEFAULT_ELEMENT_LIMIT, ElementEntry, ElementInfo, ElementLayer, ElementSnapshot,
    is_secure_role, order_and_number_elements,
};
use super::safety::{
    ArbiterDecision, CROK_EVENT_TAG, InputArbiter, ObservedInput, ObservedKind, ScreenRect,
    is_password_manager_window, visible_parts,
};
use crate::implementations::grok_build::device_use::screenshot::Scale;

type CGEventRef = *mut c_void;
type CGEventSourceRef = *mut c_void;
type CFTypeRef = *const c_void;
type CFMachPortRef = *mut c_void;
type CFRunLoopRef = *mut c_void;
type CFRunLoopSourceRef = *mut c_void;

#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
struct CGPoint {
    x: f64,
    y: f64,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
struct CGSize {
    width: f64,
    height: f64,
}

#[repr(C)]
#[derive(Debug, Clone, Copy, Default)]
struct CGRect {
    origin: CGPoint,
    size: CGSize,
}

type CGEventTapCallBack = extern "C" fn(
    proxy: *mut c_void,
    event_type: u32,
    event: CGEventRef,
    user_info: *mut c_void,
) -> CGEventRef;

#[link(name = "CoreGraphics", kind = "framework")]
unsafe extern "C" {
    fn CGMainDisplayID() -> u32;
    fn CGDisplayBounds(display: u32) -> CGRect;
    fn CGEventCreate(source: CGEventSourceRef) -> CGEventRef;
    fn CGEventGetLocation(event: CGEventRef) -> CGPoint;
    fn CGEventSetLocation(event: CGEventRef, location: CGPoint);
    fn CGEventCreateMouseEvent(
        source: CGEventSourceRef,
        kind: u32,
        position: CGPoint,
        button: u32,
    ) -> CGEventRef;
    fn CGEventCreateKeyboardEvent(source: CGEventSourceRef, keycode: u16, down: bool)
    -> CGEventRef;
    fn CGEventKeyboardSetUnicodeString(event: CGEventRef, length: usize, string: *const u16);
    fn CGEventSetFlags(event: CGEventRef, flags: u64);
    fn CGEventGetFlags(event: CGEventRef) -> u64;
    fn CGEventSetIntegerValueField(event: CGEventRef, field: u32, value: i64);
    fn CGEventGetIntegerValueField(event: CGEventRef, field: u32) -> i64;
    fn CGEventCreateScrollWheelEvent2(
        source: CGEventSourceRef,
        units: u32,
        wheel_count: u32,
        wheel1: i32,
        wheel2: i32,
        wheel3: i32,
    ) -> CGEventRef;
    fn CGEventPost(tap: u32, event: CGEventRef);
    fn CGEventPostToPid(pid: i32, event: CGEventRef);
    fn CGEventSourceCreate(state: i32) -> CGEventSourceRef;
    fn CGEventSourceSetUserData(source: CGEventSourceRef, data: i64);
    fn CGEventSourceSetLocalEventsSuppressionInterval(source: CGEventSourceRef, seconds: f64);
    fn CGPreflightScreenCaptureAccess() -> bool;
    fn CGRequestScreenCaptureAccess() -> bool;
    fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> CFTypeRef;
    fn CGRectMakeWithDictionaryRepresentation(dictionary: CFTypeRef, rect: *mut CGRect) -> bool;
    fn CGEventTapCreate(
        tap: u32,
        place: u32,
        options: u32,
        events_of_interest: u64,
        callback: CGEventTapCallBack,
        user_info: *mut c_void,
    ) -> CFMachPortRef;
    fn CGEventTapEnable(tap: CFMachPortRef, enable: bool);
    static kCGWindowOwnerPID: CFTypeRef;
    static kCGWindowLayer: CFTypeRef;
    static kCGWindowBounds: CFTypeRef;
    static kCGWindowNumber: CFTypeRef;
    static kCGWindowName: CFTypeRef;
    static kCGWindowOwnerName: CFTypeRef;
    static kCGWindowAlpha: CFTypeRef;
    static kCGWindowSharingState: CFTypeRef;
    static kCGWindowIsOnscreen: CFTypeRef;
}

#[link(name = "ApplicationServices", kind = "framework")]
unsafe extern "C" {
    fn AXIsProcessTrusted() -> bool;
    fn AXIsProcessTrustedWithOptions(options: CFTypeRef) -> bool;
    static kAXTrustedCheckOptionPrompt: CFTypeRef;
    fn AXUIElementCreateSystemWide() -> CFTypeRef;
    fn AXUIElementCreateApplication(pid: i32) -> CFTypeRef;
    fn AXUIElementCopyAttributeValue(
        element: CFTypeRef,
        attribute: CFTypeRef,
        value: *mut CFTypeRef,
    ) -> i32;
    fn AXUIElementSetAttributeValue(
        element: CFTypeRef,
        attribute: CFTypeRef,
        value: CFTypeRef,
    ) -> i32;
    fn AXUIElementPerformAction(element: CFTypeRef, action: CFTypeRef) -> i32;
    fn AXUIElementSetMessagingTimeout(element: CFTypeRef, seconds: f32) -> i32;
    fn AXUIElementGetPid(element: CFTypeRef, pid: *mut i32) -> i32;
    fn AXUIElementCopyElementAtPosition(
        application: CFTypeRef,
        x: f32,
        y: f32,
        element: *mut CFTypeRef,
    ) -> i32;
    fn AXValueGetValue(value: CFTypeRef, kind: u32, out: *mut c_void) -> bool;
}

#[link(name = "Carbon", kind = "framework")]
unsafe extern "C" {
    fn IsSecureEventInputEnabled() -> bool;
}

#[link(name = "CoreFoundation", kind = "framework")]
unsafe extern "C" {
    fn CFRelease(cf: CFTypeRef);
    fn CFRetain(cf: CFTypeRef) -> CFTypeRef;
    fn CFGetTypeID(cf: CFTypeRef) -> usize;
    fn CFStringGetTypeID() -> usize;
    fn CFNumberGetTypeID() -> usize;
    fn CFBooleanGetTypeID() -> usize;
    fn CFArrayGetTypeID() -> usize;
    fn CFArrayGetCount(array: CFTypeRef) -> isize;
    fn CFArrayGetValueAtIndex(array: CFTypeRef, index: isize) -> CFTypeRef;
    fn CFDictionaryGetValue(dictionary: CFTypeRef, key: CFTypeRef) -> CFTypeRef;
    fn CFNumberGetValue(number: CFTypeRef, kind: isize, out: *mut c_void) -> bool;
    fn CFBooleanGetValue(boolean: CFTypeRef) -> bool;
    fn CFStringCreateWithBytes(
        allocator: CFTypeRef,
        bytes: *const u8,
        length: isize,
        encoding: u32,
        external: bool,
    ) -> CFTypeRef;
    fn CFStringGetLength(string: CFTypeRef) -> isize;
    fn CFStringGetMaximumSizeForEncoding(length: isize, encoding: u32) -> isize;
    fn CFStringGetCString(
        string: CFTypeRef,
        buffer: *mut c_char,
        size: isize,
        encoding: u32,
    ) -> bool;
    fn CFDictionaryCreate(
        allocator: CFTypeRef,
        keys: *const CFTypeRef,
        values: *const CFTypeRef,
        count: isize,
        key_callbacks: *const c_void,
        value_callbacks: *const c_void,
    ) -> CFTypeRef;
    fn CFMachPortCreateRunLoopSource(
        allocator: CFTypeRef,
        port: CFMachPortRef,
        order: isize,
    ) -> CFRunLoopSourceRef;
    fn CFRunLoopGetCurrent() -> CFRunLoopRef;
    fn CFRunLoopAddSource(rl: CFRunLoopRef, source: CFRunLoopSourceRef, mode: CFTypeRef);
    fn CFRunLoopRun();
    fn CFRunLoopStop(rl: CFRunLoopRef);
    static kCFBooleanTrue: CFTypeRef;
    static kCFRunLoopCommonModes: CFTypeRef;
    static kCFTypeDictionaryKeyCallBacks: c_void;
    static kCFTypeDictionaryValueCallBacks: c_void;
}

unsafe extern "C" {
    fn proc_listallpids(buffer: *mut c_void, size: i32) -> i32;
    fn proc_pidpath(pid: i32, buffer: *mut c_void, size: u32) -> i32;
    fn proc_pidinfo(pid: i32, flavor: i32, arg: u64, buffer: *mut c_void, buffersize: i32) -> i32;
}

const HID_EVENT_TAP: u32 = 0;
const SESSION_EVENT_TAP: u32 = 1;
const HEAD_INSERT_EVENT_TAP: u32 = 0;
const EVENT_TAP_LISTEN_ONLY: u32 = 1;
const PRIVATE_EVENT_STATE: i32 = -1;
const MOUSE_CLICK_STATE: u32 = 1;
const EVENT_SOURCE_USER_DATA: u32 = 42;
const KEYBOARD_EVENT_KEYCODE: u32 = 9;
const WINDOW_UNDER_MOUSE_POINTER: u32 = 91;
const WINDOW_THAT_CAN_HANDLE: u32 = 92;
const SCROLL_UNIT_LINE: u32 = 1;
const UTF8_ENCODING: u32 = 0x0800_0100;
const CF_NUMBER_FLOAT64: isize = 6;
const AX_VALUE_CGPOINT: u32 = 1;
const AX_VALUE_CGSIZE: u32 = 2;
const WINDOW_LIST_ON_SCREEN_ONLY: u32 = 1;
const WINDOW_LIST_EXCLUDE_DESKTOP: u32 = 16;
const PROC_PIDTBSDINFO: i32 = 3;

pub const LEFT_DOWN: u32 = 1;
pub const LEFT_UP: u32 = 2;
pub const RIGHT_DOWN: u32 = 3;
pub const RIGHT_UP: u32 = 4;
pub const MOVED: u32 = 5;
pub const LEFT_DRAGGED: u32 = 6;
pub const RIGHT_DRAGGED: u32 = 7;
pub const KEY_DOWN: u32 = 10;
pub const KEY_UP: u32 = 11;
pub const FLAGS_CHANGED: u32 = 12;
pub const SCROLL_WHEEL: u32 = 22;
pub const OTHER_DOWN: u32 = 25;
pub const OTHER_UP: u32 = 26;
pub const OTHER_DRAGGED: u32 = 27;
const TAP_DISABLED_BY_TIMEOUT: u32 = 0xFFFF_FFFE;
const TAP_DISABLED_BY_USER_INPUT: u32 = 0xFFFF_FFFF;

pub const BUTTON_LEFT: u32 = 0;
pub const BUTTON_RIGHT: u32 = 1;
pub const BUTTON_CENTER: u32 = 2;

pub const SCREEN_RECORDING_REFUSED: &str = "macOS has not allowed Crok to record the screen, so it cannot take screenshots. Ask the user to turn on the app that runs Crok (Crok Desktop, or the terminal running crok) in System Settings › Privacy & Security › Screen & System Audio Recording, then restart that app.";
pub const ACCESSIBILITY_REFUSED: &str = "macOS has not allowed Crok to control the mouse and keyboard. Ask the user to turn on the app that runs Crok (Crok Desktop, or the terminal running crok) in System Settings › Privacy & Security › Accessibility, then try again.";

static ASKED_SCREEN: AtomicBool = AtomicBool::new(false);
static ASKED_ACCESSIBILITY: AtomicBool = AtomicBool::new(false);

/// Owned CoreFoundation handle released on Drop.
struct Cf(CFTypeRef);

impl Cf {
    fn created(ptr: CFTypeRef) -> Option<Self> {
        (!ptr.is_null()).then_some(Self(ptr))
    }

    fn retained(ptr: CFTypeRef) -> Option<Self> {
        if ptr.is_null() {
            return None;
        }
        // SAFETY: live CoreFoundation object retained for owned lifetime.
        Some(Self(unsafe { CFRetain(ptr) }))
    }

    fn raw(&self) -> CFTypeRef {
        self.0
    }
}

impl Drop for Cf {
    fn drop(&mut self) {
        // SAFETY: owned since creation or retain.
        unsafe { CFRelease(self.0) };
    }
}

fn cf_str(text: &str) -> Cf {
    // SAFETY: valid UTF-8 slice for `text.len()` bytes.
    let ptr = unsafe {
        CFStringCreateWithBytes(
            std::ptr::null(),
            text.as_ptr(),
            text.len() as isize,
            UTF8_ENCODING,
            false,
        )
    };
    Cf::created(ptr).expect("CFString creation succeeded")
}

fn read_cf_string(ptr: CFTypeRef) -> Option<String> {
    // SAFETY: verifies CFString type ID before reading.
    unsafe {
        if ptr.is_null() || CFGetTypeID(ptr) != CFStringGetTypeID() {
            return None;
        }
        let len = CFStringGetLength(ptr);
        let max_size = CFStringGetMaximumSizeForEncoding(len, UTF8_ENCODING) + 1;
        let mut buf = vec![0u8; usize::try_from(max_size).ok()?];
        if !CFStringGetCString(ptr, buf.as_mut_ptr().cast(), max_size, UTF8_ENCODING) {
            return None;
        }
        let end = buf.iter().position(|&b| b == 0).unwrap_or(buf.len());
        buf.truncate(end);
        String::from_utf8(buf).ok()
    }
}

fn read_cf_f64(ptr: CFTypeRef) -> Option<f64> {
    // SAFETY: verifies CFNumber type ID before reading.
    unsafe {
        if ptr.is_null() || CFGetTypeID(ptr) != CFNumberGetTypeID() {
            return None;
        }
        let mut out = 0f64;
        CFNumberGetValue(ptr, CF_NUMBER_FLOAT64, (&raw mut out).cast());
        Some(out)
    }
}

fn read_cf_bool(ptr: CFTypeRef) -> Option<bool> {
    // SAFETY: verifies CFBoolean type ID before reading.
    unsafe {
        if ptr.is_null() || CFGetTypeID(ptr) != CFBooleanGetTypeID() {
            return None;
        }
        Some(CFBooleanGetValue(ptr))
    }
}

/// The main display's size in points.
pub fn display_size() -> (f64, f64) {
    // SAFETY: plain value functions with no preconditions.
    let bounds = unsafe { CGDisplayBounds(CGMainDisplayID()) };
    (bounds.size.width.max(1.0), bounds.size.height.max(1.0))
}

/// Screen Recording granted; asks macOS once per process when it is not.
pub fn check_screen_recording() -> Result<(), String> {
    // SAFETY: no preconditions.
    if unsafe { CGPreflightScreenCaptureAccess() } {
        return Ok(());
    }
    if !ASKED_SCREEN.swap(true, Ordering::SeqCst) {
        unsafe { CGRequestScreenCaptureAccess() };
    }
    Err(SCREEN_RECORDING_REFUSED.to_owned())
}

/// Accessibility granted; asks macOS once per process when it is not.
pub fn check_accessibility() -> Result<(), String> {
    // SAFETY: no preconditions.
    if unsafe { AXIsProcessTrusted() } {
        return Ok(());
    }
    if !ASKED_ACCESSIBILITY.swap(true, Ordering::SeqCst) {
        // SAFETY: one-entry dictionary of CoreFoundation constants, released after use.
        unsafe {
            let keys = [kAXTrustedCheckOptionPrompt];
            let values = [kCFBooleanTrue];
            let options = CFDictionaryCreate(
                std::ptr::null(),
                keys.as_ptr(),
                values.as_ptr(),
                1,
                &raw const kCFTypeDictionaryKeyCallBacks,
                &raw const kCFTypeDictionaryValueCallBacks,
            );
            if !options.is_null() {
                AXIsProcessTrustedWithOptions(options);
                CFRelease(options);
            }
        }
    }
    Err(ACCESSIBILITY_REFUSED.to_owned())
}

/// Whether each permission is granted `(screen_recording, accessibility)`, without asking.
pub fn permissions() -> (bool, bool) {
    // SAFETY: no preconditions.
    unsafe { (CGPreflightScreenCaptureAccess(), AXIsProcessTrusted()) }
}

/// True while macOS Secure Keyboard Entry (`IsSecureEventInputEnabled`) is active.
pub fn is_secure_input_enabled() -> bool {
    // SAFETY: plain Carbon query.
    unsafe { IsSecureEventInputEnabled() }
}

/// The whole main display, or the rectangle `region` (x, y, width, height in points), as PNG.
pub async fn capture(region: Option<(f64, f64, f64, f64)>) -> Result<Vec<u8>, String> {
    check_screen_recording()?;
    let file = tempfile::Builder::new()
        .prefix("crok-screen-")
        .suffix(".png")
        .tempfile()
        .map_err(|e| format!("could not make a file for the screenshot: {e}"))?;
    let path = file.path().to_path_buf();
    let mut command = tokio::process::Command::new("/usr/sbin/screencapture");
    command.args(["-x", "-t", "png"]);
    match region {
        Some((x, y, width, height)) => {
            command.arg(format!(
                "-R{},{},{},{}",
                x.floor(),
                y.floor(),
                width.ceil().max(1.0),
                height.ceil().max(1.0)
            ));
        }
        None => {
            command.arg("-D1");
        }
    }
    command.arg(&path);
    let status = tokio::time::timeout(Duration::from_secs(15), command.status())
        .await
        .map_err(|_| "screencapture did not finish within 15 s".to_owned())?
        .map_err(|e| format!("could not run screencapture: {e}"))?;
    if !status.success() {
        return Err(format!("screencapture failed ({status})"));
    }
    let bytes = tokio::fs::read(&path)
        .await
        .map_err(|e| format!("could not read the screenshot: {e}"))?;
    if bytes.is_empty() {
        return Err(SCREEN_RECORDING_REFUSED.to_owned());
    }
    Ok(bytes)
}

/// The cursor's position in Quartz global points.
pub fn cursor() -> (f64, f64) {
    // SAFETY: null-source event created only to read location, then released.
    unsafe {
        let event = CGEventCreate(std::ptr::null_mut());
        if event.is_null() {
            return (0.0, 0.0);
        }
        let point = CGEventGetLocation(event);
        CFRelease(event);
        (point.x, point.y)
    }
}

fn make_tagged_source() -> CGEventSourceRef {
    // SAFETY: creates private event source tagged with CROK_EVENT_TAG.
    unsafe {
        let source = CGEventSourceCreate(PRIVATE_EVENT_STATE);
        if !source.is_null() {
            CGEventSourceSetUserData(source, CROK_EVENT_TAG);
            CGEventSourceSetLocalEventsSuppressionInterval(source, 0.0);
        }
        source
    }
}

fn post_event(
    event: CGEventRef,
    source: CGEventSourceRef,
    target_pid: Option<i32>,
) -> Result<(), String> {
    if event.is_null() {
        if !source.is_null() {
            // SAFETY: owned source from make_tagged_source.
            unsafe { CFRelease(source) };
        }
        return Err("macOS refused to create the input event".to_owned());
    }
    // SAFETY: `event` is owned and tagged before delivery.
    unsafe {
        CGEventSetIntegerValueField(event, EVENT_SOURCE_USER_DATA, CROK_EVENT_TAG);
        match target_pid {
            Some(pid) => CGEventPostToPid(pid, event),
            None => CGEventPost(HID_EVENT_TAP, event),
        }
        CFRelease(event);
        if !source.is_null() {
            CFRelease(source);
        }
    }
    Ok(())
}

/// Post one mouse event at `(x, y)` points to the HID stream (Drive mode).
pub fn mouse(
    kind: u32,
    x: f64,
    y: f64,
    button: u32,
    clicks: i64,
    flags: u64,
) -> Result<(), String> {
    mouse_targeted(kind, x, y, button, clicks, flags, None)
}

/// Post one mouse event either to the global HID stream (`None`) or directly to `pid`
/// (`Some(pid)`, Background mode: user's real pointer never moves).
pub fn mouse_targeted(
    kind: u32,
    x: f64,
    y: f64,
    button: u32,
    clicks: i64,
    flags: u64,
    target_pid: Option<i32>,
) -> Result<(), String> {
    // SAFETY: source and event are released by `post_event`.
    unsafe {
        let source = make_tagged_source();
        let event = CGEventCreateMouseEvent(source, kind, CGPoint { x, y }, button);
        if !event.is_null() {
            if clicks > 0 {
                CGEventSetIntegerValueField(event, MOUSE_CLICK_STATE, clicks);
            }
            if let Some(pid) = target_pid
                && let Some(wid) = window_id_for_pid_at(pid, x, y)
            {
                CGEventSetIntegerValueField(event, WINDOW_UNDER_MOUSE_POINTER, i64::from(wid));
                CGEventSetIntegerValueField(event, WINDOW_THAT_CAN_HANDLE, i64::from(wid));
            }
            CGEventSetFlags(event, flags);
        }
        post_event(event, source, target_pid)
    }
}

/// Post one key event globally (Drive mode).
pub fn key(code: u16, down: bool, flags: u64) -> Result<(), String> {
    key_targeted(code, down, flags, None)
}

/// Post one key event globally (`None`) or directly to `pid` (`Some(pid)`, Background mode).
pub fn key_targeted(
    code: u16,
    down: bool,
    flags: u64,
    target_pid: Option<i32>,
) -> Result<(), String> {
    // SAFETY: source and event are released by `post_event`.
    unsafe {
        let source = make_tagged_source();
        let event = CGEventCreateKeyboardEvent(source, code, down);
        if !event.is_null() {
            CGEventSetFlags(event, flags);
        }
        post_event(event, source, target_pid)
    }
}

/// The most UTF-16 units one keyboard event carries as its Unicode string.
const UNICODE_STRING_UNITS: usize = 20;

fn utf16_chunks(text: &str, max: usize) -> Vec<Vec<u16>> {
    let mut chunks = Vec::new();
    let mut chunk: Vec<u16> = Vec::new();
    let mut units = [0u16; 2];
    for ch in text.chars() {
        let encoded = ch.encode_utf16(&mut units);
        if !chunk.is_empty() && chunk.len() + encoded.len() > max {
            chunks.push(std::mem::take(&mut chunk));
        }
        chunk.extend_from_slice(encoded);
    }
    if !chunk.is_empty() {
        chunks.push(chunk);
    }
    chunks
}

/// Type Unicode text globally (Drive mode).
pub fn type_unicode(text: &str) -> Result<(), String> {
    type_unicode_targeted(text, None)
}

/// Type Unicode text globally (`None`) or directly to `pid` (`Some(pid)`, Background mode).
pub fn type_unicode_targeted(text: &str, target_pid: Option<i32>) -> Result<(), String> {
    for chunk in utf16_chunks(text, UNICODE_STRING_UNITS) {
        for down in [true, false] {
            // SAFETY: `chunk` outlives call; event and source released by `post_event`.
            unsafe {
                let source = make_tagged_source();
                let event = CGEventCreateKeyboardEvent(source, 0, down);
                if !event.is_null() {
                    CGEventKeyboardSetUnicodeString(event, chunk.len(), chunk.as_ptr());
                    CGEventSetFlags(event, 0);
                }
                post_event(event, source, target_pid)?;
            }
        }
    }
    Ok(())
}

/// Scroll by `vertical` and `horizontal` lines globally (positive is up and left).
pub fn scroll(vertical: i32, horizontal: i32, flags: u64) -> Result<(), String> {
    scroll_targeted(vertical, horizontal, flags, None, None)
}

/// Scroll globally or directly to `pid` at optional `(x, y)` points.
pub fn scroll_targeted(
    vertical: i32,
    horizontal: i32,
    flags: u64,
    at: Option<(f64, f64)>,
    target_pid: Option<i32>,
) -> Result<(), String> {
    // SAFETY: source and event are released by `post_event`.
    unsafe {
        let source = make_tagged_source();
        let event =
            CGEventCreateScrollWheelEvent2(source, SCROLL_UNIT_LINE, 2, vertical, horizontal, 0);
        if !event.is_null() {
            if let Some((x, y)) = at {
                CGEventSetLocation(event, CGPoint { x, y });
            }
            CGEventSetFlags(event, flags);
        }
        post_event(event, source, target_pid)
    }
}

// ---------------------------------------------------------------------------
// Window List, Process Identity, Password-Manager Masking & Open Target
// ---------------------------------------------------------------------------

#[derive(Debug, Clone)]
pub struct WindowRecord {
    pub pid: i32,
    pub window_id: u32,
    pub layer: i32,
    pub alpha: f64,
    pub sharing_state: i32,
    pub on_screen: bool,
    pub owner_name: String,
    pub title: String,
    pub bounds: ScreenRect,
}

pub fn list_onscreen_windows() -> Vec<WindowRecord> {
    let mut out = Vec::new();
    // SAFETY: reads read-only CoreGraphics window list array and releases it via Cf.
    unsafe {
        let Some(arr) = Cf::created(CGWindowListCopyWindowInfo(
            WINDOW_LIST_ON_SCREEN_ONLY | WINDOW_LIST_EXCLUDE_DESKTOP,
            0,
        )) else {
            return out;
        };
        if CFGetTypeID(arr.raw()) != CFArrayGetTypeID() {
            return out;
        }
        let count = CFArrayGetCount(arr.raw());
        for i in 0..count {
            let dict = CFArrayGetValueAtIndex(arr.raw(), i);
            if dict.is_null() {
                continue;
            }
            let pid = read_cf_f64(CFDictionaryGetValue(dict, kCGWindowOwnerPID))
                .map(|v| v as i32)
                .unwrap_or(0);
            let window_id = read_cf_f64(CFDictionaryGetValue(dict, kCGWindowNumber))
                .map(|v| v as u32)
                .unwrap_or(0);
            let layer = read_cf_f64(CFDictionaryGetValue(dict, kCGWindowLayer))
                .map(|v| v as i32)
                .unwrap_or(-1);
            let alpha = read_cf_f64(CFDictionaryGetValue(dict, kCGWindowAlpha)).unwrap_or(1.0);
            let sharing_state = read_cf_f64(CFDictionaryGetValue(dict, kCGWindowSharingState))
                .map(|v| v as i32)
                .unwrap_or(1);
            let on_screen =
                read_cf_bool(CFDictionaryGetValue(dict, kCGWindowIsOnscreen)).unwrap_or(true);
            let owner_name =
                read_cf_string(CFDictionaryGetValue(dict, kCGWindowOwnerName)).unwrap_or_default();
            let title =
                read_cf_string(CFDictionaryGetValue(dict, kCGWindowName)).unwrap_or_default();
            let bounds_dict = CFDictionaryGetValue(dict, kCGWindowBounds);
            let mut rect = CGRect::default();
            if bounds_dict.is_null()
                || !CGRectMakeWithDictionaryRepresentation(bounds_dict, &raw mut rect)
                || rect.size.width <= 0.0
                || rect.size.height <= 0.0
            {
                continue;
            }
            out.push(WindowRecord {
                pid,
                window_id,
                layer,
                alpha,
                sharing_state,
                on_screen,
                owner_name,
                title,
                bounds: ScreenRect {
                    x: rect.origin.x,
                    y: rect.origin.y,
                    w: rect.size.width,
                    h: rect.size.height,
                },
            });
        }
    }
    out
}

/// Window ID of `pid` containing `(x, y)`, else its frontmost layer-0 window.
pub fn window_id_for_pid_at(pid: i32, x: f64, y: f64) -> Option<u32> {
    let mut fallback = None;
    for w in list_onscreen_windows() {
        if w.pid != pid || w.layer != 0 {
            continue;
        }
        if x >= w.bounds.x && x <= w.bounds.max_x() && y >= w.bounds.y && y <= w.bounds.max_y() {
            return Some(w.window_id);
        }
        if fallback.is_none() {
            fallback = Some(w.window_id);
        }
    }
    fallback
}

/// Topmost normal-layer app owning the point `(x, y)` (excluding our own process).
pub fn pid_at_point(x: f64, y: f64) -> Option<i32> {
    let own = std::process::id() as i32;
    for w in list_onscreen_windows() {
        if w.layer != 0 || w.pid == own || w.alpha <= 0.0 {
            continue;
        }
        if x >= w.bounds.x && x <= w.bounds.max_x() && y >= w.bounds.y && y <= w.bounds.max_y() {
            return Some(w.pid);
        }
    }
    None
}

/// Frontmost normal-layer window owner `(pid, owner_name)`.
pub fn frontmost_app() -> Option<(i32, String)> {
    let own = std::process::id() as i32;
    list_onscreen_windows()
        .into_iter()
        .find(|w| w.layer == 0 && w.pid != own && w.alpha > 0.0 && !w.owner_name.is_empty())
        .map(|w| (w.pid, w.owner_name))
}

/// Find running process PID matching an app name, bundle path substring, or numeric PID.
pub fn find_running_app_pid(target: &str) -> Option<i32> {
    let trimmed = target.trim();
    if let Ok(pid) = trimmed.parse::<i32>()
        && pid > 0
    {
        return Some(pid);
    }
    let query = trimmed.to_ascii_lowercase();
    let windows = list_onscreen_windows();
    if let Some(w) = windows
        .iter()
        .find(|w| w.owner_name.eq_ignore_ascii_case(trimmed))
    {
        return Some(w.pid);
    }
    // Fallback: scan process executable paths (matches `.app/Contents/MacOS/...`).
    // SAFETY: proc_listallpids & proc_pidpath with sized buffers.
    unsafe {
        let count = proc_listallpids(std::ptr::null_mut(), 0);
        if count <= 0 {
            return None;
        }
        let mut pids = vec![0i32; count as usize + 64];
        let bytes = (pids.len() * std::mem::size_of::<i32>()) as i32;
        let filled = proc_listallpids(pids.as_mut_ptr().cast(), bytes);
        if filled <= 0 {
            return None;
        }
        let mut path_buf = vec![0u8; 4096];
        for &pid in pids.iter().take((filled as usize).min(pids.len())) {
            if pid <= 0 {
                continue;
            }
            let len = proc_pidpath(pid, path_buf.as_mut_ptr().cast(), path_buf.len() as u32);
            if len > 0
                && let Ok(path) = std::str::from_utf8(&path_buf[..len as usize])
            {
                let low = path.to_ascii_lowercase();
                if low.contains(&format!("/{query}.app/")) || low.ends_with(&format!("/{query}")) {
                    return Some(pid);
                }
            }
        }
    }
    None
}

/// Process start timestamp `(sec, usec)` via `PROC_PIDTBSDINFO` for Private-mode PID reuse protection.
pub fn process_start_stamp(pid: i32) -> Option<(u64, u64)> {
    // struct proc_bsdinfo is 136 bytes on macOS; pbi_start_tvsec is at offset 120, tvusec at 128.
    let mut buf = [0u8; 256];
    // SAFETY: `proc_pidinfo` writes `proc_bsdinfo` into our zeroed 256-byte buffer.
    let written = unsafe { proc_pidinfo(pid, PROC_PIDTBSDINFO, 0, buf.as_mut_ptr().cast(), 136) };
    if written < 136 {
        return None;
    }
    let sec = u64::from_ne_bytes(buf[120..128].try_into().ok()?);
    let usec = u64::from_ne_bytes(buf[128..136].try_into().ok()?);
    Some((sec, usec))
}

/// Union bounding box (in Quartz points) of `pid`'s on-screen layer-0 windows, padded by 8 pt.
pub fn target_app_bounds(pid: i32) -> Option<(f64, f64, f64, f64)> {
    let mut min_x = f64::INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut found = false;
    for w in list_onscreen_windows() {
        if w.pid == pid && w.layer == 0 && w.on_screen && w.alpha > 0.0 {
            min_x = min_x.min(w.bounds.x);
            min_y = min_y.min(w.bounds.y);
            max_x = max_x.max(w.bounds.max_x());
            max_y = max_y.max(w.bounds.max_y());
            found = true;
        }
    }
    if !found {
        return None;
    }
    let (dw, dh) = display_size();
    let x = (min_x - 8.0).clamp(0.0, dw - 1.0);
    let y = (min_y - 8.0).clamp(0.0, dh - 1.0);
    let x2 = (max_x + 8.0).clamp(x + 1.0, dw);
    let y2 = (max_y + 8.0).clamp(y + 1.0, dh);
    Some((x, y, x2 - x, y2 - y))
}

/// Visible rectangles (Quartz global points) of on-screen password managers to black out.
pub fn password_manager_mask_rects() -> Vec<ScreenRect> {
    let own = std::process::id() as i32;
    let mut out = Vec::new();
    let mut above = Vec::new();
    for w in list_onscreen_windows() {
        if !w.on_screen {
            continue;
        }
        if is_password_manager_window(None, Some(&w.owner_name), Some(&w.title)) {
            out.extend(visible_parts(w.bounds, &above));
        }
        if w.layer == 0 && w.alpha >= 1.0 && w.sharing_state != 0 && w.pid != own {
            above.push(w.bounds);
        }
    }
    out
}

/// Paint opaque black rectangles onto `img` for every masked region in Quartz points.
pub fn blackout_rects_on_image(
    img: &mut DynamicImage,
    rects: &[ScreenRect],
    origin_x: f64,
    origin_y: f64,
    scale: Scale,
) {
    if rects.is_empty() {
        return;
    }
    let img_w = img.width();
    let img_h = img.height();
    let sx = f64::from(img_w) / scale.source_width.max(1.0);
    let sy = f64::from(img_h) / scale.source_height.max(1.0);
    let black = Rgba([0, 0, 0, 255]);
    for rect in rects {
        let x0 = ((rect.x - origin_x) * sx)
            .floor()
            .clamp(0.0, f64::from(img_w)) as u32;
        let y0 = ((rect.y - origin_y) * sy)
            .floor()
            .clamp(0.0, f64::from(img_h)) as u32;
        let x1 = ((rect.max_x() - origin_x) * sx)
            .ceil()
            .clamp(0.0, f64::from(img_w)) as u32;
        let y1 = ((rect.max_y() - origin_y) * sy)
            .ceil()
            .clamp(0.0, f64::from(img_h)) as u32;
        for y in y0..y1 {
            for x in x0..x1 {
                img.put_pixel(x, y, black);
            }
        }
    }
}

/// Open an application, folder, or URL using macOS `/usr/bin/open`.
/// In Background mode passes `-g` so the app opens behind the current front window without
/// stealing keyboard/mouse focus.
pub async fn open_target(target: &str, background: bool) -> Result<(), String> {
    let mut cmd = tokio::process::Command::new("/usr/bin/open");
    if background {
        cmd.arg("-g");
    }
    if target.starts_with("http://")
        || target.starts_with("https://")
        || target.starts_with("mailto:")
        || target.starts_with('/')
    {
        cmd.arg(target);
    } else {
        cmd.args(["-a", target]);
    }
    let status = tokio::time::timeout(Duration::from_secs(10), cmd.status())
        .await
        .map_err(|_| format!("opening '{target}' timed out"))?
        .map_err(|e| format!("could not launch /usr/bin/open: {e}"))?;
    if !status.success() {
        return Err(format!("macOS could not open '{target}' ({status})"));
    }
    Ok(())
}

// ---------------------------------------------------------------------------
// Native Accessibility (`AXUIElement`) tree & Background AX execution
// ---------------------------------------------------------------------------

fn ax_copy_attr(el: CFTypeRef, attr: &str) -> Option<Cf> {
    let key = cf_str(attr);
    let mut val: CFTypeRef = std::ptr::null();
    // SAFETY: standard AXUIElement attribute query; returned CF object wrapped in `Cf`.
    let err = unsafe { AXUIElementCopyAttributeValue(el, key.raw(), &raw mut val) };
    if err == 0 { Cf::created(val) } else { None }
}

fn ax_string(el: CFTypeRef, attr: &str) -> Option<String> {
    ax_copy_attr(el, attr).and_then(|v| read_cf_string(v.raw()))
}

fn ax_bool(el: CFTypeRef, attr: &str) -> Option<bool> {
    ax_copy_attr(el, attr).and_then(|v| read_cf_bool(v.raw()))
}

fn ax_frame(el: CFTypeRef) -> Option<[f64; 4]> {
    let pos = ax_copy_attr(el, "AXPosition")?;
    let size = ax_copy_attr(el, "AXSize")?;
    let mut pt = CGPoint::default();
    let mut sz = CGSize::default();
    // SAFETY: decodes AXValue CGPoint and CGSize.
    let ok = unsafe {
        AXValueGetValue(pos.raw(), AX_VALUE_CGPOINT, (&raw mut pt).cast())
            && AXValueGetValue(size.raw(), AX_VALUE_CGSIZE, (&raw mut sz).cast())
    };
    if ok && sz.width > 0.0 && sz.height > 0.0 && pt.x.is_finite() && pt.y.is_finite() {
        Some([pt.x, pt.y, sz.width, sz.height])
    } else {
        None
    }
}

fn ax_pid(el: CFTypeRef) -> i32 {
    let mut pid = 0i32;
    // SAFETY: reads owning PID of AXUIElement.
    unsafe { AXUIElementGetPid(el, &raw mut pid) };
    pid
}

fn ax_children(el: CFTypeRef, attr: &str) -> Vec<Cf> {
    let Some(arr) = ax_copy_attr(el, attr) else {
        return Vec::new();
    };
    // SAFETY: verifies CFArray type ID before iterating.
    unsafe {
        if CFGetTypeID(arr.raw()) != CFArrayGetTypeID() {
            return Vec::new();
        }
        let count = CFArrayGetCount(arr.raw());
        let mut out = Vec::with_capacity(count.max(0) as usize);
        for i in 0..count {
            if let Some(child) = Cf::retained(CFArrayGetValueAtIndex(arr.raw(), i)) {
                out.push(child);
            }
        }
        out
    }
}

/// True when the currently focused element (or macOS Secure Keyboard Entry) is a password field.
pub fn is_focused_element_secure(target_pid: Option<i32>) -> (bool, Option<ScreenRect>) {
    if is_secure_input_enabled() {
        return (true, None);
    }
    if !unsafe { AXIsProcessTrusted() } {
        return (false, None);
    }
    let app = match target_pid {
        Some(pid) => Cf::created(unsafe { AXUIElementCreateApplication(pid) }),
        None => {
            let sys = Cf::created(unsafe { AXUIElementCreateSystemWide() });
            sys.and_then(|s| ax_copy_attr(s.raw(), "AXFocusedApplication"))
        }
    };
    let Some(app) = app else {
        return (false, None);
    };
    unsafe { AXUIElementSetMessagingTimeout(app.raw(), 0.08) };
    let Some(focused) = ax_copy_attr(app.raw(), "AXFocusedUIElement") else {
        return (false, None);
    };
    unsafe { AXUIElementSetMessagingTimeout(focused.raw(), 0.08) };
    let role = ax_string(focused.raw(), "AXRole").unwrap_or_default();
    let subrole = ax_string(focused.raw(), "AXSubrole").unwrap_or_default();
    if is_secure_role(&role, &subrole) {
        let rect = ax_frame(focused.raw()).map(|f| ScreenRect {
            x: f[0],
            y: f[1],
            w: f[2],
            h: f[3],
        });
        return (true, rect);
    }
    (false, None)
}

/// Walk `pid`'s Accessibility tree (bounded to 2,500 nodes / 300 ms), returning a Freefall-ordered
/// `#N` element table and any secure field rectangles to black out.
pub fn collect_ax_elements(
    pid: i32,
    origin_x: f64,
    origin_y: f64,
    scale: Scale,
) -> (Vec<ElementEntry>, bool, Vec<ScreenRect>) {
    if !unsafe { AXIsProcessTrusted() } {
        return (Vec::new(), false, Vec::new());
    }
    let Some(app) = Cf::created(unsafe { AXUIElementCreateApplication(pid) }) else {
        return (Vec::new(), false, Vec::new());
    };
    unsafe { AXUIElementSetMessagingTimeout(app.raw(), 0.08) };

    let deadline = Instant::now() + Duration::from_millis(300);
    let mut entries = Vec::new();
    let mut secure_rects = Vec::new();
    let mut stack: Vec<(Cf, Option<ElementLayer>)> = ax_children(app.raw(), "AXWindows")
        .into_iter()
        .map(|w| (w, None))
        .collect();
    if stack.is_empty()
        && let Some(main_win) = ax_copy_attr(app.raw(), "AXFocusedWindow")
            .or_else(|| ax_copy_attr(app.raw(), "AXMainWindow"))
    {
        stack.push((main_win, None));
    }

    let sx = f64::from(scale.image_width) / scale.source_width.max(1.0);
    let sy = f64::from(scale.image_height) / scale.source_height.max(1.0);
    let mut seen = 0usize;
    let max_nodes = 2500usize;
    let mut hit_cap = false;

    while let Some((node, inherited_layer)) = stack.pop() {
        if seen >= max_nodes || Instant::now() >= deadline {
            hit_cap = true;
            break;
        }
        seen += 1;
        unsafe { AXUIElementSetMessagingTimeout(node.raw(), 0.08) };
        let role = ax_string(node.raw(), "AXRole").unwrap_or_default();
        let subrole = ax_string(node.raw(), "AXSubrole").unwrap_or_default();
        let layer = inherited_layer.or_else(|| match role.as_str() {
            "AXMenu" => Some(ElementLayer::Menu),
            "AXPopover" => Some(ElementLayer::Popover),
            "AXSheet" => Some(ElementLayer::Sheet),
            _ if subrole == "AXDialog" || subrole == "AXSystemDialog" => Some(ElementLayer::Dialog),
            _ => None,
        });

        let secure = is_secure_role(&role, &subrole);
        let frame = ax_frame(node.raw());
        if secure {
            if let Some(f) = frame {
                secure_rects.push(ScreenRect {
                    x: f[0],
                    y: f[1],
                    w: f[2],
                    h: f[3],
                });
                let px = ((f[0] - origin_x) * sx).round() as i64;
                let py = ((f[1] - origin_y) * sy).round() as i64;
                let pw = (f[2] * sx).round() as i64;
                let ph = (f[3] * sy).round() as i64;
                if px >= 0
                    && py >= 0
                    && px < i64::from(scale.image_width)
                    && py < i64::from(scale.image_height)
                {
                    entries.push(ElementEntry {
                        info: ElementInfo {
                            n: 0,
                            role: "AXSecureTextField".to_owned(),
                            subrole: Some("AXSecureTextField".to_owned()),
                            title: None,
                            label: None,
                            placeholder: None,
                            identifier: None,
                            value: None,
                            x: px,
                            y: py,
                            w: pw.max(1),
                            h: ph.max(1),
                            enabled: ax_bool(node.raw(), "AXEnabled").unwrap_or(true),
                            layer,
                        },
                        snapshot: ElementSnapshot {
                            role: "AXSecureTextField".to_owned(),
                            name: String::new(),
                            frame: f,
                            enabled: ax_bool(node.raw(), "AXEnabled").unwrap_or(true),
                            pid: ax_pid(node.raw()),
                        },
                    });
                }
            }
            // Privacy invariant: NEVER descend into a password field.
            continue;
        }

        if let Some(f) = frame {
            let px = ((f[0] - origin_x) * sx).round() as i64;
            let py = ((f[1] - origin_y) * sy).round() as i64;
            let pw = (f[2] * sx).round() as i64;
            let ph = (f[3] * sy).round() as i64;
            if px >= 0
                && py >= 0
                && px < i64::from(scale.image_width)
                && py < i64::from(scale.image_height)
            {
                let title = ax_string(node.raw(), "AXTitle").filter(|s| !s.is_empty());
                let label = ax_string(node.raw(), "AXDescription").filter(|s| !s.is_empty());
                let placeholder =
                    ax_string(node.raw(), "AXPlaceholderValue").filter(|s| !s.is_empty());
                let identifier = ax_string(node.raw(), "AXIdentifier").filter(|s| !s.is_empty());
                let value = ax_string(node.raw(), "AXValue")
                    .filter(|s| !s.is_empty())
                    .map(|s| s.chars().take(120).collect());
                let enabled = ax_bool(node.raw(), "AXEnabled").unwrap_or(true);
                let has_identity = title.is_some()
                    || label.is_some()
                    || placeholder.is_some()
                    || identifier.is_some();
                let info = ElementInfo {
                    n: 0,
                    role: role.clone(),
                    subrole: (!subrole.is_empty()).then_some(subrole),
                    title,
                    label,
                    placeholder,
                    identifier,
                    value,
                    x: px,
                    y: py,
                    w: pw.max(1),
                    h: ph.max(1),
                    enabled,
                    layer,
                };
                if info.is_actionable() || (has_identity && role == "AXStaticText") {
                    let name = info.display_name();
                    entries.push(ElementEntry {
                        info,
                        snapshot: ElementSnapshot {
                            role,
                            name,
                            frame: f,
                            enabled,
                            pid: ax_pid(node.raw()),
                        },
                    });
                }
            }
        }

        let kids = ax_children(node.raw(), "AXChildren");
        for kid in kids.into_iter().rev() {
            stack.push((kid, layer));
        }
    }

    let (ordered, cut) = order_and_number_elements(entries, DEFAULT_ELEMENT_LIMIT);
    (ordered, cut || hit_cap, secure_rects)
}

/// Perform an Accessibility action (`press`, `focus`, or `type`) against an element at its
/// recorded snapshot coordinates without moving the real cursor.
pub fn ax_act_on_snapshot(
    snap: &ElementSnapshot,
    action: &str,
    text: Option<&str>,
) -> Result<&'static str, String> {
    check_accessibility()?;
    let Some(app) = Cf::created(unsafe { AXUIElementCreateApplication(snap.pid) }) else {
        return Err("target application is not reachable via Accessibility".to_owned());
    };
    unsafe { AXUIElementSetMessagingTimeout(app.raw(), 0.25) };
    let (cx, cy) = snap.center();
    let mut hit: CFTypeRef = std::ptr::null();
    // SAFETY: hit-tests inside target application without bringing it forward.
    let err =
        unsafe { AXUIElementCopyElementAtPosition(app.raw(), cx as f32, cy as f32, &raw mut hit) };
    let Some(node) = (if err == 0 { Cf::created(hit) } else { None }) else {
        return Err("stale_target: element no longer found at recorded position".to_owned());
    };
    unsafe { AXUIElementSetMessagingTimeout(node.raw(), 0.25) };

    let role = ax_string(node.raw(), "AXRole").unwrap_or_default();
    let subrole = ax_string(node.raw(), "AXSubrole").unwrap_or_default();
    if is_secure_role(&role, &subrole) && action == "type" && text.is_none() {
        return Err("secure_field: refusing to type into password field".to_owned());
    }

    match action {
        "press" => {
            let act = cf_str("AXPress");
            let res = unsafe { AXUIElementPerformAction(node.raw(), act.raw()) };
            if res == 0 {
                Ok("ax-press")
            } else {
                Err(format!("AXPress returned error {res}"))
            }
        }
        "focus" => {
            let attr = cf_str("AXFocused");
            let res =
                unsafe { AXUIElementSetAttributeValue(node.raw(), attr.raw(), kCFBooleanTrue) };
            if res == 0 {
                Ok("ax-focus")
            } else {
                Err(format!("AXFocused returned error {res}"))
            }
        }
        "type" => {
            let body = text.unwrap_or("");
            let focus_attr = cf_str("AXFocused");
            let _ = unsafe {
                AXUIElementSetAttributeValue(node.raw(), focus_attr.raw(), kCFBooleanTrue)
            };
            let sel_attr = cf_str("AXSelectedText");
            let val_cf = cf_str(body);
            let res =
                unsafe { AXUIElementSetAttributeValue(node.raw(), sel_attr.raw(), val_cf.raw()) };
            if res == 0 {
                return Ok("ax-insert");
            }
            let val_attr = cf_str("AXValue");
            let res2 =
                unsafe { AXUIElementSetAttributeValue(node.raw(), val_attr.raw(), val_cf.raw()) };
            if res2 == 0 {
                Ok("ax-value")
            } else {
                Err(format!("AX type returned errors {res}/{res2}"))
            }
        }
        _ => Err(format!("unknown AX action '{action}'")),
    }
}

// ---------------------------------------------------------------------------
// Background Listen-Only CGEventTap (Esc×2 KillSwitch + User Takeover)
// ---------------------------------------------------------------------------

struct TapShared {
    arbiter: Mutex<InputArbiter>,
    busy: AtomicBool,
    killed: AtomicBool,
    interrupted: AtomicBool,
    started: Instant,
    tap_port: Mutex<Option<usize>>,
}

extern "C" fn tap_callback(
    _proxy: *mut c_void,
    event_type: u32,
    event: CGEventRef,
    user_info: *mut c_void,
) -> CGEventRef {
    if user_info.is_null() {
        return event;
    }
    // SAFETY: `user_info` is an Arc::into_raw pointer owned by `InputMonitor` for the runloop lifetime.
    let shared = unsafe { &*(user_info as *const TapShared) };
    if event_type == TAP_DISABLED_BY_TIMEOUT || event_type == TAP_DISABLED_BY_USER_INPUT {
        if let Ok(guard) = shared.tap_port.lock()
            && let Some(raw) = *guard
        {
            unsafe { CGEventTapEnable(raw as CFMachPortRef, true) };
        }
        return event;
    }
    let kind = match event_type {
        KEY_DOWN => ObservedKind::KeyDown,
        KEY_UP => ObservedKind::KeyUp,
        FLAGS_CHANGED => ObservedKind::FlagsChanged,
        LEFT_DOWN | RIGHT_DOWN | OTHER_DOWN => ObservedKind::MouseDown,
        LEFT_UP | RIGHT_UP | OTHER_UP => ObservedKind::MouseUp,
        MOVED => ObservedKind::MouseMove,
        LEFT_DRAGGED | RIGHT_DRAGGED | OTHER_DRAGGED => ObservedKind::MouseDrag,
        SCROLL_WHEEL => ObservedKind::Scroll,
        _ => return event,
    };
    let user_data = unsafe { CGEventGetIntegerValueField(event, EVENT_SOURCE_USER_DATA) };
    let key_code = matches!(kind, ObservedKind::KeyDown | ObservedKind::KeyUp)
        .then(|| unsafe { CGEventGetIntegerValueField(event, KEYBOARD_EVENT_KEYCODE) as u16 });
    let loc = (!matches!(
        kind,
        ObservedKind::KeyDown | ObservedKind::KeyUp | ObservedKind::FlagsChanged
    ))
    .then(|| unsafe { CGEventGetLocation(event) });
    let flags = (kind == ObservedKind::FlagsChanged).then(|| unsafe { CGEventGetFlags(event) });
    let obs = ObservedInput {
        kind,
        key_code,
        user_data,
        time: shared.started.elapsed().as_secs_f64(),
        x: loc.map(|p| p.x),
        y: loc.map(|p| p.y),
        flags,
    };
    let busy = shared.busy.load(Ordering::SeqCst);
    if let Ok(mut arbiter) = shared.arbiter.lock() {
        match arbiter.observe(&obs, busy) {
            ArbiterDecision::KillAll => {
                shared.killed.store(true, Ordering::SeqCst);
            }
            ArbiterDecision::Interrupt => {
                shared.interrupted.store(true, Ordering::SeqCst);
            }
            ArbiterDecision::Ignore => {}
        }
    }
    event
}

/// Listen-only macOS `CGEventTap` running on a background thread for standalone TUI sessions.
/// Detects Esc×2 emergency stop and real user mouse/keyboard takeover without ever blocking events.
pub struct InputMonitor {
    shared: Arc<TapShared>,
    run_loop: Arc<Mutex<Option<usize>>>,
}

impl InputMonitor {
    pub fn start(tolerance: super::config::PointerTolerance) -> Result<Self, String> {
        let shared = Arc::new(TapShared {
            arbiter: Mutex::new(InputArbiter::new(tolerance)),
            busy: AtomicBool::new(false),
            killed: AtomicBool::new(false),
            interrupted: AtomicBool::new(false),
            started: Instant::now(),
            tap_port: Mutex::new(None),
        });
        let run_loop = Arc::new(Mutex::new(None));
        let (tx, rx) = std::sync::mpsc::channel::<Result<(), String>>();
        let shared_thread = Arc::clone(&shared);
        let rl_thread = Arc::clone(&run_loop);

        std::thread::Builder::new()
            .name("crok-computer-input-tap".to_owned())
            .spawn(move || {
                let mask: u64 = (1 << KEY_DOWN)
                    | (1 << KEY_UP)
                    | (1 << FLAGS_CHANGED)
                    | (1 << LEFT_DOWN)
                    | (1 << LEFT_UP)
                    | (1 << RIGHT_DOWN)
                    | (1 << RIGHT_UP)
                    | (1 << OTHER_DOWN)
                    | (1 << OTHER_UP)
                    | (1 << MOVED)
                    | (1 << LEFT_DRAGGED)
                    | (1 << RIGHT_DRAGGED)
                    | (1 << OTHER_DRAGGED)
                    | (1 << SCROLL_WHEEL);
                let user_info = Arc::into_raw(Arc::clone(&shared_thread)) as *mut c_void;
                let tap = unsafe {
                    CGEventTapCreate(
                        SESSION_EVENT_TAP,
                        HEAD_INSERT_EVENT_TAP,
                        EVENT_TAP_LISTEN_ONLY,
                        mask,
                        tap_callback,
                        user_info,
                    )
                };
                if tap.is_null() {
                    // Reclaim raw Arc reference on error.
                    unsafe { drop(Arc::from_raw(user_info as *const TapShared)) };
                    let _ = tx.send(Err(
                        "cannot create listen-only CGEventTap (grant Accessibility or Input Monitoring)"
                            .to_owned(),
                    ));
                    return;
                }
                if let Ok(mut guard) = shared_thread.tap_port.lock() {
                    *guard = Some(tap as usize);
                }
                let src = unsafe { CFMachPortCreateRunLoopSource(std::ptr::null(), tap, 0) };
                let rl = unsafe { CFRunLoopGetCurrent() };
                if let Ok(mut guard) = rl_thread.lock() {
                    *guard = Some(rl as usize);
                }
                unsafe {
                    CFRunLoopAddSource(rl, src, kCFRunLoopCommonModes);
                    CGEventTapEnable(tap, true);
                }
                let _ = tx.send(Ok(()));
                unsafe { CFRunLoopRun() };
                unsafe {
                    CGEventTapEnable(tap, false);
                    CFRelease(src as CFTypeRef);
                    CFRelease(tap as CFTypeRef);
                    drop(Arc::from_raw(user_info as *const TapShared));
                }
            })
            .map_err(|e| format!("could not spawn input tap thread: {e}"))?;

        rx.recv()
            .map_err(|_| "input tap thread exited unexpectedly".to_owned())??;
        Ok(Self { shared, run_loop })
    }

    pub fn set_busy(&self, busy: bool) {
        self.shared.busy.store(busy, Ordering::SeqCst);
    }

    pub fn set_tolerance(&self, tolerance: super::config::PointerTolerance) {
        if let Ok(mut arbiter) = self.shared.arbiter.lock() {
            arbiter.apply_tolerance(tolerance);
        }
    }

    pub fn is_killed(&self) -> bool {
        self.shared.killed.load(Ordering::SeqCst)
    }

    pub fn take_interrupted(&self) -> bool {
        self.shared.interrupted.swap(false, Ordering::SeqCst)
    }

    pub fn reset(&self) {
        self.shared.killed.store(false, Ordering::SeqCst);
        self.shared.interrupted.store(false, Ordering::SeqCst);
        if let Ok(mut arbiter) = self.shared.arbiter.lock() {
            arbiter.kill_switch.reset();
        }
    }
}

impl Drop for InputMonitor {
    fn drop(&mut self) {
        if let Ok(guard) = self.run_loop.lock()
            && let Some(raw) = *guard
        {
            unsafe { CFRunLoopStop(raw as CFRunLoopRef) };
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn utf16_chunks_never_split_a_character() {
        let text = format!("x{}", "😀".repeat(12));
        let chunks = utf16_chunks(&text, UNICODE_STRING_UNITS);
        assert_eq!(chunks.iter().map(Vec::len).collect::<Vec<_>>(), [19, 6]);
        for chunk in &chunks {
            assert!(String::from_utf16(chunk).is_ok(), "{chunk:?}");
        }
        assert_eq!(String::from_utf16(&chunks.concat()).unwrap(), text);
        assert!(utf16_chunks("", 20).is_empty());
        assert_eq!(
            utf16_chunks("abcde", 2),
            [vec![97, 98], vec![99, 100], vec![101]]
        );
        assert_eq!(utf16_chunks("😀", 1).len(), 1);
    }
}
