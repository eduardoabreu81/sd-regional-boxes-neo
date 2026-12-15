// Regional Boxes for Forge Neo
// The panel's output: FLUX 3 coordinates in Black Forest Labs' exact format, Qwen-style notes and marks, and
// MOSS-Image layouts as OpenMOSS's own compiler writes them.
// Run by tests/test_panel.py (node tests/js/regional_boxes_test.js).

const assert = require("node:assert/strict");
const path = require("node:path");
const R = require(path.join(__dirname, "..", "..", "javascript", "regional_boxes.js"));

const PAN2_DOG = '{"video_style":"realistic handheld documentary footage, natural colors, shallow depth of field","lighting":"soft overcast daylight","perspective_view":"eye-level medium shot","subjects_lifecycle":[{"subject_id":"<|Subject1|>","display_name":"golden retriever","subject_attribute":"an adult golden retriever with a red collar"}],"init_frame_visual_description":"A golden retriever sits on green grass in a park, looking at the camera, trees in the background.","events":[{"event_index":0,"time_range_sec":"0 to 5","event_description":"The golden retriever stands up and walks toward the camera, wagging its tail.","camera_motion":[{"time_range_sec":"0 to 5","camera_motion":["static"]}],"contained_actions":[{"time_range_sec":"0 to 5","action":"<|Subject1|> stands up and walks forward"}]}],"quality":{"video_quality":"sharp natural detail","text_logos_overlays":null,"artifacts":null}}';
const PAN2_POTTER = '{"video_style":"realistic handheld footage, one continuous shot","lighting":"soft overcast daylight","perspective_view":"eye-level medium shot","subjects_lifecycle":[{"subject_id":"<|Subject1|>","display_name":"potter","subject_attribute":"a woman in a clay-stained apron"}],"init_frame_visual_description":"A potter sits at a spinning wheel with a wet lump of clay, shelves of bowls behind her.","events":[{"event_index":0,"time_range_sec":"0 to 5","event_description":"She presses her thumbs into the clay and draws it up into a tall cylinder.","camera_motion":[{"time_range_sec":"0 to 5","camera_motion":["static"]}],"contained_actions":[{"time_range_sec":"0 to 5","action":"<|Subject1|> shapes the clay into a cylinder"}]}],"quality":{"video_quality":"sharp natural detail","text_logos_overlays":null,"artifacts":null}}';
const PAN2_TWO_EVENTS = '{"video_style":"one continuous shot","lighting":"noon sun","perspective_view":"wide shot","subjects_lifecycle":[{"subject_id":"<|Subject1|>","display_name":"cyclist","subject_attribute":"a man in a yellow jersey"}],"init_frame_visual_description":"A cyclist waits at a crossing.","events":[{"event_index":0,"time_range_sec":"0 to 4","event_description":"He looks both ways.","camera_motion":[{"time_range_sec":"0 to 4","camera_motion":["static"]}],"contained_actions":[{"time_range_sec":"0 to 4","action":"<|Subject1|> looks left and right"}]},{"event_index":1,"time_range_sec":"4 to 10","event_description":"He rides off down the road.","camera_motion":[{"time_range_sec":"4 to 6","camera_motion":["static"]},{"time_range_sec":"6 to 10","camera_motion":["pan_right"]}],"contained_actions":[{"time_range_sec":"5 to 9","action":"<|Subject1|> pedals away"}]}],"quality":{"video_quality":"sharp","text_logos_overlays":null,"artifacts":null}}';

// Ming-Image's own example prompt (inclusionAI/Ming-Image, assets/t2i_four_seasons_cabin_prompt.json, MIT License)
const MING_SEASONS = require("node:fs").readFileSync(path.join(__dirname, "fixtures", "ming_four_seasons_prompt.json"), "utf8")
    .replace(/\r\n/g, "\n").trimEnd();
const mingBox = (tgt, desc, extra = {}) => ({id: "obj", kind: "place", desc, tgt, src: null, ref: 0, color: 0, relation: "", colors: [], ...extra});
const stripBraces = (text) => text.replace(/[{}]/g, "");

const tests = {
    // ---- Figma-style layers (Ming-Image) ----
    "Ming: upstream's example prompt reads and writes back byte for byte"() {
        assert.equal(R.mingStringify(JSON.parse(MING_SEASONS)), MING_SEASONS);
        const read = R.readMing(MING_SEASONS);
        assert.equal(read.elements.length, 4);
        assert.deepEqual(read.elements[0].tgt, [0, 0, 1000, 250]);
        assert.deepEqual(read.elements[3].tgt, [0, 750, 1000, 1000]);
        assert.equal(read.elements[1].colors[0], "#4FA9D8");
        assert.ok(read.style.startsWith("High-resolution cinematic"));
        assert.ok(read.lighting.startsWith("Four season-specific"));
        // "h: 1" stays "h: 1": the coordinates of a box that did not move are written as they were read
        assert.equal(R.writeMing(MING_SEASONS, read.elements, 2048, 2048, {style: read.style, lighting: read.lighting}), MING_SEASONS);
    },

    "Ming: coordinates as upstream's rewriter asks, inside the picture"() {
        assert.equal(R.mingCoords([0, 0, 1000, 1000]), "cx: 0.500, cy: 0.500, w: 1.000, h: 1.000");
        assert.equal(R.mingCoords([100, 250, 300, 750]), "cx: 0.500, cy: 0.200, w: 0.500, h: 0.200");
        // an odd width: the center rounds where the box still fits
        assert.equal(R.mingCoords([0, 1, 1000, 1000]), "cx: 0.500, cy: 0.500, w: 0.999, h: 1.000");
        assert.equal(R.mingCoords([0, 0, 3, 3]), "cx: 0.002, cy: 0.002, w: 0.003, h: 0.003");
        for (const text of ["cx: 0.500, cy: 0.200, w: 0.500, h: 0.200", "h: 0.2, w: 0.5, cy: 0.2, cx: 0.5", "cx=0.5 cy=0.2 w=0.5 h=0.2"]) {
            assert.deepEqual(R.parseMingCoords(text), [100, 250, 300, 750], text);
        }
        assert.deepEqual(R.parseMingCoords({cx: 0.5, cy: 0.5, w: 1, h: 1}), [0, 0, 1000, 1000]);
        // past the picture: clamped to it
        assert.deepEqual(R.parseMingCoords("cx: 0.9, cy: 0.5, w: 0.4, h: 1"), [0, 700, 1000, 1000]);
        for (const bad of ["cx: 0.5, cy: 0.5, w: 1", "", null, "cx: 0.5, cy: 0.5, w: 0, h: 1"]) assert.equal(R.parseMingCoords(bad), null, String(bad));
    },

    "Ming: aspect ratio as upstream's example says it"() {
        assert.equal(R.mingAspect(2048, 2048), "1:1, 2048 × 2048 px");
        assert.equal(R.mingAspect(1920, 1080), "16:9, 1920 × 1080 px");
        assert.equal(R.mingAspect(832, 1248), "2:3, 832 × 1248 px");
    },

    "Ming: colors as #RRGGBB, other words kept, no repeats"() {
        assert.deepEqual(R.mingColors(["#a9c7d2", "abc", " #FFF ", "#ffffff", "navy", "", "#12"]), ["#A9C7D2", "#AABBCC", "#FFFFFF", "navy", "#12"]);
        assert.deepEqual(R.parseColorList("#a9c7d2, #d8e4de #7faf69;"), ["#A9C7D2", "#D8E4DE", "#7FAF69"]);
        assert.equal(R.mingHex("red"), null);
    },

    "Ming: the boxes in stacking order, the plain prompt as the style, tags after the JSON"() {
        const out = R.writeMing("A minimalist poster, flat vector <lora:paper:0.8>", [
            mingBox([0, 0, 1000, 1000], "Cream paper background.", {relation: "Bottom layer.", colors: ["#f4ebd9"]}),
            mingBox([200, 250, 700, 750], ""),
            mingBox([800, 300, 900, 700], 'The word "CALM" in bold black sans-serif.', {colors: ["#111"]}),
        ], 1024, 1024, {lighting: "Soft daylight."});
        const [json, tag] = [out.slice(0, out.lastIndexOf("}") + 1), out.slice(out.lastIndexOf("}") + 1).trim()];
        assert.equal(tag, "<lora:paper:0.8>");
        const o = JSON.parse(json);
        assert.deepEqual(Object.keys(o), ["canvas_settings", "layers"]);
        assert.deepEqual(o.canvas_settings, {aspect_ratio: "1:1, 1024 × 1024 px", ambient_lighting: "Soft daylight.", image_style: "A minimalist poster, flat vector"});
        // the box without a description is left out; each layer has exactly upstream's four keys, in its order
        assert.equal(o.layers.length, 2);
        assert.deepEqual(o.layers[0], {description: "Cream paper background.", coordinates: "cx: 0.500, cy: 0.500, w: 1.000, h: 1.000",
            hierarchy_and_relation: "Bottom layer.", color_specs: ["#F4EBD9"]});
        assert.deepEqual(Object.keys(o.layers[1]), ["description", "coordinates", "hierarchy_and_relation", "color_specs"]);
        assert.equal(o.layers[1].color_specs[0], "#111111");
        // written again: the layers are the prompt now, the style comes from them
        assert.equal(R.writeMing(out, R.readMing(out).elements, 1024, 1024, {}), out);
    },

    "Ming: fields a layer or the canvas has that the panel does not edit are kept"() {
        const prompt = JSON.stringify({canvas_settings: {aspect_ratio: "1:1, 1024 × 1024 px", ambient_lighting: "", image_style: "x", mood: "calm"},
            layers: [{description: "a", coordinates: "cx: 0.5, cy: 0.5, w: 1, h: 1", hierarchy_and_relation: "", color_specs: [], opacity: 0.5}],
            note: "kept"});
        const read = R.readMing(prompt);
        read.elements[0].tgt = [0, 0, 500, 500];
        const o = JSON.parse(R.writeMing(prompt, read.elements, 1024, 1024, {}));
        assert.equal(o.canvas_settings.mood, "calm");
        assert.equal(o.layers[0].opacity, 0.5);
        assert.equal(o.note, "kept");
        // the box moved: its coordinates are the panel's
        assert.equal(o.layers[0].coordinates, "cx: 0.250, cy: 0.250, w: 0.500, h: 0.500");
    },

    "Ming: layers that lost their braces to sd-dynamic-prompts are read"() {
        const stripped = stripBraces(MING_SEASONS);
        assert.ok(R.layoutStripped(stripped));
        assert.ok(!R.layoutStripped(MING_SEASONS));
        const read = R.readMing(`${stripped} <lora:x:1>`);
        assert.equal(read.elements.length, 4);
        assert.equal(read.elements[2].desc, JSON.parse(MING_SEASONS).layers[2].description);
        assert.equal(R.mingExtra(`${stripped} <lora:x:1>`), "<lora:x:1>");
        // Write puts them back
        assert.deepEqual(JSON.parse(R.writeMing(stripped, read.elements, 2048, 2048, {style: read.style, lighting: read.lighting})), JSON.parse(MING_SEASONS));
    },

    "Ming: a new size changes only the aspect ratio, and only the one the panel writes"() {
        const next = R.rescaleMing(MING_SEASONS, 1024, 1536);
        assert.equal(next, MING_SEASONS.replace("1:1, 2048 × 2048 px", "2:3, 1024 × 1536 px"));
        assert.equal(R.rescaleMing(MING_SEASONS, 2048, 2048), null);
        assert.equal(R.rescaleMing(MING_SEASONS.replace("1:1, 2048 × 2048 px", "square"), 1024, 1024), null);
        assert.equal(R.rescaleMing("a cat", 1024, 1024), null);
    },

    "Ming: no boxes turns the layers back into the style; plain prompts and other formats are not layers"() {
        const read = R.readMing(MING_SEASONS);
        assert.equal(R.writeMing(`${MING_SEASONS} <lora:x:1>`, [], 2048, 2048, {}), `${read.style} <lora:x:1>`);
        assert.equal(R.writeMing("a cat", [], 1024, 1024, {}), "a cat");
        for (const other of ["a cat", '{"summary":{"caption":"x"},"items":[]}', '[{"id": "a", "bbox": [0, 0, 1, 1], "desc": "x"}]', '{"layers": "x"}']) {
            assert.equal(R.parseMing(other), null, other);
        }
        assert.equal(R.mingTag(mingBox([0, 0, 1, 1], "A very long description of the layer here"), 0), "1 A very long description…");
        assert.equal(R.mingTag(mingBox([0, 0, 1, 1], ""), 2), "3 layer");
    },

    "Ming: auto picks it for the ming preset and Ming-Image checkpoints"() {
        for (const [preset, ckpt] of [["ming", "x.safetensors"], ["sd", "ming_image_0.2_design_int8_convrot.safetensors"], ["sd", "Ming-Image\\design_bf16.safetensors"]]) {
            assert.equal(R.resolveFormat("auto", preset, ckpt), "ming", ckpt);
        }
        for (const ckpt of ["streaming_xl.safetensors", "warming_light.safetensors"]) assert.equal(R.resolveFormat("auto", "sd", ckpt), "none", ckpt);
        assert.equal(R.resolveFormat("ming", "moss", ""), "ming");
    },

    // ---- coordinates (FLUX 3) ----
    "layout element in Black Forest Labs' style"() {
        const json = R.buildLayout([{id: "obj_1", desc: "a red balloon", kind: "place", tgt: [80, 60, 480, 380]}]);
        assert.equal(json, '[{"id": "obj_1", "bbox": [80, 60, 480, 380], "desc": "a red balloon"}]');
    },

    "box edit as the official cactus example"() {
        const json = R.buildLayout([
            {id: "obj_1", desc: "a small potted cactus", kind: "add", tgt: [550, 620, 850, 850]},
            {id: "mug_1", desc: "the white mug", kind: "ref", ref: 0, src: [354, 283, 768, 755], tgt: [354, 283, 768, 755]},
        ]);
        assert.equal(json, '[{"id": "obj_1", "from": "target", "src_bbox": null, "tgt_bbox": [550, 620, 850, 850], ' +
            '"desc": "a small potted cactus"}, {"id": "mug_1", "from": "ref_image_0", "src_bbox": [354, 283, 768, 755], ' +
            '"tgt_bbox": [354, 283, 768, 755], "desc": "the white mug"}]');
    },

    "remove has a null target and keeps the reference index"() {
        const [o] = JSON.parse(R.buildLayout([{id: "lamp", desc: "", kind: "remove", ref: 2, src: [1, 2, 300, 400], tgt: [5, 5, 50, 50]}]));
        assert.deepEqual(o, {id: "lamp", from: "ref_image_2", src_bbox: [1, 2, 300, 400], tgt_bbox: null, desc: ""});
    },

    "incomplete elements are left out, and drags drawn backwards are normalized"() {
        const json = R.buildLayout([
            {id: "a", desc: "", kind: "place", tgt: null},
            {id: "b", desc: "", kind: "ref", ref: 0, src: [1, 1, 9, 9], tgt: null},
            {id: "c", desc: "", kind: "place", tgt: [900, 800, 100, 1200]},
        ]);
        assert.deepEqual(JSON.parse(json), [{id: "c", bbox: [100, 800, 900, 1000], desc: ""}]);
        assert.equal(R.buildLayout([]), "");
    },

    "descriptions keep quotes, commas and brackets"() {
        const desc = 'a sign reading "OPEN, 24h" [neon]';
        const [o] = JSON.parse(R.buildLayout([{id: "sign", desc, kind: "place", tgt: [0, 0, 10, 10]}]));
        assert.equal(o.desc, desc);
    },

    "writes at the end, then replaces the same list"() {
        const caption = "A still life <a_1>.";
        const once = R.writeLayout(caption, '[{"id": "a_1", "bbox": [0, 0, 500, 500], "desc": ""}]');
        assert.equal(once, 'A still life <a_1>. [{"id": "a_1", "bbox": [0, 0, 500, 500], "desc": ""}]');
        const twice = R.writeLayout(once, '[{"id": "a_1", "bbox": [1, 1, 2, 2], "desc": ""}]');
        assert.equal(twice, 'A still life <a_1>. [{"id": "a_1", "bbox": [1, 1, 2, 2], "desc": ""}]');
        assert.equal(R.writeLayout(twice, ""), caption);
    },

    "replaces a list sd-dynamic-prompts stripped"() {
        const stripped = 'Caption <a_1>. ["id": "a_1", "bbox": [0, 0, 500, 500], "desc": "x"] and more';
        assert.equal(R.writeLayout(stripped, '[{"id": "a_1", "bbox": [0, 0, 9, 9], "desc": "x"}]'),
            'Caption <a_1>. [{"id": "a_1", "bbox": [0, 0, 9, 9], "desc": "x"}] and more');
    },

    "leaves prompt editing syntax alone"() {
        assert.equal(R.findLayoutSpan("a [red:blue:0.5] car"), null);
        assert.equal(R.writeLayout("a [red:blue:0.5] car", ""), "a [red:blue:0.5] car");
    },

    "reads the official cactus prompt back"() {
        const prompt = 'Add a small potted cactus <obj_1>. [{"id": "obj_1", "from": "target", "src_bbox": null, ' +
            '"tgt_bbox": [550, 620, 850, 850], "desc": "A small potted cactus."}, {"id": "mug_1", "from": "ref_image_0", ' +
            '"src_bbox": [354, 283, 768, 755], "tgt_bbox": null, "desc": "A mug."}]';
        const els = R.readLayout(prompt);
        assert.equal(els.length, 2);
        assert.equal(els[0].kind, "add");
        assert.equal(els[1].kind, "remove");
        assert.deepEqual(JSON.parse(R.buildLayout(els)), JSON.parse(prompt.slice(prompt.indexOf("["))));
    },

    // ---- marks (Qwen-Image 2.1) ----
    "notes in the validated sketch-mark wording"() {
        const notes = R.buildNotes([
            {desc: "add a red knitted beanie that fits his head", tgt: [40, 300, 380, 700], color: 1},
            {desc: "change the t-shirt to a light blue denim shirt.", tgt: [750, 220, 1000, 820], color: 0},
        ]);
        assert.equal(notes, "Inside the blue box: add a red knitted beanie that fits his head. " +
            "Inside the red box: change the t-shirt to a light blue denim shirt. " +
            "Remove the blue and red box outlines from the image. Keep everything else exactly as it is.");
    },

    "one box, and boxes without a note or a box are left out"() {
        assert.equal(R.buildNotes([{desc: "add a cactus", tgt: [1, 1, 9, 9], color: 0}, {desc: "", tgt: [1, 1, 9, 9], color: 1},
            {desc: "x", tgt: null, color: 2}]),
            "Inside the red box: add a cactus. Remove the red box outline from the image. Keep everything else exactly as it is.");
        assert.equal(R.buildNotes([]), "");
        assert.equal(R.buildNotes([{desc: "a", tgt: [1, 1, 9, 9], color: 0}, {desc: "b", tgt: [1, 1, 9, 9], color: 1},
            {desc: "c", tgt: [1, 1, 9, 9], color: 2}]).includes("Remove the red, blue and green box outlines"), true);
    },

    "notes are written once and then replaced"() {
        const caption = "A photo of a man.";
        const first = R.buildNotes([{desc: "add a beanie", tgt: [1, 1, 9, 9], color: 0}]);
        const once = R.writeNotes(caption, first);
        assert.equal(once, `${caption} ${first}`);
        const second = R.buildNotes([{desc: "add a cap", tgt: [1, 1, 9, 9], color: 1}]);
        assert.equal(R.writeNotes(once, second), `${caption} ${second}`);
        assert.equal(R.writeNotes(once, ""), caption);
        assert.equal(R.writeNotes("", first), first);
    },

    "the payload the script draws from"() {
        const payload = JSON.parse(R.marksPayload([{desc: "add a cactus", tgt: [850, 850, 550, 620], color: 0},
            {desc: "", tgt: [1, 1, 9, 9], color: 1}], true));
        assert.deepEqual(payload, {format: "marks", draw: true, boxes: [{color: "red", bbox: [550, 620, 850, 850]}]});
        assert.equal(JSON.parse(R.marksPayload([], false)).draw, false);
    },

    "a box sharing its color with an earlier one is left out of the notes and the payload"() {
        // 9 described boxes: the 9th wraps around to red, as nextColor and readLayout give it
        const boxes = Array.from({length: 9}, (_, i) => ({desc: `thing ${i + 1}`, tgt: [1, 1, 9, 9], color: i}));
        assert.equal(R.marksOf(boxes).length, 8);
        assert.equal(R.marksOf(boxes).includes(boxes[8]), false);
        const notes = R.buildNotes(boxes);
        assert.equal((notes.match(/Inside the red box/g) || []).length, 1);
        assert.equal(notes.includes("thing 9"), false);
        const payload = JSON.parse(R.marksPayload(boxes, true));
        assert.deepEqual(payload.boxes.map((b) => b.color), R.PALETTE.map(([n]) => n));
        // an earlier box without a note does not take its color from a later one that has one
        const later = [{desc: "", tgt: [1, 1, 9, 9], color: 0}, {desc: "add a cap", tgt: [1, 1, 9, 9], color: 8}];
        assert.deepEqual(R.marksOf(later), [later[1]]);
    },

    "palette names match the Python side's order"() {
        assert.deepEqual(R.PALETTE.map(([n]) => n), ["red", "blue", "green", "yellow", "magenta", "orange", "cyan", "purple"]);
    },

    // ---- layout JSON (MOSS-Image) ----
    "MOSS boxes: pixels from the center, in yxyx, as OpenMOSS's compiler"() {
        // exact on the grid: 2000x1000, a box over the top-left quarter's lower half
        assert.deepEqual(R.mossBox([250, 0, 1000, 500], 2000, 1000), [-250, -1000, 500, 0]);
        // the cup of OpenMOSS's layout reference (1536x1024, draft [176, 224, 800, 864] -> [-288, -592, 352, 32]),
        // from the panel's 0-1000 grid: top and left exact, bottom and right enclosed one pixel out at most
        const grid = [224 / 1024, 176 / 1536, 864 / 1024, 800 / 1536].map((v) => Math.round(v * 1000));
        assert.deepEqual(R.mossBox(grid, 1536, 1024), [-288, -592, 353, 33]);
        // drawn backwards, and past the frame
        assert.deepEqual(R.mossBox([1000, 1000, 0, 0], 1024, 1024), [-512, -512, 512, 512]);
    },

    "MOSS layout from a plain prompt: compact, in the official field order"() {
        const prompt = R.writeMoss("A minimalist travel poster with a cream background.  ", [
            {label: "text", desc: "Large dark-blue uppercase title.", text: "EXPLORE\nTHE ALPS", tgt: [0, 0, 250, 1000]},
            {label: "object", desc: "A flat blue mountain.", tgt: [500, 250, 1000, 750]},
            {label: "text", desc: "A subtitle with no words yet.", text: " ", tgt: [900, 0, 1000, 1000]},
            {label: "object", desc: "", tgt: [0, 0, 10, 10]},
            {label: "object", desc: "no box", tgt: null},
        ], 1024, 1024, {meta: ["poster"], canvas: "single"});
        assert.equal(prompt, '{"summary":{"meta":["poster"],"canvas":"single","caption":"A minimalist travel poster with a cream background."},' +
            '"items":[{"label":"text","caption":"Large dark-blue uppercase title.","text":"EXPLORE\\nTHE ALPS","bbox":[-512,-512,-256,512]},' +
            '{"label":"object","caption":"A flat blue mountain.","bbox":[0,-256,512,256]}],"bbox_coord_space":"abs_centralized","bbox_format":"yxyx"}');
    },

    "MOSS layout written again keeps its caption, meta and palette, and replaces the boxes"() {
        const first = R.writeMoss("A photo of a desk.", [{label: "object", desc: "A lamp.", tgt: [0, 0, 500, 500]}], 1024, 1024,
            {meta: ["photo"], canvas: "single"});
        const withPalette = JSON.parse(first);
        withPalette.summary.palette = ["oak", "brass"];
        const second = JSON.parse(R.writeMoss(JSON.stringify(withPalette),
            [{label: "character", desc: "A cat.", tgt: [500, 500, 1000, 1000]}], 1024, 1024, {meta: [], canvas: "collage"}));
        assert.deepEqual(second.summary, {meta: ["photo"], canvas: "collage", caption: "A photo of a desk.", palette: ["oak", "brass"]});
        assert.deepEqual(second.items, [{label: "character", caption: "A cat.", bbox: [0, 0, 512, 512]}]);
    },

    "MOSS: a box's tags, palette and other fields survive Read then Write, as do the summary's"() {
        // as SillySilk's MOSS Layout writes it: tags and a palette on the boxes, a palette and a field of its own on the summary
        const layout = '{"summary":{"meta":["poster"],"canvas":"single","caption":"A poster.","palette":["#1B9AAA"],"mood":"calm"},' +
            '"items":[{"label":"character","caption":"A clerk","tags":["smiling","apron"],"palette":["#FF0000"],"bbox":[-512,-512,0,0]},' +
            '{"label":"text","caption":"Title","text":"OPEN","bbox":[0,0,512,512]}],"bbox_coord_space":"abs_centralized","bbox_format":"yxyx"}';
        const read = R.readMoss(layout, 1024, 1024);
        assert.deepEqual(read.elements[0].tags, ["smiling", "apron"]);
        assert.deepEqual(read.elements[0].keep, {palette: ["#FF0000"]});
        assert.deepEqual(read.elements[1].tags, []);
        assert.equal(read.elements[1].keep, undefined);
        const again = R.writeMoss(layout, read.elements, 1024, 1024, {meta: R.parseMeta(read.meta), canvas: read.canvas});
        assert.equal(again, layout);
    },

    "MOSS: a box's tags are written after its caption, trimmed and without repeats; none, no field"() {
        const [tagged, plain] = JSON.parse(R.writeMoss("A street.", [
            {label: "object", desc: "A lamp post.", tags: [" iron ", "", "Iron", "lit"], tgt: [0, 0, 500, 500]},
            {label: "object", desc: "A bench.", tags: [], tgt: [500, 500, 1000, 1000]},
        ], 1024, 1024, {})).items;
        assert.deepEqual(Object.keys(tagged), ["label", "caption", "tags", "bbox"]);
        assert.deepEqual(tagged.tags, ["iron", "lit"]);
        assert.deepEqual(Object.keys(plain), ["label", "caption", "bbox"]);
        // a kept field never overrides one the panel edits
        const [item] = JSON.parse(R.writeMoss("A street.", [{label: "object", desc: "A cat.", keep: {caption: "old", bbox: [1], palette: ["#000000"]},
            tgt: [0, 0, 500, 500]}], 1024, 1024, {})).items;
        assert.deepEqual(item, {label: "object", caption: "A cat.", palette: ["#000000"], bbox: [-512, -512, 0, 0]});
    },

    "snap: the lines are the picture's edges and middle, the guides and the other boxes, never the box dragged"() {
        const elements = [{tgt: [100, 200, 300, 400]}, {tgt: [600, 600, 800, 900], src: [0, 0, 50, 50]}];
        const t = R.snapTargets(elements, {i: 0, which: "tgt"}, R.GUIDES.thirds);
        assert.deepEqual(t.ys.map(Math.round), [0, 500, 1000, 333, 667, 600, 800, 700, 0, 50, 25]);
        assert.deepEqual(t.xs.map(Math.round), [0, 500, 1000, 333, 667, 600, 900, 750, 0, 50, 25]);
    },

    "snap: a moved box lands on the nearest line by an edge or its middle, each axis apart; far away, it stays"() {
        const targets = {ys: [0, 500, 1000], xs: [0, 500, 1000]};
        // left edge 6 from 0, middle 4 from 500 down: the nearer one wins on each axis
        const near = R.snapMove([496 - 50, 6, 496 + 50, 106], targets, [8, 8]);
        assert.deepEqual(near.box, [450, 0, 550, 100]);
        assert.deepEqual(near.lines, {y: [500], x: [0]});
        const far = R.snapMove([200, 200, 300, 300], targets, [8, 8]);
        assert.deepEqual(far.box, [200, 200, 300, 300]);
        assert.deepEqual(far.lines, {y: [], x: []});
    },

    "snap: a corner being drawn or a handle lands on a line"() {
        const s = R.snapPoint([333, 702], {ys: [1000 / 3], xs: [700]}, [5, 5]);
        assert.deepEqual(s.point, [1000 / 3, 700]);
        assert.deepEqual(R.snapPoint([10, 10], {ys: [500], xs: [500]}, [5, 5]).point, [10, 10]);
    },

    "zoom: the spot under the pointer stays there, and the picture always covers the frame"() {
        const twice = R.zoomView({scale: 1, x: 0, y: 0}, 2, [0.25, 0.75]);
        assert.deepEqual(twice, {scale: 2, x: -0.75, y: -0.25});
        // the spot 3/4 across the picture, under the pointer at 3/4 across the frame, is still there at 2x
        assert.equal(0.75 * twice.scale + twice.x, 0.75);
        assert.equal(0.25 * twice.scale + twice.y, 0.25);
        assert.deepEqual(R.zoomView(twice, 1, [0.5, 0.5]), {scale: 1, x: 0, y: 0});
        assert.deepEqual(R.clampView({scale: 20, x: -50, y: 3}), {scale: 8, x: -7, y: 0});
        assert.deepEqual(R.clampView({scale: 0.2, x: -1, y: -1}), {scale: 1, x: 0, y: 0});
    },

    "MOSS layout without boxes turns back into its caption"() {
        const layout = R.writeMoss("A quiet lake.", [{label: "object", desc: "A boat.", tgt: [1, 1, 500, 500]}], 1024, 1024, {});
        assert.equal(R.writeMoss(layout, [], 1024, 1024, {}), "A quiet lake.");
        assert.equal(R.writeMoss("A quiet lake.", [], 1024, 1024, {}), "A quiet lake.");
        assert.equal(R.mossCaption(layout), "A quiet lake.");
        assert.equal(JSON.parse(layout).summary.canvas, "single");
    },

    "MOSS: a layout that lost its braces to sd-dynamic-prompts is read, and written back whole"() {
        // as Forge saved it, with the commas a prompt formatter put between the tags
        const stripped = '"summary":"canvas":"single","caption":"a realistic photograph","items":["label":"character",' +
            '"caption":"princess daisy, using a small yellow bikini","bbox":[-298,0,808,648],"label":"character",' +
            '"caption":"hatsune miku, using a small black bikini","bbox":[-296,-648,808,3],"label":"object",' +
            '"caption":"ocean, beach","bbox":[-808,-648,808,648]],"bbox_coord_space":"abs_centralized","bbox_format":"yxyx",' +
            "<lora:MOSS venusbody-moss-image-base-epoch-10:1.0>,venusbody,<lora:MOSS_DMD_8STEP_QKV_FORGE_FIX:1.0>,";
        const parts = R.mossParts(stripped);
        assert.equal(parts.stripped, true);
        assert.deepEqual(parts.layout.summary, {canvas: "single", caption: "a realistic photograph"});
        assert.deepEqual(parts.layout.items.map((o) => o.caption), ["princess daisy, using a small yellow bikini",
            "hatsune miku, using a small black bikini", "ocean, beach"]);
        assert.deepEqual(parts.layout.items[1].bbox, [-296, -648, 808, 3]);
        assert.equal(parts.rest, "venusbody");
        const read = R.readMoss(stripped, 1296, 1616);
        assert.equal(read.elements.length, 3);
        const written = R.writeMoss(stripped, read.elements, 1296, 1616, {});
        assert.ok(written.startsWith('{"summary":{"canvas":"single","caption":"a realistic photograph"},"items":[{'));
        assert.ok(written.endsWith("} venusbody <lora:MOSS venusbody-moss-image-base-epoch-10:1.0> <lora:MOSS_DMD_8STEP_QKV_FORGE_FIX:1.0>"));
        assert.deepEqual(JSON.parse(written.slice(0, written.indexOf("} venusbody") + 1)).items, parts.layout.items);
    },

    "MOSS: words after an intact layout stay, and the JSON Builder's \\( \\) are read"() {
        const layout = '{"summary":{"canvas":"single","caption":"A lake \\(at dawn\\)."},"items":[{"label":"object",' +
            '"caption":"A boat.","bbox":[-10,-10,10,10]}],"bbox_coord_space":"abs_centralized","bbox_format":"yxyx"}';
        const parts = R.mossParts(`${layout} venusbody <lora:a:1>`);
        assert.equal(parts.layout.summary.caption, "A lake (at dawn).");
        assert.equal(parts.rest, "venusbody");
        assert.equal(R.mossParts("A scene with {curly} words.").layout, null);
        assert.equal(R.mossParts('"summary": is how it starts').layout, null);
    },

    "coordinates: a list that lost its braces is read"() {
        const prompt = 'A cat on a sofa. ["id": "cat", "bbox": [100, 200, 600, 700], "desc": "a ginger cat", ' +
            '"id": "lamp", "bbox": [0, 0, 300, 150], "desc": "a brass lamp"]';
        const list = R.readLayout(prompt);
        assert.deepEqual(list.map((e) => [e.id, e.tgt, e.desc]), [["cat", [100, 200, 600, 700], "a ginger cat"],
            ["lamp", [0, 0, 300, 150], "a brass lamp"]]);
        assert.ok(R.writeLayout(prompt, R.buildLayout(list)).startsWith('A cat on a sofa. [{"id": "cat"'));
    },

    "MOSS: the panel's Scene wins over the layout's caption, and Extra over what followed the layout"() {
        const box = [{label: "object", desc: "A boat.", tgt: [1, 1, 500, 500]}];
        const layout = R.writeMoss("A quiet lake. <lora:a:1>", box, 1024, 1024, {});
        const again = R.writeMoss(`${layout} venusbody`, box, 1024, 1024, {caption: "A stormy sea at night."});
        assert.equal(R.mossCaption(again), "A stormy sea at night.");
        assert.equal(R.mossExtra(again), "venusbody <lora:a:1>");
        // Extra replaces it; a tag added from the LoRA tab since, and missing from Extra, stays after it
        const extra = R.writeMoss(`${layout} <lora:b:0.5>`, box, 1024, 1024, {extra: "dramatic light <lora:a:1>"});
        assert.equal(R.mossExtra(extra), "dramatic light <lora:a:1> <lora:b:0.5>");
        assert.equal(R.mossCaption(extra), "A quiet lake.");
    },

    "MOSS: a cleared prompt takes the remembered scene, a new one wins over it"() {
        const box = [{label: "object", desc: "A boat.", tgt: [1, 1, 500, 500]}];
        assert.equal(R.mossCaption(R.writeMoss("", box, 1024, 1024, {caption: "A quiet lake."})), "A quiet lake.");
        assert.equal(R.mossCaption(R.writeMoss("A stormy sea.", box, 1024, 1024, {caption: "A quiet lake."})), "A stormy sea.");
    },

    "the Scene (Ming: the Style) typed or emptied in the panel is what Write leaves in the prompt, in every format"() {
        const box = [{label: "object", desc: "A red boat.", tgt: [100, 100, 500, 500]}];
        const formats = {
            moss: [(p, els, scene, o) => R.writeMoss(p, els, 1024, 1024, {caption: scene, extra: "", ...o}), R.mossCaption],
            ideogram: [(p, els, scene, o) => R.writeIdeogram(p, els, {scene, background: "", extra: "", ...o}), (p) => R.ideogramFields(p).scene],
            ming: [(p, els, scene, o) => R.writeMing(p, els, 1024, 1024, {style: scene, lighting: "", extra: "", ...o}), (p) => R.mingCanvas(p).style],
        };
        for (const [name, [write, scene]] of Object.entries(formats)) {
            const old = write("<lora:a:1>", box, "An old lake", {typed: true});
            assert.equal(scene(old), "An old lake", name);
            // edited and emptied, with the boxes still there
            assert.equal(scene(write(old, box, "A new forest", {typed: true})), "A new forest", name);
            assert.equal(scene(write(old, box, "", {typed: true})), "", name);
            assert.equal(write(old, box, "", {typed: true}).includes("old lake"), false, name);
            // Clear, then Write: the description leaves the prompt, Forge's tags stay
            assert.equal(write(old, [], "", {typed: true}), "<lora:a:1>", name);
            // every box deleted: the layout turns into its scene, which the panel can still change or empty
            const plain = write(old, [], "An old lake", {});
            assert.equal(plain, "An old lake <lora:a:1>", name);
            assert.equal(scene(write(plain, box, "A new forest", {typed: true, own: true})), "A new forest", name);
            assert.equal(write(plain, [], "A new forest", {typed: true, own: true}), "A new forest <lora:a:1>", name);
            assert.equal(write(plain, [], "", {typed: true, own: true}), "<lora:a:1>", name);
            // a field nobody touched follows the prompt
            assert.equal(scene(write("A stormy sea", box, "An old lake", {})), "A stormy sea", name);
            assert.equal(write(old, box, "", {}), old, name);
            // a prompt typed by hand is not lost to an emptied field
            assert.equal(write("A stormy sea", [], "", {typed: true}), "A stormy sea", name);
            assert.equal(scene(write("A stormy sea", box, "", {typed: true})), "A stormy sea", name);
        }
    },

    "the prompt's own words are told from a layout's"() {
        const box = [{label: "object", desc: "A red boat.", tgt: [100, 100, 500, 500]}];
        assert.equal(R.plainScene("A quiet lake <lora:a:1>"), "A quiet lake");
        assert.equal(R.plainScene(R.writeMoss("A quiet lake", box, 1024, 1024, {})), "");
        assert.equal(R.plainScene(R.writeMing("A quiet lake", box, 1024, 1024, {})), "");
        assert.equal(R.plainScene(R.writeIdeogram("A quiet lake", box, {})), "");
    },

    "MOSS: an emptied Meta leaves the layout, an untouched one stays"() {
        const box = [{label: "object", desc: "A red boat.", tgt: [100, 100, 500, 500]}];
        const poster = R.writeMoss("A quiet lake", box, 1024, 1024, {meta: ["poster"]});
        assert.deepEqual(JSON.parse(R.writeMoss(poster, box, 1024, 1024, {meta: []})).summary.meta, ["poster"]);
        assert.equal(JSON.parse(R.writeMoss(poster, box, 1024, 1024, {meta: [], metaTyped: true})).summary.meta, undefined);
    },

    "reads OpenMOSS's travel poster example back"() {
        const example = '{"summary": {"meta": ["poster"], "canvas": "single", "caption": "A minimalist travel poster."}, "items": [' +
            '{"label": "text", "caption": "Large dark-blue uppercase title centered at the top.", "text": "EXPLORE", "bbox": [-416, -384, -288, 384]}, ' +
            '{"label": "object", "caption": "A flat blue mountain illustration in the lower center.", "bbox": [-192, -288, 384, 288]}], ' +
            '"bbox_coord_space": "abs_centralized", "bbox_format": "yxyx"}';
        const read = R.readMoss(example, 1024, 1024);
        assert.equal(read.meta, "poster");
        assert.equal(read.canvas, "single");
        assert.deepEqual(read.elements.map((e) => [e.label, e.text, e.tgt]),
            [["text", "EXPLORE", [93.75, 125, 218.75, 875]], ["object", "", [312.5, 218.75, 875, 781.25]]]);
        // Read then Write gives the same layout back, pixel for pixel, however many times
        let prompt = example;
        for (let n = 0; n < 3; n++) {
            const again = R.readMoss(prompt, 1024, 1024);
            prompt = R.writeMoss(prompt, again.elements, 1024, 1024, {meta: R.parseMeta(again.meta), canvas: again.canvas});
        }
        assert.deepEqual(JSON.parse(prompt), JSON.parse(example));
        // and on a size that does not divide the grid
        const poster = R.writeMoss("A poster.", [{label: "object", desc: "A fox.", tgt: [227, 115, 833, 901]}], 832, 1248, {});
        const reread = R.readMoss(poster, 832, 1248);
        assert.equal(R.writeMoss(poster, reread.elements, 832, 1248, {}), poster);
    },

    "MOSS: LoRA tags stay out of the layout, after it"() {
        const box = [{label: "object", desc: "A fox.", tgt: [0, 0, 500, 500]}];
        const once = R.writeMoss("A snowy field. <lora:moss_sft_8step_dmd:1>", box, 1024, 1024, {});
        assert.ok(once.endsWith("} <lora:moss_sft_8step_dmd:1>"), once);
        assert.equal(JSON.parse(once.slice(0, once.lastIndexOf("}") + 1)).summary.caption, "A snowy field.");
        assert.equal(R.mossCaption(once), "A snowy field.");
        assert.equal(R.readMoss(once, 1024, 1024).elements.length, 1);
        // a tag added after the first Write is kept too, and without boxes the caption comes back with the tags
        const twice = R.writeMoss(`<lora:style:0.5> ${once}`, box, 1024, 1024, {});
        assert.ok(twice.endsWith("} <lora:style:0.5> <lora:moss_sft_8step_dmd:1>"), twice);
        assert.equal(R.writeMoss(twice, [], 1024, 1024, {}), "A snowy field. <lora:style:0.5> <lora:moss_sft_8step_dmd:1>");
    },

    "MOSS: a LoRA in a box's caption stays in it, once, however many Writes"() {
        const box = [{label: "character", desc: "a fox <lora:fox:0.8>", tgt: [0, 0, 500, 500]}];
        let prompt = "A snowy field. <lora:dmd:1>";
        for (let n = 0; n < 3; n++) prompt = R.writeMoss(prompt, box, 1024, 1024, {});
        assert.equal(prompt.split("<lora:fox:0.8>").length, 2, prompt);
        assert.ok(prompt.endsWith("} <lora:dmd:1>"), prompt);
        assert.equal(R.mossExtra(prompt), "<lora:dmd:1>");
        assert.equal(R.readMoss(prompt, 1024, 1024).elements[0].desc, "a fox <lora:fox:0.8>");
        // a prompt the old Write left with copies after the layout, or an Extra that holds the box's tag, comes back clean
        const healed = R.writeMoss(`${prompt} <lora:fox:0.8> <lora:fox:0.8> <lora:dmd:1>`, box, 1024, 1024, {});
        assert.equal(healed, prompt);
        const extra = R.writeMoss(prompt, box, 1024, 1024, {extra: "venus <lora:fox:0.8> <lora:dmd:1>"});
        assert.ok(extra.endsWith("} venus <lora:dmd:1>"), extra);
    },

    "a LoRA is written once, however its weight is written, and the Additional prompt's weight wins"() {
        const tgt = [0, 0, 500, 500];
        const formats = {
            moss: (p, els, o) => R.writeMoss(p, els, 1024, 1024, o),
            ideogram: (p, els, o) => R.writeIdeogram(p, els, o),
            ming: (p, els, o) => R.writeMing(p, els, 1024, 1024, {style: "A street", ...o}),
        };
        const loras = (p) => p.match(/<lora:[^>]+>/g) || [];
        for (const [name, write] of Object.entries(formats)) {
            const plain = [{label: "object", desc: "a lamp", tgt}], tagged = [{label: "object", desc: "a lamp <lora:a:1> trig", tgt}];
            const first = write("A street <lora:a:1.0>", plain, {});
            assert.deepEqual(loras(first), ["<lora:a:1.0>"], name);
            // the same LoRA added to a box: the box's stays, the one after the layout goes
            assert.deepEqual(loras(write(first, tagged, {})), ["<lora:a:1>"], name);
            // written again in the Additional prompt, at the same weight or at another
            assert.deepEqual(loras(write(first, plain, {extra: "<lora:a:1> trig"})), ["<lora:a:1>"], name);
            assert.deepEqual(loras(write(first, plain, {extra: "<lora:a:0.5> trig"})), ["<lora:a:0.5>"], name);
            // a box and the whole picture at different weights, and other LoRAs, are left as they are
            assert.deepEqual(loras(write(write("A street <lora:a:0.4>", plain, {}), tagged, {})), ["<lora:a:1>", "<lora:a:0.4>"], name);
            assert.deepEqual(loras(write(first, plain, {extra: "<lora:ab:1>"})), ["<lora:ab:1>", "<lora:a:1.0>"], name);
            // taken out of the Additional prompt, it leaves the prompt; one added to the prompt since then stays
            assert.deepEqual(loras(write(`${first} <lora:new:1>`, plain, {extra: "", seenExtra: "<lora:a:1>"})), ["<lora:new:1>"], name);
            // a prompt that already has both comes back with one
            assert.deepEqual(loras(write(`${write("A street", tagged, {})} <lora:a:1.0>`, tagged, {})), ["<lora:a:1>"], name);
        }
    },

    "MOSS: a new size moves the panel's boxes, there and back without drift"() {
        const els = [{label: "text", desc: "Title.", text: "WINTER FOX", tgt: [80, 80, 200, 920]},
            {label: "object", desc: "A fox.", tgt: [280, 120, 840, 880]}];
        const written = R.writeMoss("A poster. <lora:moss_sft_8step_dmd:1>", els, 832, 1248, {meta: ["poster"]});
        const square = R.rescaleMoss(written, els, [832, 1248], [1024, 1024]);
        assert.deepEqual(JSON.parse(square.slice(0, square.lastIndexOf("}") + 1)).items.map((o) => o.bbox),
            els.map((e) => R.mossBox(e.tgt, 1024, 1024)));
        assert.ok(square.endsWith("} <lora:moss_sft_8step_dmd:1>"), square);
        assert.equal(R.rescaleMoss(square, els, [1024, 1024], [832, 1248]), written);
        // a caption or the words changed by hand in the prompt are kept
        const edited = written.replace("WINTER FOX", "SNOW FOX").replace('"A fox."', '"A sleepy fox."');
        const moved = R.rescaleMoss(edited, els, [832, 1248], [1024, 1024]);
        assert.ok(moved.includes('"text":"SNOW FOX"') && moved.includes('"caption":"A sleepy fox."'), moved);
    },

    "MOSS: boxes changed by hand, or another layout, are not moved"() {
        const els = [{label: "object", desc: "A fox.", tgt: [280, 120, 840, 880]}];
        const written = R.writeMoss("A poster.", els, 832, 1248, {});
        const byHand = written.replace(/"bbox":\[[^\]]*\]/, '"bbox":[-100,-100,100,100]');
        assert.equal(R.rescaleMoss(byHand, els, [832, 1248], [1024, 1024]), null);
        assert.equal(R.rescaleMoss(written, [...els, {label: "object", desc: "A tree.", tgt: [0, 0, 100, 100]}], [832, 1248], [1024, 1024]), null);
        assert.equal(R.rescaleMoss(written, els, [1024, 1024], [832, 1248]), null);
        assert.equal(R.rescaleMoss("A poster.", els, [832, 1248], [1024, 1024]), null);
    },

    "a box moved by its tag stays whole inside the picture"() {
        assert.deepEqual(R.moveBox([100, 100, 300, 400], 50, -20), [150, 80, 350, 380]);
        assert.deepEqual(R.moveBox([100, 100, 300, 400], 900, 900), [800, 700, 1000, 1000]);
        assert.deepEqual(R.moveBox([100, 100, 300, 400], -500, -500), [0, 0, 200, 300]);
        // a box read from a layout keeps its exact edges
        assert.deepEqual(R.moveBox([93.75, 125, 218.75, 875], 10, 0), [103.75, 125, 228.75, 875]);
    },

    "a box resized by a corner, flipped when dragged past the other side"() {
        assert.deepEqual(R.resizeBox([100, 100, 300, 400], "se", [500, 600]), [100, 100, 500, 600]);
        assert.deepEqual(R.resizeBox([100, 100, 300, 400], "nw", [50, 20]), [50, 20, 300, 400]);
        assert.deepEqual(R.resizeBox([100, 100, 300, 400], "ne", [0, 1000]), [0, 100, 300, 1000]);
        assert.deepEqual(R.resizeBox([100, 100, 300, 400], "sw", [0, 500]), [0, 400, 100, 500]);
        // too thin to see: the box keeps its shape
        assert.deepEqual(R.resizeBox([100, 100, 300, 400], "se", [105, 600]), [100, 100, 300, 400]);
    },

    "a box resized by a side moves only that side"() {
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "e", [0, 700]), [100, 100, 300, 700]);
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "n", [50, 999]), [50, 100, 300, 500]);
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "w", [900, 600]), [100, 500, 300, 600]);
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "s", [0, 0]), [0, 100, 100, 500]);
    },

    "Shift keeps the box's shape, and the box shrinks to stay in the picture"() {
        // a corner: from the opposite corner, the larger of the two moves wins
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "se", [500, 600], true), [100, 100, 500, 900]);
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "nw", [0, 0], true), [50, 0, 300, 500]);
        // past the edge: as large as fits, still 1:2
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "se", [1000, 1000], true), [100, 100, 550, 1000]);
        // a side: from the opposite side, the other way around the middle
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "e", [0, 700], true), [50, 100, 350, 700]);
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "s", [500, 0], true), [100, 0, 400, 600]);
        // dragged past the other side: flipped, same shape
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "se", [50, 50], true), [50, 0, 100, 100]);
        // too thin to see: the box keeps its shape
        assert.deepEqual(R.resizeBox([100, 100, 300, 500], "se", [102, 103], true), [100, 100, 300, 500]);
    },

    "undo and redo go back and forth through the changes"() {
        const h = R.createHistory(3);
        assert.equal(h.canUndo, false);
        h.remember("a");
        h.remember("b");
        assert.equal(h.undo("c"), "b");
        assert.equal(h.canRedo, true);
        assert.equal(h.redo("b"), "c");
        assert.equal(h.undo("c"), "b");
        assert.equal(h.undo("b"), "a");
        assert.equal(h.undo("a"), null);
        // a new change drops what could be redone
        h.remember("a");
        assert.equal(h.canRedo, false);
        // the oldest steps go past the limit
        h.remember("x");
        h.remember("y");
        h.remember("z");
        assert.deepEqual([h.undo("now"), h.undo("z"), h.undo("y"), h.undo("x")], ["z", "y", "x", null]);
    },

    "changes with the same key are one step"() {
        const h = R.createHistory();
        const field = {};
        h.remember("before typing", field);
        h.remember("after a letter", field);
        h.remember("nudge 1", "nudge:0:tgt");
        h.remember("nudge 2", "nudge:0:tgt");
        assert.equal(h.undo("now"), "nudge 1");
        assert.equal(h.undo("nudge 1"), "before typing");
        // after an undo, the same key starts a step again
        h.remember("typing again", field);
        assert.equal(h.canUndo, true);
        assert.equal(h.undo("now"), "typing again");
    },

    "composition guides cross the frame at the right shares"() {
        assert.deepEqual(R.GUIDES.thirds.map((v) => Math.round(v * 300)), [100, 200]);
        assert.deepEqual(R.GUIDES.center, [0.5]);
        assert.deepEqual(R.GUIDES.golden, [0.382, 0.618]);
        assert.deepEqual(R.GUIDES.off, []);
    },

    "a box centered across or down the picture, in the layout's pixels"() {
        // the box of the screenshot: [-380, -447, -195, 393] on 1024x1024
        const box = R.gridBox([-380, -447, -195, 393], 1024, 1024);
        assert.deepEqual(R.mossBox(R.centerBox(box, "x", 1024, 1024), 1024, 1024), [-380, -420, -195, 420]);
        assert.deepEqual(R.mossBox(R.centerBox(box, "y", 1024, 1024), 1024, 1024), [-92, -447, 93, 393]);
        // a poster: odd sizes stay one pixel apart at most, the size of the box is kept
        const poster = R.gridBox([100, -300, 301, 101], 832, 1248);
        assert.deepEqual(R.mossBox(R.centerBox(poster, "x", 832, 1248), 832, 1248), [100, -200, 301, 201]);
        assert.deepEqual(R.mossBox(R.centerBox(poster, "y", 832, 1248), 832, 1248), [-100, -300, 101, 101]);
        // centered twice: the same box
        const once = R.centerBox(box, "x", 1024, 1024);
        assert.deepEqual(R.centerBox(once, "x", 1024, 1024), once);
    },

    "img2img Resize by: the size from Forge's preview"() {
        assert.deepEqual(R.resizeByTarget("resize: from 1024x768 to 1536x1152"), [1536, 1152]);
        assert.deepEqual(R.resizeByTarget("resize: from 832x1248 to 832x1248"), [832, 1248]);
        assert.equal(R.resizeByTarget("no image selected"), null);
        assert.equal(R.resizeByTarget(undefined), null);
    },

    "MOSS: a box's tag shows what it holds, shortened, else its label"() {
        assert.equal(R.mossTag({label: "text", text: "WINTER\nFOX", desc: "a large title"}, 0), "1 WINTER FOX");
        assert.equal(R.mossTag({label: "text", text: " ", desc: "a large title"}, 1), "2 a large title");
        assert.equal(R.mossTag({label: "character", text: "WINTER FOX", desc: "a red fox sitting in fresh snow"}, 2), "3 a red fox sitting in fr…");
        assert.equal(R.mossTag({label: "object", desc: ""}, 3), "4 object");
        assert.equal(R.mossTag({desc: "  "}, 4), "5 object");
        // a LoRA in the caption is not shown on the tag, and a caption that is only a LoRA is not a description
        assert.equal(R.mossTag({label: "object", desc: "a red fox <lora:fox_v2:0.8> foxstyle"}, 0), "1 a red fox foxstyle");
        assert.equal(R.mossTag({label: "character", desc: "<lora:fox_v2:0.8>"}, 1), "2 character");
        assert.equal(R.isMossComplete({label: "object", desc: "<lora:fox_v2:0.8>", tgt: [0, 0, 500, 500]}), false);
        assert.equal(R.isMossComplete({label: "object", desc: "a fox <lora:fox_v2:0.8>", tgt: [0, 0, 500, 500]}), true);
    },

    "LoRA cards: the text a click on the card adds, with its weight and trigger words"() {
        const opts = {extra_networks_default_multiplier: 1};
        assert.deepEqual(R.cardPrompt(`cardClicked('txt2img', "<lora:1:" + opts.extra_networks_default_multiplier + ">" + " licking another's face", "", true);`, opts),
            {text: "<lora:1:1> licking another's face", negative: ""});
        assert.deepEqual(R.cardPrompt(`cardClicked('img2img', "<lora:fox v2:" + 0.8 + ">", "lowres", true);`, opts),
            {text: "<lora:fox v2:0.8>", negative: "lowres"});
        assert.equal(R.cardPrompt("extraNetworksRequestMetadata(event)", opts), null);
        assert.equal(R.cardPrompt("this is not code (", opts), null);
        assert.equal(R.cardPrompt(undefined, opts), null);
    },

    "LoRA cards: a second pick of the same LoRA takes it out, whatever its weight"() {
        assert.equal(R.toggleNetwork("", "<lora:fox:1> foxstyle"), "<lora:fox:1> foxstyle");
        assert.equal(R.toggleNetwork("a red fox  ", "<lora:fox:1> foxstyle"), "a red fox <lora:fox:1> foxstyle");
        assert.equal(R.toggleNetwork("a red fox <lora:fox:0.6> foxstyle, in snow", "<lora:fox:1> foxstyle"), "a red fox, in snow");
        assert.equal(R.toggleNetwork("a <lora:fox:0.6> fox", "<lora:fox:1>"), "a fox");
        assert.equal(R.toggleNetwork("<lora:foxes:1>", "<lora:fox:1>"), "<lora:foxes:1> <lora:fox:1>");
        assert.equal(R.toggleNetwork("<lora:f.x (v2):1>", "<lora:f.x (v2):0.5>"), "");
        assert.equal(R.hasNetwork("a <LORA:Fox:1>", "<lora:fox:1>"), true);
        assert.equal(R.hasNetwork("a fox", "<lora:fox:1>"), false);
        assert.equal(R.toggleNetwork("a fox", "plain words"), "a fox plain words");
    },

    "MOSS: only a layout is read, and boxes past the picture are noticed"() {
        for (const prompt of ["A cat on a sofa.", '{"summary": ', '[{"id": "a", "bbox": [0, 0, 9, 9], "desc": ""}]', '{"items": []}', ""]) {
            assert.equal(R.parseMoss(prompt), null, prompt);
            assert.equal(R.readMoss(prompt, 1024, 1024), null, prompt);
        }
        const layout = R.writeMoss("A street.", [{label: "object", desc: "A car.", tgt: [0, 0, 1000, 1000]}], 832, 1248, {});
        assert.equal(R.mossOutOfBounds(layout, 832, 1248), false);
        assert.equal(R.mossOutOfBounds(layout, 1024, 1024), true);
        assert.equal(R.mossOutOfBounds("A street.", 512, 512), false);
        assert.deepEqual(R.parseMeta(" poster,, flat illustration ,"), ["poster", "flat illustration"]);
    },

    // ---- world-state caption (PAN 2) ----
    "PAN 2: a released caption reads and writes back byte for byte"() {
        // the example caption of speedyrulz/PAN2-ComfyUI's T2V workflow, and the one in pan2-forge-neo's README
        for (const caption of [PAN2_DOG, PAN2_POTTER]) {
            const model = R.readPan2(caption);
            assert.ok(model);
            assert.equal(R.buildPan2(model), caption);
        }
    },

    "PAN 2: keys in the prompt guide's order, IDs by order, times with one decimal"() {
        const model = R.newPan2(100);
        Object.assign(model, {style: "handheld, one continuous shot", lighting: "dusk", view: "medium shot", firstFrame: "A dog on grass.",
            quality: "sharp", subjects: [{name: "dog", attribute: "a corgi"}, {name: "ball", attribute: "a red ball"}]});
        model.events = [{end: 35, desc: "The dog runs.", camera: [{end: 20, tags: ["static"]}, {end: 35, tags: ["pan_left", "zoom_in"]}],
            actions: [{subject: 0, start: 0, end: 35, text: "runs"}]},
        {end: 100, desc: "It catches the ball.", camera: [{end: 100, tags: ["track_right"]}], actions: [{subject: 1, start: 50, end: 72, text: "<|Subject2|> bounces"}]}];
        const o = JSON.parse(R.buildPan2(model));
        assert.deepEqual(Object.keys(o), ["video_style", "lighting", "perspective_view", "subjects_lifecycle", "init_frame_visual_description", "events", "quality"]);
        assert.deepEqual(Object.keys(o.events[0]), ["event_index", "time_range_sec", "event_description", "camera_motion", "contained_actions"]);
        assert.deepEqual(o.subjects_lifecycle.map((s) => s.subject_id), ["<|Subject1|>", "<|Subject2|>"]);
        assert.deepEqual(o.events.map((e) => e.time_range_sec), ["0 to 3.5", "3.5 to 10"]);
        assert.deepEqual(o.events[0].camera_motion.map((c) => c.time_range_sec), ["0 to 2", "2 to 3.5"]);
        assert.equal(o.events[0].contained_actions[0].action, "<|Subject1|> runs");
        assert.equal(o.events[1].contained_actions[0].action, "<|Subject2|> bounces");
        assert.equal(o.events[1].contained_actions[0].time_range_sec, "5 to 7.2");
        assert.deepEqual(o.quality, {video_quality: "sharp", text_logos_overlays: null, artifacts: null});
        assert.deepEqual(R.checkPan2(model), []);
    },

    "PAN 2: the clip length comes from Frames at 24 fps"() {
        assert.equal(R.pan2Duration(241), 100);
        assert.equal(R.pan2Duration(121), 50);
        assert.equal(R.pan2Duration(361), 150);
        assert.equal(R.pan2Duration(97), 40);
    },

    "PAN 2: a new length keeps every time's share of the clip"() {
        const model = R.readPan2(PAN2_TWO_EVENTS);
        const fitted = R.fitPan2(model, 50);
        const o = JSON.parse(R.buildPan2(fitted));
        assert.deepEqual(o.events.map((e) => e.time_range_sec), ["0 to 2", "2 to 5"]);
        assert.deepEqual(o.events[1].camera_motion.map((c) => c.time_range_sec), ["2 to 3", "3 to 5"]);
        assert.equal(o.events[1].contained_actions[0].time_range_sec, "2.5 to 4.5");
        // and back: the same times as before
        assert.equal(R.buildPan2(R.fitPan2(fitted, 100)), R.buildPan2(model));
    },

    "PAN 2: a very short clip still gives every event and camera move a tenth"() {
        const fitted = R.fitPan2(R.readPan2(PAN2_TWO_EVENTS), 2);
        const o = JSON.parse(R.buildPan2(fitted));
        assert.deepEqual(o.events.map((e) => e.time_range_sec), ["0 to 0.1", "0.1 to 0.2"]);
        assert.deepEqual(R.checkPan2(fitted).filter((p) => /inside/.test(p)), []);
    },

    "PAN 2: what the prompt guide asks is checked"() {
        const model = R.readPan2(PAN2_TWO_EVENTS);
        model.firstFrame = "<|Subject1|> sits on the grass.";
        model.events[0].camera[0].tags = ["static", "pan_left"];
        model.events[1].camera[0].tags = [];
        model.events[1].actions[0].end = 120;
        model.subjects[0].attribute = "";
        model.events[0].desc = "word ".repeat(201);
        model.quality = "";
        const problems = R.checkPan2(model).join("\n");
        for (const want of [/First frame names a subject/, /static and moving at once/, /camera 1 has no move/, /not inside its event/,
            /<\|Subject1\|> needs a name/, /Event 1 has more than 200 words/, /Quality is empty/]) {
            assert.match(problems, want);
        }
    },

    "PAN 2: Forge's tags stay after the caption, and a plain prompt is replaced"() {
        const model = R.readPan2(PAN2_DOG);
        const written = R.writePan2("<lora:pan2_motion:0.8> a dog runs", model);
        assert.equal(written, `${PAN2_DOG} <lora:pan2_motion:0.8>`);
        assert.equal(R.pan2Extra(written), "<lora:pan2_motion:0.8>");
        const again = R.writePan2(written, model, {extra: "<lora:other:1>"});
        assert.equal(again, `${PAN2_DOG} <lora:other:1> <lora:pan2_motion:0.8>`);
        assert.equal(R.parsePan2("a dog runs"), null);
        assert.equal(R.parsePan2('{"summary": {"caption": "x"}, "items": []}'), null);
    },

    "PAN 2: actions keep their subject when the IDs are not in order"() {
        const caption = PAN2_DOG.replace(/<\|Subject1\|>/g, "<|Subject7|>");
        const model = R.readPan2(caption);
        assert.equal(model.events[0].actions[0].subject, 0);
        assert.equal(model.events[0].actions[0].text, "stands up and walks forward");
        assert.equal(R.buildPan2(model), PAN2_DOG);
    },

    // ---- auto format ----
    "auto: coordinates for FLUX 3, marks for Qwen-Image 2.1, layout JSON for MOSS-Image, nothing for the others"() {
        for (const [preset, ckpt] of [["moss", "anything.safetensors"], ["sd", "MOSS\\moss_image_sft_int8_convrot.safetensors"],
            ["xl", "moss-image-base-bf16.safetensors"]]) {
            assert.equal(R.resolveFormat("auto", preset, ckpt), "moss", ckpt);
        }
        assert.equal(R.resolveFormat("moss", "krea", ""), "moss");
        assert.equal(R.resolveFormat("auto", "flux3", "anything"), "coords");
        assert.equal(R.resolveFormat("auto", "klein", "flux3_image_klein_sd_int8_convrot.safetensors"), "coords");
        for (const ckpt of ["Qwen 2.1\qwen_image_2.1_turbo_int8_convrot.safetensors", "Qwen 2.1\qwenImage21Turbo8_v10.safetensors",
            "qwen21Finalcut66GB25_v10.safetensors"]) {
            assert.equal(R.resolveFormat("auto", "sd", ckpt), "marks", ckpt);
        }
        assert.equal(R.resolveFormat("auto", "qwen21", "noctQUncensoredRealism_int8.safetensors"), "marks");
        for (const [preset, ckpt] of [["krea", "Krea\museByStableYogi_v35Int8Extended.safetensors"], ["anima", "anima_baseV10.safetensors"],
            ["klein", "flux-2-klein-9b.safetensors"], ["qwen", "Qwen-Image-Edit-2509.safetensors"], ["xl", ""]]) {
            assert.equal(R.resolveFormat("auto", preset, ckpt), "none", ckpt);
        }
        assert.equal(R.resolveFormat("marks", "krea", ""), "marks");
        for (const [preset, ckpt] of [["pan2", "anything.safetensors"], ["sd", "PAN2_nvfp4.safetensors"], ["wan", "PAN 2\\pan_2_int8.safetensors"]]) {
            assert.equal(R.resolveFormat("auto", preset, ckpt), "pan2", ckpt);
        }
        assert.equal(R.resolveFormat("auto", "sd", "japan2_style.safetensors"), "none");
        assert.equal(R.resolveFormat("pan2", "moss", ""), "pan2");
        assert.equal(R.resolveFormat("coords", "qwen21", ""), "coords");
    },
    "auto: the UI preset's architecture, by its name on Forge Neo's preset system and as it is on an older Forge Neo"() {
        // the map lib_regional_boxes/presets.py serves (names as Forge Neo and the model extensions ship them, one of the
        // user's own from the Preset Editor)
        const archs = {"FLUX.3 Image": "flux3", "Qwen-Image-2.1": "qwen21", "Moss-Image": "moss", "My Posters": "moss",
            "Ming-Image": "ming", "Ideogram": "ideogram", "PAN 2": "pan2", "SDXL": "xl"};
        for (const [name, format] of [["FLUX.3 Image", "coords"], ["Qwen-Image-2.1", "marks"], ["Moss-Image", "moss"],
            ["My Posters", "moss"], ["Ming-Image", "ming"], ["Ideogram", "ideogram"], ["PAN 2", "pan2"], ["SDXL", "none"]]) {
            assert.equal(R.resolveFormat("auto", R.presetArch(name, archs), "anything.safetensors"), format, name);
        }
        assert.equal(R.presetArch(" PAN 2 ", archs), "pan2");
        // an older Forge Neo (empty map) or a map that did not load: the value is the architecture
        for (const [arch, format] of [["flux3", "coords"], ["qwen21", "marks"], ["moss", "moss"], ["ming", "ming"],
            ["ideogram", "ideogram"], ["pan2", "pan2"], ["xl", "none"]]) {
            assert.equal(R.resolveFormat("auto", R.presetArch(arch, {}), "anything.safetensors"), format, arch);
            assert.equal(R.presetArch(arch, null), arch);
        }
        assert.equal(R.presetArch("toString", {}), "tostring");
        assert.equal(R.presetArch(undefined, archs), "");
        assert.equal(R.presetArch("", archs), "");
    },

    "Ideogram: the boxes become Ideogram's JSON caption, keys in the trained order, boxes on the 0-1000 grid": () => {
        const els = [
            {id: "obj_1", kind: "place", label: "object", desc: "An adult woman playing an acoustic guitar", text: "", tgt: [200, 100, 900, 600], colors: []},
            {id: "obj_2", kind: "place", label: "text", desc: "Bold red sans-serif title", text: "CAFÉ", tgt: [50.4, 300, 150.6, 700], colors: ["d23a2f", "#fff"]},
            {id: "obj_3", kind: "place", label: "text", desc: "a sign with no words yet", text: "", tgt: [0, 0, 10, 10], colors: []},
        ];
        const out = R.writeIdeogram("A woman sings in a sunlit alley <lora:style:0.8>", els, {background: "a sunlit Mediterranean alley"});
        assert.equal(out, '{"high_level_description":"A woman sings in a sunlit alley","compositional_deconstruction":{"background":"a sunlit Mediterranean alley",'
            + '"elements":[{"type":"obj","bbox":[200,100,900,600],"desc":"An adult woman playing an acoustic guitar"},'
            + '{"type":"text","bbox":[50,300,151,700],"text":"CAFÉ","desc":"Bold red sans-serif title","color_palette":["#D23A2F","#FFFFFF"]}]}} <lora:style:0.8>');
        // back into the panel, then out again: the same prompt
        const read = R.readIdeogram(out);
        assert.equal(read.scene, "A woman sings in a sunlit alley");
        assert.equal(read.background, "a sunlit Mediterranean alley");
        assert.equal(read.elements.length, 2);
        assert.equal(read.elements[1].label, "text");
        assert.equal(R.writeIdeogram(out, read.elements, {}), out);
        assert.equal(R.ideogramExtra(out), "<lora:style:0.8>");
    },

    "Ideogram: Magic Prompt's caption (no boxes, a style) is read, drawn on and written back with its style kept": () => {
        const magic = '{"high_level_description":"A fox in the snow","style_description":{"aesthetics":"calm","lighting":"soft dawn light","photo":"35mm","medium":"photograph"},'
            + '"compositional_deconstruction":{"background":"a snowy forest","elements":[{"type":"obj","desc":"a red fox sitting"},{"type":"text","text":"WINTER","desc":"white serif title"}]}}';
        const read = R.readIdeogram(magic);
        assert.equal(read.elements.length, 2);
        assert.equal(read.elements[0].tgt, null);
        assert.equal(R.writeIdeogram(magic, read.elements, {}), magic);
        read.elements[0].tgt = [400, 300, 900, 700];
        const placed = JSON.parse(R.writeIdeogram(magic, read.elements, {}));
        assert.deepEqual(Object.keys(placed), ["high_level_description", "style_description", "compositional_deconstruction"]);
        assert.deepEqual(placed.style_description, JSON.parse(magic).style_description);
        assert.deepEqual(placed.compositional_deconstruction.elements[0], {type: "obj", bbox: [400, 300, 900, 700], desc: "a red fox sitting"});
        assert.equal(placed.compositional_deconstruction.elements[1].bbox, undefined);
    },

    "Ideogram: a caption that lost its braces is found, other fields are kept, and no boxes turn it back into its scene": () => {
        const caption = '{"high_level_description":"A poster","compositional_deconstruction":{"background":"white","elements":[{"type":"obj","bbox":[0,0,500,500],"desc":"a cat","extra_field":1}],"note":"kept"},"custom":true}';
        const read = R.readIdeogram(caption);
        assert.deepEqual(read.elements[0].keep, {extra_field: 1});
        const again = JSON.parse(R.writeIdeogram(caption, read.elements, {}));
        assert.equal(again.compositional_deconstruction.note, "kept");
        assert.equal(again.custom, true);
        assert.equal(again.compositional_deconstruction.elements[0].extra_field, 1);
        assert.ok(R.ideogramParts(stripBraces(caption)).stripped);
        assert.equal(R.writeIdeogram(caption, [], {}), "A poster");
        assert.equal(R.parseIdeogram("a plain prompt"), null);
        assert.equal(R.writeIdeogram("a plain prompt", [], {}), "a plain prompt");
    },

    "Ideogram: Auto picks it for an Ideogram checkpoint or the ideogram preset": () => {
        assert.equal(R.resolveFormat("auto", "flux", "ideogram4_int8_convrot.safetensors"), "ideogram");
        assert.equal(R.resolveFormat("auto", "ideogram", ""), "ideogram");
        assert.equal(R.resolveFormat("auto", "flux", "Ideogram_4.6_bf16 [abc123]"), "ideogram");
        assert.equal(R.resolveFormat("ideogram", "moss", "moss_image_sft.safetensors"), "ideogram");
        assert.equal(R.ideogramTag({label: "text", text: "HELLO", desc: "x"}, 0), "1 HELLO");
        assert.equal(R.ideogramTag({label: "object", desc: ""}, 1), "2 object");
    },

    "a box a Write leaves out is named with what it lacks, until it is filled in or deleted": () => {
        const tgt = [0, 0, 500, 500];
        const fox = {label: "object", desc: "a fox", tgt}, title = {label: "text", desc: "white serif title", text: "", tgt}, empty = {label: "object", desc: "", tgt};
        for (const fmt of ["moss", "ideogram"]) {
            assert.equal(R.missingField(fox, fmt), "");
            assert.equal(R.missingField(title, fmt), "Exact words to write");
            assert.equal(R.missingField(empty, fmt), "Description");
        }
        assert.equal(R.missingField({...fox, tgt: null}, "moss"), "its place on the frame");
        assert.equal(R.missingField({...fox, tgt: null}, "ideogram"), "");
        assert.equal(R.missingField(title, "ming"), "");
        assert.equal(R.missingField(empty, "ming"), "Description");
        assert.equal(R.missingField(empty, "coords"), "");
        const all = [fox, title, empty];
        assert.match(R.skippedWarning(all, [title, empty], "moss"), /^⚠ Boxes 2 \(Exact words to write\), 3 \(Description\) were left out/);
        assert.match(R.skippedWarning([fox, title], [title, empty], "moss"), /^⚠ Box 2 \(Exact words to write\) was left out/);
        assert.equal(R.skippedWarning(all, [], "moss"), "");
        title.text = "WINTER";
        assert.equal(R.skippedWarning([fox, title], [title, empty], "moss"), "");
    },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
    try {
        fn();
        console.log(`ok   ${name}`);
    } catch (e) {
        failed++;
        console.log(`FAIL ${name}\n${e.message}`);
    }
}
console.log(`${Object.keys(tests).length - failed}/${Object.keys(tests).length} passed`);
process.exit(failed ? 1 : 0);
