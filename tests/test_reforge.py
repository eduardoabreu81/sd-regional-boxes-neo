"""reForge's list of verified third-party scripts: the extension puts itself in it, once, for every family."""

import os
import sys
import types

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from lib_regional_boxes import reforge  # noqa: E402


def test_mark_verified_on_reforge_and_not_elsewhere(monkeypatch):
    sys.modules.pop("modules_forge", None)
    assert reforge.mark_verified() is False  # no reForge (Forge Neo, or the tests): nothing to do

    gate = types.SimpleNamespace(VERIFIED_THIRD_PARTY=(("cads*", "*"),))
    package = types.ModuleType("modules_forge")
    package.feature_gate = gate
    monkeypatch.setitem(sys.modules, "modules_forge", package)
    monkeypatch.setitem(sys.modules, "modules_forge.feature_gate", gate)
    assert reforge.mark_verified() is True
    assert reforge.mark_verified() is True  # a UI reload imports the script again: still one entry
    assert gate.VERIFIED_THIRD_PARTY == (("cads*", "*"), ("regional boxes", "*"))
