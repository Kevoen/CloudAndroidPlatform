from __future__ import annotations

from app.config import settings
from app.drivers.avd import AvdDriver
from app.drivers.base import BaseDeviceDriver
from app.drivers.mock import MockDriver
from app.drivers.redroid import RedroidDriver

_driver_instance: BaseDeviceDriver | None = None


def get_driver() -> BaseDeviceDriver:
    global _driver_instance
    if _driver_instance is None:
        mode = settings.device_driver.lower().strip()
        if mode == "redroid":
            _driver_instance = RedroidDriver()
        elif mode == "avd":
            _driver_instance = AvdDriver()
        else:
            _driver_instance = MockDriver()
    return _driver_instance


def reset_driver() -> None:
    global _driver_instance
    _driver_instance = None
