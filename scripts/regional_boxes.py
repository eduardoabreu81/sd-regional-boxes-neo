# Regional Boxes for Forge Neo
# Entry point: the Regional Boxes panel in txt2img and img2img. The panel itself runs in the browser
# (javascript/regional_boxes.js) and writes the prompt; the script draws the boxes into the picture Qwen-Image 2.1 edits
# when the panel is in "Marks on image" mode (on Forge Neo the img2img input, on reForge the first of its "Reference
# images"), moves the Styles picked into the caption of a MOSS-Image layout, and keeps the layouts whole with
# sd-dynamic-prompts on (lib_regional_boxes/dynamic_prompts.py). Nothing of Forge Neo or reForge is patched.
#
# reForge makes videos in a tab of its own, Video: the panel is there too, for the timeline of MiniMax H3.
#
# Where the panel is (Settings > Regional Boxes): in its accordion, or in a tab of its own next to Lora and JSON
# Builder, laid out as a workspace. The tab is an empty Extra Networks page, as Forge Neo's JSON Builder makes its own;
# the panel moves into it in the browser, and the accordion, which still holds the boxes for "Marks on image", is hidden.

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import gradio as gr
from modules import script_callbacks, scripts, shared
from modules.ui_extra_networks import ExtraNetworksPage, register_page

from lib_regional_boxes import dynamic_prompts, marks, presets
from lib_regional_boxes.styles import style_caption

INFOTEXT = "Regional boxes"
LAYOUTS = ["Accordion", "Tab"]


def panel_layout():
    """The place picked in Settings: "Accordion" (the default) or "Tab"."""
    value = getattr(shared.opts, "regional_boxes_layout", LAYOUTS[0])
    return value if value in LAYOUTS else LAYOUTS[0]


class RegionalBoxesPage(ExtraNetworksPage):
    """The Regional Boxes tab: no cards, only the place the panel moves into."""

    def __init__(self):
        super().__init__("Regional Boxes")

    def create_item(self, *args, **kwargs):
        return

    def list_items(self):
        return []


def on_ui_settings():
    section = ("regional_boxes", "Regional Boxes")
    shared.opts.add_option("regional_boxes_layout", shared.OptionInfo(
        LAYOUTS[0], "Where the panel is", gr.Radio, {"choices": LAYOUTS}, section=section,
    ).info("Accordion: under the generation settings, as before. Tab: a tab of its own next to Lora and JSON Builder, "
           "with the frame large and the boxes in a column beside it").needs_reload_ui())


def on_before_ui():
    if panel_layout() == "Tab":
        register_page(RegionalBoxesPage())


def on_app_started(_demo, app):
    # Auto reads the UI preset's architecture, and the dropdown shows a preset's name since Forge Neo's preset rewrite
    presets.add_route(app)
    # whether Dynamic Prompts' library keeps the layout's escaped braces, for the panel's warning
    dynamic_prompts.add_route(app)


script_callbacks.on_ui_settings(on_ui_settings)
script_callbacks.on_before_ui(on_before_ui)
script_callbacks.on_app_started(on_app_started)


class RegionalBoxesScript(scripts.Script):
    sorting_priority = 11
    create_group = False
    media_tabs = ("video",)  # reForge: an instance of its own in the Video tab; Forge Neo has no such tab

    def title(self):
        return "Regional Boxes"

    def show(self, is_img2img):
        return scripts.AlwaysVisible

    def ui(self, is_img2img):
        # reForge names the tab the script is in; its Video tab is neither txt2img nor img2img
        video = "video" in getattr(scripts, "MEDIA_TABS", ())
        tab = "video" if video and self.tabname == "video" else "img2img" if is_img2img else "txt2img"
        elsewhere = "tab" if video else ""
        layout = "tab" if panel_layout() == "Tab" else "accordion"
        # in the tab, the accordion stays only for the boxes below: hidden by CSS, as they are. Open, since Gradio 6
        # (reForge) builds what is in an accordion only once it is open, and the panel would not be there to move
        classes = ["regional-boxes-tabbed"] if layout == "tab" else []
        with gr.Accordion("Regional Boxes", open=layout == "tab", elem_id=f"regional_boxes_{tab}_accordion", elem_classes=classes):
            gr.HTML(f'<div class="regional-boxes" data-tab="{tab}" data-layout="{layout}" data-video="{elsewhere}"></div>')
            # the boxes for "Marks on image", filled by the panel; hidden by CSS (a hidden Gradio component is not
            # rendered at all, and the panel could not write it)
            data = gr.Textbox(value="", show_label=False, container=False, elem_id=f"regional_boxes_{tab}_data",
                              elem_classes=["regional-boxes-data"])
        return [data]

    def before_process(self, p, data="", *args, **kwargs):
        self._fold_styles(p)
        # with Dynamic Prompts on, the layout's own braces are escaped so it reaches the model whole (after the Styles
        # are folded into its caption, which they are part of then)
        dynamic_prompts.prepare(p, shared.opts)

    def before_process_batch(self, p, *args, **kwargs):
        # Dynamic Prompts has made the batch's prompts by now: the prompt as written goes back for the infotext and grid
        dynamic_prompts.restore(p)

    def _fold_styles(self, p):
        # with a MOSS-Image layout as the prompt, the Styles' words go into its caption, where the model reads them as
        # part of the scene, instead of after the layout or around it; Forge is then left no style to apply. Done before
        # Forge applies them (setup_prompts) and before sd-dynamic-prompts takes the layout's braces off (process)
        styles = shared.prompt_styles
        names = [name for name in (getattr(p, "styles", None) or []) if name in styles.styles]
        if not any(styles.styles[name].prompt for name in names):
            return

        def fold(prompt):
            return style_caption(prompt, lambda caption: styles.apply_styles_to_prompt(caption, names))

        prompts = p.prompt if isinstance(p.prompt, list) else [p.prompt]
        folded = [fold(prompt) if isinstance(prompt, str) else None for prompt in prompts]
        if any(out is None for out in folded):
            return
        p.prompt = folded if isinstance(p.prompt, list) else folded[0]
        # hires fix takes the prompt when its own is empty; one of its own gets the styles as Forge would apply them
        if isinstance(getattr(p, "hr_prompt", None), str) and p.hr_prompt:
            p.hr_prompt = fold(p.hr_prompt) or styles.apply_styles_to_prompt(p.hr_prompt, names)
        for attr in ("negative_prompt", "hr_negative_prompt"):
            value = getattr(p, attr, None)
            if isinstance(value, str) and (value or attr == "negative_prompt"):
                setattr(p, attr, styles.apply_negative_styles_to_prompt(value, names))
            elif isinstance(value, list):
                setattr(p, attr, [styles.apply_negative_styles_to_prompt(v, names) for v in value])
        p.styles = []
        p.extra_generation_params["Regional boxes styles"] = ", ".join(names)

    def process(self, p, data="", *args, **kwargs):
        # reForge: Qwen-Image 2.1 edits the first picture of the "Reference images" field (its Family script fills
        # p.reference_images before any script runs, and turns them into pixels only when sampling starts); the model is
        # loaded by now. A copy with the marks takes its place for this generation, the field keeps the picture as it is
        boxes = marks.parse(data)
        references = getattr(p, "reference_images", None)
        if not boxes or not references or not marks.is_reforge_qwen21(getattr(p, "sd_model", None)):
            return
        picture = marks.as_picture(references[0])
        if picture is None:
            return
        p.reference_images = [marks.draw(picture, boxes), *references[1:]]
        p.extra_generation_params[INFOTEXT] = f"marks ({marks.describe(boxes)})"

    def before_process_init_images(self, p, pp, data="", *args, **kwargs):
        # img2img only, once the model is loaded (before_process runs before Forge loads a newly picked checkpoint) and
        # before Forge resizes and encodes the input: the marks become part of the picture the model edits
        boxes = marks.parse(data)
        init_images = getattr(p, "init_images", None)
        if not boxes or not init_images or not marks.is_qwen21(getattr(p, "sd_model", None)):
            return
        p.init_images = [marks.draw(image, boxes) for image in init_images]
        p.extra_generation_params[INFOTEXT] = f"marks ({marks.describe(boxes)})"
