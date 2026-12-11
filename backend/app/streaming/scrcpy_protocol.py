from __future__ import annotations

import struct

# scrcpy v2.0+ / v3.x control message types
TYPE_INJECT_KEYCODE = 0
TYPE_INJECT_TEXT = 1
TYPE_INJECT_TOUCH_EVENT = 2
TYPE_INJECT_SCROLL_EVENT = 3
TYPE_BACK_OR_SCREEN_ON = 4
TYPE_GET_CLIPBOARD = 8
TYPE_SET_CLIPBOARD = 9

# Android MotionEvent actions
ACTION_DOWN = 0
ACTION_UP = 1
ACTION_MOVE = 2

# Android KeyEvent actions
KEY_ACTION_DOWN = 0
KEY_ACTION_UP = 1

# scrcpy frame header bit flags (64-bit pts_flags)
PACKET_FLAG_CONFIG = 1 << 63
PACKET_FLAG_KEY_FRAME = 1 << 62
PACKET_PTS_MASK = (1 << 62) - 1

ANDROID_KEYCODES: dict[str, int] = {
    "HOME": 3,
    "BACK": 4,
    "UP": 19,
    "DOWN": 20,
    "LEFT": 21,
    "RIGHT": 22,
    "CENTER": 23,
    "VOLUME_UP": 24,
    "VOLUME_DOWN": 25,
    "POWER": 26,
    "TAB": 61,
    "SPACE": 62,
    "ENTER": 66,
    "DEL": 67,
    "BACKSPACE": 67,
    "MENU": 82,
    "SEARCH": 84,
    "APP_SWITCH": 187,
    "RECENT": 187,
    "WAKEUP": 224,
}


def encode_inject_keycode(
    action: int, keycode: int, repeat: int = 0, metastate: int = 0
) -> bytes:
    """scrcpy TYPE_INJECT_KEYCODE (14 bytes)."""
    return struct.pack(">BBiii", TYPE_INJECT_KEYCODE, action, keycode, repeat, metastate)


def encode_inject_text(text: str) -> bytes:
    """scrcpy TYPE_INJECT_TEXT."""
    data = text.encode("utf-8")
    return struct.pack(">BI", TYPE_INJECT_TEXT, len(data)) + data


def encode_inject_touch(
    action: int,
    x: int,
    y: int,
    width: int,
    height: int,
    pointer_id: int = 1,
    pressure: float | None = None,
    action_button: int = 0,
    buttons: int = 0,
) -> bytes:
    """scrcpy v2.0+ TYPE_INJECT_TOUCH_EVENT (32 bytes)."""
    if pressure is None:
        p_u16 = 0 if action == ACTION_UP else 0xFFFF
    else:
        p_u16 = max(0, min(0xFFFF, int(pressure * 0xFFFF)))
    return struct.pack(
        ">BBqiiHHHii",
        TYPE_INJECT_TOUCH_EVENT,
        action,
        pointer_id,
        max(0, min(width, int(x))),
        max(0, min(height, int(y))),
        width,
        height,
        p_u16,
        action_button,
        buttons,
    )


def encode_inject_scroll(
    x: int,
    y: int,
    width: int,
    height: int,
    hscroll: float,
    vscroll: float,
    buttons: int = 0,
) -> bytes:
    """scrcpy v2.0+ TYPE_INJECT_SCROLL_EVENT (21 bytes, signed 16-bit fixed-point scroll)."""
    def _to_i16(val: float) -> int:
        clamped = max(-1.0, min(1.0, val))
        return max(-32768, min(32767, int(clamped * 32767)))

    return struct.pack(
        ">BiiHHhhI",
        TYPE_INJECT_SCROLL_EVENT,
        max(0, min(width, int(x))),
        max(0, min(height, int(y))),
        width,
        height,
        _to_i16(hscroll),
        _to_i16(vscroll),
        buttons,
    )


def encode_back_or_screen_on(action: int = KEY_ACTION_DOWN) -> bytes:
    return struct.pack(">BB", TYPE_BACK_OR_SCREEN_ON, action)


def encode_set_clipboard(text: str, paste: bool = True, sequence: int = 1) -> bytes:
    """scrcpy TYPE_SET_CLIPBOARD with optional immediate paste (works for CJK / Unicode!)."""
    data = text.encode("utf-8")
    return struct.pack(">BqBI", TYPE_SET_CLIPBOARD, sequence, 1 if paste else 0, len(data)) + data


def parse_video_packet_header(header_12b: bytes) -> tuple[int, bool, bool, int]:
    """
    Parse 12-byte scrcpy frame header -> (pts_us, is_config, is_keyframe, payload_size).
    """
    pts_flags, size = struct.unpack(">QI", header_12b)
    is_config = bool(pts_flags & PACKET_FLAG_CONFIG)
    is_keyframe = bool(pts_flags & PACKET_FLAG_KEY_FRAME)
    pts = pts_flags & PACKET_PTS_MASK
    return pts, is_config, is_keyframe, size


def encode_ws_video_frame(
    frame_type: int, flags: int, pts_us: int, payload: bytes
) -> bytes:
    """
    Compact binary envelope sent over /ws/stream/{phone_id}:
      byte 0: frame_type (1 = H.264 Annex-B NAL, 2 = JPEG fallback frame)
      byte 1: flags (bit 0 = config/SPS-PPS, bit 1 = keyframe)
      bytes 2..9: uint64 pts_us
      bytes 10..: raw payload
    """
    return struct.pack(">BBQ", frame_type, flags, pts_us) + payload
