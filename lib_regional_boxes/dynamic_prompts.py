# Regional Boxes for Forge Neo
# sd-dynamic-prompts reads every { } of the prompt as a variant: {x} is a variant with one option, so it strips the braces
# of a JSON layout, and a | in a caption splits it. The model extensions rebuild what they can afterwards, but not
# everything (a caption with its own braces, a PAN 2 subject ID). So, with Dynamic Prompts on, the braces that make up
# the layout's JSON are escaped (\{ \}) before it runs: it writes them back as plain braces and the layout reaches the
# model whole. Braces inside the JSON strings are left as they are, so {red|blue} and wildcards in a caption still
# expand, and so does anything after the layout (LoRA tags, choices). The prompt as written is put back once Dynamic
# Prompts is done, for the infotext and the grid. From Panchovix's reForge fork of this extension.
#
# The dynamicprompts library reads \{ as a plain brace from 0.32 on: sd-dynamic-prompts for Forge Neo (adieyal's) pins
# 0.31, which keeps the backslash and still takes the brace out, so there nothing is escaped (the model extensions
# rebuild the braces as before, and the panel warns); Panchovix's fork for reForge takes a newer one. The library is
# asked once, by parsing an escaped brace.
#
# Only the layouts the panel writes are touched: MOSS-Image, Ming-Image, Ideogram, PAN 2 and MAGI-2 (a JSON object at
# the start of the prompt) and FLUX 3 (a JSON list of elements after the caption). Nothing happens with Dynamic Prompts off, with
# Jinja templates on, or with delimiters of its own (Settings), whose parsers read the prompt another way.
# No Forge import: the tests run it as it is.

import json
import re

# a JSON string (skipped: its braces are the caption's own) or a brace of the JSON itself
_STRING_OR_BRACE = re.compile(r'"(?:\\.|[^"\\])*"|[{}]')
# a FLUX 3 layout list: [{"id": ...
_FLUX3_LIST = re.compile(r'\[\s*\{\s*"id"\s*:')
_DP_MODULE = "sd_dynamic_prompts."
_DP_JINJA = 13  # enable_jinja_templates among the arguments of Dynamic Prompts' process(), after is_enabled (0)
ROUTE = "/regional-boxes/v1/dynamic-prompts"
_escapes = None


def library_escapes() -> bool:
    """Whether the dynamicprompts library installed reads \\{ as a plain brace; False when it is not installed."""
    global _escapes
    if _escapes is None:
        try:
            from dynamicprompts.generators import RandomPromptGenerator

            _escapes = RandomPromptGenerator().generate("\\{a\\}", 1) == ["{a}"]
        except Exception:
            _escapes = False
    return _escapes


def _is_object_layout(value) -> bool:
    return isinstance(value, dict) and (
        (isinstance(value.get("summary"), dict) and isinstance(value.get("items"), list))  # MOSS-Image
        or isinstance(value.get("layers"), list)  # Ming-Image
        or isinstance(value.get("compositional_deconstruction"), dict)  # Ideogram
        or ("subjects_lifecycle" in value and "events" in value)  # PAN 2
        or (isinstance(value.get("global_layer"), dict) and isinstance(value.get("dynamic_layer"), dict))  # MAGI-2
    )


def _is_flux3_layout(value) -> bool:
    return isinstance(value, list) and bool(value) and all(isinstance(e, dict) and "id" in e for e in value)


def _layout_span(prompt: str):
    """(start, end) of the layout in the prompt; None when there is none."""
    decoder = json.JSONDecoder()
    start = len(prompt) - len(prompt.lstrip())
    if prompt.startswith("{", start):
        try:
            value, end = decoder.raw_decode(prompt, start)
        except (ValueError, RecursionError):
            return None
        return (start, end) if _is_object_layout(value) else None
    # FLUX 3: the last list, as the panel reads it
    matches = list(_FLUX3_LIST.finditer(prompt))
    if not matches:
        return None
    start = matches[-1].start()
    try:
        value, end = decoder.raw_decode(prompt, start)
    except (ValueError, RecursionError):
        return None
    return (start, end) if _is_flux3_layout(value) else None


def _escape_backslashes(match) -> str:
    # Dynamic Prompts reads every \ as an escape, so each one of the string is doubled to reach the model as it was
    # (\" and \n of the JSON). In the text, two JSON backslashes are one: an odd number of them before a brace means the
    # caption itself escapes it, so it stays escaped; an even number leaves it a choice
    run, brace = match.groups()
    escape = "\\" if brace and (len(run) // 2) % 2 else ""
    return run * 2 + escape + brace


def _protect(match) -> str:
    token = match[0]
    if len(token) == 1:
        return "\\" + token
    return re.sub(r"(\\+)([{}]?)", _escape_backslashes, token)


def escape_layout(prompt):
    """The prompt with the braces of its layout's JSON escaped for Dynamic Prompts; unchanged without a layout."""
    if not isinstance(prompt, str):
        return prompt
    span = _layout_span(prompt)
    if span is None:
        return prompt
    start, end = span
    return prompt[:start] + _STRING_OR_BRACE.sub(_protect, prompt[start:end]) + prompt[end:]


def _dynamic_prompts_args(p):
    """The arguments of an enabled Dynamic Prompts script of this generation; None when it is off or not installed."""
    for script in getattr(getattr(p, "scripts", None), "alwayson_scripts", None) or ():
        if type(script).__module__.startswith(_DP_MODULE):
            args = (getattr(p, "script_args", None) or ())[script.args_from:script.args_to]
            return args if args and args[0] else None
    return None


def prepare(p, opts) -> None:
    """Escapes the layouts of the prompt (and of hires fix's own) before Dynamic Prompts runs, when it is on with its
    standard parser. Called from before_process: every process() hook, Dynamic Prompts' too, comes after it."""
    if getattr(p, "_ad_restore_call", False):  # ADetailer runs the generation again with its prompts already made
        return
    if (getattr(opts, "dp_parser_variant_start", "{"), getattr(opts, "dp_parser_variant_end", "}")) != ("{", "}"):
        return
    args = _dynamic_prompts_args(p)
    if args is None or (len(args) > _DP_JINJA and args[_DP_JINJA]) or not library_escapes():
        return
    originals = {}

    def escape(text):
        result = escape_layout(text)
        if result != text:
            originals[result] = text
        return result

    for key in ("prompt", "hr_prompt") if getattr(p, "enable_hr", False) else ("prompt",):
        value = getattr(p, key, None)
        if value:
            setattr(p, key, [escape(s) for s in value] if isinstance(value, list) else escape(value))
    if originals:
        p._regional_boxes_written = originals


def restore(p) -> None:
    """The prompt as written back where Dynamic Prompts left the escaped one (the template it keeps for a grid and
    the infotext); the prompts it made are left as they are. Called from before_process_batch, after every process()."""
    originals = getattr(p, "_regional_boxes_written", None)
    if not originals:
        return
    for key in ("prompt", "hr_prompt", "main_prompt", "hr_main_prompt", "prompt_for_display"):
        value = getattr(p, key, None)
        if isinstance(value, list):
            setattr(p, key, [originals.get(v, v) if isinstance(v, str) else v for v in value])
        elif isinstance(value, str) and value in originals:
            setattr(p, key, originals[value])
    params = getattr(p, "extra_generation_params", None) or {}
    if isinstance(params.get("Template"), str) and params["Template"] in originals:
        params["Template"] = originals[params["Template"]]
    del p._regional_boxes_written


def add_route(app):
    """GET ROUTE: {"escapes": bool}, for the panel to warn only where the layout is not kept."""
    def get_dynamic_prompts():
        return {"escapes": library_escapes()}

    app.add_api_route(ROUTE, get_dynamic_prompts, methods=["GET"])
