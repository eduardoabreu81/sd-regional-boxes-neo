<p align="center">
  <img src=".github/banner.jpg" alt="Regional Boxes for Forge Neo banner"/>
</p>

# 🔲 Regional Boxes for Forge Neo

<div align="center">

[![Forge Neo](https://img.shields.io/badge/Forge-Neo-blue)](https://github.com/Haoming02/sd-webui-forge-classic/tree/neo)
[![reForge](https://img.shields.io/badge/reForge-Gradio_6-blue)](https://github.com/Panchovix/stable-diffusion-webui-reForge)
[![Gradio](https://img.shields.io/badge/Gradio-4.40_%7C_6-orange)](https://gradio.app/)
[![Version](https://img.shields.io/badge/Version-0.14.0-brightgreen)](https://github.com/eduardoabreu81/sd-regional-boxes-neo)
[![License](https://img.shields.io/badge/License-AGPL--3.0-green.svg)](LICENSE)

> **Extension for [Stable Diffusion WebUI Forge - Neo](https://github.com/Haoming02/sd-webui-forge-classic/tree/neo) and [reForge](https://github.com/Panchovix/stable-diffusion-webui-reForge)**

</div>

Draw boxes with the mouse, or a finger on a touch screen, to tell **FLUX 3 Image Klein**, **Qwen-Image 2.1**, **MOSS-Image**, **Ming-Image** or **Ideogram** where things go - the panel hands them to each model in the format it was trained on: **coordinates in the prompt** for FLUX 3, **boxes drawn on the picture** for Qwen-Image 2.1, a **layout prompt** for MOSS-Image, **Figma-style layers** for Ming-Image, a **JSON caption** for Ideogram 4 and 4.6. No coordinates to type, no image editor needed.

For the **PAN 2** video model, the panel becomes a **timeline of the clip**: lay out what happens, the camera moves and what each subject does, and it writes PAN 2's structured description for you. For **MiniMax H3**, it is a **timeline of shots**: cuts, camera moves, actions and spoken lines, written as the text H3 was trained on. For **MAGI-2**, a **timeline of shots** where everyone in the picture has a line for what they do.

> [!Important]
> This extension requires an up-to-date **Forge Neo** (the `neo` branch). It only writes the prompt and, for Qwen-style edits, draws the boxes on the picture being edited - nothing of Forge Neo or reForge is changed.

---

## 📋 Table of Contents

- [What's New](#-whats-new)
- [Features](#-features)
- [Which Models](#-which-models)
- [Installation](#-installation)
- [How to Use](#%EF%B8%8F-how-to-use)
- [Tips](#-tips)
- [Credits](#-credits)

---

## 🆕 What's New

### v0.14.0 - A Timeline Of Shots For MAGI-2

- **Timeline for MAGI-2** - with [MAGI-2 for Forge Neo](https://github.com/eduardoabreu81/magi2-forge-neo), the panel becomes a timeline of the clip: split it into shots, drag the cuts, and set the framing and the camera of each one
- **Nobody stands still by accident** - MAGI-2 moves only what the caption describes, so each shot lists everyone in the clip with an action to fill in, and the panel points out who has none before you generate
- **Speech and sounds in time** - write who says what, how and when, and place each sound at its moment
- **Reads captions too** - **Read from prompt** loads a caption in Sand AI's own format and keeps the fields the panel does not show
- **Reference names** - `@Image1`, `@Video1` and `@Audio1` work in any of the fields

The same LoRA in a box and in the Additional prompt at different weights is left as you wrote it.

Full version history: [Changelog](https://github.com/eduardoabreu81/sd-regional-boxes-neo/wiki/Changelog) on the wiki.

---

## 🎯 Features

### 📐 Coordinates (FLUX 3 Image Klein)

<p align="center"><img src=".github/images/coordinates.jpg" alt="The panel with a teapot box and a vase box, and the FLUX 3 picture made from them" width="720"></p>

- Each box becomes an element of the JSON list FLUX 3 reads at the end of the prompt, in [Black Forest Labs' format](https://docs.bfl.ai/flux_3/flux3_image_bounding_boxes)
- **place** things in a new picture, or edit one: **add new**, take it **from reference** (where it is, then where it goes) or **remove** it
- The **`<name>`** button puts each box's tag at the cursor in your caption; **Read from prompt** loads a list back to adjust it
- Needs the [FLUX 3 Image Klein extension](https://github.com/eduardoabreu81/flux3-image-forge-neo)

### 🖍️ Marks on the Image (Qwen-Image 2.1)

<p align="center"><img src=".github/images/marks.jpg" alt="A mug photo; the same photo with a red box drawn by the extension; the result with a cactus in the box and the box gone" width="720"></p>

- Draw over the img2img picture and say what to do inside each box: *add a cactus*, *change the shirt to denim*, *remove it*
- **Write to prompt** adds one note per box - *"Inside the red box: ..."* - and asks the model to remove the outlines
- When you generate, the boxes are drawn on a copy of the input picture in their colors - only with Qwen-Image 2.1 loaded; your file is not touched
- Works with Forge Neo's own Qwen-Image 2.1 support and with the [Qwen-Image 2.1 extension](https://github.com/eduardoabreu81/qwen2.1-forge-neo)
- **On reForge** the picture to edit goes in **Reference images** (Reference 1), in txt2img or img2img: the boxes are drawn on a copy of it, and it shows behind the frame while you draw. Needs the [Qwen-Image 2.1 extension](https://github.com/eduardoabreu81/qwen2.1-forge-neo) 0.4.0 or newer, which gives reForge's Qwen-Image 2.1 its reference pictures
- Up to 8 boxes, each in its own named color (red, blue, green, yellow, magenta, orange, cyan, purple)

<p align="center"><img src=".github/images/marks_reforge.jpg" alt="On reForge: a red bicycle with a red box on the wall and a blue box on the rear rack; the result with a clock in the red box and a basket of flowers in the blue one; the same prompt without the marks, with the clock in another place" width="720"></p>
<p align="center"><sub>reForge, Qwen-Image 2.1 Turbo, 8 steps: the boxes on Reference 1, the edit, and the same notes without the marks - RTX 2070</sub></p>

### 🧩 Layout Prompts (MOSS-Image)

<p align="center"><img src=".github/images/panel_moss.jpg" alt="The Regional Boxes panel with a MOSS-Image layout: a title, a fox and a subtitle box over the input poster, each row with its pixels and the center buttons" width="760"></p>

- Describe the whole picture in **Scene** (or as the prompt), then draw a box for each thing and each piece of text
- For each box, choose what it holds - **object**, **character** or **text** - and say how it looks; a text box also takes the exact words to write, with Enter for a new line
- **Tags** add keywords to a box (*red scarf, smiling*), separated by commas - optional; MOSS-Image follows them closely
- Fields the panel does not edit, such as a palette from [MOSS Layout](https://github.com/SillySilk/sd-forge-moss-layout), are kept through **Read from prompt** and **Write to prompt**
- **Meta** says what kind of picture it is (*poster, flat illustration*, *product photo*...), and **Canvas** whether it is one picture, panels or a collage
- **Write to prompt** turns it all into [MOSS-Image's layout](https://github.com/OpenMOSS/MOSS-Image/blob/main/USERGUIDE.md#layout-prompts-experimental), the way OpenMOSS's own tools write it; Scene becomes the layout's caption
- Under each box, its edges in pixels from the center of the picture, as the layout uses them - type a number to set an edge exactly
- **Read from prompt** loads a layout back, yours or one you pasted, to adjust it
- **Additional prompt** holds what goes outside the layout - LoRA tags such as `<lora:name:1>`, their trigger words, any other words: they go after the layout, where Forge Neo still finds them, and tags already in the prompt are kept
- **+ LoRA** picks a LoRA from Forge's Lora tab, with its weight and trigger words: next to the Additional prompt for the whole picture, next to a box for that box's caption. A LoRA in a box acts only inside it with the [MOSS-Image extension](https://github.com/eduardoabreu81/moss-image-forge-neo) 0.1.8 or newer (or SillySilk's [MOSS Regional LoRA](https://github.com/Haoming02/sd-webui-forge-classic/discussions/1645)); otherwise Forge applies it to the whole picture
- **Styles** picked under Generate go into the scene caption when you generate, not after the layout, also with sd-dynamic-prompts on; their negative part goes to the negative prompt as usual, and the infotext names them under *Regional boxes styles*
- Change the size and the layout follows: the boxes in the prompt are moved to fit, and the panel says so
- In img2img, draw over the input picture and describe the new version: things keep their place, while captions and words can change
- Works in txt2img and img2img; needs the [MOSS-Image extension](https://github.com/eduardoabreu81/moss-image-forge-neo) 0.1.2 or newer, which keeps the layout whole with sd-dynamic-prompts installed

<p align="center"><img src=".github/images/loras_per_box.jpg" alt="Two young women in jeans and t-shirts, same seed, faces enlarged below: no LoRA; a hips slider and an age slider on the whole picture, where both grow old and wide-hipped; and the hips slider in the left woman's box and the age slider in the right woman's, where only the left one gets wider hips and only the right one grows old" width="900"></p>
<p align="center"><sub>+ LoRA in each box: a hips slider on the left, an age slider on the right - with the MOSS-Image extension 0.1.8, RTX 2070</sub></p>

<p align="center"><img src=".github/images/tags_per_box.jpg" alt="The same harbor at dawn, same seed, an old fisherman in a yellow raincoat on the left and a red boat on the right. Without tags: a fisherman with a grey moustache, his hands down, and a boat in clean paint. With tags: the fisherman has a white beard, smiles and holds a rope, and the boat's red paint is peeling, with ropes on it" width="900"></p>
<p align="center"><sub>Tags in the boxes, same seed: none on the left; <i>white beard, smiling, holding a rope</i> on the fisherman and <i>red paint, peeling, ropes</i> on the boat on the right - MOSS-Image turbo, 8 steps, sd-dynamic-prompts on, RTX 2070</sub></p>

<p align="center"><img src=".github/images/moss_txt2img.jpg" alt="The MOSS-Image poster made in txt2img: WINTER FOX, a red fox, FORGE NEO" width="300"> <img src=".github/images/moss_img2img.jpg" alt="The same poster in img2img with the same boxes: ARCTIC FOX and a white arctic fox" width="300"></p>
<p align="center"><sub>txt2img, then the same boxes in img2img with a new title and an arctic fox - 8-step LoRA, RTX 2070</sub></p>

### 🗂️ Figma-Style Layers (Ming-Image)

- Describe the whole picture in **Style** (or as the prompt) and its light in **Lighting**; the aspect ratio comes from **Width** and **Height**
- Draw a box for each layer, from the background up: the bottom one first (often the whole canvas), the top one last; **▲ ▼** change the order
- For each layer, say what it shows in its **description** - quote the exact words of any text, as Ming-Image renders quoted words as written - and, optionally, how it sits among the others (**relation**: above the background, left of the title, overlaps the card...)
- **Colors** - the layer's main colors as hex: change a swatch, **+** to add one, **⌖** to pick one from the screen, or paste a palette in the text field
- Under each layer, its center and size as shares of the picture (`cx`, `cy`, `w`, `h`, from 0 to 1) - type a number to set it exactly
- **Write to prompt** turns it all into [Ming-Image's structured prompt](https://github.com/inclusionAI/Ming-Image#text-to-image-prompt-rewriting), indented the way its own example is; **Read from prompt** loads one back - yours, Ming-Image's example, or one written by its prompt rewriter
- Change the size and only the aspect ratio follows: the boxes are shares of the picture
- **Additional prompt** holds what goes outside the layers, such as LoRA tags; **+ LoRA** picks them from Forge's Lora tab
- Needs the [Ming-Image extension](https://github.com/eduardoabreu81/ming-image-forge-neo), which keeps the layers whole with sd-dynamic-prompts on

### 🧾 JSON Captions (Ideogram 4 and 4.6)

- Describe the whole picture in **Scene** (or as the prompt) and what fills it behind the boxes in **Background**
- Draw a box for each thing or text: pick **object** or **text** (the label at the bottom of the selected box changes it), describe how it looks, and for text type its exact words
- **Colors** - the element's main colors as hex, up to five: change a swatch, **+** to add one, **⌖** to pick one from the screen, or paste a palette
- Under each box, its edges on Ideogram's 0-1000 grid (`ymin`, `xmin`, `ymax`, `xmax`) - type a number to set one exactly; the boxes do not depend on the picture's size
- **Write to prompt** turns it all into [Ideogram's JSON caption](https://github.com/ideogram-oss/ideogram4/blob/main/docs/prompting.md), keys in the trained order; **Read from prompt** loads one back - yours, or one Magic Prompt wrote, whose elements come without boxes for you to draw (a box is optional: without one the model places the element)
- The caption's `style_description` and any other field the panel has no box for stay as they were
- **+ LoRA** next to a box puts a LoRA in that element's description: with the Ideogram extension it acts only inside the box
- **Additional prompt** holds what goes outside the caption, such as LoRA tags; **+ LoRA** picks them from Forge's Lora tab
- Needs the [Ideogram extension](https://github.com/eduardoabreu81/ideogram-forge-neo), which also checks the caption against Ideogram's own verifier. Turn off sd-dynamic-prompts while you use it: it removes the caption's `{ }`

### 🎬 Timeline of the Clip (PAN 2)

- PAN 2 does not place things in the picture: it follows a scene through time. The frame gives way to a **timeline** as long as the clip - the **Frames** you set
- Describe the look in **Video style**, **Lighting** and **Perspective**, and the opening picture in **First frame** (in img2img, the input picture)
- Under **Subjects**, add the people and things that move, each with a name and how it looks - PAN 2 knows them by IDs such as `<|Subject1|>`
- Split the clip into **events** and drag the lines between them; each event says what happens and has its **camera moves**, from PAN 2's own list (static, pan, tilt, track, dolly, zoom, roll, unstable)
- Drag on a subject's lane to add what it does, and drag an action's edges to change when it starts and ends
- **Write to prompt** turns it all into PAN 2's JSON description; **Read from prompt** loads one back, and fits its times to the clip if its length was different
- Before you generate, the panel lists what PAN 2's prompt guide asks that the description does not do yet - an empty field, an action outside its event, a description too long
- **Additional prompt** holds what goes outside the description, such as LoRA tags; **+ LoRA** picks them from Forge's Lora tab
- Needs the [PAN 2 extension](https://github.com/eduardoabreu81/pan2-forge-neo), which uses the description as written even with sd-dynamic-prompts on

### 🎞️ Timeline of Shots (MiniMax H3)

<p align="center"><img src=".github/images/h3_timeline.jpg" alt="The MiniMax H3 timeline: three shots with cuts at 1.5 and 3.5 seconds, lanes for camera, action and speech, and the second shot open with its action and its camera move" width="720"></p>

<p align="center"><a href="https://github.com/eduardoabreu81/sd-regional-boxes-neo/wiki/MiniMax-H3-Timeline"><img src=".github/images/h3_fencing.jpg" alt="One frame of each shot: two fencers salute on a lit strip; the blades meet, seen from the side; a close-up of the smiling winner without her mask" width="900"></a></p>
<p align="center"><sub>A five-second clip written on the timeline, one frame per shot - MiniMax H3, 20 steps, A40. The clip with sound and its prompt: <a href="https://github.com/eduardoabreu81/sd-regional-boxes-neo/wiki/MiniMax-H3-Timeline">MiniMax H3 Timeline</a></sub></p>

- MiniMax H3 reads text in a fixed layout, not JSON: **Write to prompt** writes MiniMax's three fields (`integrated_multimodal_description`, `overall_soundscape`, `non_diegetic_music`), and **Read from prompt** takes any prompt apart into shots, a plain one included, without losing a word
- Split the clip into **shots** and drag the lines between them, or type when a shot starts, to the millisecond. The cuts follow **Frames**, at 24 frames a second
- Each shot is a list of **actions**, **camera moves** (the guide's own, with amplitude and speed) and **spoken lines** (the speaker's ID, the language and the exact words). Drag them along the lanes or by their handle to change their order, or click an empty place in a lane to add one
- Only the cuts have times in H3's layout: a dashed part is drawn where its order puts it, roughly. **say the time** writes "At 7 seconds ..." before a part; it is off by default, since MiniMax's guide gives times only to cuts
- **Soundscape** and **Music the characters do not hear** are for the whole clip; empty music is written as `N/A`
- **Text for the prompt** shows what will be written, with the selected shot marked
- **↶ Undo** and **↷ Redo** cover every change on the timeline, a deleted shot or a **Clear** included
- The line about the first and last picture at the start of a prompt stays as it is, and so do the LoRA tags. A prompt in the six-section reference layout (Ref2VA) is recognized and never changed
- Before you generate, the panel lists what is missing or does not fit, such as a line too long for its shot
- Opens by itself for H3's video models, not for MiniMax-H3-Image or P-H3-Image, which make still pictures. On Forge Neo it needs the [MiniMax H3 extension](https://github.com/eduardoabreu81/minimax-h3-forge-neo); on reForge the panel is in the **Video** tab

### 🎭 Timeline of Shots (MAGI-2)

- MAGI-2 moves what its caption says moves, and leaves everyone else standing still. So each shot lists **everyone and everything** in the clip: tick who is in the picture and write what they do there. Whoever has no action is marked on the timeline and named before you generate
- Say what the clip is in **Scene**, **Style**, **Place**, **Light** and **Background sound**, and add who and what is in it with **+ Someone** and **+ Thing**. Where they are goes in words (*left, facing right*): MAGI-2 takes no coordinates
- **Split** the clip into shots and drag the lines between them. Each shot has what we see, its framing and its camera
- **+ Spoken line** takes the exact words, who says them, how, and when: drag its ends on the **Speech** lane. **+ Sound** puts a sound at a moment
- The length follows **Frames** and the **FPS** of the MAGI-2 panel, and the times keep their share of it
- **Write to prompt** writes [Sand AI's caption](https://github.com/SandAI-org/MAGI-2/blob/main/inference/prompt_enhancement/prompts/t2v.md) (`global_layer` and `dynamic_layer`). **Read from prompt** loads one back, with every field the panel does not show kept as it was; a plain prompt becomes the Scene
- The names of reference files (`@Image1`, `@Video1`, `@Audio1`) work in any of the fields
- Needs the [MAGI-2 extension for Forge Neo](https://github.com/eduardoabreu81/magi2-forge-neo), which turns the caption into the text the model reads, also with sd-dynamic-prompts on

### ✏️ Editing the Boxes

- **⛶ Full screen** opens the panel over the whole window, with a bigger frame; Esc or ✕ (or Back on a phone) puts it back
- **Zoom** with Ctrl + wheel, two fingers or **− 100% +**, and move around with the middle button, Space + drag or two fingers; **100%** shows the whole picture again
- **Snap** draws a box's edges and middle to the picture's edges and middle, the guides and the other boxes; hold **Alt** to place it freely
- **↶ Undo** and **↷ Redo** (Ctrl+Z, Ctrl+Y) for drawing, moving, resizing, deleting, the fields of each box and the fields over them
- **Labels** shows the boxes' words, only their numbers, or none (just their lines; the selected box keeps its tag)
- **Clear** empties the boxes and every field of the panel; **↶ Undo** brings them back
- Resize the selected box by its corners or sides; hold **Shift** to keep its shape
- **⧉** duplicates a box (Ctrl+D); Delete removes it, Esc lets it go, the arrow keys move it one step (ten with Shift)
- Double-click a box to jump to its description
- **Guides** draw the thirds, the center or the golden ratio over the frame
- The selected box comes to the front; the label at its bottom changes what it is with a click (object, character, text with MOSS-Image)
- **Picture** sets how strong the picture behind the boxes is, and **⇅ W×H** swaps Width and Height

### 🛡️ Safe by Design

- Changes no Forge Neo file and adds no generation setting of its own
- Works with **sd-dynamic-prompts** installed. When its dynamicprompts library is 0.32 or newer, as with [Panchovix's version for reForge](https://github.com/Panchovix/sd-dynamic-prompts-reforge), the layout keeps its own `{ }` and choices such as `{red|blue}` in a caption still expand. With the older library (0.31, the one sd-dynamic-prompts installs on Forge Neo) it warns while Dynamic Prompts is on with FLUX 3, Ideogram, and MOSS-Image without the MOSS-Image extension, since it breaks their layouts
- The infotext records which boxes were drawn

---

## 🤖 Which Models

<p align="center"><img src=".github/images/models.jpg" alt="Top: the teapot and vase layout as coordinates, on FLUX 3 and on Qwen-Image 2.1. Bottom: the cactus box drawn on the picture, on FLUX 3 and on Qwen-Image 2.1" width="560"></p>

Regional Boxes works with these models, each in the format it was trained on. The image models were tested on an 8 GB RTX 2070, PAN 2 on an RTX 6000 Ada (48 GB) and MiniMax H3 on an A40 (48 GB):

| Model | Format | |
| :--- | :--- | :--- |
| **FLUX 3 Image Klein** | Coordinates in the prompt | ✅ top left: things land in their boxes |
| **Qwen-Image 2.1** | Marks on the picture | ✅ bottom right: the cactus in the box, the outline gone |
| **MOSS-Image** | Layout prompt | ✅ the poster above: title, fox and subtitle in their boxes |
| **Ideogram 4 / 4.6 dev** | JSON caption | not tested on a GPU yet: the format is Ideogram's own, checked by its verifier in the tests |
| **PAN 2** | Timeline of the clip | ✅ a five-second clip built on the timeline: [PAN 2 Examples](https://github.com/eduardoabreu81/pan2-forge-neo/wiki/Examples) |
| **MiniMax H3** (video) | Timeline of shots | ✅ the fencing clip above: the cuts come where the timeline puts them, on Forge Neo and on reForge |
| **MAGI-2** (video with sound) | Timeline of shots | ✅ the scenes followed the shots, their order and the lines of dialogue |

FLUX 3 and Qwen-Image 2.1 do not follow each other's format (top right, bottom left), so **Auto** picks the format by the loaded model: by its checkpoint's name, or by the architecture of the UI preset, so a preset you add or rename in Forge Neo's **Preset Editor** (Settings > System) works as the built-in one does. With any other model the panel says so and writes nothing. For SD 1.5, SDXL, Anima, Z-Image and Krea 2, region tools that steer the model's attention work instead: [Forge Couple](https://github.com/Haoming02/sd-forge-couple) and [Regional Prompter](https://github.com/hako-mikan/sd-webui-regional-prompter).

With **[Cloud API](https://github.com/eduardoabreu81/sd-cloud-api)**, which generates with hosted models from the same tabs, **Auto** follows the hosted model picked in its accordion instead of the checkpoint: coordinates for FLUX 3 and Krea v3 Edit, the layout prompt for MOSS-Image and the JSON caption for Ideogram 4. Cloud API then sends the boxes to each model in the field it reads.

---

## 📦 Installation

1. Open Forge Neo or reForge
2. Go to **Extensions** → **Install from URL**
3. Paste: `https://github.com/eduardoabreu81/sd-regional-boxes-neo`
4. Click **Install** and restart the WebUI

---

## 🖱️ How to Use

1. Load FLUX 3 Image Klein, Qwen-Image 2.1, MOSS-Image or Ming-Image, and open **Regional Boxes** in txt2img or img2img - the format follows the loaded model, or pick it yourself
2. Set **Width** and **Height** first, then drag on the frame to draw a box; in img2img the input picture shows behind it, and in txt2img the last picture you made (turn it off with **Show the last picture behind the boxes**)
3. Describe each box - what it is (coordinates, layout) or what to do inside it (marks)
4. Click **Write to prompt**, then **Generate**

With PAN 2, MiniMax H3 or MAGI-2, set **Frames** first, then fill in the fields and the timeline instead of drawing boxes.

For edits, use img2img with **Denoising strength** 1 and the model's reference option on (**[Qwen 2.1] Enable Reference**, **[Klein] Enable Reference**). On reForge, Qwen-Image 2.1 edits the picture in **Reference images** instead, in txt2img or img2img.

---

## 💡 Tips

- Boxes guide placement and size; they are not a mask, and the model may draw a little past them
- Marks work best with a box drawn a bit larger than the thing to change
- Drag a box by its name tag to move it, and by the corners or sides of the selected box to resize it (Shift keeps its shape); dragging anywhere else draws a new box, even inside another one
- Made a mistake? Ctrl+Z undoes it, Ctrl+Y brings it back. The keys work after a click on the panel, and not while you type in a field
- **⇔** and **⇕** center a box across or down the picture, keeping its size
- **Hide the boxes** shows the picture behind them whole; no box can be drawn until you turn them back on
- With MOSS-Image, each box's tag on the frame shows its words or the start of its description, so you can tell the boxes apart over the last picture
- With Tag Autocomplete installed, the panel's description fields complete tags, LoRAs and wildcards too
- Click a box without dragging to select it; **Redraw** draws it again; ✕ deletes it
- On a touch screen, drag with one finger as you would with the mouse, and zoom or move around with two; to scroll the page, swipe outside the frame - or open **⛶ Full screen**
- Zoom in to place small boxes, such as a line of text, precisely; the boxes' lines and tags keep their size on screen
- Writing again replaces the boxes already in the prompt, so draw, adjust and write as often as you like
- The frame takes the shape of your **Width** and **Height**
- MOSS-Image layouts are in pixels of the picture's size, so a new size moves the boxes in the prompt with it; if you changed the boxes' numbers by hand in the prompt, they are left as they are and the panel asks you to **Write to prompt** again
- With MOSS-Image, write the scene description in English for the best results, and give text boxes room for their words
- **Dynamic Prompts** (sd-dynamic-prompts) takes the layout's `{ }` for choices. With its dynamicprompts library 0.32 or newer (Panchovix's version for reForge) the layout reaches the model as written, and `{red|blue}` or a wildcard in a caption still picks one, unless its **Jinja templates** or variant delimiters other than `{ }` are set. With the 0.31 library sd-dynamic-prompts installs on Forge Neo, turn off **Dynamic Prompts enabled** for FLUX 3 and Ideogram layouts, and for MOSS-Image layouts without the [MOSS-Image extension](https://github.com/eduardoabreu81/moss-image-forge-neo). The panel warns you when the boxes can be lost; **Read from prompt** still reads a layout that lost its braces, and **Write to prompt** puts them back

---

## 📄 Credits

- **[Forge Neo](https://github.com/Haoming02/sd-webui-forge-classic/tree/neo)** by Haoming02
- **[FLUX 3 Image Klein](https://huggingface.co/black-forest-labs/flux-3-image-klein)** by Black Forest Labs - the bounding box format, and the mug photo of the examples
- **[Qwen-Image 2.1](https://huggingface.co/Qwen)** by the Qwen team - edits guided by marks on the picture
- **[MOSS-Image](https://github.com/OpenMOSS/MOSS-Image)** by OpenMOSS - the layout prompt format
- **[Ming-Image](https://github.com/inclusionAI/Ming-Image)** by inclusionAI - the Figma-style layers format, and its example prompt used in the tests (MIT License)
- **[Ideogram](https://github.com/ideogram-oss)** - the JSON caption format of Ideogram 4 and 4.6 dev
- **[PAN 2](https://huggingface.co/IFM/PAN2)** by the Institute of Foundation Models (IFM), MBZUAI - the structured description and its prompt guide
- **[MiniMax H3](https://huggingface.co/MiniMaxAI/MiniMax-H3)** by MiniMax - the video prompt layout and its writing guide, whose examples are used in the tests
- **[MAGI-2](https://github.com/SandAI-org/MAGI-2)** by Sand AI - the caption format of its prompt enhancer
- **[BBox Studio](https://github.com/Haoming02/sd-webui-forge-classic/discussions/1625)** - the ideas for undo, side handles, duplicate, keys and guides
- **[SillySilk's JSON Builder](https://github.com/Haoming02/sd-webui-forge-classic/discussions/1645)** ([Forge-Neo-Silk-Custom](https://github.com/SillySilk/Forge-Neo-Silk-Custom)) - MOSS Regional LoRA, and the ideas for the LoRA picker, the picture strength, the box type on the frame and the selected box in front
- **[MOSS Layout](https://github.com/SillySilk/sd-forge-moss-layout)** by SillySilk - the tags and palettes on the boxes, and the idea for snapping
- **[Forge Neo's improved JSON Builder](https://github.com/Haoming02/sd-webui-forge-classic/pull/1649)** by Haoming02 - the idea for zooming and moving around the frame
- **[ersatzForge](https://github.com/DenOfEquity/ersatzForge)** by DenOfEquity - the idea for the Width/Height swap

---

## 📜 License

AGPL-3.0 - see [LICENSE](LICENSE)

---

<div align="center">

Made with ❤️ for the Stable Diffusion community

**[Report Bug](https://github.com/eduardoabreu81/sd-regional-boxes-neo/issues)** • **[Request Feature](https://github.com/eduardoabreu81/sd-regional-boxes-neo/issues)** • **[☕ Ko-fi](https://ko-fi.com/eduardoabreu81)**

<sub>More Forge Neo extensions at <a href="https://eduardoabreu81.github.io/">eduardoabreu81.github.io</a></sub>

</div>
