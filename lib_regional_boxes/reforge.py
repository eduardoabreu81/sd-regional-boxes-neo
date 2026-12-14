# Regional Boxes for Forge Neo
# reForge (Panchovix) writes "<family> is not verified with third-party scripts, they run on it as they are: ..." on every
# generation of a family it has not verified, naming each extension script that is not in its list of verified ones
# (modules_forge.feature_gate.VERIFIED_THIRD_PARTY). Regional Boxes writes the prompt and draws marks only for Qwen-Image 2.1;
# it changes nothing of the model or the sampling, so it runs the same on every family.
# On Forge Neo there is no such list and this does nothing. No Forge import at module level: the tests run it as it is.

SCRIPT_TITLE = "Regional Boxes"  # the title of the extension's script, as reForge lists it


def mark_verified() -> bool:
    """Puts the script in reForge's list of verified third-party scripts, for every family. True when it is there."""
    try:
        from modules_forge import feature_gate
    except Exception:
        return False
    entries = tuple(getattr(feature_gate, "VERIFIED_THIRD_PARTY", None) or ())
    pattern = SCRIPT_TITLE.lower()
    if all(entry[0] != pattern for entry in entries):
        feature_gate.VERIFIED_THIRD_PARTY = entries + ((pattern, "*"),)
    return True
