# Regional Boxes for Forge Neo
# The UI presets' architectures for Auto, on both Forge Neo preset systems, with stand-ins for Forge.

import sys
import types
import unittest
from dataclasses import dataclass

from fastapi import FastAPI
from fastapi.testclient import TestClient

from lib_regional_boxes import presets

FORGE = ("modules_forge", "modules_forge.presets", "modules_forge.main_entry")


@dataclass
class Preset:
    name: str
    arch: str


# modules_forge as Forge Neo has it: with registry, the preset system of its preset rewrite
def forge(registry, all_presets=None):
    package = types.ModuleType("modules_forge")
    package.__path__ = []
    presets_module = types.ModuleType("modules_forge.presets")
    if registry:
        presets_module.register_arch = lambda arch, preset: None
    main_entry = types.ModuleType("modules_forge.main_entry")
    main_entry.ALL_PRESETS = all_presets or {}
    package.presets, package.main_entry = presets_module, main_entry
    return dict(zip(FORGE, (package, presets_module, main_entry)))


class TestPresetArchs(unittest.TestCase):
    def setUp(self):
        self.saved = {name: sys.modules.get(name) for name in FORGE}

    def tearDown(self):
        for name, module in self.saved.items():
            if module is None:
                sys.modules.pop(name, None)
            else:
                sys.modules[name] = module

    def test_each_name_and_its_architecture(self):
        named = {name: Preset(name, arch) for name, arch in (
            ("PAN 2", "pan2"), ("Moss-Image", "moss"), ("My Posters", "moss"), ("FLUX.3 Image", "flux3"), ("Ideogram", "ideogram"))}
        sys.modules.update(forge(True, named))
        self.assertEqual(presets.preset_archs(), {
            "PAN 2": "pan2", "Moss-Image": "moss", "My Posters": "moss", "FLUX.3 Image": "flux3", "Ideogram": "ideogram"})

    def test_the_presets_of_the_current_ui_build(self):
        stand_ins = forge(True, {"PAN 2": Preset("PAN 2", "pan2")})
        sys.modules.update(stand_ins)
        self.assertEqual(presets.preset_archs(), {"PAN 2": "pan2"})
        # Reload UI rebinds main_entry.ALL_PRESETS
        stand_ins["modules_forge.main_entry"].ALL_PRESETS = {"Ming-Image": Preset("Ming-Image", "ming")}
        self.assertEqual(presets.preset_archs(), {"Ming-Image": "ming"})

    def test_older_forge_neo_has_no_map(self):
        # before the rewrite the dropdown already shows the architecture ("pan2", "moss")
        sys.modules.update(forge(False, {"pan2": Preset("pan2", "pan2")}))
        self.assertEqual(presets.preset_archs(), {})

    def test_without_forge(self):
        for name in FORGE:
            sys.modules[name] = None  # the import fails
        self.assertEqual(presets.preset_archs(), {})

    def test_the_route(self):
        app = FastAPI()
        presets.add_route(app)
        client = TestClient(app)
        sys.modules.update(forge(True, {"Qwen-Image-2.1": Preset("Qwen-Image-2.1", "qwen21")}))
        self.assertEqual(client.get(presets.ROUTE).json(), {"Qwen-Image-2.1": "qwen21"})
        sys.modules.update(forge(False))
        self.assertEqual(client.get(presets.ROUTE).json(), {})

    def test_the_route_answers_an_empty_map_when_the_presets_cannot_be_read(self):
        app = FastAPI()
        presets.add_route(app)
        sys.modules.update(forge(True, {"Broken": object()}))
        self.assertEqual(TestClient(app).get(presets.ROUTE).json(), {})


if __name__ == "__main__":
    unittest.main()
