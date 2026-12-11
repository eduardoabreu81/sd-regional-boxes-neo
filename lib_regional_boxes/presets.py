# Regional Boxes for Forge Neo
# The architecture behind each UI preset, for the panel's Auto format. Since Forge Neo's preset rewrite
# (Haoming02/sd-webui-forge-classic#1680) the UI Preset dropdown shows a preset's name ("PAN 2", "Moss-Image", or one of
# the user's own made in the Preset Editor), and several presets can share an architecture; before it, the dropdown
# showed the architecture itself ("pan2", "moss"). The panel asks for this map and looks the dropdown's value up in it; a
# value the map does not have is taken as the architecture.
#
# Forge is imported only when the map is asked for, so the CPU tests run it with stand-ins.

ROUTE = "/regional-boxes/v1/preset-archs"


# each UI preset's name and its architecture; empty on a Forge Neo from before the preset rewrite, where the name
# already is the architecture
def preset_archs():
    try:
        from modules_forge import main_entry, presets
    except ImportError:
        return {}
    if not hasattr(presets, "register_arch"):
        return {}
    # main_entry rebinds ALL_PRESETS every time the UI is built (Reload UI): read it now
    all_presets = getattr(main_entry, "ALL_PRESETS", None) or {}
    return {str(name): str(preset.arch) for name, preset in all_presets.items()}


# GET ROUTE on Forge's FastAPI app: the map above, or an empty one if it cannot be read
def add_route(app):
    def get_preset_archs():
        try:
            return preset_archs()
        except Exception as e:
            print(f"[Regional Boxes] could not list the UI presets' architectures: {e}")
            return {}

    app.add_api_route(ROUTE, get_preset_archs, methods=["GET"])
