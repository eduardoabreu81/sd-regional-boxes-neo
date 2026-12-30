"""The layouts reach the model whole with sd-dynamic-prompts on: their own braces are escaped before it runs, the
captions' choices still expand, and the prompt as written comes back afterwards."""

import json
import os
import sys
from types import SimpleNamespace

import pytest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from lib_regional_boxes import dynamic_prompts  # noqa: E402
from lib_regional_boxes.dynamic_prompts import escape_layout, prepare, restore  # noqa: E402


@pytest.fixture(autouse=True)
def library_escapes(monkeypatch):
    """A dynamicprompts library that reads \\{ (0.32 and newer), unless a test says otherwise."""
    monkeypatch.setattr(dynamic_prompts, "_escapes", True)

LAYOUT = json.dumps({"summary": {"caption": 'a "red" {mug|plate}'}, "items": [{"bbox": [0, 0, 1, 2]}]})
PROMPT = LAYOUT + " {day|night} <lora:example:1>"
FLUX3 = 'a kitchen {at dawn|at night} [{"id": "obj_1", "bbox": [0, 0, 10, 10], "desc": "a {red|blue} mug"}]'
OBJECT_LAYOUTS = [
    {"summary": {"caption": "x"}, "items": []},  # MOSS-Image
    {"canvas_settings": {}, "layers": []},  # Ming-Image
    {"compositional_deconstruction": {"elements": []}},  # Ideogram
    {"subjects_lifecycle": [], "events": [], "video_style": "x"},  # PAN 2
    {"global_layer": {"description": "x"}, "dynamic_layer": {"timeline_segments": []}},  # MAGI-2
]


def dp_script(args_from=1, args_to=15):
    return type("Script", (), {"__module__": "sd_dynamic_prompts.dynamic_prompting", "args_from": args_from,
                               "args_to": args_to})()


def test_only_the_layout_braces_are_escaped():
    result = escape_layout(PROMPT)
    assert result.startswith(r'\{"summary": \{')
    assert "{mug|plate}" in result
    assert result.endswith(" {day|night} <lora:example:1>")
    assert escape_layout(result) == result  # escaped once
    for text in ("{red|blue}", '{"other": []}', "plain", None, "{bad syntax", '[{"other": 1}]'):
        assert escape_layout(text) == text


@pytest.mark.parametrize("layout", OBJECT_LAYOUTS)
def test_every_object_layout(layout):
    text = "  " + json.dumps(layout)
    assert escape_layout(text).startswith("  " + "\\{")


def test_flux3_list_after_the_caption():
    result = escape_layout(FLUX3)
    assert result.startswith("a kitchen {at dawn|at night} [\\{")
    assert result.endswith('"a {red|blue} mug"\\}]')
    assert escape_layout(result) == result


def test_only_with_dynamic_prompts_on_and_its_standard_parser():
    for enabled, jinja, delimiter in ((True, False, "{"), (False, False, "{"), (True, True, "{"), (True, False, "[")):
        p = SimpleNamespace(prompt=[PROMPT, "plain"], hr_prompt=LAYOUT, enable_hr=True,
                            scripts=SimpleNamespace(alwayson_scripts=[dp_script()]),
                            script_args=[None, enabled] + [False] * 12 + [jinja])
        prepare(p, SimpleNamespace(dp_parser_variant_start=delimiter))
        expect = enabled and not jinja and delimiter == "{"
        assert p.prompt == [escape_layout(PROMPT) if expect else PROMPT, "plain"]
        assert p.hr_prompt == (escape_layout(LAYOUT) if expect else LAYOUT)


def test_nothing_without_dynamic_prompts_or_on_adetailer_restore():
    p = SimpleNamespace(prompt=PROMPT, scripts=SimpleNamespace(alwayson_scripts=[object()]), script_args=[True])
    prepare(p, SimpleNamespace())
    assert p.prompt == PROMPT
    p = SimpleNamespace(prompt=PROMPT, _ad_restore_call=True, scripts=SimpleNamespace(alwayson_scripts=[dp_script(0, 1)]),
                        script_args=[True])
    prepare(p, SimpleNamespace())
    assert p.prompt == PROMPT


def test_nothing_with_a_library_that_does_not_read_the_escapes(monkeypatch):
    # sd-dynamic-prompts for Forge Neo pins dynamicprompts 0.31: \{ would reach the model as \ with the brace taken out
    monkeypatch.setattr(dynamic_prompts, "_escapes", False)
    p = SimpleNamespace(prompt=PROMPT, scripts=SimpleNamespace(alwayson_scripts=[dp_script(0, 1)]), script_args=[True])
    prepare(p, SimpleNamespace())
    assert p.prompt == PROMPT


def test_library_detection(monkeypatch):
    monkeypatch.setattr(dynamic_prompts, "_escapes", None)
    try:
        from dynamicprompts.generators import RandomPromptGenerator
    except ImportError:
        assert dynamic_prompts.library_escapes() is False
        return
    reads = RandomPromptGenerator().generate("\\{a\\}", 1) == ["{a}"]
    assert dynamic_prompts.library_escapes() is reads


def test_hires_prompt_left_alone_without_hires_and_written_prompt_restored():
    p = SimpleNamespace(prompt=PROMPT, hr_prompt=LAYOUT, enable_hr=False,
                        scripts=SimpleNamespace(alwayson_scripts=[dp_script(0, 1)]), script_args=[True])
    prepare(p, SimpleNamespace())
    assert p.hr_prompt == LAYOUT
    assert p.prompt != PROMPT
    p.main_prompt = p.prompt_for_display = p.prompt
    p.extra_generation_params = {"Template": p.prompt}
    p.all_prompts = ["expanded"]
    restore(p)
    assert p.prompt == p.main_prompt == p.prompt_for_display == PROMPT
    assert p.extra_generation_params["Template"] == PROMPT
    assert p.all_prompts == ["expanded"]
    restore(p)  # the next batch: nothing left to do


def test_through_dynamic_prompts(monkeypatch):
    generators = pytest.importorskip("dynamicprompts.generators")
    monkeypatch.setattr(dynamic_prompts, "_escapes", None)
    if not dynamic_prompts.library_escapes():
        pytest.skip("this dynamicprompts (0.31) does not read escaped braces: nothing is escaped with it")
    makers = (generators.CombinatorialPromptGenerator, lambda: generators.RandomPromptGenerator(seed=1))
    for caption in (r"C:\Users\demo\image", r"C:\foo\bar", r"\{keep\}", 'a "quote"\n', "<|Subject1|> waves"):
        layout = json.dumps({"summary": {"caption": caption + " {red|blue}"}, "items": []})
        for make in makers:
            outputs = make().generate(escape_layout(layout), 2)
            assert outputs
            for text in outputs:
                assert json.loads(text)["summary"]["caption"] in (caption + " red", caption + " blue")

    # an odd number of literal backslashes escapes the brace in the caption itself; an even one leaves a choice
    for count in range(1, 5):
        prefix = r"C:\folder" + "\\" * count
        value = prefix + "{red|blue}"
        layout = json.dumps({"summary": {"caption": value}, "items": []})
        result = [json.loads(t)["summary"]["caption"] for t in generators.CombinatorialPromptGenerator().generate(escape_layout(layout), 2)]
        assert sorted(result) == sorted([value] if count % 2 else [prefix + "red", prefix + "blue"])

    # FLUX 3: the caption before the list and the descriptions both expand, the list stays JSON
    for text in generators.CombinatorialPromptGenerator().generate(escape_layout(FLUX3), 8):
        caption, layout = text.split(" [", 1)
        assert caption in ("a kitchen at dawn", "a kitchen at night")
        assert json.loads("[" + layout)[0]["desc"] in ("a red mug", "a blue mug")
