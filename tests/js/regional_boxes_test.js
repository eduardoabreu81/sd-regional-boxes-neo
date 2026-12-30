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

// the four prompts of MiniMax's guide (docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md) and two of the MiniMax H3 extension's wiki
const H3_PROMPTS = {
    bakery: "integrated_multimodal_description: [Shot 1] Live-action, cinematic, a medium-wide shot frames a baker opening the shutters of a small street bakery before sunrise. The camera pushes in with small amplitude at slow speed as the middle-aged baker with a calm, slightly raspy voice (S1) places a fresh loaf on the wooden counter and says: <d>[English] First batch of the morning.</d> [Shot 2] At 00:05.000, the camera cuts to a close-up of steam rising from the sliced bread while the baker's final words carry over from the previous shot.\n\noverall_soundscape: Wooden shutters scrape open over a quiet street as trays clink softly inside the bakery. The doorbell rings once, followed by light footsteps and the crisp sound of bread being sliced.\n\nnon_diegetic_music: A soft acoustic-guitar pattern at a moderate tempo, joined by sparse upright-bass notes and a gentle fade at the end.",
    train: "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.\n\nintegrated_multimodal_description: [Shot 1] Live-action, cinematic, the young woman shown in <Picture 1> remains beside the rain-covered train window, preserving her appearance, clothing, seat position, and the carriage layout. The camera trucks right with small amplitude at slow speed as she lifts her gaze from the folded letter toward the passing city lights. Her reflection moves across the glass while the quiet, breathy young woman (S1) says: <d>[English] I get off at the next station.</d> She folds the letter along its existing crease.\n\noverall_soundscape: The train wheels produce a steady metallic rhythm beneath a low ventilation hum. Rain ticks against the window while paper rustles softly in her hands.\n\nnon_diegetic_music: Sustained cello notes at a slow tempo with widely spaced piano tones, gradually decreasing in volume.",
    umbrella: "How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the 8.00-second mark of the target video.\n\nintegrated_multimodal_description: [Shot 1] Live-action, cinematic, a rain-soaked cyclist begins in the position and framing established by Picture 1, holding a closed black umbrella beside a silver bicycle. The camera pulls out with small amplitude at slow speed as she releases the bicycle handle, raises the umbrella above her shoulder, and presses the runner upward until the canopy opens. Water rolls from the expanding fabric while she steps beneath it, rotates the handle into the final angle, and settles into the pose, spacing, and composition established by Picture 2 at the end of the shot.\n\noverall_soundscape: Rain falls steadily on the pavement, followed by the metallic click of the umbrella runner and the soft snap of the canopy opening. Water drips from the bicycle frame as distant traffic passes.\n\nnon_diegetic_music: N/A",
    glass: "How the reference pictures align with the target video — <Picture 1> (from [Shot 1]) aligns with the 6.00-second mark of the target video.\n\nintegrated_multimodal_description: [Shot 1] Live-action, cinematic, a close shot begins with an intact drinking glass near the edge of a dark wooden table, while the same hand and sleeve visible in <Picture 1> approach from the right. The camera pushes in with small amplitude at slow speed as the fingertips strike the rim. The glass tips, falls, and hits the floor with a sharp impact; cracks spread through it as fragments slide outward. Toward the end, the moving pieces lose momentum and settle into the exact broken arrangement, hand position, camera angle, lighting, and final composition established by <Picture 1>.\n\noverall_soundscape: Fingertips tap the glass before it scrapes across the tabletop, falls, and breaks with a sharp crash. Small fragments scatter and gradually stop sliding across the floor.\n\nnon_diegetic_music: A low electronic pulse at a slow tempo, ending immediately after the glass breaks.",
    boteco: "integrated_multimodal_description: [Shot 1] Live-action, cinematic, a medium shot frames two Brazilian women in their thirties at a small table in a busy boteco in Rio de Janeiro at night [...] The woman with curly hair in a red and black Flamengo shirt, with a warm, lively voice (S1), leans forward laughing and says: <d>[Portuguese] Não acredito que você ainda torce pro Fluminense!</d> The camera pushes in with small amplitude at slow speed as the woman with straight black hair in a maroon, green and white Fluminense shirt, with a low, teasing voice (S2), raises her glass with a smirk and answers: <d>[Portuguese] Pelo menos o meu time sabe jogar bola.</d> Both burst out laughing and clink their glasses.\n\noverall_soundscape: Crowd chatter and clinking glasses fill the bar while the football commentary from the TV plays underneath. The two women laugh loudly and their glasses clink together at the end.\n\nnon_diegetic_music: N/A",
    lighthouse: "integrated_multimodal_description: [Shot 1] Live-action, cinematic, a wide shot frames a white-and-red striped lighthouse on a rocky point at dusk, waves breaking white against the rocks under a stormy violet sky. An old lighthouse keeper in a yellow oilskin coat climbs the last steps to the outside gallery, holding the rail against the wind. The camera trucks left with small amplitude at slow speed as he opens the lantern-room door; a moment later the great lamp flares on and a bright white beam sweeps out across the sea. He steps back onto the gallery, raises a hand toward the passing beam and (S1) calls out in a rough, cheerful voice: <d>[Norwegian] Der lyser hun! Trygg reise hjem!</d> The shot ends with the lamp blazing, its beam crossing the dark water, and the small figure in yellow on the gallery with one hand raised.\n\noverall_soundscape: Howling wind, waves crashing on the rocks, the creak of the metal door and the rising hum of the lamp; gulls cry in the distance.\n\nnon_diegetic_music: A low, swelling string chord rises when the lamp comes on.",
};

// Ming-Image's own example prompt (inclusionAI/Ming-Image, assets/t2i_four_seasons_cabin_prompt.json, MIT License)
const MING_SEASONS = require("node:fs").readFileSync(path.join(__dirname, "fixtures", "ming_four_seasons_prompt.json"), "utf8")
    .replace(/\r\n/g, "\n").trimEnd();
const mingBox = (tgt, desc, extra = {}) => ({id: "obj", kind: "place", desc, tgt, src: null, ref: 0, color: 0, relation: "", colors: [], ...extra});
// every field of Sand AI's schema (MAGI-2, inference/prompt_enhancement/prompts/t2v.md), with a scene of its own
const MAGI2_CAPTION = JSON.parse(require("node:fs").readFileSync(path.join(__dirname, "fixtures", "magi2_caption.json"), "utf8"));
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
    "auto with the Cloud API on: the cloud model decides, not the local checkpoint"() {
        const on = (endpoint) => ({active: true, endpoint});
        for (const endpoint of ["blackforestlabs/flux-3.1/text-to-image", "blackforestlabs/flux-3/klein/edit-image",
            "blackforestlabs/flux-3.1/fast/edit-image", "krea/v3/edit"]) {
            assert.equal(R.resolveFormat("auto", "api", "sd_xl_base.safetensors", on(endpoint)), "coords", endpoint);
        }
        assert.equal(R.resolveFormat("auto", "api", "", on("fal-ai/moss-image")), "moss");
        assert.equal(R.resolveFormat("auto", "api", "", on("ideogram/v4.6/edit")), "ideogram");
        // a cloud model with no Regional Boxes format: none, even if the local checkpoint has one
        assert.equal(R.resolveFormat("auto", "api", "flux3_image_klein.safetensors", on("fal-ai/nano-banana-2")), "none");
        assert.equal(R.resolveFormat("auto", "moss", "moss.safetensors", on("openai/gpt-image-2")), "none");
        // the Cloud API off: the local model as before
        assert.equal(R.resolveFormat("auto", "moss", "x", {active: false, endpoint: "ideogram/v4"}), "moss");
        assert.equal(R.resolveFormat("auto", "moss", "x", null), "moss");
        // a format picked by hand always wins
        assert.equal(R.resolveFormat("ming", "api", "", on("blackforestlabs/flux-3.1/text-to-image")), "ming");
        assert.equal(R.cloudFormat(""), "none");
        assert.equal(R.cloudFormat("fal-ai/moss-imagex"), "none");
    },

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

    // ---- caption of a clip (MAGI-2) ----
    "MAGI-2: a caption with every field reads and writes back as it was"() {
        const model = R.readMagi2(JSON.stringify(MAGI2_CAPTION));
        assert.deepEqual(model.cast.map((c) => [c.kind, c.look]), [["subject", "an old luthier with round glasses"], ["subject", "a parrot with a monocle"],
            ["object", "a red violin with one loose string"]]);
        assert.deepEqual(model.shots.map((s) => [s.end, s.framing, s.camera]), [[60, "medium shot", "slow push in"], [100, "close-up", "static camera"]]);
        assert.deepEqual(model.shots[1].parts.map((p) => p.on), [false, true, false]);
        assert.deepEqual([model.shots[1].lines[0].who, model.shots[1].lines[0].start, model.shots[1].lines[0].end], [1, 70, 95]);
        const back = R.magi2Object(model);
        // the two entries of the same subject in a shot come out together
        const order = (o) => { for (const s of o.dynamic_layer.timeline_segments) s.alive_subjects.sort((a, b) => a.subject_id.localeCompare(b.subject_id)); return o; };
        assert.deepEqual(back, order(JSON.parse(JSON.stringify(MAGI2_CAPTION))));
        assert.equal(R.buildMagi2(R.readMagi2(JSON.stringify(back))), JSON.stringify(back));
        assert.deepEqual(R.checkMagi2(model), []);
    },
    "MAGI-2: a clip built on the panel, only with what was filled in"() {
        const model = R.newMagi2(50);
        assert.deepEqual(R.checkMagi2(model), ["Scene is empty.", "Shot 1 does not say what we see."]);
        for (const kind of ["subject", "object", "subject"]) R.addMagi2Member(model, kind);
        assert.deepEqual(model.cast.map((c, i) => R.magi2Id(model, i)), ["<subject 1>", "<object 1>", "<subject 2>"]);
        Object.assign(model, {scene: "Two knights duel with baguettes."});
        Object.assign(model.cast[0], {look: "a tall knight", place: "left, facing right"});
        model.shots[0].desc = "Wide shot of the duel.";
        model.shots[0].parts[0].action = "swings his baguette";
        model.shots[0].parts[1].on = false;
        model.shots[0].lines.push({who: 0, start: 10, end: 30, text: "En garde!", delivery: "", raw: null});
        model.shots[0].sounds.push({at: 30, text: "a crunch", raw: null});
        assert.deepEqual(R.magi2Object(model, "16:9"), {
            global_layer: {description: "Two knights duel with baguettes.", objects_static: [{object_id: "<object 1>"}],
                alive_subjects_static: [{subject_id: "<subject 1>", description: "a tall knight", position: "left, facing right"}, {subject_id: "<subject 2>"}],
                audio_baseline: {dialogue: {speaker_tags: ["<subject 1>"]}}, video_metadata: {duration: 5, aspect_ratio: "16:9"}},
            dynamic_layer: {timeline_segments: [{segment_basic_info: {timestamp_range: "00:00.0-00:05.0", segment_description: "Wide shot of the duel."},
                alive_subjects: [{subject_id: "<subject 1>", timestamp: "00:00.0-00:05.0", number_of_subjects: 1, action: {primary_action: "swings his baguette"}},
                    {subject_id: "<subject 2>", timestamp: "00:00.0-00:05.0", number_of_subjects: 1}],
                audio: {dialogue_lines: [{timestamp: "00:01.0-00:03.0", speaker: "<subject 1>", text: "En garde!"}],
                    special_audio_events: [{timestamp: "00:03.0", sound_description: "a crunch"}]}}]},
        });
        assert.deepEqual(R.checkMagi2(model), ["<object 1> has no description.", "<object 1> is in no shot.", "<subject 2> has no description.",
            "Shot 1: <subject 2> has no action and will stand still like a statue."]);
    },
    "MAGI-2: the clip's length comes from Frames and the FPS of its panel, and every time follows it"() {
        assert.deepEqual([R.magi2Duration(125, 12.5), R.magi2Duration(753, 25), R.magi2Duration(65, undefined)], [100, 301, 52]);
        assert.deepEqual([R.magi2Time(605), R.magi2Range(0, 75), R.parseMagi2Range("00:04.0-01:07.5"), R.parseMagi2Range("no")], ["01:00.5", "00:00.0-00:07.5", [40, 675], null]);
        assert.deepEqual([[640, 352], [352, 640], [512, 512], [896, 512], [640, 480]].map(([w, h]) => R.magi2Aspect(w, h)), ["16:9", "9:16", "1:1", "16:9", "4:3"]);
        const half = R.fitMagi2(R.readMagi2(JSON.stringify(MAGI2_CAPTION)), 50), object = R.magi2Object(half), [first, second] = object.dynamic_layer.timeline_segments;
        assert.equal(object.global_layer.video_metadata.duration, 5);
        assert.equal(first.segment_basic_info.timestamp_range, "00:00.0-00:03.0");
        assert.deepEqual(first.alive_subjects.map((e) => e.timestamp), ["00:00.0-00:01.5", "00:01.5-00:03.0", "00:00.0-00:03.0"]);
        assert.equal(first.causal_events[0].timestamp_range, "00:01.5-00:02.0");
        assert.equal(first.audio.special_audio_events[0].timestamp, "00:01.5");
        assert.equal(second.audio.dialogue_lines[0].timestamp, "00:03.5-00:04.8");
        const short = R.fitMagi2(R.readMagi2(JSON.stringify(MAGI2_CAPTION)), 2);
        assert.deepEqual(short.shots.map((s) => s.end), [1, 2]);
    },
    "MAGI-2: splitting, joining, cutting and deleting shots keeps what is inside them"() {
        const model = R.readMagi2(JSON.stringify(MAGI2_CAPTION));
        R.splitMagi2(model, 0);
        assert.deepEqual(model.shots.map((s) => s.end), [30, 60, 100]);
        assert.equal(model.shots[1].sounds[0].text, "a sharp twang");
        assert.deepEqual(model.shots[1].parts.map((p) => [p.on, p.action]), [[true, ""], [true, ""], [true, ""]]);
        assert.match(R.checkMagi2(model).join(" "), /Shot 2: <subject 1> and <subject 2> have no action/);
        R.cutMagi2(model, 1, 90);
        assert.deepEqual([model.shots[1].end, model.shots[2].lines[0].start, model.shots[2].lines[0].end], [90, 90, 95]);
        R.cutMagi2(model, 1, 10);
        assert.equal(model.shots[1].end, 31);
        R.mergeMagi2(model, 0);
        assert.equal(model.shots[0].parts[0].action, "plays with his eyes closed");
        R.deleteMagi2(model, 1);
        assert.deepEqual(model.shots.map((s) => s.end), [100]);
    },
    "MAGI-2: the numbers in the text follow who is taken out or changes kind"() {
        const model = R.readMagi2(JSON.stringify(MAGI2_CAPTION));
        const without = R.removeMagi2Member(model, 0), text = R.buildMagi2(without);
        assert.equal(without.cast[0].look, "a parrot with a monocle");
        assert.equal(without.shots[1].desc, "Close-up of <subject 1>.");
        assert.equal(without.shots[1].lines[0].who, 0);
        assert.equal(JSON.parse(text).dynamic_layer.timeline_segments[1].audio.dialogue_lines[0].speaker, "<subject 1>");
        const things = R.setMagi2Kind(model, 0, "object");
        assert.deepEqual(things.cast.map((c, i) => R.magi2Id(things, i)), ["<object 1>", "<subject 1>", "<object 2>"]);
        assert.equal(things.scene, "<object 1> tests a repaired violin while <subject 1> judges every note.");
    },
    "MAGI-2: Forge's tags stay after the caption, a plain prompt is read as nothing, and unknown names are pointed out"() {
        const model = R.readMagi2(JSON.stringify(MAGI2_CAPTION)), json = R.buildMagi2(model);
        assert.equal(R.writeMagi2("a dog <lora:dmd2:1>", model), `${json} <lora:dmd2:1>`);
        assert.equal(R.magi2Extra(`${json} <lora:dmd2:1>`), "<lora:dmd2:1>");
        assert.equal(R.writeMagi2(`${json} grain <lora:dmd2:1>`, model, {extra: "<lora:x:1>"}), `${json} <lora:x:1> <lora:dmd2:1>`);
        assert.equal(R.readMagi2("Shot 1, 0 to 4 seconds: rain"), null);
        assert.equal(R.readMagi2(PAN2_DOG), null);
        model.shots[0].desc = "<subject 7> enters.";
        assert.deepEqual(R.checkMagi2(model), ["<subject 7> is named and not in the list of who is in it."]);
    },
    "MAGI-2: Auto picks it for its checkpoints, the EntroPack ones too, and its preset"() {
        for (const name of ["magi2_qtip_2bit.safetensors", "MAGI-2\\w4a8.safetensors", "entropack_2b_unified.safetensors"]) assert.equal(R.resolveFormat("auto", "sd", name), "magi2", name);
        assert.equal(R.resolveFormat("auto", "magi2", "anything.safetensors"), "magi2");
        for (const name of ["imagi2.safetensors", "magi-1.safetensors", "magi_25.safetensors"]) assert.equal(R.resolveFormat("auto", "sd", name), "none", name);
    },

    // ---- shots of a video (MiniMax H3) ----
    "H3: the prompts of MiniMax's guide and of the extension's wiki read and write back byte for byte"() {
        for (const [name, prompt] of Object.entries(H3_PROMPTS)) assert.equal(R.writeH3(prompt, R.readH3(prompt)), prompt, name);
    },
    "H3: a shot is taken apart into actions, camera moves and spoken lines, in their order"() {
        const model = R.readH3(H3_PROMPTS.bakery);
        assert.deepEqual(model.shots.map((s) => [s.start, s.cut]), [[0, ""], [5000, "the camera cuts to"]]);
        const [frame, camera, speech] = model.shots[0].parts;
        assert.equal(frame.kind, "action");
        assert.deepEqual([camera.kind, camera.move, camera.amp, camera.speed, camera.rest, camera.end], ["camera", "Push In", "small", "slow", "", ""]);
        assert.deepEqual([speech.kind, speech.lang, speech.line], ["speech", "English", "First batch of the morning."]);
        assert.deepEqual(R.h3SpeakersOf(speech), ["S1"]);
        assert.match(speech.lead, /^as the middle-aged baker .* says:$/);
        assert.deepEqual(R.h3Speakers(R.readH3(H3_PROMPTS.boteco)), ["S1", "S2"]);
    },
    "H3: every camera move of the guide is written as a sentence and read back"() {
        for (const move of Object.keys(R.H3_MOVES)) {
            for (const [amp, speed, rest] of [["", "", ""], ["small", "slow", "toward the letter"], ["large", "fast", ", revealing the door"], ["", "fast", ""]]) {
                const text = R.h3PartText({kind: "camera", move, amp, speed, rest, end: "."});
                const [part, ...more] = R.h3Parse(text);
                assert.equal(more.length, 0, text);
                assert.deepEqual([part.kind, part.move, part.amp, part.speed, part.rest, part.end], ["camera", move, amp, speed, rest, "."], text);
            }
        }
        assert.equal(R.h3PartText({kind: "camera", move: "Push In", amp: "small", speed: "slow", rest: "toward the folded letter in her hands", end: "."}),
            "The camera pushes in with small amplitude at slow speed toward the folded letter in her hands.");
        assert.equal(R.h3PartText({kind: "camera", move: "Static Shot", amp: "", speed: "", rest: "as the runner exits the frame", end: "."}),
            "The camera holds a static shot as the runner exits the frame.");
    },
    "H3: odd texts keep every character of every part"() {
        for (const text of ["He says <d>no language</d>, then leaves.", "Two lines (S1): <d>[English] A.</d> and then adds, <d>[English] B!</d> Done.",
            "The man (S1) says in an off-screen voiceover: <d>[English] I still remember that road.</d> while his lips remain completely closed.",
            "She (S1) sings:\n<d>[French] la la\nla</d>  Two spaces.", "A line that never closes: <d>[English] Wait", "Mr. Smith waves... then 3.5 cats run. A sign reads \"OPEN.\" The end",
            "The Camera Pushes In. The camera pushes in quickly", "At 3 seconds a train arrives. At 4 seconds, the camera pans right. At 7.125 seconds it stops. At 1 second he nods.",
            "O céu fica azul. É noite. <scenetrans>", "The lens (50mm) [wide] holds; nothing moves"]) {
            const parts = R.h3Parse(text);
            assert.equal(parts.map((p, i) => (i ? p.gap : "") + R.h3PartText(p)).join(""), text);
        }
    },
    "H3: a plain prompt becomes Shot 1, word for word, and a mention of a shot starts none"() {
        const plain = "A cat sleeps on a red sofa. It wakes up at the sound of [Shot 2] rain";
        const model = R.readH3(plain);
        assert.equal(model.shots.length, 1);
        assert.equal(R.buildH3(model), `integrated_multimodal_description: [Shot 1] ${plain}\n\nnon_diegetic_music: N/A`);
        assert.equal(R.readH3("[Shot 1] A man waves. [Shot 2] At 00:02.000, the camera cuts to the man from [Shot 3] again.").shots.length, 2);
    },
    "H3: shots without a time are spread over the clip, a style before Shot 1 and line breaks stay"() {
        const model = R.readH3("integrated_multimodal_description:\nA grainy 1980s home video.\n[Shot 1] A park.\n[Shot 2] A lake.\n[Shot 3] A hill.", 9000);
        assert.deepEqual(model.shots.map((s) => s.start), [0, 3000, 6000]);
        assert.equal(model.untimed, 2);
        assert.equal(R.buildH3(model), "integrated_multimodal_description: A grainy 1980s home video.\n[Shot 1] A park.\n[Shot 2] At 00:03.000, A lake.\n[Shot 3] At 00:06.000, A hill.\n\nnon_diegetic_music: N/A");
    },
    "H3: the line about the pictures and the LoRA tags stay, once"() {
        const line = "For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.";
        const prompt = `<lora:h3-turbo:1> ${line}\n\nA woman looks up.`;
        const model = R.readH3(prompt);
        assert.equal(model.shots[0].parts[0].text, "A woman looks up.");
        const once = R.writeH3(prompt, model);
        assert.equal(once, `${line}\n\nintegrated_multimodal_description: [Shot 1] A woman looks up.\n\nnon_diegetic_music: N/A <lora:h3-turbo:1>`);
        assert.equal(R.writeH3(once, R.readH3(once)), once);
        // words of the Additional prompt go after a blank line, so they are not read as more of the music
        const words = R.writeH3(once, model, {extra: "h3style <lora:h3-turbo:0.8>", seenExtra: "<lora:h3-turbo:1>"});
        assert.ok(words.endsWith("non_diegetic_music: N/A\n\nh3style <lora:h3-turbo:0.8>"));
        assert.equal(R.h3Extra(words), "h3style <lora:h3-turbo:0.8>");
        assert.equal(R.writeH3(words, R.readH3(words)), words);
        // neither is part of the scene, so a Write knows the prompt is still the one it read
        assert.equal(R.h3Scene(`${line} <lora:a:1>`), "");
        assert.equal(R.h3Scene(`${line}\n\na dog <lora:a:1>`), R.h3Scene("a dog"));
        assert.notEqual(R.h3Scene("a dog"), R.h3Scene("a cat"));
    },
    "H3: a prompt in the reference layout (Ref2VA) is never changed"() {
        const prompt = "subject_definitions:\n<Subject 1> is the dog in <Picture 1>.\n\nsummary:\n[reference generation] A dog runs.\n\nretention_analysis:\n"
            + "<Subject 1> (appears in [Shot 1]): fully_preserved - its fur.\n\ndetailed_description:\nA film.\n[Shot 1] <Subject 1> runs.\n\noverall_soundscape:\nWind.\n\nnon_diegetic_music:\nN/A";
        assert.equal(R.readH3(prompt), null);
        assert.equal(R.writeH3(prompt, R.newH3(), {extra: "words"}), prompt);
    },
    "H3: the clip's length comes from Frames, and the cuts keep their share of it, there and back"() {
        assert.equal((R.h3Duration(124) / 1000).toFixed(2), "5.17");
        assert.equal(R.h3Duration(192), 8000);
        assert.equal(R.h3Duration(180), 8000);
        assert.equal(R.h3Duration(1), 0);
        assert.ok(R.h3Duration(5) > 0);
        assert.equal(R.h3Stamp(3500), "00:03.500");
        assert.equal(R.h3Stamp(75250.4), "01:15.250");
        assert.deepEqual(["00:03.500", "3.5", "1:02", "x"].map(R.parseH3Stamp), [3500, 3500, 62000, null]);
        const model = R.readH3("[Shot 1] A. At 2.5 seconds he waves. [Shot 2] At 00:03.517, the camera cuts to a dog. [Shot 3] At 00:06.001, the camera cuts to a cat.");
        const short = R.fitH3(model, 8000, R.h3Duration(124));
        assert.match(R.buildH3(short), /At 1\.6 seconds he waves.*\[Shot 2\] At 00:02\.271,/);
        let back = short;
        for (const frames of [141, 73, 362, 22, 192]) back = R.fitH3(back, back === short ? R.h3Duration(124) : back.length, R.h3Duration(frames)), back.length = R.h3Duration(frames);
        assert.equal(R.buildH3(back), R.buildH3(model));
        const many = R.newH3();
        many.shots = Array.from({length: 12}, (_, k) => ({start: k * 600, cut: "", gap: " ", parts: []}));
        const tiny = R.fitH3(many, 8000, 500).shots.map((s) => s.start);
        assert.ok(tiny.every((t, i) => t < 500 && (i === 0 || t > tiny[i - 1])));
    },
    "H3: shots are split, joined and deleted, and parts moved, with their sentences still right"() {
        const model = R.readH3(H3_PROMPTS.boteco);
        const text = (m) => R.buildH3(m).split("\n")[0];
        R.splitH3(model, 0, 8000);
        assert.deepEqual(model.shots.map((s) => [s.start, s.cut]), [[0, ""], [4000, "the camera cuts to"]]);
        R.mergeH3(model, 0);
        assert.equal(text(model).toLowerCase().replace(/\W/g, ""), text(R.readH3(H3_PROMPTS.boteco)).toLowerCase().replace(/\W/g, ""));
        const two = R.readH3("[Shot 1] A dog runs. The camera pans left. [Shot 2] At 00:04.000, the camera cuts to a cat. It sleeps.");
        assert.deepEqual(R.moveH3(two, 0, 1, 7900, 8000), [1, 2]);
        assert.equal(text(two), "integrated_multimodal_description: [Shot 1] A dog runs. [Shot 2] At 00:04.000, the camera cuts to a cat. It sleeps. The camera pans left.");
        R.deleteH3(two, 0);
        assert.equal(text(two), "integrated_multimodal_description: [Shot 1] A cat. It sleeps. The camera pans left.");
        // a camera move taken out of a sentence ends one of its own
        const bakery = R.readH3(H3_PROMPTS.bakery);
        R.moveH3(bakery, 0, 1, 4999, 8000);
        assert.match(text(bakery), /before sunrise\. As the middle-aged baker .*<\/d> The camera pushes in with small amplitude at slow speed\. \[Shot 2\]/);
    },
    "H3: parts are drawn in their order inside their shot, and a timed one at its time"() {
        const parts = R.h3Parse("A man walks in. The camera pans left. At 3 seconds a train arrives. He waves.");
        const spans = R.layoutH3(parts, 0, 4000);
        assert.equal(spans.length, 4);
        assert.equal(spans[2].from, 3000);
        spans.forEach((s, i) => assert.ok(s.to > s.from && s.to <= 4000 && (i === 0 || s.from >= spans[i - 1].to - 1e-6)));
    },
    "H3: a line is given to another speaker by its ID"() {
        const part = {kind: "speech", lead: "The woman (S1) says:", lang: "English", line: "Hi.", at: null};
        R.speakerH3(part, "S2");
        assert.equal(part.lead, "The woman (S2) says:");
        part.lead = "The woman says:";
        R.speakerH3(part, "S1,S2");
        assert.equal(part.lead, "The woman says (S1,S2):");
        assert.deepEqual(R.h3SpeakersOf(part), ["S1", "S2"]);
    },
    "H3: what the guide asks is checked"() {
        assert.deepEqual(R.checkH3(R.readH3(H3_PROMPTS.bakery), 8000, ""), []);
        const model = R.readH3("[Shot 1] The speaker (S1) says: <d>[English] one two three four five six seven eight nine ten eleven twelve</d> "
            + "[Shot 2] At 00:01.000, the camera cuts to The camera pans left. At 9 seconds he waves. [Shot 3] At 00:07.000,");
        const problems = R.checkH3(model, 8000, "How the reference pictures align with the target video — <Picture 1> (from [Shot 1]) aligns with the 5.17-second mark of the target video.").join("\n");
        for (const expected of [/Say who S1 is/, /Shot 1 lasts 1 s and its lines take about 4\.3 s/, /Shot 2 starts with/, /Shot 2 says "9 seconds"/, /Shot 3 says nothing/,
            /Soundscape is empty/, /5\.17 s of Shot 1, and the clip ends at 8\.00 s in Shot 3/]) assert.match(problems, expected);
    },
    "H3: a camera sentence gives its amplitude and speed, medium and normal too, in either order, and keeps its words"() {
        const sizes = {small: "small", medium: "", large: "large"}, speeds = {slow: "slow", normal: "", medium: "", fast: "fast"};
        for (const [size, amp] of Object.entries(sizes)) for (const [pace, speed] of Object.entries(speeds)) {
            for (const said of [`with ${size} amplitude at ${pace} speed`, `at ${pace} speed with ${size} amplitude`, `with ${size} amplitude`, `at ${pace} speed`]) {
                for (const rest of ["", "toward the door", ", revealing the door"]) {
                    const text = `The camera trucks left ${said}${rest && rest[0] !== "," ? " " : ""}${rest}.`;
                    const [part, ...more] = R.h3Parse(text);
                    assert.equal(more.length, 0, text);
                    assert.deepEqual([part.kind, part.move, part.amp, part.speed, part.rest], ["camera", "Truck Left", said.includes("amplitude") ? amp : "", said.includes("speed") ? speed : "", rest], text);
                    assert.equal(R.h3PartText(part), text);
                }
            }
        }
        // said again by the panel, once one of them is picked there
        const [part] = R.h3Parse("The camera trucks left with medium amplitude at fast speed.");
        delete part.how;
        assert.equal(R.h3PartText(part), "The camera trucks left at fast speed.");
        assert.equal(R.h3Parse("The camera pans left at fast speeds.")[0].rest, "at fast speeds");
        const prompt = "integrated_multimodal_description: [Shot 1] A dog runs. The camera trucks left at normal speed with medium amplitude as it barks. He (S1) says: <d>Hi.</d>\n\nnon_diegetic_music: N/A";
        assert.equal(R.writeH3(prompt, R.readH3(prompt)), prompt);
    },
    "H3: a part after one that ends in ; , : or a dash goes on with its sentence"() {
        const shot = (text, lead) => R.tidyH3({parts: [{kind: "action", text, at: null}, {kind: "speech", lead, lang: "English", line: "Hi.", after: "", at: null}]}, 1);
        for (const end of [";", ",", ":", " -", "\u2014"]) {
            assert.equal(shot(`a green light flashes on her${end}`, "the woman (S1) says:").parts[1].lead, "the woman (S1) says:", end);
            assert.equal(shot(`a green light flashes on her${end}`, "The woman (S1) says:").parts[1].lead, "the woman (S1) says:", end);
        }
        for (const end of [".", "!", "?", "\u2026", ".\""]) assert.equal(shot(`a green light flashes on her${end}`, "the woman (S1) says:").parts[1].lead, "The woman (S1) says:", end);
        const camera = R.tidyH3({parts: [{kind: "action", text: "A dog runs;", at: null}, {kind: "camera", move: "Pan Left", rest: "", end: ".", at: null}]}, 0);
        assert.equal(camera.parts.map(R.h3PartText).join(" "), "A dog runs; the camera pans left.");
    },
    "H3: the speaker in the words, in the menu's list and in the lanes is the same one"() {
        const part = {kind: "speech", lead: "the woman lifts her mask and says, out of breath:", lang: "English", line: "Hi.", at: null};
        const model = R.readH3("[Shot 1] A tall woman (S1) faces a man (S2).");
        model.shots[0].parts.push(part);
        // two people with an ID, and no one speaks yet
        assert.deepEqual([R.h3Known(model), R.h3Speakers(model)], [["S1", "S2"], []]);
        R.speakerH3(part, "S1");
        assert.deepEqual([part.lead, R.h3SpeakersOf(part), R.h3Speakers(model)], ["the woman lifts her mask and says, out of breath (S1):", ["S1"], ["S1"]]);
        R.speakerH3(part, "S3");
        assert.deepEqual([R.h3SpeakersOf(part), R.h3Speakers(model), R.h3Known(model)], [["S3"], ["S3"], ["S1", "S2", "S3"]]);
        R.speakerH3(part, "");
        assert.deepEqual([part.lead, R.h3SpeakersOf(part), R.h3Speakers(model)], ["the woman lifts her mask and says, out of breath:", [], []]);
        // typed in the words
        part.lead = "the woman (S2) says:";
        assert.deepEqual([R.h3SpeakersOf(part), R.h3Speakers(model)], [["S2"], ["S2"]]);
        // a new line's words, without their ID and with it again
        const fresh = {kind: "speech", lead: R.h3Lead("S1"), line: "", at: null};
        R.speakerH3(fresh, "");
        assert.equal(fresh.lead, "The speaker says:");
        R.speakerH3(fresh, "S2");
        assert.equal(fresh.lead, R.h3Lead("S2"));
    },
    "H3: a speaker an earlier shot or action introduced is not asked for again, and a cut to a picture is one"() {
        const scene = (first, third) => R.readH3(`[Shot 1] ${first} [Shot 2] At 00:02.000, the camera cuts to ${third}\n\noverall_soundscape: Steps.`);
        const check = (first, third) => R.checkH3(scene(first, third), 6000, "").join("\n");
        assert.doesNotMatch(check("A tall woman with a red glove (S1).", "a dog. The speaker (S1) says: <d>[English] Hi.</d>"), /Say who/);
        assert.match(check("A tall woman with a red glove.", "a dog. The speaker (S1) says: <d>[English] Hi.</d>"), /Say who S1 is/);
        // introduced only after the line
        assert.match(check("The speaker (S1) says: <d>[English] Hi.</d>", "a tall woman (S1)."), /Say who S1 is/);
        assert.match(check("A tall woman (S1).", "a dog. The speaker (S2) says: <d>[English] Hi.</d>"), /Say who S2 is/);
        // the fencing scene: its third shot shows the woman in the words before her line
        const closeUp = "a close-up of the woman as a green light flashes on her; she lifts her mask, her face sweaty and smiling, and says, out of breath: <d>[English] That one was mine!</d>";
        assert.equal(check("A tall woman (S1).", closeUp), "");
        assert.match(check("A tall woman (S1).", "the woman (S1) says: <d>[English] Hi.</d>"), /Shot 2 starts with "the camera cuts to"/);
        assert.match(check("A tall woman (S1).", "the camera pans left."), /Shot 2 starts with "the camera cuts to"/);
    },
    "H3: undo brings back a deleted shot or part, where the clip's length is now"() {
        const history = R.createHistory();
        const st = {model: R.readH3("[Shot 1] A dog runs. The camera pans left. [Shot 2] At 00:04.000, the camera cuts to a cat; it sleeps."), duration: 8000, selected: 1, part: -1, extra: "", seenExtra: ""};
        const text = () => R.buildH3(st.model).split("\n")[0], whole = text();
        history.remember(R.saveH3(st));
        R.deleteH3(st.model, 1);
        Object.assign(st, {selected: 0});
        const without = text();
        assert.doesNotMatch(without, /cat/);
        history.remember(R.saveH3(st));
        st.model.shots[0].parts.splice(1, 1);
        R.tidyH3(st.model.shots[0], 0);
        assert.doesNotMatch(text(), /pans/);
        R.restoreH3(st, history.undo(R.saveH3(st)));
        assert.equal(text(), without);
        R.restoreH3(st, history.undo(R.saveH3(st)));
        assert.deepEqual([text(), st.selected, history.canUndo], [whole, 1, false]);
        R.restoreH3(st, history.redo(R.saveH3(st)));
        assert.equal(text(), without);
        // Frames changed in between: the shot comes back with its share of the clip
        st.duration = 4000;
        R.restoreH3(st, history.undo(R.saveH3(st)));
        assert.equal(st.model.shots[1].start, 2000);
        // what is restored is a copy: a later change does not reach the step it came from
        const saved = R.saveH3(st);
        R.restoreH3(st, saved);
        R.deleteH3(st.model, 0);
        assert.equal(saved.model.shots.length, 2);
    },
    "H3: Auto opens the timeline for its video models, not for the ones that make still pictures"() {
        for (const ckpt of ["MiniMax H3\\minimax_h3_fl2va_pruned_int8_convrot.safetensors", "minimax_h3_fl2va_pruned-Q4_K.gguf", "fastvideo_fasth3_8step_v2_pruned_int8_convrot.safetensors",
            "minimax_h3_ref2va_pruned_w4a8_mixed.safetensors", "MiniMax-H3-FL2VA-Acc-8Step_pruned_comfy.safetensors"]) {
            assert.equal(R.resolveFormat("auto", "", ckpt), "h3", ckpt);
            assert.equal(R.resolveFormat("auto", "h3", ckpt), "h3", ckpt);
        }
        for (const ckpt of ["minimax_h3_image_pruned_w4a8.safetensors", "MiniMax-H3-Image.safetensors", "P-H3-Image_int8.safetensors", "p_h3_image.safetensors", "ph3.safetensors"]) {
            for (const preset of ["", "h3", "ph3", "h3i"]) assert.equal(R.resolveFormat("auto", preset, ckpt), "none", `${preset} ${ckpt}`);
        }
        assert.equal(R.resolveFormat("auto", R.presetArch("MiniMax H3", {"MiniMax H3": "h3", "P-H3-Image": "ph3"}), "my_video.safetensors"), "h3");
        for (const preset of ["ph3", "h3i"]) assert.equal(R.resolveFormat("auto", preset, "my_stills.safetensors"), "none");
        assert.equal(R.resolveFormat("auto", "", "graph3d_xl.safetensors"), "none");
        assert.equal(R.resolveFormat("auto", "", "minimax_music_3.safetensors"), "none");
        assert.equal(R.resolveFormat("h3", "moss", ""), "h3");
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
