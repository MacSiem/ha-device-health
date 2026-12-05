"""Run Device Health inside a real Home Assistant test instance."""
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

import custom_components  # noqa: E402

# The test plugin ships its own custom_components package; add this repository's.
if str(ROOT / "custom_components") not in list(custom_components.__path__):
    custom_components.__path__.insert(0, str(ROOT / "custom_components"))

pytest_plugins = "pytest_homeassistant_custom_component"


@pytest.fixture(autouse=True)
def auto_enable_custom_integrations(enable_custom_integrations):
    """Load custom_components/ha_device_health from this repository."""
    yield
