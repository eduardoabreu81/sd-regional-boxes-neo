// Regional Boxes for Forge Neo
// Draw boxes on a frame shaped like the picture, and hand them to the model in the format it was trained on:
//
//   Coordinates (FLUX 3 Image Klein): a JSON list at the end of the prompt (Black Forest Labs' bounding box guide)
//     layout:    {"id", "bbox": [top, left, bottom, right], "desc"}
//     box edit:  {"id", "from": "target" | "ref_image_N", "src_bbox", "tgt_bbox" (null removes), "desc"}
//   Marks on image (Qwen-Image 2.1): the boxes drawn in named colors into the picture it edits: the img2img input on
//   Forge Neo, the first of the "Reference images" on reForge
//     (scripts/regional_boxes.py), and a note per box in the prompt: "Inside the red box: ...".
//   Layout JSON (MOSS-Image): the whole prompt becomes OpenMOSS's layout, the prompt's text as the scene caption
//     {"summary", "items": [{"label", "caption", "text", "bbox"}]}, boxes in pixels from the picture's center.
//   Figma-style layers (Ming-Image 0.2 Design): the whole prompt becomes Ming-Image's structured caption,
//     {"canvas_settings", "layers": [{"description", "coordinates", "hierarchy_and_relation", "color_specs"}]}, the
//     boxes from the background to the front, each one's center and size as shares of the picture.
//   World-state caption (PAN 2): the whole prompt becomes PAN 2's JSON description of a clip; instead of the frame,
//     a timeline of events, camera moves and the actions of each subject.
//   Caption of a clip (MAGI-2): the whole prompt becomes Sand AI's JSON caption, global_layer and dynamic_layer; instead
//     of the frame, a timeline of shots where everyone in the picture has a line for what they do.
//
// Only these models: the others tested (Krea 2, Anima) do not follow boxes in any of these forms.
//
// Boxes are on a 0-1000 grid of the picture. The pure functions at the top are shared with the tests
// (tests/js/regional_boxes_test.js).

(function () {
    "use strict";

    const KINDS = {
        place: "place",       // layout: where it goes in a new picture
        add: "add",           // box edit: something new, at tgt_bbox
        ref: "ref",           // box edit: from a reference, src_bbox -> tgt_bbox (move, keep, replace)
        remove: "remove",     // box edit: from a reference, src_bbox -> gone
    };
    const FORMATS = {auto: "auto", coords: "coords", marks: "marks", moss: "moss", ming: "ming", ideogram: "ideogram", pan2: "pan2", h3: "h3", magi2: "magi2", none: "none"};
    // the same names and order as PALETTE in lib_regional_boxes/marks.py: the note names the color the box is drawn in
    const PALETTE = [
        ["red", "#ff0000"], ["blue", "#0050ff"], ["green", "#00b400"], ["yellow", "#ffd400"],
        ["magenta", "#ff00ff"], ["orange", "#ff8000"], ["cyan", "#00d0ff"], ["purple", "#8000ff"],
    ];
    const NOTES_BLOCK = /Inside the [a-z]+ box:[\s\S]*?Keep everything else exactly as it is\./;

    function clamp(v) {
        return Math.max(0, Math.min(1000, Math.round(v)));
    }

    function normBox(box) {
        if (!box) return null;
        const [a, b, c, d] = box.map(clamp);
        return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
    }

    // ---- JSON that sd-dynamic-prompts went through ----
    // It reads every {...} in the prompt as a choice of one and drops the braces, so a layout reaches the model, and
    // the prompt Forge saves, as "summary":"canvas":"single",...,"items":["label":...,"bbox":[...],"label":...],...
    // The keys are still there to put the braces back: in a list, the list's first key starting again (or a key seen
    // twice) begins the next object; a key with another key right after it opens an object of its own.

    const NESTED = {};

    // a reader of stripped JSON at text[at]: pairs() reads "key": value pairs until something else comes (a value is
    // NESTED where an object begins), list() a [ ... ] list, end() where it got to. Both throw on anything malformed
    function strippedReader(text, at) {
        let i = at;
        const fail = () => { throw new Error("not stripped JSON"); };
        const space = () => { while (i < text.length && /\s/.test(text[i])) i++; };
        const string = () => {
            const start = i++;
            while (i < text.length) {
                if (text[i] === "\\") i += 2;
                else if (text[i++] === '"') return JSON.parse(text.slice(start, i));
            }
            return fail();
        };
        const isKey = () => {
            if (text[i] !== '"') return false;
            const from = i;
            try {
                string();
                space();
                return text[i] === ":";
            } catch (e) {
                return false;
            } finally {
                i = from;
            }
        };
        function pairs() {
            const out = [];
            for (;;) {
                space();
                while (text[i] === ",") { i++; space(); }
                if (!isKey()) return out;
                const key = string();
                space();
                i++;
                space();
                out.push([key, isKey() ? NESTED : value()]);
            }
        }
        function value() {
            if (text[i] === '"') return string();
            if (text[i] === "[") return list();
            const m = /^(?:true|false|null|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(text.slice(i));
            if (!m) fail();
            i += m[0].length;
            return JSON.parse(m[0]);
        }
        function list() {
            if (text[i] !== "[") fail();
            i++;
            space();
            const out = [];
            if (isKey()) {
                let item = null, first = null;
                for (const [key, v] of pairs()) {
                    if (first === null) first = key;
                    if (!item || key === first || key in item) out.push(item = {});
                    item[key] = v;
                }
            } else {
                for (;;) {
                    space();
                    if (text[i] === ",") { i++; continue; }
                    if (text[i] === "]" || i >= text.length) break;
                    out.push(value());
                }
            }
            space();
            if (text[i] !== "]") fail();
            i++;
            return out;
        }
        return {pairs, list, end: () => i};
    }

    // ---- Coordinates (FLUX 3) ----

    function elementJson(el) {
        const id = String(el.id || "").trim();
        const desc = String(el.desc || "").trim();
        if (el.kind === KINDS.place) return {id, bbox: normBox(el.tgt), desc};
        const from = el.kind === KINDS.add ? "target" : `ref_image_${el.ref || 0}`;
        const src = el.kind === KINDS.add ? null : normBox(el.src);
        const tgt = el.kind === KINDS.remove ? null : normBox(el.tgt);
        return {id, from, src_bbox: src, tgt_bbox: tgt, desc};
    }

    function isComplete(el) {
        if (!String(el.id || "").trim()) return false;
        if (el.kind === KINDS.place || el.kind === KINDS.add) return !!el.tgt;
        if (el.kind === KINDS.remove) return !!el.src;
        return !!el.src && !!el.tgt;
    }

    // Black Forest Labs' own style: {"id": "obj_1", "bbox": [80, 60, 480, 380], "desc": "..."}
    function formatValue(v) {
        if (Array.isArray(v)) return `[${v.join(", ")}]`;
        return JSON.stringify(v);
    }

    function buildLayout(elements) {
        const items = elements.filter(isComplete).map(elementJson);
        if (!items.length) return "";
        return `[${items.map((o) => `{${Object.entries(o).map(([k, v]) => `${JSON.stringify(k)}: ${formatValue(v)}`).join(", ")}}`).join(", ")}]`;
    }

    // the [ ... ] span of a layout list in the prompt (intact, or with the braces sd-dynamic-prompts strips)
    function findLayoutSpan(text) {
        const re = /\[\s*\{?\s*"id"\s*:/g;
        let match, last = null;
        while ((match = re.exec(text)) !== null) last = match.index;
        if (last === null) return null;
        let depth = 0, inString = false, escaped = false;
        for (let i = last; i < text.length; i++) {
            const c = text[i];
            if (inString) {
                if (escaped) escaped = false;
                else if (c === "\\") escaped = true;
                else if (c === '"') inString = false;
            } else if (c === '"') inString = true;
            else if (c === "[") depth++;
            else if (c === "]" && --depth === 0) return [last, i + 1];
        }
        return null;
    }

    function replaceSpan(prompt, span, text) {
        if (span) {
            const before = prompt.slice(0, span[0]).replace(/\s+$/, "");
            const after = prompt.slice(span[1]);
            return text ? `${before}${before ? " " : ""}${text}${after}` : `${before}${after}`;
        }
        if (!text) return prompt;
        return prompt.replace(/\s+$/, "") + (prompt.trim() ? " " : "") + text;
    }

    function writeLayout(prompt, json) {
        return replaceSpan(prompt, findLayoutSpan(prompt), json);
    }

    function readLayout(prompt) {
        const span = findLayoutSpan(prompt);
        if (!span) return [];
        let list;
        try {
            list = JSON.parse(prompt.slice(span[0], span[1]));
        } catch (e) {
            try {
                list = strippedReader(prompt, span[0]).list();
            } catch (e2) {
                return [];
            }
        }
        return list.filter((o) => o && typeof o === "object").map((o, i) => {
            const base = {id: o.id, desc: o.desc || "", color: i % PALETTE.length, ref: 0, src: null, tgt: null};
            if ("bbox" in o) return {...base, kind: KINDS.place, tgt: o.bbox};
            const from = String(o.from || "target");
            if (from === "target") return {...base, kind: KINDS.add, tgt: o.tgt_bbox};
            const ref = parseInt(from.replace("ref_image_", ""), 10) || 0;
            return {...base, kind: o.tgt_bbox ? KINDS.ref : KINDS.remove, tgt: o.tgt_bbox || null, src: o.src_bbox || null, ref};
        });
    }

    // ---- Marks on image (Qwen-Image 2.1) ----

    function colorName(el) {
        return PALETTE[(el.color || 0) % PALETTE.length][0];
    }

    function isMarked(el) {
        return !!el.tgt && !!String(el.desc || "").trim();
    }

    // the boxes drawn as marks: the described ones, one per color. The palette has 8 colors: a box sharing one with an
    // earlier box (more than 8, from another format or read from a prompt) is left out, or "Inside the red box" would
    // name two boxes
    function marksOf(elements) {
        const seen = new Set();
        return elements.filter((e) => {
            if (!isMarked(e) || seen.has(colorName(e))) return false;
            seen.add(colorName(e));
            return true;
        });
    }

    function joinNames(names) {
        if (names.length < 2) return names.join("");
        return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
    }

    // "Inside the red box: add a beanie. ... Remove the red and blue box outlines from the image. Keep ..."
    function buildNotes(elements) {
        const marked = marksOf(elements);
        if (!marked.length) return "";
        const notes = marked.map((e) => `Inside the ${colorName(e)} box: ${String(e.desc).trim().replace(/[.\s]+$/, "")}.`);
        const names = [...new Set(marked.map(colorName))];
        const outline = names.length > 1 ? "box outlines" : "box outline";
        return `${notes.join(" ")} Remove the ${joinNames(names)} ${outline} from the image. Keep everything else exactly as it is.`;
    }

    function writeNotes(prompt, notes) {
        const match = NOTES_BLOCK.exec(prompt);
        return replaceSpan(prompt, match ? [match.index, match.index + match[0].length] : null, notes);
    }

    function marksPayload(elements, draw) {
        return JSON.stringify({
            format: FORMATS.marks,
            draw: !!draw,
            boxes: marksOf(elements).map((e) => ({color: colorName(e), bbox: normBox(e.tgt)})),
        });
    }

    // ---- Layout JSON (MOSS-Image) ----
    // The whole prompt becomes OpenMOSS's layout: {"summary": {"meta", "canvas", "caption"}, "items": [{"label", "caption",
    // "text", "bbox"}], "bbox_coord_space": "abs_centralized", "bbox_format": "yxyx"}, with boxes in pixels from the
    // center of the picture. The conversion is the one of OpenMOSS's own compile_prompt.py (moss-image-prompt-enhancer
    // skill): top and left floored, bottom and right ceiled, then the center subtracted; compact JSON on one line.

    const MOSS_LABELS = ["object", "character", "text"];
    const MOSS_CANVASES = ["single", "multi_panel", "collage"];

    function edge(v, round) {
        return round(Number(v.toFixed(9)));
    }

    // normBox without the rounding: a layout read from the prompt keeps its exact pixels through Read and Write
    function exactBox(box) {
        const [a, b, c, d] = box.map((v) => Math.max(0, Math.min(1000, Number(v))));
        return [Math.min(a, c), Math.min(b, d), Math.max(a, c), Math.max(b, d)];
    }

    // 0-1000 grid [top, left, bottom, right] -> [y_min, x_min, y_max, x_max] in pixels from the center of a w x h picture
    function mossBox(box, w, h) {
        const [t, l, b, r] = exactBox(box);
        const cy = Math.floor(h / 2), cx = Math.floor(w / 2);
        return [edge(t * h / 1000, Math.floor) - cy, edge(l * w / 1000, Math.floor) - cx,
            edge(b * h / 1000, Math.ceil) - cy, edge(r * w / 1000, Math.ceil) - cx];
    }

    function gridBox(bbox, w, h) {
        const cy = Math.floor(h / 2), cx = Math.floor(w / 2);
        const [y1, x1, y2, x2] = bbox.map(Number);
        return exactBox([(y1 + cy) / h * 1000, (x1 + cx) / w * 1000, (y2 + cy) / h * 1000, (x2 + cx) / w * 1000]);
    }

    function mossLabel(el) {
        return MOSS_LABELS.includes(el.label) ? el.label : "object";
    }

    // the box's tag on the frame: its number and what it holds (a text box's words, else its caption without its LoRA
    // tags), shortened; only its label while it holds nothing yet. Shown only: the layout has no name for an item
    function mossTag(el, i) {
        const words = String((mossLabel(el) === "text" && String(el.text || "").trim()) || splitTags(el.desc).text).replace(/\s+/g, " ").trim();
        const shown = words.length > 24 ? `${words.slice(0, 23).trimEnd()}…` : words;
        return `${i + 1} ${shown || mossLabel(el)}`;
    }

    // a caption that is only a LoRA tag says nothing of how the box looks
    function isMossComplete(el) {
        if (!el.tgt || !splitTags(el.desc).text) return false;
        return mossLabel(el) !== "text" || !!String(el.text || "").trim();
    }

    // the fields of a layout item the panel edits; any other one (a palette, from MOSS Layout or a hand-written layout)
    // is kept as it was read and written back, so Read then Write loses nothing
    const MOSS_ITEM_KEYS = ["label", "caption", "text", "tags", "bbox"];
    const MOSS_SUMMARY_KEYS = ["meta", "canvas", "caption"];

    // a box's tags (the item's "tags", keywords MOSS-Image follows closely): trimmed, without blanks or repeats
    function mossTags(list) {
        const seen = new Set();
        return (Array.isArray(list) ? list : []).map((t) => String(t).trim()).filter((t) => {
            const key = t.toLowerCase();
            if (!t || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    function mossItem(el, w, h) {
        const label = mossLabel(el);
        const item = {label, caption: String(el.desc).trim()};
        if (label === "text") item.text = String(el.text);
        const tags = mossTags(el.tags);
        if (tags.length) item.tags = tags;
        for (const [k, v] of Object.entries(el.keep || {})) if (!MOSS_ITEM_KEYS.includes(k)) item[k] = v;
        item.bbox = mossBox(el.tgt, w, h);
        return item;
    }

    // Forge's extra network tags (<lora:name:1>) stay out of the layout, after it, where Forge still finds them
    const NETWORK_TAG = /<[a-z_]+:[^<>]+>/gi;

    function splitTags(prompt) {
        const text = String(prompt || "");
        return {text: text.replace(NETWORK_TAG, "").replace(/[ 	]{2,}/g, " ").trim(), tags: text.match(NETWORK_TAG) || []};
    }

    // a tag as what it does: <lora:a:1>, <lora:a:1.0> and <lora:a> are one LoRA at one weight, and Forge would apply each
    function tagKey(tag) {
        const [, , ...args] = String(tag).slice(1, -1).split(":").map((s) => s.trim());
        const number = (s) => (s !== "" && Number.isFinite(Number(s)) ? String(Number(s)) : s);
        return [networkName(tag), ...(args.length ? args.map(number) : ["1"])].join(":");
    }

    // a tag's network, whatever its weight
    function networkName(tag) {
        const [type, name] = String(tag).slice(1, -1).split(":").map((s) => s.trim());
        return `${type.toLowerCase()}:${name}`;
    }

    // whether text holds the tag, however its weight is written; and whether it holds its network at any weight
    function hasTag(text, tag) {
        return splitTags(text).tags.some((t) => tagKey(t) === tagKey(tag));
    }

    function namesNetwork(text, tag) {
        return splitTags(text).tags.some((t) => networkName(t) === networkName(tag));
    }

    // the prompt's tags a Write keeps after the Additional prompt (extra): the ones it lacks because they came to the
    // prompt after it was last read (a LoRA added from Forge's tab). One it held then (seen) and lacks now was taken out
    function tagsToKeep(tags, extra, seen) {
        return tags.filter((tag) => !namesNetwork(extra, tag) && !namesNetwork(seen, tag));
    }

    function uniqueTags(tags) {
        const keys = tags.map(tagKey);
        return tags.filter((t, i) => keys.indexOf(keys[i]) === i);
    }

    // splitTags for a prompt that holds a layout: a tag inside one of its strings (a box's caption) is the box's own and
    // stays there, where Forge still finds it; only the tags around the layout are taken out
    function splitOuterTags(prompt) {
        const text = String(prompt || "");
        const tag = new RegExp(NETWORK_TAG.source, "iy");
        let out = "", inString = false, escaped = false;
        const tags = [];
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (inString) {
                if (escaped) escaped = false;
                else if (c === "\\") escaped = true;
                else if (c === '"') inString = false;
            } else if (c === '"') inString = true;
            else if (c === "<") {
                tag.lastIndex = i;
                const m = tag.exec(text);
                if (m) {
                    tags.push(m[0]);
                    i += m[0].length - 1;
                    continue;
                }
            }
            out += c;
        }
        return {text: out.replace(/[ 	]{2,}/g, " ").trim(), tags};
    }

    function isLayout(o) {
        return !!o && typeof o === "object" && Array.isArray(o.items) && !!o.summary && typeof o.summary === "object" && !Array.isArray(o.summary);
    }

    // where the JSON object at the start of text ends, strings skipped; -1 when it never closes
    function objectEnd(text) {
        let depth = 0, inString = false, escaped = false;
        for (let i = 0; i < text.length; i++) {
            const c = text[i];
            if (inString) {
                if (escaped) escaped = false;
                else if (c === "\\") escaped = true;
                else if (c === '"') inString = false;
            } else if (c === '"') inString = true;
            else if (c === "{") depth++;
            else if (c === "}" && --depth === 0) return i + 1;
        }
        return -1;
    }

    const MOSS_ROOT_KEYS = ["summary", "items", "bbox_coord_space", "bbox_format"];

    // the prompt split into its layout (null when it holds none), the words after the layout and Forge's tags. The layout
    // may be intact, have lost its braces to sd-dynamic-prompts (stripped), or have its parentheses escaped as \( \) for
    // Forge's emphasis, the way Forge's own JSON Builder writes it
    function mossParts(prompt) {
        const found = findMoss(splitOuterTags(prompt));
        return found.layout ? found : {layout: null, stripped: false, tags: splitTags(prompt).tags, rest: ""};
    }

    function findMoss({text, tags}) {
        // a tag repeated after the layout, or already in one of its captions, is there once
        const outer = uniqueTags(tags);
        const parts = (layout, end, stripped) => ({layout, stripped,
            tags: layout ? outer.filter((t) => !hasTag(text.slice(0, end), t)) : outer,
            rest: layout ? text.slice(end).replace(/^[\s,]+|[\s,]+$/g, "").replace(/\s*,[\s,]*/g, ", ") : ""});
        if (text.startsWith("{")) {
            const end = objectEnd(text);
            try {
                const o = JSON.parse(text.slice(0, end).replace(/(?<!\\)((?:\\\\)*)\\([()])/g, "$1$2"));
                if (end > 0 && isLayout(o)) return parts(o, end, false);
            } catch (e) {
                // not JSON: the prompt is a plain scene
            }
        } else if (/^"(summary|items)"\s*:/.test(text)) {
            const found = readStripped(text, MOSS_ROOT_KEYS);
            if (found && isLayout(found.layout)) return parts(found.layout, found.end, true);
        }
        return parts(null, 0, false);
    }

    // a JSON object at the start of text that lost its braces: a nested object's keys follow its own key until one of
    // rootKeys closes it again. {layout, end}, or null when it is not stripped JSON
    function readStripped(text, rootKeys) {
        try {
            const reader = strippedReader(text, 0);
            const layout = {};
            let into = layout;
            for (const [key, v] of reader.pairs()) {
                if (v === NESTED) into = layout[key] = {};
                else if (rootKeys.includes(key)) (into = layout)[key] = v;
                else into[key] = v;
            }
            return {layout, end: reader.end()};
        } catch (e) {
            // a scene that only starts like a layout
            return null;
        }
    }

    // whether the prompt holds a layout, of either format, that has lost its braces
    function layoutStripped(prompt) {
        if (mossParts(prompt).stripped || mingParts(prompt).stripped || ideogramParts(prompt).stripped) return true;
        const span = findLayoutSpan(prompt);
        if (!span) return false;
        try {
            JSON.parse(prompt.slice(span[0], span[1]));
            return false;
        } catch (e) {
            try {
                return strippedReader(prompt, span[0]).list().length > 0;
            } catch (e2) {
                return false;
            }
        }
    }

    // the layout the prompt holds, or null when the prompt is not one
    function parseMoss(prompt) {
        return mossParts(prompt).layout;
    }

    // the layout as the prompt holds it, then the words that came after it and Forge's tags
    // A tag a box's caption already holds is not written again after it: Forge would load that LoRA once more
    function joinMoss(json, parts) {
        const inside = (t) => hasTag(json, t);
        const rest = String(parts.rest || "").replace(NETWORK_TAG, (t) => (inside(t) ? "" : t)).replace(/[ 	]{2,}/g, " ").trim();
        const tags = uniqueTags(parts.tags).filter((t) => !inside(t) && !namesNetwork(rest, t));
        return [json, rest, tags.join(" ")].filter(Boolean).join(" ");
    }

    // the description of the whole picture a Write leaves in the prompt (MOSS's and Ideogram's Scene, Ming's Style), from
    // the panel's field, the prompt's own words (text, when it holds no layout) and the description of the layout there
    // (before). Whatever was changed last wins: options.typed says the field was, and then an emptied field means no
    // description. options.own says the prompt's words are what the panel itself left there, not a scene typed since
    function wholeScene(field, options, layout, text, before) {
        const {typed, own} = options || {};
        const value = String(field || "").trim();
        if (typed) return value || (layout || own ? "" : text);
        return (!layout && !own && text) || value || (layout ? before : "");
    }

    // a Write without boxes: a layout turns back into its scene, and so do the panel's own words once the field changed;
    // a prompt typed by hand stays as it is unless a scene was typed in the panel after it
    function writesScene(field, options, layout) {
        const {typed, own} = options || {};
        return !!layout || (!!typed && (!!own || !!String(field || "").trim()));
    }

    // the prompt's words when it holds none of the layouts that have a description of the whole picture, else ""
    function plainScene(prompt) {
        return parseMoss(prompt) || parseMing(prompt) || parseIdeogram(prompt) ? "" : splitTags(prompt).text;
    }

    // the scene caption: the summary's when the prompt already is a layout, else the prompt itself
    function mossCaption(prompt) {
        const current = parseMoss(prompt);
        return current ? String(current.summary.caption || "").trim() : splitTags(prompt).text;
    }

    function parseMeta(text) {
        return String(text || "").split(",").map((s) => s.trim()).filter(Boolean);
    }

    // what follows the layout in the prompt: the words after it, then Forge's tags (the panel's Additional prompt)
    function mossExtra(prompt) {
        const parts = mossParts(prompt);
        return [parts.rest, parts.tags.join(" ")].filter(Boolean).join(" ");
    }

    // the prompt with the boxes as a layout; without boxes, a layout turns back into its caption.
    // options.caption is the panel's Scene, weighed against the prompt's by wholeScene (options.typed, options.own);
    // options.metaTyped: Meta was typed into, so an empty one takes the layout's out. options.extra, when given, replaces what follows the layout; a Forge tag the prompt has
    // and it lacks (one added from the LoRA tab since) is kept after it
    function writeMoss(prompt, elements, w, h, options) {
        const parts = mossParts(prompt);
        const current = parts.layout;
        const field = options && options.caption;
        const caption = wholeScene(field, options, current, splitTags(prompt).text, mossCaption(prompt));
        if (options && typeof options.extra === "string") {
            const extra = options.extra.trim();
            const missing = tagsToKeep(parts.tags, extra, options.seenExtra);
            Object.assign(parts, {rest: extra, tags: missing});
        }
        const items = elements.filter(isMossComplete).map((e) => mossItem(e, w, h));
        if (!items.length) return writesScene(field, options, current) ? joinMoss(caption, parts) : prompt;
        const before = current ? current.summary : {};
        const meta = options && options.meta && (options.meta.length || options.metaTyped) ? options.meta : before.meta;
        const summary = {};
        if (Array.isArray(meta) && meta.length) summary.meta = meta;
        summary.canvas = MOSS_CANVASES.includes(options && options.canvas) ? options.canvas : before.canvas || "single";
        summary.caption = caption;
        // the summary's other fields (its palette...) stay as they were
        for (const [k, v] of Object.entries(before)) if (!MOSS_SUMMARY_KEYS.includes(k)) summary[k] = v;
        return joinMoss(JSON.stringify({summary, items, bbox_coord_space: "abs_centralized", bbox_format: "yxyx"}), parts);
    }

    // the panel's elements, meta and canvas from a layout in the prompt, on a w x h picture; null when there is none
    function readMoss(prompt, w, h) {
        const layout = parseMoss(prompt);
        if (!layout) return null;
        const elements = layout.items.filter((o) => o && typeof o === "object" && Array.isArray(o.bbox) && o.bbox.length === 4)
            .map((o, i) => {
                const keep = Object.fromEntries(Object.entries(o).filter(([k]) => !MOSS_ITEM_KEYS.includes(k)));
                return {id: `obj_${i + 1}`, kind: KINDS.place, label: MOSS_LABELS.includes(o.label) ? o.label : "object",
                    desc: String(o.caption || ""), text: o.text === undefined ? "" : String(o.text), tags: mossTags(o.tags),
                    ...(Object.keys(keep).length ? {keep} : {}), tgt: gridBox(o.bbox, w, h), src: null, ref: 0, color: i % PALETTE.length};
            });
        const meta = Array.isArray(layout.summary.meta) ? layout.summary.meta.join(", ") : "";
        return {elements, meta, canvas: MOSS_CANVASES.includes(layout.summary.canvas) ? layout.summary.canvas : "single"};
    }

    // whether a layout's boxes go past a w x h picture (written for another size)
    function mossOutOfBounds(prompt, w, h) {
        const layout = parseMoss(prompt);
        if (!layout) return false;
        const cy = Math.floor(h / 2), cx = Math.floor(w / 2);
        return layout.items.some((o) => Array.isArray(o && o.bbox) && o.bbox.length === 4 &&
            (o.bbox[0] < -cy || o.bbox[1] < -cx || o.bbox[2] > h - cy || o.bbox[3] > w - cx));
    }

    // the layout with the panel's boxes moved to a to = [w, h] picture, or null when its boxes are not the ones the panel
    // wrote for from = [w, h] (edited by hand, or another layout): the boxes are recomputed from the panel's own, so going
    // back and forth between sizes never drifts, and anything else in the layout (captions, words) is kept as it is
    function rescaleMoss(prompt, elements, from, to) {
        const parts = mossParts(prompt);
        const layout = parts.layout;
        const done = elements.filter(isMossComplete);
        if (!layout || done.length !== layout.items.length) return null;
        const ours = layout.items.every((o, i) => Array.isArray(o && o.bbox) &&
            JSON.stringify(o.bbox) === JSON.stringify(mossBox(done[i].tgt, from[0], from[1])));
        if (!ours) return null;
        layout.items.forEach((o, i) => { o.bbox = mossBox(done[i].tgt, to[0], to[1]); });
        return joinMoss(JSON.stringify(layout), parts);
    }

    // ---- Figma-style layers (Ming-Image 0.2 Design) ----
    // The whole prompt becomes Ming-Image's structured caption (its README and assets/t2i_rewriter_system_prompt.txt):
    //   {"canvas_settings": {"aspect_ratio", "ambient_lighting", "image_style"},
    //    "layers": [{"description", "coordinates", "hierarchy_and_relation", "color_specs": ["#RRGGBB", ...]}]}
    // Layers go from the background to the topmost overlay: the order of the boxes is their stacking order. coordinates is
    // one string, "cx: 0.500, cy: 0.500, w: 1.000, h: 1.000": the box's center and size as shares of the picture, so the
    // boxes do not depend on its size; only aspect_ratio does ("1:1, 2048 × 2048 px", as upstream's example). Written
    // indented the way upstream's example prompt is (assets/t2i_four_seasons_cabin_prompt.json), lists of colors on
    // one line. Forge's tags stay out of the JSON, after it, as with MOSS-Image.

    const MING_ROOT_KEYS = ["canvas_settings", "layers"];
    const MING_CANVAS_KEYS = ["aspect_ratio", "ambient_lighting", "image_style"];
    // the fields of a layer the panel edits; any other one is kept as it was read and written back
    const MING_LAYER_KEYS = ["description", "coordinates", "hierarchy_and_relation", "color_specs"];
    const MING_ASPECT = /^\s*\d+\s*:\s*\d+\s*,\s*\d+\s*[×x]\s*\d+\s*px\s*$/i;

    function gcd(a, b) {
        return b ? gcd(b, a % b) : a;
    }

    // "16:9, 1920 × 1080 px"
    function mingAspect(w, h) {
        const W = Math.round(w), H = Math.round(h), g = gcd(W, H) || 1;
        return `${W / g}:${H / g}, ${W} × ${H} px`;
    }

    function thousandths(n) {
        return (n / 1000).toFixed(3);
    }

    // 0-1000 grid [top, left, bottom, right] -> "cx: ..., cy: ..., w: ..., h: ...", in whole thousandths; the center is
    // kept where the rounded box still lies inside the picture
    function mingCoords(box) {
        const [t, l, b, r] = exactBox(box);
        const w = Math.round(r - l), h = Math.round(b - t);
        const fit = (c, size) => Math.max(Math.ceil(size / 2), Math.min(1000 - Math.ceil(size / 2), Math.round(c)));
        return `cx: ${thousandths(fit((l + r) / 2, w))}, cy: ${thousandths(fit((t + b) / 2, h))}, w: ${thousandths(w)}, h: ${thousandths(h)}`;
    }

    // a layer's coordinates (the string, or an object with cx, cy, w and h) -> the 0-1000 grid box; null when unreadable
    function parseMingCoords(value) {
        const found = {};
        if (value && typeof value === "object" && !Array.isArray(value)) {
            for (const k of ["cx", "cy", "w", "h"]) if (Number.isFinite(Number(value[k]))) found[k] = Number(value[k]);
        } else {
            const re = /\b(cx|cy|w|h)\s*[:=]\s*(-?\d*\.?\d+(?:[eE][+-]?\d+)?)/g;
            let m;
            while ((m = re.exec(String(value || ""))) !== null) if (!(m[1] in found)) found[m[1]] = Number(m[2]);
        }
        if (!["cx", "cy", "w", "h"].every((k) => Number.isFinite(found[k]))) return null;
        const {cx, cy, w, h} = found;
        // to a millionth of the grid: 0.2 + 0.1 is 0.30000000000000004 in floating point
        const grid = (v) => Math.round(v * 1e9) / 1e6;
        const box = exactBox([grid(cy - h / 2), grid(cx - w / 2), grid(cy + h / 2), grid(cx + w / 2)]);
        return box[2] > box[0] && box[3] > box[1] ? box : null;
    }

    // "#a9c7d2", "a9c7d2" or "#abc" -> "#A9C7D2"; null for anything that is not a hex color
    function mingHex(value) {
        const m = /^\s*#?([0-9a-f]{3}|[0-9a-f]{6})\s*$/i.exec(String(value || ""));
        if (!m) return null;
        const hex = m[1].length === 3 ? m[1].replace(/./g, "$&$&") : m[1];
        return `#${hex.toUpperCase()}`;
    }

    // a layer's colors: hex ones as #RRGGBB, any other word kept as written (a hand-written layout may name a color);
    // without blanks or repeats
    function mingColors(list) {
        const seen = new Set();
        return (Array.isArray(list) ? list : []).map((c) => mingHex(c) || String(c).trim()).filter((c) => {
            const key = c.toLowerCase();
            if (!c || seen.has(key)) return false;
            seen.add(key);
            return true;
        });
    }

    // "#A9C7D2, #D8E4DE" or "#a9c7d2 #d8e4de" as typed -> the list
    function parseColorList(text) {
        return mingColors(String(text || "").split(/[\s,;]+/));
    }

    function isMingComplete(el) {
        return !!el.tgt && !!splitTags(el.desc).text;
    }

    // the box's tag on the frame: its number in the stack and the start of its description
    function mingTag(el, i) {
        const words = splitTags(el.desc).text.replace(/\s+/g, " ").trim();
        const shown = words.length > 24 ? `${words.slice(0, 23).trimEnd()}…` : words;
        return `${i + 1} ${shown || "layer"}`;
    }

    // the coordinates as read, while the box is still where they put it: Read then Write keeps "h: 1" as "h: 1"
    function mingLayer(el) {
        const coords = el.coords && JSON.stringify(exactBox(el.coords.box)) === JSON.stringify(exactBox(el.tgt))
            ? el.coords.value : mingCoords(el.tgt);
        const layer = {description: String(el.desc).trim(), coordinates: coords,
            hierarchy_and_relation: String(el.relation || "").trim(), color_specs: mingColors(el.colors)};
        for (const [k, v] of Object.entries(el.keep || {})) if (!MING_LAYER_KEYS.includes(k)) layer[k] = v;
        return layer;
    }

    // JSON indented by two spaces, a list of plain values on one line: upstream's example prompt, byte for byte
    function mingStringify(value, indent = "") {
        const inner = `${indent}  `;
        if (Array.isArray(value)) {
            if (value.every((v) => v === null || typeof v !== "object")) return `[${value.map((v) => JSON.stringify(v)).join(", ")}]`;
            return `[\n${value.map((v) => inner + mingStringify(v, inner)).join(",\n")}\n${indent}]`;
        }
        if (value && typeof value === "object") {
            const entries = Object.entries(value);
            if (!entries.length) return "{}";
            return `{\n${entries.map(([k, v]) => `${inner}${JSON.stringify(k)}: ${mingStringify(v, inner)}`).join(",\n")}\n${indent}}`;
        }
        return JSON.stringify(value);
    }

    function isMing(o) {
        if (!o || typeof o !== "object" || Array.isArray(o) || !Array.isArray(o.layers)) return false;
        if (!o.layers.every((l) => l && typeof l === "object" && !Array.isArray(l))) return false;
        const canvas = o.canvas_settings;
        return canvas === undefined || (!!canvas && typeof canvas === "object" && !Array.isArray(canvas));
    }

    // the prompt split into its layers (null when it holds none), the words after them and Forge's tags; intact, or
    // with the braces sd-dynamic-prompts strips
    function mingParts(prompt) {
        const {text, tags} = splitOuterTags(prompt);
        const outer = uniqueTags(tags);
        const parts = (layout, end, stripped) => ({layout, stripped,
            tags: layout ? outer.filter((t) => !hasTag(text.slice(0, end), t)) : splitTags(prompt).tags,
            rest: layout ? text.slice(end).replace(/^[\s,]+|[\s,]+$/g, "").replace(/\s*,[\s,]*/g, ", ") : ""});
        if (text.startsWith("{")) {
            const end = objectEnd(text);
            try {
                const o = end > 0 ? JSON.parse(text.slice(0, end)) : null;
                if (isMing(o)) return parts(o, end, false);
            } catch (e) {
                // not JSON: a plain prompt
            }
        } else if (/^"(canvas_settings|layers)"\s*:/.test(text)) {
            const found = readStripped(text, MING_ROOT_KEYS);
            if (found && isMing(found.layout)) return parts(found.layout, found.end, true);
        }
        return parts(null, 0, false);
    }

    function parseMing(prompt) {
        return mingParts(prompt).layout;
    }

    // the canvas settings of the layers in the prompt; else, for a plain prompt, the prompt as the style
    function mingCanvas(prompt) {
        const current = parseMing(prompt);
        if (!current) return {style: splitTags(prompt).text, lighting: ""};
        const canvas = current.canvas_settings || {};
        return {style: String(canvas.image_style || "").trim(), lighting: String(canvas.ambient_lighting || "").trim()};
    }

    // what follows the layers in the prompt: the words after them, then Forge's tags (the panel's Additional prompt)
    function mingExtra(prompt) {
        const parts = mingParts(prompt);
        return [parts.rest, parts.tags.join(" ")].filter(Boolean).join(" ");
    }

    // the prompt with the boxes as layers for a w x h picture; without boxes, the layers turn back into their style.
    // options.style and options.lighting are the panel's fields, the style weighed against the prompt's by wholeScene
    // (options.typed, options.own); options.extra, when given, replaces what follows the layers (a Forge tag the prompt has and it lacks is kept)
    function writeMing(prompt, elements, w, h, options) {
        const o = options || {};
        const parts = mingParts(prompt);
        const current = parts.layout;
        const before = (current && current.canvas_settings) || {};
        const style = wholeScene(o.style, o, current, splitTags(prompt).text, String(before.image_style || "").trim());
        const lighting = typeof o.lighting === "string" ? o.lighting.trim() : String(before.ambient_lighting || "").trim();
        if (typeof o.extra === "string") {
            const extra = o.extra.trim();
            Object.assign(parts, {rest: extra, tags: tagsToKeep(parts.tags, extra, o.seenExtra)});
        }
        const layers = elements.filter(isMingComplete).map(mingLayer);
        if (!layers.length) return writesScene(o.style, o, current) ? joinMoss(style, parts) : prompt;
        const canvas = {aspect_ratio: mingAspect(w, h), ambient_lighting: lighting, image_style: style};
        // the canvas settings' other fields stay as they were
        for (const [k, v] of Object.entries(before)) if (!MING_CANVAS_KEYS.includes(k)) canvas[k] = v;
        const root = {canvas_settings: canvas, layers};
        for (const [k, v] of Object.entries(current || {})) if (!MING_ROOT_KEYS.includes(k)) root[k] = v;
        return joinMoss(mingStringify(root), parts);
    }

    // the panel's elements and canvas fields from the layers in the prompt; null when there are none. A layer whose
    // coordinates cannot be read has no box and is left out
    function readMing(prompt) {
        const layout = parseMing(prompt);
        if (!layout) return null;
        const elements = [];
        layout.layers.forEach((o) => {
            const box = parseMingCoords(o.coordinates);
            if (!box) return;
            const i = elements.length;
            const keep = Object.fromEntries(Object.entries(o).filter(([k]) => !MING_LAYER_KEYS.includes(k)));
            elements.push({id: `obj_${i + 1}`, kind: KINDS.place, desc: String(o.description || ""),
                relation: String(o.hierarchy_and_relation || ""), colors: mingColors(o.color_specs),
                coords: {value: o.coordinates, box}, ...(Object.keys(keep).length ? {keep} : {}),
                tgt: box, src: null, ref: 0, color: i % PALETTE.length, label: "object", text: ""});
        });
        return {elements, ...mingCanvas(prompt)};
    }

    // the aspect ratio the layers in the prompt name: null when there is none, or it is not in the form the panel writes
    function mingWrittenAspect(prompt) {
        const layout = parseMing(prompt);
        const value = layout && layout.canvas_settings && layout.canvas_settings.aspect_ratio;
        return typeof value === "string" ? value : null;
    }

    // the prompt with its aspect_ratio set for a w x h picture, when it is one the panel writes ("W:H, W × H px") and
    // names another size; null when there is nothing to change. Only that string changes: the rest stays as written
    function rescaleMing(prompt, w, h) {
        const parts = mingParts(prompt);
        if (!parts.layout || parts.stripped) return null;
        const now = mingWrittenAspect(prompt);
        const next = mingAspect(w, h);
        if (now === null || now === next || !MING_ASPECT.test(now)) return null;
        const re = /("aspect_ratio"\s*:\s*)"((?:[^"\\]|\\.)*)"/;
        const m = re.exec(prompt);
        if (!m || JSON.parse(`"${m[2]}"`) !== now) return null;
        return prompt.slice(0, m.index) + m[1] + JSON.stringify(next) + prompt.slice(m.index + m[0].length);
    }

    // ---- JSON caption (Ideogram 4 and 4.6 dev) ----
    // The whole prompt becomes Ideogram's JSON caption, the structured prompt both models were trained on
    // (ideogram-oss/ideogram4 docs/prompting.md and its caption verifier):
    //   {"high_level_description", "style_description": {...},
    //    "compositional_deconstruction": {"background", "elements": [{"type": "obj" | "text", "bbox": [ymin, xmin, ymax, xmax],
    //     "text" (text boxes: the exact words), "desc", "color_palette": ["#RRGGBB", ...]}]}}
    // The boxes are on the 0-1000 grid the panel uses, in the same order, so they do not depend on the picture's size.
    // Keys in the trained order, minified, as the training captions were written; an element with no box yet (Magic
    // Prompt writes none) is written without bbox, which the model also reads. style_description and any other field
    // the panel does not edit are kept as read. Forge's tags stay out of the JSON, after it.

    const IDEOGRAM_LABELS = ["object", "text"];
    const IDEOGRAM_ROOT_KEYS = ["high_level_description", "style_description", "compositional_deconstruction"];
    const IDEOGRAM_COMPOSITION_KEYS = ["background", "elements"];
    // the fields of an element the panel edits; any other one is kept as it was read and written back
    const IDEOGRAM_ELEMENT_KEYS = ["type", "bbox", "text", "desc", "color_palette"];
    // Ideogram's verifier takes at most 5 colors per element
    const IDEOGRAM_ELEMENT_COLORS = 5;

    function ideogramType(el) {
        return el.label === "text" ? "text" : "obj";
    }

    // 0-1000 grid [top, left, bottom, right] -> Ideogram's [ymin, xmin, ymax, xmax], whole numbers on the same grid
    function ideogramBox(box) {
        const [t, l, b, r] = exactBox(box);
        return [Math.round(t), Math.round(l), Math.round(b), Math.round(r)];
    }

    // a box read from a caption, or null when it is not four numbers making a box
    function parseIdeogramBox(value) {
        if (!Array.isArray(value) || value.length !== 4 || !value.every((v) => Number.isFinite(Number(v)))) return null;
        const box = exactBox(value.map(Number));
        return box[2] > box[0] && box[3] > box[1] ? box : null;
    }

    // a text box needs its exact words; every element needs a description that is not only a LoRA tag
    function isIdeogramComplete(el) {
        if (!splitTags(el.desc).text) return false;
        return ideogramType(el) !== "text" || !!String(el.text || "").trim();
    }

    // what keeps a box out of the JSON a Write makes (MOSS-Image, Ming-Image, Ideogram), as the name of the field to fill
    // in; "" when the box is written
    function missingField(el, format) {
        if (format === FORMATS.moss ? isMossComplete(el) : format === FORMATS.ming ? isMingComplete(el)
            : format !== FORMATS.ideogram || isIdeogramComplete(el)) return "";
        if (!splitTags(el.desc).text) return "Description";
        return el.label === "text" && format !== FORMATS.ming && !String(el.text || "").trim() ? "Exact words to write" : "its place on the frame";
    }

    // the warning for the boxes a Write left out (skipped), by their numbers; "" once they are filled in or deleted
    function skippedWarning(elements, skipped, format) {
        const out = elements.map((e, i) => (skipped.includes(e) && missingField(e, format) ? `${i + 1} (${missingField(e, format)})` : "")).filter(Boolean);
        if (!out.length) return "";
        const one = out.length === 1;
        return `⚠ ${one ? "Box" : "Boxes"} ${out.join(", ")} ${one ? "was" : "were"} left out of the prompt: fill in what is missing, in parentheses, `
            + "and click Write to prompt again.";
    }

    // the box's tag on the frame: its number and what it holds (a text box's words, else its description)
    function ideogramTag(el, i) {
        const words = String((ideogramType(el) === "text" && String(el.text || "").trim()) || splitTags(el.desc).text).replace(/\s+/g, " ").trim();
        const shown = words.length > 24 ? `${words.slice(0, 23).trimEnd()}…` : words;
        return `${i + 1} ${shown || IDEOGRAM_LABELS[ideogramType(el) === "text" ? 1 : 0]}`;
    }

    function ideogramElement(el) {
        const type = ideogramType(el);
        const item = {type};
        if (el.tgt) item.bbox = ideogramBox(el.tgt);
        if (type === "text") item.text = String(el.text || "");
        item.desc = String(el.desc).trim();
        const colors = mingColors(el.colors);
        if (colors.length) item.color_palette = colors;
        for (const [k, v] of Object.entries(el.keep || {})) if (!IDEOGRAM_ELEMENT_KEYS.includes(k)) item[k] = v;
        return item;
    }

    function isIdeogram(o) {
        if (!o || typeof o !== "object" || Array.isArray(o)) return false;
        const cd = o.compositional_deconstruction;
        return !!cd && typeof cd === "object" && !Array.isArray(cd) && (cd.elements === undefined || Array.isArray(cd.elements));
    }

    // the prompt split into its caption (null when it holds none), the words after it and Forge's tags; intact, or with the
    // braces sd-dynamic-prompts strips
    function ideogramParts(prompt) {
        const {text, tags} = splitOuterTags(prompt);
        const outer = uniqueTags(tags);
        const parts = (layout, end, stripped) => ({layout, stripped,
            tags: layout ? outer.filter((t) => !hasTag(text.slice(0, end), t)) : splitTags(prompt).tags,
            rest: layout ? text.slice(end).replace(/^[\s,]+|[\s,]+$/g, "").replace(/\s*,[\s,]*/g, ", ") : ""});
        if (text.startsWith("{")) {
            const end = objectEnd(text);
            try {
                const o = end > 0 ? JSON.parse(text.slice(0, end)) : null;
                if (isIdeogram(o)) return parts(o, end, false);
            } catch (e) {
                // not JSON: a plain prompt
            }
        } else if (/^"(high_level_description|style_description|compositional_deconstruction)"\s*:/.test(text)) {
            const found = readStripped(text, IDEOGRAM_ROOT_KEYS);
            if (found && isIdeogram(found.layout)) return parts(found.layout, found.end, true);
        }
        return parts(null, 0, false);
    }

    function parseIdeogram(prompt) {
        return ideogramParts(prompt).layout;
    }

    // the caption's scene and background; for a plain prompt, the prompt as the scene
    function ideogramFields(prompt) {
        const current = parseIdeogram(prompt);
        if (!current) return {scene: splitTags(prompt).text, background: ""};
        return {scene: String(current.high_level_description || "").trim(),
            background: String(current.compositional_deconstruction.background || "").trim()};
    }

    // what follows the caption in the prompt: the words after it, then Forge's tags (the panel's Additional prompt)
    function ideogramExtra(prompt) {
        const parts = ideogramParts(prompt);
        return [parts.rest, parts.tags.join(" ")].filter(Boolean).join(" ");
    }

    // the prompt with the boxes as Ideogram's caption; without boxes, a caption turns back into its scene.
    // options.scene and options.background are the panel's fields, the scene weighed against the prompt's by wholeScene
    // (options.typed, options.own); options.extra, when given, replaces what follows the caption (a Forge tag the prompt has and it lacks is kept)
    function writeIdeogram(prompt, elements, options) {
        const o = options || {};
        const parts = ideogramParts(prompt);
        const current = parts.layout;
        const before = current ? ideogramFields(prompt) : {scene: "", background: ""};
        const scene = wholeScene(o.scene, o, current, splitTags(prompt).text, before.scene);
        const background = typeof o.background === "string" ? o.background.trim() : before.background;
        if (typeof o.extra === "string") {
            const extra = o.extra.trim();
            Object.assign(parts, {rest: extra, tags: tagsToKeep(parts.tags, extra, o.seenExtra)});
        }
        const items = elements.filter(isIdeogramComplete).map(ideogramElement);
        if (!items.length) return writesScene(o.scene, o, current) ? joinMoss(scene, parts) : prompt;
        const root = {};
        if (scene) root.high_level_description = scene;
        if (current && current.style_description !== undefined) root.style_description = current.style_description;
        const composition = {background, elements: items};
        const cd = (current && current.compositional_deconstruction) || {};
        for (const [k, v] of Object.entries(cd)) if (!IDEOGRAM_COMPOSITION_KEYS.includes(k)) composition[k] = v;
        root.compositional_deconstruction = composition;
        for (const [k, v] of Object.entries(current || {})) if (!IDEOGRAM_ROOT_KEYS.includes(k)) root[k] = v;
        return joinMoss(JSON.stringify(root), parts);
    }

    // the panel's elements and fields from the caption in the prompt; null when there is none. An element without a box
    // (as Magic Prompt writes them) comes in without one, to be drawn
    function readIdeogram(prompt) {
        const layout = parseIdeogram(prompt);
        if (!layout) return null;
        const list = Array.isArray(layout.compositional_deconstruction.elements) ? layout.compositional_deconstruction.elements : [];
        const elements = list.filter((o) => o && typeof o === "object" && !Array.isArray(o)).map((o, i) => {
            const keep = Object.fromEntries(Object.entries(o).filter(([k]) => !IDEOGRAM_ELEMENT_KEYS.includes(k)));
            return {id: `obj_${i + 1}`, kind: KINDS.place, label: o.type === "text" ? "text" : "object",
                desc: String(o.desc || ""), text: o.text === undefined ? "" : String(o.text), colors: mingColors(o.color_palette),
                ...(Object.keys(keep).length ? {keep} : {}), tgt: parseIdeogramBox(o.bbox), src: null, ref: 0,
                color: i % PALETTE.length, relation: ""};
        });
        return {elements, ...ideogramFields(prompt)};
    }

    // ---- LoRAs from Forge's own cards ----
    // A card of the Lora tab adds its text with onclick="cardClicked('txt2img', <text>, <negative>, true)", where the
    // text is an expression Forge wrote: "<lora:name:" + weight + ">" + " trigger words". Running it with a cardClicked
    // of our own gives the same text a click on the card would add, with the card's weight and trigger words.
    function cardPrompt(onclick, options) {
        let out = null;
        try {
            new Function("cardClicked", "opts", String(onclick || ""))((tab, text, negative) => {
                out = {text: String(text || "").trim(), negative: String(negative || "").trim()};
            }, options || {});
        } catch (e) {
            return null;
        }
        return out && out.text ? out : null;
    }

    function escapeRegExp(text) {
        return String(text).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }

    // where text's network tag (and the trigger words after it, when they follow it) is in value, whatever its weight
    function networkPattern(text) {
        const m = /^<([^:<>]+):([^:<>]+)(?::[^<>]*)?>([\s\S]*)$/.exec(String(text || "").trim());
        if (!m) return null;
        const after = m[3].trim();
        return new RegExp(`[ \\t]*<${escapeRegExp(m[1])}:${escapeRegExp(m[2])}(?::[^<>]*)?>${after ? `(?:\\s*${escapeRegExp(after)})?` : ""}`, "gi");
    }

    function hasNetwork(value, text) {
        const re = networkPattern(text);
        return !!re && re.test(String(value || ""));
    }

    // a card's text added to a field, or taken out of it when its LoRA is already there (as a second click on a card
    // does in Forge's prompt)
    function toggleNetwork(value, text, separator = " ") {
        const current = String(value || "");
        const add = String(text || "").trim();
        if (!add) return current;
        if (hasNetwork(current, add)) return current.replace(networkPattern(add), "").replace(/[ \t]{2,}/g, " ").trim();
        const kept = current.replace(/\s+$/, "");
        return kept ? `${kept}${separator}${add}` : add;
    }

    // ---- moving and resizing a drawn box (0-1000 grid) ----

    // the box moved by [dy, dx], kept whole inside the picture
    function moveBox(box, dy, dx) {
        const [t, l, b, r] = exactBox(box);
        const y = Math.max(-t, Math.min(1000 - b, dy)), x = Math.max(-l, Math.min(1000 - r, dx));
        return [t + y, l + x, b + y, r + x];
    }

    // the box with a corner ("nw", "ne", "sw", "se") or a side ("n", "s", "e", "w") dragged to [y, x]; with keep (Shift)
    // it keeps its shape. A box too thin to see keeps its old shape
    function resizeBox(box, handle, [y, x], keep = false) {
        const old = exactBox(box);
        let [t, l, b, r] = old;
        if (keep && b > t && r > l) return keptShape(old, handle, [y, x]);
        if (handle.includes("n")) t = y; else if (handle.includes("s")) b = y;
        if (handle.includes("w")) l = x; else if (handle.includes("e")) r = x;
        const next = exactBox([t, l, b, r]);
        return next[2] - next[0] < 10 || next[3] - next[1] < 10 ? old : next;
    }

    // resizeBox with the shape kept: a corner grows the box from the opposite corner, a side from the opposite side and
    // around the box's middle the other way; the box shrinks to fit when it would leave the picture
    function keptShape(old, handle, [y, x]) {
        const [t, l, b, r] = old;
        const ratio = (b - t) / (r - l);
        const vertical = /[ns]/.test(handle), horizontal = /[we]/.test(handle);
        // the point that stays: the opposite corner, or the middle of the opposite side
        const ay = handle.includes("n") ? b : handle.includes("s") ? t : (t + b) / 2;
        const ax = handle.includes("w") ? r : handle.includes("e") ? l : (l + r) / 2;
        let height = Math.abs(y - ay), width = Math.abs(x - ax);
        if (!horizontal || (vertical && height > width * ratio)) width = height / ratio;
        else height = width * ratio;
        if (height < 10 || width < 10) return old;
        // which way it grows from there: toward the pointer, or both ways around the middle
        const sy = vertical ? (y < ay ? -1 : 1) : 0, sx = horizontal ? (x < ax ? -1 : 1) : 0;
        const room = (s, a) => (s < 0 ? a : s > 0 ? 1000 - a : 2 * Math.min(a, 1000 - a));
        const scale = Math.min(1, room(sy, ay) / height, room(sx, ax) / width);
        height *= scale;
        width *= scale;
        if (height < 10 || width < 10) return old;
        const top = sy < 0 ? ay - height : sy > 0 ? ay : ay - height / 2;
        const left = sx < 0 ? ax - width : sx > 0 ? ax : ax - width / 2;
        return exactBox([top, left, top + height, left + width].map(Math.round));
    }

    // ---- undo and redo ----
    // the panel's states before each change, newest last; a change with the same key as the one just before it (the
    // same field typed into, the same box moved with the arrow keys) is part of it
    function createHistory(limit = 100) {
        let past = [], future = [], lastKey = null;
        return {
            remember(snapshot, key = null) {
                if (key !== null && key === lastKey) return;
                past.push(snapshot);
                if (past.length > limit) past.shift();
                future = [];
                lastKey = key;
            },
            undo(current) {
                if (!past.length) return null;
                future.push(current);
                lastKey = null;
                return past.pop();
            },
            redo(current) {
                if (!future.length) return null;
                past.push(current);
                lastKey = null;
                return future.pop();
            },
            get canUndo() { return past.length > 0; },
            get canRedo() { return future.length > 0; },
        };
    }

    // ---- composition guides over the frame: where the lines cross it, as a share of its width and of its height ----
    const GUIDES = {off: [], thirds: [1 / 3, 2 / 3], center: [1 / 2], golden: [0.382, 0.618]};
    const GUIDE_LABELS = {off: "None", thirds: "Rule of thirds", center: "Center", golden: "Golden ratio"};

    // the box centered across ("x") or down ("y") a w x h picture, its size kept; worked out in the layout's pixels, so
    // a MOSS-Image box comes out symmetric around the center (left = -right, one pixel apart at most for an odd width)
    function centerBox(box, axis, w, h) {
        const [y1, x1, y2, x2] = mossBox(box, w, h);
        const [a, b] = axis === "x" ? [x1, x2] : [y1, y2];
        const start = -Math.floor((b - a) / 2);
        const pixels = axis === "x" ? [y1, start, y2, start + b - a] : [start, x1, start + b - a, x2];
        const grid = gridBox(pixels, w, h);
        const kept = exactBox(box);
        return axis === "x" ? [kept[0], grid[1], kept[2], grid[3]] : [grid[0], kept[1], grid[2], kept[3]];
    }

    // ---- snapping: while a box is drawn, moved or resized, its edges and middle are drawn to the picture's edges and
    // middle, the guides' lines and the other boxes' edges and middles; Alt leaves it free ----

    // the lines a box can snap to, on the 0-1000 grid: ys across the picture, xs down it; skip {i, which} is the box
    // being dragged, which never snaps to itself
    function snapTargets(elements, skip, guides) {
        const ys = [0, 500, 1000], xs = [0, 500, 1000];
        for (const share of guides || []) {
            ys.push(share * 1000);
            xs.push(share * 1000);
        }
        (elements || []).forEach((e, i) => {
            for (const which of ["tgt", "src"]) {
                if (!e || !e[which] || (skip && skip.i === i && skip.which === which)) continue;
                const [t, l, b, r] = exactBox(e[which]);
                ys.push(t, b, (t + b) / 2);
                xs.push(l, r, (l + r) / 2);
            }
        });
        return {ys, xs};
    }

    // the target nearest to any of values, within tol: {shift, line}, or null
    function nearestLine(values, targets, tol) {
        let best = null;
        for (const v of values) {
            for (const t of targets) {
                const d = t - v;
                if (Math.abs(d) <= tol && (!best || Math.abs(d) < Math.abs(best.shift))) best = {shift: d, line: t};
            }
        }
        return best;
    }

    // a box being moved, shifted onto the nearest line on each axis by its top, bottom or middle (y) and its left, right
    // or middle (x); tol = [y, x] in grid units. lines: the lines it snapped to, to show them
    function snapMove(box, targets, tol) {
        const [t, l, b, r] = exactBox(box);
        const y = nearestLine([t, b, (t + b) / 2], targets.ys, tol[0]);
        const x = nearestLine([l, r, (l + r) / 2], targets.xs, tol[1]);
        return {box: moveBox(box, y ? y.shift : 0, x ? x.shift : 0), lines: {y: y ? [y.line] : [], x: x ? [x.line] : []}};
    }

    // a point (the corner of a box being drawn, a handle being dragged) put on the nearest line on each axis
    function snapPoint([py, px], targets, tol) {
        const y = nearestLine([py], targets.ys, tol[0]), x = nearestLine([px], targets.xs, tol[1]);
        return {point: [y ? y.line : py, x ? x.line : px], lines: {y: y ? [y.line] : [], x: x ? [x.line] : []}};
    }

    // ---- zoom: the view of the frame, a scale (1 = the whole picture) and the shift of the zoomed picture as a share of
    // the frame (x, y from 1 - scale to 0, so the picture always covers the frame) ----
    const ZOOM_MAX = 8;

    function clampView({scale, x, y}) {
        const s = Math.min(ZOOM_MAX, Math.max(1, Number(scale) || 1));
        return {scale: s, x: Math.min(0, Math.max(1 - s, x)), y: Math.min(0, Math.max(1 - s, y))};
    }

    // the view zoomed to scale around [fy, fx] (a share of the frame): the spot of the picture there stays there
    function zoomView(view, scale, [fy, fx]) {
        const s = clampView({scale, x: 0, y: 0}).scale;
        const u = (fx - view.x) / view.scale, v = (fy - view.y) / view.scale;
        return clampView({scale: s, x: fx - u * s, y: fy - v * s});
    }

    // img2img's "Resize by" size, from Forge's own preview: "resize: from 1024x768 to 1536x1152"
    function resizeByTarget(preview) {
        const m = /to\s*(\d+)\s*x\s*(\d+)/.exec(String(preview || ""));
        return m && +m[1] > 0 && +m[2] > 0 ? [+m[1], +m[2]] : null;
    }

    // ---- World-state caption (PAN 2) ----
    // PAN 2 does not place things in the picture: it follows a scene through time. The whole prompt becomes its caption,
    // a JSON object with exactly these keys in this order (PAN 2's own prompt guide, inference/pan-prompt-rewriter):
    //   video_style, lighting, perspective_view, subjects_lifecycle [{subject_id, display_name, subject_attribute}],
    //   init_frame_visual_description, events [{event_index, time_range_sec, event_description,
    //   camera_motion [{time_range_sec, camera_motion: [tags]}], contained_actions [{time_range_sec, action}]}],
    //   quality {video_quality, text_logos_overlays, artifacts: null}
    // Events cover the clip from 0 to its end one after another, and so do the camera moves inside each event; an action
    // lies inside its event and starts with the subject's ID. Times are "a to b" in seconds with one decimal at most.
    //
    // The panel keeps times in tenths of a second (whole numbers): an event or camera move holds its end, the next one
    // starts there; an action holds its start and end. Subjects are numbered by their order: <|Subject1|>, <|Subject2|>...

    const PAN2_FPS = 24;
    const PAN2_CAMERA = ["static", "pan_left", "pan_right", "tilt_up", "tilt_down", "track_left", "track_right", "dolly_forward",
        "dolly_backward", "dolly_up", "dolly_down", "zoom_in", "zoom_out", "roll_clockwise", "roll_counterclockwise", "unstable"];
    // the prompt guide's ceiling for the first frame and for each event, in words
    const PAN2_MAX_WORDS = 200;
    const PAN2_ID = /^\s*<\|Subject(\d+)\|>\s*/;

    function pan2Id(i) {
        return `<|Subject${i + 1}|>`;
    }

    // the clip's length in tenths of a second, from Forge's Frames (first frame to last, at 24 fps)
    function pan2Duration(frames) {
        return Math.max(1, Math.round((Number(frames) - 1) / PAN2_FPS * 10));
    }

    function pan2Time(tenths) {
        return String(tenths / 10);
    }

    function pan2Range(a, b) {
        return `${pan2Time(a)} to ${pan2Time(b)}`;
    }

    // "2.5 to 6" -> [25, 60] in tenths; null for anything else
    function parsePan2Range(text) {
        const m = /^\s*(\d+(?:\.\d+)?)\s*to\s*(\d+(?:\.\d+)?)\s*$/.exec(String(text || ""));
        return m ? [Math.round(Number(m[1]) * 10), Math.round(Number(m[2]) * 10)] : null;
    }

    function pan2Event(end, tags) {
        return {end, desc: "", camera: [{end, tags: tags ? [...tags] : ["static"]}], actions: []};
    }

    // an empty description for a clip of duration tenths: one event, a static camera
    function newPan2(duration) {
        return {style: "", lighting: "", view: "", firstFrame: "", quality: "", overlays: "", subjects: [], events: [pan2Event(duration)]};
    }

    function pan2Start(model, k) {
        return k > 0 ? model.events[k - 1].end : 0;
    }

    function trimmed(v) {
        return String(v || "").trim();
    }

    // the caption as an object, keys in PAN 2's order
    function pan2Object(model) {
        const events = model.events.map((e, k) => {
            let from = pan2Start(model, k);
            const camera = e.camera.map((c) => {
                const out = {time_range_sec: pan2Range(from, c.end), camera_motion: [...c.tags]};
                from = c.end;
                return out;
            });
            const actions = e.actions.map((a) => ({time_range_sec: pan2Range(a.start, a.end),
                action: `${pan2Id(a.subject)} ${trimmed(a.text).replace(PAN2_ID, "")}`.trim()}));
            return {event_index: k, time_range_sec: pan2Range(pan2Start(model, k), e.end), event_description: trimmed(e.desc),
                camera_motion: camera, contained_actions: actions};
        });
        return {
            video_style: trimmed(model.style),
            lighting: trimmed(model.lighting),
            perspective_view: trimmed(model.view),
            subjects_lifecycle: model.subjects.map((s, i) => ({subject_id: pan2Id(i), display_name: trimmed(s.name),
                subject_attribute: trimmed(s.attribute)})),
            init_frame_visual_description: trimmed(model.firstFrame),
            events,
            quality: {video_quality: trimmed(model.quality), text_logos_overlays: trimmed(model.overlays) || null, artifacts: null},
        };
    }

    // compact JSON on one line, as PAN 2's rewriter serializes it
    function buildPan2(model) {
        return JSON.stringify(pan2Object(model));
    }

    function isPan2(o) {
        return !!o && typeof o === "object" && !Array.isArray(o) && Array.isArray(o.events) && "video_style" in o;
    }

    // the prompt split into its caption (null when it holds none), the words after it and Forge's tags
    function pan2Parts(prompt) {
        return captionParts(prompt, isPan2);
    }

    // the same for any caption that is a JSON object at the start of the prompt; known tells the right one
    function captionParts(prompt, known) {
        const {text, tags} = splitOuterTags(prompt);
        const outer = uniqueTags(tags);
        if (text.startsWith("{")) {
            const end = objectEnd(text);
            try {
                const caption = end > 0 ? JSON.parse(text.slice(0, end)) : null;
                if (known(caption)) {
                    return {caption, tags: outer.filter((t) => !hasTag(text.slice(0, end), t)), rest: text.slice(end).trim()};
                }
            } catch (e) {
                // not JSON: a plain prompt
            }
        }
        return {caption: null, tags: splitTags(prompt).tags, rest: ""};
    }

    function parsePan2(prompt) {
        return pan2Parts(prompt).caption;
    }

    // what follows the caption in the prompt: words, then Forge's tags (the panel's Additional prompt)
    function pan2Extra(prompt) {
        const parts = pan2Parts(prompt);
        return [parts.rest, parts.tags.join(" ")].filter(Boolean).join(" ");
    }

    // the panel's description from a caption in the prompt, times as written; null when the prompt holds none
    function readPan2(prompt) {
        const o = parsePan2(prompt);
        if (!o) return null;
        const subjects = (Array.isArray(o.subjects_lifecycle) ? o.subjects_lifecycle : []).filter((s) => s && typeof s === "object");
        // actions name their subject by ID: the subjects are renumbered by their order
        const byId = new Map(subjects.map((s, i) => [String(s.subject_id || "").trim(), i]));
        const quality = o.quality && typeof o.quality === "object" ? o.quality : {};
        const model = {
            style: trimmed(o.video_style), lighting: trimmed(o.lighting), view: trimmed(o.perspective_view),
            firstFrame: trimmed(o.init_frame_visual_description), quality: trimmed(quality.video_quality),
            overlays: quality.text_logos_overlays ? trimmed(quality.text_logos_overlays) : "",
            subjects: subjects.map((s) => ({name: trimmed(s.display_name), attribute: trimmed(s.subject_attribute)})),
            events: [],
        };
        const events = o.events.filter((e) => e && typeof e === "object" && parsePan2Range(e.time_range_sec))
            .sort((a, b) => parsePan2Range(a.time_range_sec)[0] - parsePan2Range(b.time_range_sec)[0]);
        for (const e of events) {
            const [, end] = parsePan2Range(e.time_range_sec);
            const camera = (Array.isArray(e.camera_motion) ? e.camera_motion : [])
                .filter((c) => c && parsePan2Range(c.time_range_sec))
                .map((c) => ({end: parsePan2Range(c.time_range_sec)[1],
                    tags: (Array.isArray(c.camera_motion) ? c.camera_motion : []).map(String)}));
            const actions = (Array.isArray(e.contained_actions) ? e.contained_actions : [])
                .filter((a) => a && parsePan2Range(a.time_range_sec)).map((a) => {
                    const text = String(a.action || "");
                    const m = PAN2_ID.exec(text);
                    const id = m ? `<|Subject${m[1]}|>` : "";
                    const [start, stop] = parsePan2Range(a.time_range_sec);
                    return {subject: byId.has(id) ? byId.get(id) : 0, start, end: stop, text: m ? text.slice(m[0].length) : text};
                });
            model.events.push({end, desc: trimmed(e.event_description), camera: camera.length ? camera : [{end, tags: ["static"]}], actions});
        }
        if (!model.events.length) model.events.push(pan2Event(10));
        return model;
    }

    // the description fitted to a clip of duration tenths: the times keep their share of the clip, events and camera moves
    // stay one after another with at least a tenth each, and every action stays inside its event
    function fitPan2(model, duration) {
        const old = model.events[model.events.length - 1].end || duration;
        const scale = (t) => Math.round(t * duration / old);
        const fitted = {...model, subjects: model.subjects.map((s) => ({...s})), events: []};
        const n = model.events.length;
        let start = 0;
        model.events.forEach((e, k) => {
            const end = k === n - 1 ? duration : Math.min(Math.max(scale(e.end), start + 1), duration - (n - 1 - k));
            let from = start;
            const camera = e.camera.map((c, j) => {
                const last = j === e.camera.length - 1;
                const stop = last ? end : Math.min(Math.max(scale(c.end), from + 1), end - (e.camera.length - 1 - j));
                from = stop;
                return {end: stop, tags: [...c.tags]};
            });
            const actions = e.actions.map((a) => {
                const s = Math.min(Math.max(scale(a.start), start), end - 1);
                return {...a, start: s, end: Math.min(Math.max(scale(a.end), s + 1), end)};
            });
            fitted.events.push({...e, end, camera, actions});
            start = end;
        });
        return fitted;
    }

    function wordCount(text) {
        return trimmed(text).split(/\s+/).filter(Boolean).length;
    }

    // what PAN 2's prompt guide asks that the description does not do yet, one line each
    function checkPan2(model) {
        const out = [];
        const need = [["style", "Video style"], ["lighting", "Lighting"], ["view", "Perspective"], ["firstFrame", "First frame"],
            ["quality", "Quality"]];
        for (const [key, name] of need) if (!trimmed(model[key])) out.push(`${name} is empty.`);
        if (wordCount(model.firstFrame) > PAN2_MAX_WORDS) out.push(`First frame has more than ${PAN2_MAX_WORDS} words.`);
        if (/<\|Subject\d+\|>/.test(model.firstFrame)) out.push("First frame names a subject by its ID: describe it in words; IDs belong in actions.");
        model.subjects.forEach((s, i) => {
            if (!trimmed(s.name) || !trimmed(s.attribute)) out.push(`${pan2Id(i)} needs a name and how it looks.`);
        });
        model.events.forEach((e, k) => {
            const name = `Event ${k + 1}`;
            const start = pan2Start(model, k);
            if (!trimmed(e.desc)) out.push(`${name} has no description.`);
            if (wordCount(e.desc) > PAN2_MAX_WORDS) out.push(`${name} has more than ${PAN2_MAX_WORDS} words.`);
            if (/<\|Subject\d+\|>/.test(e.desc)) out.push(`${name} names a subject by its ID: say it in words; IDs belong in actions.`);
            e.camera.forEach((c, j) => {
                const label = e.camera.length > 1 ? `${name}, camera ${j + 1}` : `${name}'s camera`;
                if (!c.tags.length) out.push(`${label} has no move: pick at least one (static for none).`);
                if (c.tags.includes("static") && c.tags.length > 1) out.push(`${label} is static and moving at once.`);
                const unknown = c.tags.filter((t) => !PAN2_CAMERA.includes(t));
                if (unknown.length) out.push(`${label} has moves PAN 2 does not know: ${unknown.join(", ")}.`);
            });
            e.actions.forEach((a, j) => {
                const label = `${name}, action ${j + 1}`;
                if (!model.subjects[a.subject]) out.push(`${label} belongs to no subject.`);
                if (!trimmed(a.text).replace(PAN2_ID, "")) out.push(`${label} says nothing.`);
                if (a.start < start || a.end > e.end || a.end <= a.start) out.push(`${label} is not inside its event (${pan2Range(start, e.end)} s).`);
            });
        });
        return out;
    }

    // the prompt with the description as PAN 2's caption, then options.extra (else what followed it already) and the
    // Forge tags the prompt has that the extra lacks
    function writePan2(prompt, model, options) {
        const parts = pan2Parts(prompt);
        if (options && typeof options.extra === "string") {
            const extra = options.extra.trim();
            Object.assign(parts, {rest: extra, tags: tagsToKeep(parts.tags, extra, options.seenExtra)});
        } else if (!parts.caption) {
            // a plain prompt is replaced: only its tags stay
            parts.rest = "";
        }
        return joinMoss(buildPan2(model), parts);
    }

    // ---- Shots of a video (MiniMax H3) ----
    // H3 reads text, not JSON: MiniMax's layout for a video (docs/VIDEO_PROMPT_WRITING_GUIDE_base_en.md) is a line about the
    // input pictures, when there are any, then three fields:
    //   integrated_multimodal_description: [Shot 1] ... [Shot 2] At 00:03.500, the camera cuts to ...
    //   overall_soundscape: ...
    //   non_diegetic_music: ... (or N/A)
    // Only the cuts have times. What happens inside a shot is prose, in the order it happens; a spoken line is
    // <d>[Language] ...</d> after words that say who speaks, with an ID, (S1).
    //
    // The panel keeps a shot as its parts: each sentence of action, camera move or spoken line. A part is taken apart into
    // fields only when the fields give back exactly the text it came from; any other text stays as an action, word for word.
    // Times are in milliseconds. They are rounded only when written, so the clip can change length and back.
    //   shot: {start, gap, cut, parts}   gap: the white space before [Shot N]; cut: "the camera cuts to", or ""
    //   part: {kind: "action", text} | {kind: "camera", move, say, amp, speed, rest, end} | {kind: "speech", lead, lang, line, after}
    //         how: the amplitude and speed as the prompt said them, where the panel would say it another way ("with medium
    //         amplitude"); left out once one of them is picked in the panel
    //         and gap (the white space before it, " " when left out), at (a time said in the text, or null), comma (after it),
    //         joins / joined (a camera move and the part its sentence goes on with)
    // The reference layout (Ref2VA, six sections) is recognized and left alone.

    const H3_FPS = 24;
    // the clip to plan for until Frames says another
    const H3_FRAMES = 124;
    const H3_MIN_SHOT = 100;
    const H3_KEYS = /(?<=^|\s)(integrated_multimodal_description|overall_soundscape|non_diegetic_music)[ \t]*:\s*/gi;
    const H3_REFERENCE = /(^|\s)(subject_definitions|retention_analysis|detailed_description)[ \t]*:/i;
    // the guide's lines about the pictures, which the MiniMax H3 extension also adds when it generates
    const H3_PICTURE_LINE = /^\s*(?:for\s+the\s+target\s+video,\s+at\s+[\d.]+\s+seconds?\s+into\s+the\s+target\s+video|how\s+the\s+reference\s+pictures\s+align\s+with\s+the\s+target\s+video)[^\n]*/i;
    const H3_CUTS = ["the camera cuts to", "the shot cuts to", "the shot transitions to", "the shot changes to", "the shot switches to",
        "the shot cross-dissolves to", "the shot fades to", "the shot wipes to"];
    // the guide's camera moves and how a sentence says each one
    const H3_MOVES = {
        "Static Shot": "holds a static shot", "Push In": "pushes in", "Pull Out": "pulls out", "Zoom In": "zooms in", "Zoom Out": "zooms out",
        "Pan Left": "pans left", "Pan Right": "pans right", "Truck Left": "trucks left", "Truck Right": "trucks right",
        "Tilt Up": "tilts up", "Tilt Down": "tilts down", "Pedestal Up": "pedestals up", "Pedestal Down": "pedestals down",
        "Arc Shot": "moves in an arc shot", "Tracking Shot": "moves in a tracking shot", "Shake Slightly": "shakes slightly",
        "Shake Strongly": "shakes strongly", "POV": "shows a POV shot", "Roll Clockwise": "rolls clockwise",
        "Roll Counterclockwise": "rolls counterclockwise",
    };
    // other ways prompts say them, kept as they are written
    const H3_SAYS = {
        "holds static": "Static Shot", "stays static": "Static Shot", "remains static": "Static Shot", "holds still": "Static Shot", "stays still": "Static Shot",
        "dollies in": "Push In", "dollies out": "Pull Out", "pushes forward": "Push In", "pulls back": "Pull Out",
        "moves in an arc": "Arc Shot", "arcs": "Arc Shot", "orbits": "Arc Shot", "tracks": "Tracking Shot", "follows": "Tracking Shot",
    };
    const H3_SAID = [...Object.entries(H3_MOVES).map(([move, say]) => [say, move]), ...Object.entries(H3_SAYS)].sort((a, b) => b[0].length - a[0].length);
    const H3_CAMERA = new RegExp(`^(?:the camera) (${H3_SAID.map(([say]) => say).join("|")})(?![\\w-])`
        + `(?: with (small|medium|large) amplitude(?: at (slow|normal|medium|fast) speed)?| at (slow|normal|medium|fast) speed(?: with (small|medium|large) amplitude)?)?(?![\\w-])`, "i");
    const H3_AT = /^At (\d+(?:\.\d+)?) seconds?(,?) /;
    const H3_SPEAKER = /\((S\d+(?:\s*,\s*S\d+)*)\)/g;
    // the end of a text whose sentence goes on in the next part: "she steps back;"
    const H3_GOES_ON = /[,;:\u2013\u2014-]$/;
    // words before a spoken line that show something, so a cut may go straight to them: "a close-up of the woman, who says:"
    const H3_SHOWS = /[;.]|\b(?:as|while|when|where|who|whose|close-?up|shot|view|angle|insert|pov|saying|speaking|singing|shouting|whispering|asking|answering)\b/i;

    // the clip's length in milliseconds from its Frames: H3 makes 17n + 5 of them, and a number in between runs as the next.
    // 0 for fewer than 5, which is a still picture
    function h3Duration(frames) {
        const n = Math.round(Number(frames)) || 0;
        return n < 5 ? 0 : (Math.ceil((n - 5) / 17) * 17 + 5) / H3_FPS * 1000;
    }

    // 3500 -> "00:03.500"
    function h3Stamp(ms) {
        const t = Math.max(0, Math.round(ms));
        const pad = (v, n) => String(v).padStart(n, "0");
        return `${pad(Math.floor(t / 60000), 2)}:${pad(Math.floor(t / 1000) % 60, 2)}.${pad(t % 1000, 3)}`;
    }

    // "00:03.500" or plain seconds, "3.5" -> 3500; null for anything else
    function parseH3Stamp(text) {
        const m = /^\s*(?:(\d+):)?(\d+(?:[.,]\d+)?)\s*s?\s*$/.exec(String(text || ""));
        return m ? Math.round((Number(m[1] || 0) * 60 + Number(m[2].replace(",", "."))) * 1000) : null;
    }

    // a time said inside a shot: "7", "3.25"; one moved by a new clip length has one decimal
    function h3Seconds(ms) {
        const exact = Math.abs(ms / 10 - Math.round(ms / 10)) < 1e-6;
        return String(Number((ms / 1000).toFixed(exact ? 2 : 1)));
    }

    function h3SpeakersOf(part) {
        const found = [...String(part.lead || "").matchAll(H3_SPEAKER)];
        return found.length ? found[found.length - 1][1].split(",").map((s) => s.trim()) : [];
    }

    // the IDs in order, S1 first, each one once
    function h3Sorted(ids) {
        return [...new Set(ids)].sort((a, b) => Number(a.slice(1)) - Number(b.slice(1)));
    }

    // the model's speakers: those of its spoken lines
    function h3Speakers(model) {
        return h3Sorted(model.shots.flatMap((s) => s.parts.flatMap(h3SpeakersOf)));
    }

    // every ID a text gives: "a tall woman with a red glove (S1)"
    function h3Ids(text) {
        return [...String(text || "").matchAll(H3_SPEAKER)].flatMap((m) => m[1].split(",").map((s) => s.trim()));
    }

    // the IDs a part gives, in an action as in the words around a spoken line (not in the line itself)
    function h3IdsOf(part) {
        return h3Ids(part.kind === "action" ? part.text : part.kind === "camera" ? part.rest : `${part.lead} ${part.after || ""}`);
    }

    // everyone the clip gives an ID, whether they speak or not
    function h3Known(model) {
        return h3Sorted([...h3Ids(model.intro), ...model.shots.flatMap((s) => s.parts.flatMap(h3IdsOf))]);
    }

    // a camera move's amplitude and speed, in the guide's words and order; medium and normal are left out, as it asks
    function h3How(part) {
        return `${part.amp ? ` with ${part.amp} amplitude` : ""}${part.speed ? ` at ${part.speed} speed` : ""}`;
    }

    // a part as it is written in the prompt
    function h3PartText(part) {
        const timed = typeof part.at === "number";
        const s = timed ? h3Seconds(part.at) : "";
        const when = timed ? `At ${s} ${s === "1" ? "second" : "seconds"}${part.comma || ""} ` : "";
        if (part.kind === "camera") {
            const rest = part.rest || "";
            return `${when}${timed || part.lower ? "the" : "The"} camera ${part.say || H3_MOVES[part.move]}${part.how ?? h3How(part)}${rest && !/^[,.;:]/.test(rest) ? " " : ""}${rest}${part.end || ""}`;
        }
        if (part.kind === "speech") {
            return `${when}${part.lead}${part.lead ? " " : ""}<d>${part.lang ? `[${part.lang}] ` : ""}${part.line}</d>${part.after || ""}`;
        }
        return `${when}${part.text}`;
    }

    function h3PartsText(parts) {
        let out = "";
        for (const part of parts) {
            const text = h3PartText(part);
            if (text.trim()) out += (out ? part.gap ?? " " : "") + text;
        }
        return out;
    }

    // where the sentence that starts at i ends in text: after its . ! or ? and any closing quote, when a new one follows
    function h3SentenceEnd(text, i) {
        for (let j = i; j < text.length; j++) {
            if (text[j] === "\n") return j;
            if (!".!?…".includes(text[j])) continue;
            let end = j + 1;
            while (end < text.length && "\"'”’)]".includes(text[end])) end += 1;
            if (end >= text.length) return end;
            if (!/\s/.test(text[end]) || /\b(?:Mr|Mrs|Ms|Dr|St|vs)\.$/.test(text.slice(i, j + 1))) continue;
            const next = text.slice(end).trimStart()[0];
            if (next === undefined || !/[a-zß-öø-ÿ,;:)]/.test(next)) return end;
        }
        return text.length;
    }

    // one piece of a shot's text as a part; gap and text are kept exactly
    function h3Part(text, gap) {
        const plain = {kind: "action", text, at: null, gap};
        const time = H3_AT.exec(text);
        const base = {at: time ? Math.round(Number(time[1]) * 1000) : null, comma: time ? time[2] : "", gap};
        const body = time ? text.slice(time[0].length) : text;
        let part = {...base, kind: "action", text: body};
        const open = body.indexOf("<d>"), close = body.indexOf("</d>");
        if (open >= 0 && close > open) {
            const said = /^(?:\[([^\]]*)\] )?([\s\S]*)$/.exec(body.slice(open + 3, close));
            part = {...base, kind: "speech", lead: body.slice(0, open).replace(/ $/, ""), lang: said[1] || "", line: said[2], after: body.slice(close + 4)};
        } else {
            const m = H3_CAMERA.exec(body);
            if (m) {
                const say = m[1];
                const move = H3_SAID.find(([s]) => s.toLowerCase() === say.toLowerCase())[1];
                const tail = body.slice(m[0].length), end = /[^.]\.$|^\.$/.test(tail) ? "." : "";
                const rest = end ? tail.slice(0, -1) : tail;
                const named = (word) => (/^(?:medium|normal)$/i.test(word || "") ? "" : (word || "").toLowerCase());
                part = {...base, kind: "camera", move, say: H3_MOVES[move] === say ? "" : say, amp: named(m[2] || m[5]), speed: named(m[3] || m[4]),
                    rest: rest.replace(/^ /, ""), end, lower: !time && body[0] === "t"};
                const how = m[0].slice(m[0].indexOf(say) + say.length);
                if (how !== h3How(part)) part.how = how;
            }
        }
        // anything the fields do not give back exactly stays as it was written
        return h3PartText(part) === text ? part : plain;
    }

    // a shot's text, after its cut, as parts: one per sentence, a spoken line with the words around it
    function h3Parse(text) {
        const parts = [];
        let pos = 0;
        while (pos < text.length) {
            const gap = /^\s*/.exec(text.slice(pos))[0];
            pos += gap.length;
            if (pos >= text.length) break;
            let end = h3SentenceEnd(text, pos);
            const open = text.indexOf("<d>", pos);
            const close = open >= 0 && open < end ? text.indexOf("</d>", open) : -1;
            let from = pos, lead = gap;
            if (close >= 0) {
                // "The camera pushes in as the baker (S1) says: <d>": the camera move is a part of its own
                const head = H3_CAMERA.exec(text.slice(pos, open));
                if (head && /^(?:\s+(?:as|while|until|and|when|before|then)\s|,)/.test(text.slice(pos + head[0].length, open))) {
                    parts.push({...h3Part(head[0], gap), joins: true});
                    from = pos + head[0].length;
                    lead = /^\s*/.exec(text.slice(from))[0];
                    from += lead.length;
                }
                end = close + 4;
                // what follows in the same sentence goes with the line ("while his lips remain closed"), unless it leads
                // to another spoken line
                const after = /^\s*[a-zß-öø-ÿ.,;:)!?…—–-]/.test(text.slice(end)) ? h3SentenceEnd(text, end) : end;
                const again = text.indexOf("<d>", end);
                if (after > end && (again < 0 || again >= after)) end = after;
            } else if (open >= 0 && open < end) {
                // a spoken line that never closes
                end = text.length;
            }
            parts.push({...h3Part(text.slice(from, end), lead), ...(from > pos ? {joined: true} : {})});
            pos = end;
        }
        return parts;
    }

    // the description as shots. [Shot N] begins one where its number is the next one due, or where a time
    // follows it: "the man from [Shot 1]" is only a mention
    function h3Shots(body) {
        const found = [];
        const marker = /\[Shot\s+(\d+)\]/gi;
        for (let m = marker.exec(body); m; m = marker.exec(body)) {
            const after = marker.lastIndex;
            const time = /^\s*At\s+(\d+):(\d{1,2}(?:\.\d+)?)(?!\d)\s*,?\s*/i.exec(body.slice(after));
            const before = body.slice(0, m.index).trimEnd();
            const due = Number(m[1]) === found.length + 1 && !/(?:\b(?:from|in|of|to|and|or|for|by|with|see)|[(,])$/i.test(before);
            if (due || (time && Number(m[1]) !== 1)) {
                if (!found.length && Number(m[1]) !== 1) found.push({at: 0, text: 0, start: 0});
                const timed = time && found.length > 0;
                found.push({at: m.index, text: after + (timed ? time[0].length : 0), start: timed ? Math.round((Number(time[1]) * 60 + Number(time[2])) * 1000) : null});
            }
        }
        if (!found.length) found.push({at: 0, text: 0, start: 0});
        const intro = body.slice(0, found[0].at).trim();
        const shots = found.map((f, k) => {
            const raw = body.slice(f.text, k + 1 < found.length ? found[k + 1].at : body.length);
            let text = raw.trim();
            const cut = k > 0 ? H3_CUTS.find((c) => text.startsWith(`${c} `)) || "" : "";
            if (cut) text = text.slice(cut.length + 1);
            const gap = /\s*$/.exec(body.slice(0, f.at))[0] || " ";
            return {start: k > 0 ? f.start : 0, gap, cut, parts: h3Parse(text)};
        });
        return {intro, shots};
    }

    function h3Shot(start, cut) {
        return {start, gap: " ", cut: cut || "", parts: []};
    }

    function newH3() {
        return {intro: "", shots: [h3Shot(0)], sound: "", music: ""};
    }

    // the prompt taken apart: reference (it has the six sections of the reference layout), pre (what comes before the
    // description: the line about the pictures), the three fields (null for one it does not have), rest (what follows the
    // last field, after a blank line) and Forge's tags. fields: it has at least one of the field names or a [Shot 1]
    function h3Parts(prompt) {
        const source = String(prompt || "");
        const tags = uniqueTags(source.match(NETWORK_TAG) || []);
        const text = source.replace(new RegExp(`[ \\t]*${NETWORK_TAG.source}`, "gi"), "").trim();
        const out = {reference: H3_REFERENCE.test(text), fields: false, pre: "", body: "", sound: null, music: null, rest: "", tags};
        const keys = [...text.matchAll(H3_KEYS)];
        let lead = keys.length ? text.slice(0, keys[0].index).trim() : text;
        keys.forEach((m, i) => {
            const name = m[1].toLowerCase();
            let value = text.slice(m.index + m[0].length, i + 1 < keys.length ? keys[i + 1].index : text.length).trim();
            if (i === keys.length - 1 && name !== "integrated_multimodal_description") {
                const blank = /\n[ \t]*\n/.exec(value);
                if (blank) {
                    out.rest = value.slice(blank.index).trim();
                    value = value.slice(0, blank.index).trim();
                }
            }
            const key = {integrated_multimodal_description: "body", overall_soundscape: "sound", non_diegetic_music: "music"}[name];
            // a field written twice keeps both texts
            out[key] = [out[key], value].filter(Boolean).join(" ");
        });
        out.fields = keys.length > 0 || /^\s*\[Shot\s+1\]/im.test(text);
        if (keys.some((m) => m[1].toLowerCase() === "integrated_multimodal_description")) {
            out.pre = lead;
        } else {
            const line = H3_PICTURE_LINE.exec(lead);
            if (line) {
                out.pre = line[0].trim();
                lead = lead.slice(line[0].length).trim();
            }
            out.body = lead;
        }
        return out;
    }

    // the panel's shots from a prompt, times as written; a plain prompt becomes Shot 1. null for the reference layout.
    // duration, when given, is the clip to spread the shots over if none of them says its time
    function readH3(prompt, duration) {
        const parts = h3Parts(prompt);
        if (parts.reference) return null;
        const {intro, shots} = h3Shots(parts.body);
        // a shot without a time, or one not after the shot before it, gets a place of its own
        const sure = shots.filter((s) => s.start !== null);
        const step = sure.length > 1 ? Math.max(H3_MIN_SHOT, sure[sure.length - 1].start / (sure.length - 1)) : duration ? duration / shots.length : 2000;
        let untimed = 0;
        shots.forEach((s, k) => {
            if (k === 0) return;
            const last = shots[k - 1].start;
            if (s.start !== null && s.start > last) return;
            const next = shots.slice(k + 1).find((x) => x.start !== null && x.start > last);
            s.start = Math.round(next ? (last + next.start) / 2 : last + step);
            untimed += 1;
        });
        return {intro, shots, sound: parts.sound || "", music: /^n\/a\.?$/i.test(parts.music || "") ? "" : parts.music || "", untimed};
    }

    function h3ShotText(shot, k) {
        const text = h3PartsText(shot.parts);
        return `[Shot ${k + 1}]${k ? ` At ${h3Stamp(shot.start)},` : ""}${shot.cut && k ? ` ${shot.cut}` : ""}${text ? ` ${text}` : ""}`;
    }

    // the three fields. An empty soundscape is left out, since N/A there asks for silence; empty music is N/A
    function buildH3(model) {
        const shots = model.shots.map((s, k) => `${k ? s.gap || " " : ""}${h3ShotText(s, k)}`).join("");
        const intro = trimmed(model.intro);
        return [`integrated_multimodal_description: ${intro ? `${intro}${model.shots[0].gap || " "}` : ""}${shots}`,
            trimmed(model.sound) ? `overall_soundscape: ${trimmed(model.sound)}` : "",
            `non_diegetic_music: ${trimmed(model.music) || "N/A"}`].filter(Boolean).join("\n\n");
    }

    // what follows the fields in the prompt: words, then Forge's tags (the panel's Additional prompt)
    function h3Extra(prompt) {
        const parts = h3Parts(prompt);
        return [parts.rest, parts.tags.join(" ")].filter(Boolean).join(" ");
    }

    // the scene the prompt describes, to tell one from another: "" for none. The line about the pictures, what follows the
    // fields and Forge's tags are no part of it, so they may change without it
    function h3Scene(prompt) {
        const parts = h3Parts(prompt);
        return parts.fields || parts.body ? JSON.stringify([parts.body, parts.sound, parts.music]) : "";
    }

    // the prompt with the panel's fields in place of its own. What comes before them (the line about the pictures) stays;
    // after them options.extra (else what followed already) and the Forge tags the extra lacks. A prompt in the reference
    // layout comes back as it was
    function writeH3(prompt, model, options) {
        const parts = h3Parts(prompt);
        if (parts.reference) return String(prompt || "");
        let rest = parts.rest, tags = parts.tags;
        if (options && typeof options.extra === "string") {
            rest = options.extra.trim();
            tags = tagsToKeep(tags, rest, options.seenExtra);
        }
        const fields = buildH3(model);
        tags = uniqueTags(tags).filter((t) => !namesNetwork(`${fields} ${rest}`, t));
        // only tags go on the line of the music; words would read as more of it
        const words = splitTags(rest).text;
        const end = [rest, tags.join(" ")].filter(Boolean).join(" ");
        return [parts.pre, fields + (end ? (words ? "\n\n" : " ") + end : "")].filter(Boolean).join("\n\n");
    }

    // ---- changes to the shots ----

    function h3End(model, k, duration) {
        return k + 1 < model.shots.length ? model.shots[k + 1].start : duration;
    }

    function copyH3(model) {
        return {...model, shots: model.shots.map((s) => ({...s, parts: s.parts.map((p) => ({...p}))}))};
    }

    // the shots of a clip of from ms fitted to one of to ms: every time keeps its share of the clip
    function fitH3(model, from, to) {
        const out = copyH3(model);
        const n = out.shots.length, least = Math.min(H3_MIN_SHOT, to / n);
        out.shots.forEach((s, k) => {
            if (k) s.start = Math.min(Math.max(s.start * to / from, out.shots[k - 1].start + least), to - (n - k) * least);
            for (const p of s.parts) if (typeof p.at === "number") p.at = p.at * to / from;
        });
        return out;
    }

    // the length the shots of a prompt need when they pass the clip's end: half a shot more than the last cut
    function h3Length(model, duration) {
        const last = model.shots[model.shots.length - 1].start;
        return last < duration ? duration : last + last / Math.max(1, model.shots.length - 1) / 2;
    }

    // how long a line takes to say, in ms: about 2.8 words a second, or 6 characters where words are not spaced
    function h3SpeechTime(line) {
        const text = String(line || "").replace(/<[^>]*>/g, " ");
        const dense = (text.match(/[぀-ヿ㐀-鿿가-힯]/g) || []).length;
        return dense / 6 * 1000 + wordCount(text.replace(/[぀-ヿ㐀-鿿가-힯]/g, " ")) / 2.8 * 1000;
    }

    // where each part of a shot that runs from a to b is drawn: one after another by how much they say, each part that
    // says its time at that time. A guess but for those: the text only gives the order
    function layoutH3(parts, a, b) {
        const weight = (p) => (p.kind === "speech" ? Math.max(800, h3SpeechTime(p.line)) : p.kind === "camera" ? 700 : 400 + wordCount(p.text) * 60);
        const out = [];
        for (let i = 0; i < parts.length;) {
            let j = i + 1;
            while (j < parts.length && typeof parts[j].at !== "number") j += 1;
            const clip = (t) => Math.min(b, Math.max(a, t));
            let from = typeof parts[i].at === "number" ? clip(parts[i].at) : a;
            const to = Math.max(from, j < parts.length ? clip(parts[j].at) : b);
            const total = parts.slice(i, j).reduce((sum, p) => sum + weight(p), 0);
            // a lone short part does not fill a long shot
            const scale = Math.min(1, (to - from) / total) || 0;
            for (; i < j; i++) {
                const end = from + weight(parts[i]) * scale;
                out.push({from, to: end});
                from = end;
            }
        }
        return out;
    }

    const H3_LOWER = /^(The|A|An|She|He|They|It|Both|Her|His|Their|Its|Two|Three|Several|One|We|As|In|On|From)(?=\s)/;

    // a text's first letter where a sentence goes on ("the camera cuts to a close-up") or begins; names stay as they are
    function h3Case(text, begins) {
        return begins ? text.replace(/^[a-zß-öø-ÿ]/, (c) => c.toUpperCase()) : text.replace(H3_LOWER, (w) => w[0].toLowerCase() + w.slice(1));
    }

    // whether the sentence of a part goes on in the next one
    function h3GoesOn(part) {
        return !!part && H3_GOES_ON.test(trimmed(h3PartText(part)));
    }

    // whether part j of shot k goes on with a sentence: after "the camera cuts to", a time, a camera move it belongs to or
    // a part that ends in ";"
    function h3Inside(shot, j, k) {
        const p = shot.parts[j];
        return (j === 0 && k > 0) || typeof p.at === "number" || !!p.joined || h3GoesOn(shot.parts[j - 1]);
    }

    // a part's first letter, where it begins a sentence and where it goes on with one
    function h3Begin(part, begins) {
        if (part.kind === "action") part.text = h3Case(part.text, begins);
        else if (part.kind === "speech") part.lead = h3Case(part.lead, begins);
        else part.lower = !begins;
    }

    // the first letters of a shot's parts, after one was moved, added or given a time
    function tidyH3(shot, k) {
        shot.parts.forEach((p, i) => {
            const before = shot.parts[i - 1], next = shot.parts[i + 1];
            // a camera move and the words its sentence goes on with: apart, each is a sentence of its own
            if (p.joined && !before?.joins) delete p.joined;
            if (p.joins && !next?.joined) delete p.joins;
            if (i === 0) delete p.gap;
            else if (!p.gap && !p.joined) p.gap = " ";
            h3Begin(p, !h3Inside(shot, i, k));
            if (p.kind === "camera" && !p.joins && !p.end && !/[.!?]$/.test(p.rest || "")) p.end = ".";
        });
        return shot;
    }

    function splitH3(model, k, duration) {
        const shot = model.shots[k], end = h3End(model, k, duration);
        const mid = Math.round((shot.start + end) / 200) * 100;
        const at = mid > shot.start && mid < end ? mid : (shot.start + end) / 2;
        const spans = layoutH3(shot.parts, shot.start, end);
        const n = Math.max(shot.parts.length ? 1 : 0, spans.filter((s, i) => (typeof shot.parts[i].at === "number" ? shot.parts[i].at : (s.from + s.to) / 2) < at).length);
        const next = {...h3Shot(at, H3_CUTS[0]), parts: shot.parts.splice(n)};
        model.shots.splice(k + 1, 0, next);
        tidyH3(shot, k);
        tidyH3(next, k + 1);
    }

    function mergeH3(model, k) {
        const [next] = model.shots.splice(k + 1, 1);
        model.shots[k].parts.push(...next.parts);
        tidyH3(model.shots[k], k);
    }

    // the shot before takes the time of a deleted one (the next one, when it is the first)
    function deleteH3(model, k) {
        model.shots.splice(k, 1);
        if (k > 0) return;
        Object.assign(model.shots[0], {start: 0, cut: ""});
        tidyH3(model.shots[0], 0);
    }

    // part j of shot k put at t ms: in the shot that is there, before the first part drawn after it. Returns its new place
    function moveH3(model, k, j, t, duration) {
        const [part] = model.shots[k].parts.splice(j, 1);
        let to = model.shots.findIndex((s, i) => t < h3End(model, i, duration));
        if (to < 0) to = model.shots.length - 1;
        const shot = model.shots[to];
        if (typeof part.at === "number") part.at = t;
        const spans = layoutH3(shot.parts, shot.start, h3End(model, to, duration));
        let at = spans.findIndex((s, i) => (typeof shot.parts[i].at === "number" ? shot.parts[i].at : (s.from + s.to) / 2) > t);
        if (at < 0) at = shot.parts.length;
        shot.parts.splice(at, 0, part);
        if (to !== k) tidyH3(model.shots[k], k);
        tidyH3(shot, to);
        return [to, at];
    }

    // the words before a new spoken line of who ("S2")
    function h3Lead(who) {
        return `The speaker (${who}) says:`;
    }

    // a spoken line given to another speaker: the ID changes in the words before it, or joins them. "" takes it out
    function speakerH3(part, who) {
        if (!who) {
            part.lead = part.lead.replace(/\s*\(S\d+(?:\s*,\s*S\d+)*\)/g, "");
        } else if (h3SpeakersOf(part).length) {
            let last = -1;
            for (const m of part.lead.matchAll(H3_SPEAKER)) last = m.index;
            part.lead = part.lead.slice(0, last) + part.lead.slice(last).replace(/\([^)]*\)/, `(${who})`);
        } else if (!trimmed(part.lead) || trimmed(part.lead) === "The speaker says:") {
            part.lead = h3Lead(who);
        } else {
            part.lead = part.lead.replace(/\s*([:,.]?)\s*$/, ` (${who})$1`);
        }
    }

    // ---- undo in the H3 editor: the shots as they were, with the length of clip they were placed in ----

    function saveH3(st) {
        return {model: copyH3(st.model), duration: st.duration, selected: st.selected, part: st.part, extra: st.extra};
    }

    // a saved state back in the editor's: the shots fitted to the clip's length now. What the prompt holds is not undone
    function restoreH3(st, saved) {
        const model = saved.duration === st.duration ? copyH3(saved.model) : fitH3(saved.model, saved.duration, st.duration);
        return Object.assign(st, {model, selected: saved.selected, part: saved.part, extra: saved.extra, extraEdited: saved.extra !== st.seenExtra});
    }

    // what MiniMax's guide asks that the shots do not do yet, one line each; pre is what the prompt has before them
    function checkH3(model, duration, pre) {
        // the IDs given so far, by an action or by the words before a line
        const out = [], met = new Set(h3Ids(model.intro));
        model.shots.forEach((s, k) => {
            const name = `Shot ${k + 1}`, end = h3End(model, k, duration);
            if (!h3PartsText(s.parts)) {
                out.push(`${name} says nothing.`);
                return;
            }
            const first = s.parts[0];
            if (s.cut && k && (first.kind === "camera" || (first.kind === "speech" && !H3_SHOWS.test(first.lead)))) out.push(`${name} starts with "${s.cut}": put an action first that says what it shows.`);
            let last = s.start, speech = 0;
            for (const p of s.parts) {
                if (typeof p.at === "number") {
                    if (p.at < s.start || p.at >= end) out.push(`${name} says "${h3Seconds(p.at)} seconds", a time outside it.`);
                    else if (p.at < last) out.push(`${name} says its times out of order.`);
                    last = p.at;
                }
                if (p.kind !== "speech") {
                    h3IdsOf(p).forEach((who) => met.add(who));
                    continue;
                }
                speech += h3SpeechTime(p.line);
                if (!trimmed(p.line)) out.push(`${name} has a spoken line with no words.`);
                for (const who of h3SpeakersOf(p)) {
                    if (!met.has(who) && trimmed(p.lead) === h3Lead(who)) out.push(`Say who ${who} is the first time they speak: age, look and voice.`);
                }
                h3IdsOf(p).forEach((who) => met.add(who));
            }
            if (speech > (end - s.start) * 1.25) out.push(`${name} lasts ${h3Seconds(end - s.start)} s and its lines take about ${h3Seconds(Math.round(speech / 100) * 100)} s to say.`);
        });
        if (!trimmed(model.sound)) out.push("Soundscape is empty: say what we hear, or N/A for silence.");
        const line = H3_PICTURE_LINE.exec(pre || "");
        const marks = line ? [...line[0].matchAll(/from \[?Shot (\d+)\]?\) aligns with the (\d+(?:\.\d+)?)-second/gi)] : [];
        const mark = marks[marks.length - 1];
        if (mark && Number(mark[2]) > 0 && (Math.abs(Number(mark[2]) - duration / 1000) > 0.02 || Number(mark[1]) !== model.shots.length)) {
            out.push(`The line about the pictures puts the last one at ${mark[2]} s of Shot ${mark[1]}, and the clip ends at ${(duration / 1000).toFixed(2)} s in Shot ${model.shots.length}.`);
        }
        return out;
    }

    // ---- Caption of a clip (MAGI-2) ----
    // MAGI-2 makes picture and sound together, from a caption with a fixed form (Sand AI's prompt enhancer,
    // inference/prompt_enhancement/prompts/t2v.md): global_layer holds what stays the same through the clip, with
    // everyone and everything in it as <subject 1>, <object 1>..., and dynamic_layer a timeline of segments, the shots,
    // each with what its subjects do, its camera, its spoken lines and its sounds. It places nothing by coordinates:
    // where someone is goes in words. The MAGI-2 extension turns the JSON into the text the model reads.
    //
    // MAGI-2 moves what the caption says moves: someone in the picture without an action stands still like a statue. So a
    // shot lists the whole cast, each one in it or not, and checkMagi2 names who has no action.
    //
    // The panel: times in tenths of a second (whole numbers). A shot holds its end, the next one starts there.
    //   model: {scene, style, setting, light, ambience, language, cast, shots, raw}
    //   cast:  {kind: "subject" | "object", look, place, raw}
    //   shot:  {end, desc, framing, camera, parts, lines, sounds, raw, span}   parts: one for each of the cast
    //   part:  {on, action, place, raw, more}   line: {who, start, end, text, delivery, raw}   sound: {at, text, raw}
    // raw: the caption's own object it was read from, for the fields the panel does not show; more: further entries of the
    // same subject in the shot; span: the shot's times in the caption, which the times inside raw belong to.

    const MAGI2_FPS = 12.5;
    const MAGI2_FRAMES = 125;
    const MAGI2_MOVES = ["static camera", "slow push in", "slow pull out", "pan left", "pan right", "tilt up", "tilt down",
        "tracking shot from the side", "camera follows from behind", "orbit around them", "crane up", "handheld, slight shake"];
    const MAGI2_FRAMINGS = ["wide shot", "full shot", "medium shot", "close-up", "extreme close-up", "low angle", "high angle",
        "over the shoulder", "seen from the side"];
    const MAGI2_ID = /<(subject|object) (\d+)>/g;
    // the lists of a segment with times of their own that the panel does not show
    const MAGI2_TIMED = ["text_render", "causal_events"];

    // the clip's length in tenths of a second, from Forge's Frames and the MAGI-2 panel's FPS
    function magi2Duration(frames, fps) {
        return Math.max(1, Math.round(Number(frames) / (Number(fps) || MAGI2_FPS) * 10));
    }

    // the ratio the caption names for a picture of w x h: the nearest of the usual ones
    function magi2Aspect(w, h) {
        const far = ([a, b]) => Math.abs(Math.log((w / h) / (a / b)));
        return [[16, 9], [9, 16], [1, 1], [4, 3], [3, 4], [3, 2], [2, 3], [21, 9]].reduce((best, r) => (far(r) < far(best) ? r : best)).join(":");
    }

    // 75 -> "00:07.5"
    function magi2Time(tenths) {
        const t = Math.max(0, Math.round(tenths));
        return `${String(Math.floor(t / 600)).padStart(2, "0")}:${String(Math.floor(t / 10) % 60).padStart(2, "0")}.${t % 10}`;
    }

    function magi2Range(a, b) {
        return `${magi2Time(a)}-${magi2Time(b)}`;
    }

    // the times in "00:04.0-00:07.5" or "00:04.0", in tenths; null without one
    function parseMagi2Range(text) {
        const found = [...String(text || "").matchAll(/(\d{1,2}):(\d{2}(?:\.\d+)?)/g)].map((m) => Math.round((Number(m[1]) * 60 + Number(m[2])) * 10));
        return found.length ? [found[0], found.length > 1 ? found[1] : found[0]] : null;
    }

    function magi2Part(on = true) {
        return {on, action: "", place: "", raw: null, more: []};
    }

    function magi2Shot(end, cast) {
        return {end, desc: "", framing: "", camera: "", parts: Array.from({length: cast}, () => magi2Part()), lines: [], sounds: [], raw: null, span: null};
    }

    function newMagi2(duration) {
        return {scene: "", style: "", setting: "", light: "", ambience: "", language: "", cast: [], shots: [magi2Shot(duration, 0)], raw: null};
    }

    function magi2Start(model, k) {
        return k > 0 ? model.shots[k - 1].end : 0;
    }

    // <subject 1>, <object 1>, <subject 2>: each kind counted by itself, in the order of the cast
    function magi2Id(model, i) {
        const kind = model.cast[i].kind;
        return `<${kind} ${model.cast.slice(0, i + 1).filter((c) => c.kind === kind).length}>`;
    }

    function isMagi2(o) {
        const object = (v) => !!v && typeof v === "object" && !Array.isArray(v);
        return object(o) && object(o.global_layer) && object(o.dynamic_layer) && Array.isArray(o.dynamic_layer.timeline_segments);
    }

    // the prompt split into its caption (null when it holds none), the words after it and Forge's tags
    function magi2Parts(prompt) {
        return captionParts(prompt, isMagi2);
    }

    function parseMagi2(prompt) {
        return magi2Parts(prompt).caption;
    }

    function magi2Extra(prompt) {
        const parts = magi2Parts(prompt);
        return [parts.rest, parts.tags.join(" ")].filter(Boolean).join(" ");
    }

    function cloned(value) {
        return value === undefined || value === null ? value : JSON.parse(JSON.stringify(value));
    }

    // object[path] = value, the objects on the way made as needed. Nothing is made for an empty value, and a field that
    // has the same words already stays as it is written
    function setWords(object, path, value) {
        const keys = path.split("."), last = keys.pop();
        let at = object;
        for (const key of keys) {
            if (!at[key] || typeof at[key] !== "object") {
                if (!value) return;
                at[key] = {};
            }
            at = at[key];
        }
        if (value ? trimmed(at[last]) !== value : trimmed(at[last])) at[last] = value;
    }

    function wordsAt(object, path) {
        const value = path.split(".").reduce((o, key) => (o && typeof o === "object" ? o[key] : undefined), object);
        return typeof value === "string" ? value.trim() : "";
    }

    // the times inside a part of the caption the panel does not show, moved with their shot
    function moveTimes(value, from, to) {
        if (!from || !to || (from[0] === to[0] && from[1] === to[1])) return value;
        const scale = (to[1] - to[0]) / Math.max(1, from[1] - from[0]);
        const move = (t) => Math.max(to[0], Math.min(to[1], Math.round(to[0] + (t - from[0]) * scale)));
        const walk = (v, key) => {
            if (Array.isArray(v)) return v.map((x) => walk(x, key));
            if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x, k)]));
            const times = typeof v === "string" && /^timestamp/.test(key || "") ? parseMagi2Range(v) : null;
            return !times ? v : /-/.test(v) ? magi2Range(move(times[0]), move(times[1])) : magi2Time(move(times[0]));
        };
        return walk(value);
    }

    const MAGI2_FIELDS = [["scene", "description"], ["style", "aesthetics.style"], ["ambience", "audio_baseline.ambience"],
        ["language", "audio_baseline.dialogue.language"], ["light", "lighting_baseline.conditions"], ["setting", "environment_baseline.background_setting"]];

    function magi2Segment(model, k) {
        const shot = model.shots[k], span = [magi2Start(model, k), shot.end], range = magi2Range(...span);
        const out = cloned(shot.raw) || {};
        for (const key of MAGI2_TIMED) if (out[key]) out[key] = moveTimes(out[key], shot.span, span);
        if (out.audio?.ambience_deltas) out.audio.ambience_deltas = moveTimes(out.audio.ambience_deltas, shot.span, span);
        out.segment_basic_info = {timestamp_range: range, ...(out.segment_basic_info || {})};
        out.segment_basic_info.timestamp_range = range;
        setWords(out, "segment_basic_info.segment_description", trimmed(shot.desc));
        setWords(out, "segment_basic_info.camera_delta.composition", trimmed(shot.framing));
        setWords(out, "segment_basic_info.camera_delta.camera_movement.type", trimmed(shot.camera));
        const lists = {object: [], subject: []};
        model.cast.forEach((member, i) => {
            const part = shot.parts[i];
            if (!part.on) return;
            const kind = member.kind, action = kind === "subject" ? "action.primary_action" : "dynamic_state.state_change";
            const entry = {[`${kind}_id`]: "", timestamp: range, [`number_of_${kind}s`]: 1, ...moveTimes(cloned(part.raw) || {}, shot.span, span)};
            entry[`${kind}_id`] = magi2Id(model, i);
            setWords(entry, "spatial_position.location", trimmed(part.place));
            setWords(entry, action, trimmed(part.action));
            lists[kind].push(entry, ...part.more.map((m) => ({...moveTimes(cloned(m), shot.span, span), [`${kind}_id`]: magi2Id(model, i)})));
        });
        for (const [key, list] of [["objects", lists.object], ["alive_subjects", lists.subject]]) if (list.length || out[key]) out[key] = list;
        const lines = shot.lines.filter((l) => model.cast[l.who]).map((l) => {
            const line = {timestamp: "", speaker: "", text: "", ...(cloned(l.raw) || {})};
            Object.assign(line, {timestamp: magi2Range(l.start, l.end), speaker: magi2Id(model, l.who), text: trimmed(l.text)});
            setWords(line, "delivery", trimmed(l.delivery));
            return line;
        });
        const sounds = shot.sounds.map((s) => ({timestamp: "", sound_description: "", ...(cloned(s.raw) || {}), ...{timestamp: magi2Time(s.at), sound_description: trimmed(s.text)}}));
        if (lines.length || sounds.length || out.audio) {
            out.audio = out.audio || {};
            if (lines.length || out.audio.dialogue_lines) out.audio.dialogue_lines = lines;
            if (sounds.length || out.audio.special_audio_events) out.audio.special_audio_events = sounds;
        }
        return out;
    }

    // the caption as an object. aspect: "16:9", or nothing to leave it as it is
    function magi2Object(model, aspect) {
        const caption = cloned(model.raw) || {};
        const global = caption.global_layer || {};
        for (const [key, path] of MAGI2_FIELDS) setWords(global, path, trimmed(model[key]));
        const statics = {object: [], subject: []};
        model.cast.forEach((member, i) => {
            const entry = {[`${member.kind}_id`]: "", ...(cloned(member.raw) || {})};
            entry[`${member.kind}_id`] = magi2Id(model, i);
            setWords(entry, "description", trimmed(member.look));
            setWords(entry, "position", trimmed(member.place));
            statics[member.kind].push(entry);
        });
        for (const [key, list] of [["objects_static", statics.object], ["alive_subjects_static", statics.subject]]) if (list.length || global[key]) global[key] = list;
        const speakers = [...new Set(model.shots.flatMap((s) => s.lines).map((l) => l.who).filter((i) => model.cast[i]))].sort((a, b) => a - b);
        if (speakers.length || global.audio_baseline?.dialogue?.speaker_tags) {
            global.audio_baseline = global.audio_baseline || {};
            global.audio_baseline.dialogue = {...(global.audio_baseline.dialogue || {}), speaker_tags: speakers.map((i) => magi2Id(model, i))};
        }
        global.video_metadata = {...(global.video_metadata || {}), duration: model.shots[model.shots.length - 1].end / 10};
        if (aspect) global.video_metadata.aspect_ratio = aspect;
        return {...caption, global_layer: global, dynamic_layer: {...(caption.dynamic_layer || {}), timeline_segments: model.shots.map((s, k) => magi2Segment(model, k))}};
    }

    function buildMagi2(model, aspect) {
        return JSON.stringify(magi2Object(model, aspect));
    }

    // the panel's model from the caption in the prompt; null when it holds none
    function readMagi2(prompt) {
        const caption = parseMagi2(prompt);
        if (!caption) return null;
        const global = caption.global_layer, list = (v) => (Array.isArray(v) ? v.filter((x) => x && typeof x === "object" && !Array.isArray(x)) : []);
        const model = {cast: [], shots: [], raw: cloned(caption)};
        for (const [key, path] of MAGI2_FIELDS) model[key] = wordsAt(global, path);
        const known = new Map();
        const meet = (kind, id, raw) => {
            const name = trimmed(id);
            if (!known.has(name)) {
                known.set(name, model.cast.length);
                model.cast.push({kind, look: wordsAt(raw, "description"), place: wordsAt(raw, "position"), raw: cloned(raw)});
            }
            return known.get(name);
        };
        for (const s of list(global.alive_subjects_static)) meet("subject", s.subject_id, s);
        for (const o of list(global.objects_static)) meet("object", o.object_id, o);
        const segments = list(caption.dynamic_layer.timeline_segments).map((s) => [s, parseMagi2Range(s.segment_basic_info?.timestamp_range)])
            .filter(([, range]) => range && range[1] > range[0]).sort((a, b) => a[1][0] - b[1][0]);
        // someone who shows up in a shot without being introduced belongs to the cast too
        for (const [s] of segments) {
            for (const e of list(s.alive_subjects)) meet("subject", e.subject_id, null);
            for (const e of list(s.objects)) meet("object", e.object_id, null);
            for (const l of list(s.audio?.dialogue_lines)) if (/^<object /.test(trimmed(l.speaker))) meet("object", l.speaker, null); else meet("subject", l.speaker, null);
        }
        segments.forEach(([s, range]) => {
            const shot = {...magi2Shot(range[1], 0), desc: wordsAt(s, "segment_basic_info.segment_description"), framing: wordsAt(s, "segment_basic_info.camera_delta.composition"),
                camera: wordsAt(s, "segment_basic_info.camera_delta.camera_movement.type"), raw: cloned(s), span: range};
            shot.parts = model.cast.map(() => magi2Part(false));
            for (const [kind, entries, action] of [["subject", s.alive_subjects, "action.primary_action"], ["object", s.objects, "dynamic_state.state_change"]]) {
                for (const e of list(entries)) {
                    const part = shot.parts[known.get(trimmed(e[`${kind}_id`]))];
                    if (part.on) part.more.push(cloned(e));
                    else Object.assign(part, {on: true, action: wordsAt(e, action), place: wordsAt(e, "spatial_position.location"), raw: cloned(e)});
                }
            }
            for (const l of list(s.audio?.dialogue_lines)) {
                const [a, b] = parseMagi2Range(l.timestamp) || range;
                shot.lines.push({who: known.get(trimmed(l.speaker)), start: a, end: Math.max(a + 1, b), text: wordsAt(l, "text"), delivery: wordsAt(l, "delivery"), raw: cloned(l)});
            }
            for (const e of list(s.audio?.special_audio_events)) shot.sounds.push({at: (parseMagi2Range(e.timestamp) || range)[0], text: wordsAt(e, "sound_description"), raw: cloned(e)});
            model.shots.push(shot);
        });
        if (!model.shots.length) model.shots.push(magi2Shot(Math.max(1, Math.round((Number(global.video_metadata?.duration) || 10) * 10)), model.cast.length));
        // the raw parts live in the cast and the shots from here on
        delete model.raw.global_layer.alive_subjects_static;
        delete model.raw.global_layer.objects_static;
        delete model.raw.dynamic_layer.timeline_segments;
        return model;
    }

    // the clip fitted to duration tenths: every time keeps its share, and lines and sounds stay inside their shot
    function fitMagi2(model, duration) {
        const old = model.shots[model.shots.length - 1].end || duration, n = model.shots.length;
        if (old === duration) return model;
        const scale = (t) => Math.round(t * duration / old);
        let start = 0;
        const shots = model.shots.map((s, k) => {
            const from = start, end = k === n - 1 ? duration : Math.min(Math.max(scale(s.end), from + 1), duration - (n - 1 - k));
            start = end;
            return {...s, end, lines: s.lines.map((l) => {
                const a = Math.min(Math.max(scale(l.start), from), end - 1);
                return {...l, start: a, end: Math.min(Math.max(scale(l.end), a + 1), end)};
            }), sounds: s.sounds.map((x) => ({...x, at: Math.min(Math.max(scale(x.at), from), end)}))};
        });
        return {...model, shots};
    }

    // ---- changes to the clip ----

    // every <subject N> in the words of the model follows its member: before and after are the IDs by member (null: gone)
    function renameMagi2(model, before, after) {
        const names = new Map(before.map((id, i) => [id, after[i]]).filter(([a, b]) => b && a !== b));
        if (!names.size) return model;
        const walk = (v) => (typeof v === "string" ? v.replace(MAGI2_ID, (id) => names.get(id) || id)
            : Array.isArray(v) ? v.map(walk) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)])) : v);
        return walk(model);
    }

    function magi2Ids(model) {
        return model.cast.map((c, i) => magi2Id(model, i));
    }

    function addMagi2Member(model, kind) {
        model.cast.push({kind, look: "", place: "", raw: null});
        for (const shot of model.shots) shot.parts.push(magi2Part());
        return model;
    }

    function removeMagi2Member(model, i) {
        const before = magi2Ids(model);
        const next = {...model, cast: model.cast.filter((c, j) => j !== i), shots: model.shots.map((s) => ({...s, parts: s.parts.filter((p, j) => j !== i),
            lines: s.lines.filter((l) => l.who !== i).map((l) => ({...l, who: l.who > i ? l.who - 1 : l.who}))}))};
        const after = magi2Ids(next);
        after.splice(i, 0, null);
        return renameMagi2(next, before, after);
    }

    function setMagi2Kind(model, i, kind) {
        const before = magi2Ids(model);
        // what the other kind's entries say stays in the words the panel shows; the rest of their fields has another form
        const next = {...model, cast: model.cast.map((c, j) => (j === i ? {...c, kind, raw: null} : c)),
            shots: model.shots.map((s) => ({...s, parts: s.parts.map((p, j) => (j === i ? {...p, raw: null, more: []} : p))}))};
        return renameMagi2(next, before, magi2Ids(next));
    }

    // two shots of one, at its middle: the second shows the same people, who need something to do there
    function splitMagi2(model, k) {
        const s = model.shots[k], from = magi2Start(model, k), mid = Math.round((from + s.end) / 2);
        const second = {...magi2Shot(s.end, 0), parts: s.parts.map((p) => ({...magi2Part(p.on), place: p.place})), lines: s.lines.filter((l) => l.start >= mid),
            sounds: s.sounds.filter((x) => x.at >= mid)};
        const first = {...s, end: mid, lines: s.lines.filter((l) => l.start < mid).map((l) => ({...l, end: Math.min(l.end, mid)})), sounds: s.sounds.filter((x) => x.at < mid)};
        model.shots.splice(k, 1, first, second);
        return model;
    }

    function mergeMagi2(model, k) {
        const [a, b] = [model.shots[k], model.shots[k + 1]], both = (x, y) => [trimmed(x), trimmed(y)].filter(Boolean).join(" ");
        const parts = a.parts.map((p, i) => {
            const q = b.parts[i];
            return !p.on ? q : !q.on ? p : {...p, action: both(p.action, q.action), place: p.place || q.place};
        });
        model.shots.splice(k, 2, {...a, end: b.end, desc: both(a.desc, b.desc), parts, lines: [...a.lines, ...b.lines], sounds: [...a.sounds, ...b.sounds]});
        return model;
    }

    function deleteMagi2(model, k) {
        if (k > 0) model.shots[k - 1].end = model.shots[k].end;
        model.shots.splice(k, 1);
        return model;
    }

    // the line between shot k and the next one, moved to t: what is inside them stays inside
    function cutMagi2(model, k, t) {
        const a = model.shots[k], b = model.shots[k + 1];
        const end = a.end = Math.max(magi2Start(model, k) + 1, Math.min(b.end - 1, t));
        for (const l of a.lines) { l.start = Math.min(l.start, end - 1); l.end = Math.min(l.end, end); }
        for (const x of a.sounds) x.at = Math.min(x.at, end);
        for (const l of b.lines) { l.start = Math.max(l.start, end); l.end = Math.max(l.end, l.start + 1); }
        for (const x of b.sounds) x.at = Math.max(x.at, end);
        return model;
    }

    // what the caption lacks for a good clip, one line each
    function checkMagi2(model) {
        const out = [];
        if (!trimmed(model.scene)) out.push("Scene is empty.");
        model.cast.forEach((c, i) => {
            if (!trimmed(c.look)) out.push(`${magi2Id(model, i)} has no description.`);
            if (!model.shots.some((s) => s.parts[i].on)) out.push(`${magi2Id(model, i)} is in no shot.`);
        });
        model.shots.forEach((s, k) => {
            const name = `Shot ${k + 1}`;
            if (!trimmed(s.desc)) out.push(`${name} does not say what we see.`);
            const still = model.cast.map((c, i) => i).filter((i) => model.cast[i].kind === "subject" && s.parts[i].on && !trimmed(s.parts[i].action));
            if (still.length) out.push(`${name}: ${still.map((i) => magi2Id(model, i)).join(" and ")} ${still.length > 1 ? "have" : "has"} no action and will stand still like a statue.`);
            for (const l of s.lines) {
                if (!trimmed(l.text)) out.push(`${name} has a spoken line without words.`);
                else if (!s.parts[l.who]?.on) out.push(`${name}: ${magi2Id(model, l.who)} speaks and is not in the shot.`);
            }
            if (s.sounds.some((x) => !trimmed(x.text))) out.push(`${name} has a sound without words.`);
        });
        const ids = new Set(magi2Ids(model));
        const strangers = new Set((JSON.stringify([model.scene, model.setting, model.shots.map((s) => [s.desc, s.parts.filter((p) => p.on).map((p) => p.action)])]).match(MAGI2_ID) || []).filter((id) => !ids.has(id)));
        if (strangers.size) out.push(`${[...strangers].join(" and ")} ${strangers.size > 1 ? "are" : "is"} named and not in the list of who is in it.`);
        return out;
    }

    // the prompt with the caption, then options.extra (else what followed it already) and the tags the extra lacks
    function writeMagi2(prompt, model, options) {
        const parts = magi2Parts(prompt);
        if (options && typeof options.extra === "string") {
            const extra = options.extra.trim();
            Object.assign(parts, {rest: extra, tags: tagsToKeep(parts.tags, extra, options.seenExtra)});
        } else if (!parts.caption) {
            parts.rest = "";
        }
        return joinMoss(buildMagi2(model, options?.aspect), parts);
    }

    // a MAGI-2 checkpoint: its own names, and the EntroPack ones, which do not say MAGI-2
    function isMagi2Model(preset, checkpoint) {
        return preset === "magi2" || /(?<![a-z])magi[\s_.-]?2(?!\d)|(?:^|[\\/])entropack[\s_.-]?\d/i.test(String(checkpoint || ""));
    }

    // a MiniMax H3 checkpoint that makes videos: not MiniMax-H3-Image nor P-H3-Image, which only make still pictures
    function isH3Video(preset, checkpoint) {
        const name = String(checkpoint || "");
        if (/(?<![a-z])p[\s_.-]?h3(?![a-z0-9])|h3[\s_.-]*(?:image|img)(?![\s_.-]*(?:to|2))/i.test(name)) return false;
        if (/minimax[\s_.-]*h3(?![0-9])|fast[\s_.-]?h3(?![0-9])|(?<![a-z0-9])h3(?![a-z0-9])/i.test(name)) return true;
        return preset === "h3";
    }

    // the architecture of the UI preset called name, in lowercase: from archs (each preset's name and its architecture,
    // lib_regional_boxes/presets.py), or the name itself when archs does not have it. Since Forge Neo's preset rewrite
    // the dropdown shows a preset's name ("PAN 2", or one made in the Preset Editor); before it, the architecture ("pan2")
    function presetArch(name, archs) {
        const value = String(name || "").trim();
        if (!value) return "";
        return String(archs && Object.hasOwn(archs, value) ? archs[value] : value).trim().toLowerCase();
    }

    // Cloud API (sd-cloud-api): the hosted models that read one of these formats. The coordinates go out of the prompt
    // into the model's own field (FLUX 3, FLUX 3.1 and Klein: bounding_boxes; Krea v3 Edit: regions, boxes on the
    // reference pictures only); MOSS-Image and Ideogram read their layout in the prompt, as the local models do
    const CLOUD_FORMATS = [
        [/^blackforestlabs\/flux-3/i, FORMATS.coords],
        [/^krea\/v3\/edit/i, FORMATS.coords],
        [/(^|\/)moss-image(\/|$)/i, FORMATS.moss],
        [/^ideogram\/v4/i, FORMATS.ideogram],
    ];

    function cloudFormat(endpoint) {
        const id = String(endpoint || "");
        const hit = CLOUD_FORMATS.find(([pattern]) => pattern.test(id));
        return hit ? hit[1] : FORMATS.none;
    }

    // Auto: coordinates for FLUX 3, marks for Qwen-Image 2.1, layout JSON for MOSS-Image, layers for Ming-Image, a JSON
    // caption for Ideogram 4 and 4.6, a world-state caption for PAN 2, shots for MiniMax H3 (its video models only),
    // nothing for the other models. preset is the UI preset's architecture (presetArch), not its name. cloud is the
    // tab's entry of window.sdCloudApi ({active, endpoint}): while the Cloud API generates, its model decides
    function resolveFormat(choice, preset, checkpoint, cloud) {
        if ([FORMATS.coords, FORMATS.marks, FORMATS.moss, FORMATS.ming, FORMATS.ideogram, FORMATS.pan2, FORMATS.h3, FORMATS.magi2].includes(choice)) return choice;
        if (cloud && cloud.active) return cloudFormat(cloud.endpoint);
        const loaded = `${preset || ""} ${checkpoint || ""}`;
        if (preset === "pan2" || /(?<![a-z])pan[\s_.-]?2(?!\d)/i.test(checkpoint || "")) return FORMATS.pan2;
        if (/flux[-_.]?3/i.test(loaded)) return FORMATS.coords;
        if (preset === "qwen21" || /qwen[\s_.-]*(image)?[\s_.-]*2[\s_.]?1/i.test(checkpoint || "")) return FORMATS.marks;
        if (preset === "moss" || /moss/i.test(checkpoint || "")) return FORMATS.moss;
        if (preset === "ideogram" || preset === "ideogram4" || /ideogram/i.test(checkpoint || "")) return FORMATS.ideogram;
        // "ming" as a word of its own: not the one in "streaming" or "warming"
        if (preset === "ming" || /(?<![a-z])ming(?![a-z])/i.test(checkpoint || "")) return FORMATS.ming;
        if (isH3Video(preset, checkpoint)) return FORMATS.h3;
        if (isMagi2Model(preset, checkpoint)) return FORMATS.magi2;
        return FORMATS.none;
    }

    const api = {KINDS, FORMATS, PALETTE, buildLayout, writeLayout, readLayout, findLayoutSpan, elementJson, isComplete,
        buildNotes, writeNotes, marksPayload, marksOf, MOSS_LABELS, MOSS_CANVASES, mossBox, gridBox, isMossComplete, mossTag, parseMoss,
        mossParts, mossExtra, layoutStripped, wholeScene, plainScene, mossCaption, parseMeta, mossTags, writeMoss, readMoss, mossOutOfBounds, rescaleMoss,
        mingAspect, mingCoords, parseMingCoords, mingHex, mingColors, parseColorList, isMingComplete, mingTag, mingLayer,
        mingStringify, mingParts, parseMing, mingCanvas, mingExtra, writeMing, readMing, mingWrittenAspect, rescaleMing,
        IDEOGRAM_LABELS, IDEOGRAM_ELEMENT_COLORS, ideogramBox, parseIdeogramBox, isIdeogramComplete, missingField, skippedWarning, ideogramTag, ideogramElement, ideogramParts,
        parseIdeogram, ideogramFields, ideogramExtra, writeIdeogram, readIdeogram, moveBox, resizeBox, centerBox, resizeByTarget, createHistory, GUIDES,
        snapTargets, snapMove, snapPoint, clampView, zoomView,
        cardPrompt, hasNetwork, toggleNetwork,
        PAN2_CAMERA, pan2Id, pan2Duration, pan2Range, parsePan2Range, newPan2, pan2Object, buildPan2, parsePan2, pan2Parts, pan2Extra, readPan2,
        fitPan2, checkPan2, writePan2,
        H3_MOVES, H3_CUTS, h3Duration, h3Stamp, parseH3Stamp, h3Seconds, h3PartText, h3Parse, h3Parts, h3Speakers, h3SpeakersOf, h3Known, newH3, readH3, buildH3,
        h3Extra, h3Scene, writeH3, h3Length, fitH3, copyH3, h3SpeechTime, layoutH3, tidyH3, splitH3, mergeH3, deleteH3, moveH3, h3Lead, speakerH3, checkH3,
        saveH3, restoreH3,
        MAGI2_MOVES, MAGI2_FRAMINGS, magi2Duration, magi2Aspect, magi2Time, magi2Range, parseMagi2Range, newMagi2, magi2Id, magi2Object, buildMagi2, parseMagi2,
        magi2Parts, magi2Extra, readMagi2, fitMagi2, addMagi2Member, removeMagi2Member, setMagi2Kind, splitMagi2, mergeMagi2, deleteMagi2, cutMagi2,
        checkMagi2, writeMagi2,
        presetArch, resolveFormat, cloudFormat, CLOUD_FORMATS};
    if (typeof module !== "undefined" && module.exports) {
        module.exports = api;
        return;
    }
    window.RegionalBoxes = api;

    // ---- the panel ----

    // each UI preset's architecture by its name (GET regional-boxes/v1/preset-archs), loaded with the page; empty on a
    // Forge Neo from before the preset rewrite, where the dropdown shows the architecture. A name it does not have, while
    // it has others, is a preset added since: the map is asked for again, once for that name
    let presetArchs = {};
    const presetArchsAsked = new Set();
    function loadPresetArchs(name = null) {
        if (name !== null) {
            if (presetArchsAsked.has(name)) return;
            presetArchsAsked.add(name);
        }
        fetch("regional-boxes/v1/preset-archs")
            .then((response) => (response.ok ? response.json() : null))
            .then((data) => {
                if (data && typeof data === "object" && !Array.isArray(data)) presetArchs = data;
            })
            .catch(() => {});
    }
    // whether the extension escapes the layout's braces for Dynamic Prompts (GET regional-boxes/v1/dynamic-prompts): only
    // with a dynamicprompts library that reads \\{ (0.32 and newer); not known yet or no answer, not
    let dynamicPromptsEscapes = false;
    const dynamicPromptsListeners = [];  // each panel's checkSize, run again once the answer is in
    function loadDynamicPromptsEscapes() {
        fetch("regional-boxes/v1/dynamic-prompts")
            .then((response) => (response.ok ? response.json() : null))
            .then((data) => {
                dynamicPromptsEscapes = data?.escapes === true;
                dynamicPromptsListeners.forEach((listener) => listener());
            })
            .catch(() => {});
    }
    function currentPresetArch() {
        const name = gradioApp().querySelector("#forge_ui_preset input")?.value?.trim() || "";
        if (name && Object.keys(presetArchs).length && !Object.hasOwn(presetArchs, name)) loadPresetArchs(name);
        return presetArch(name, presetArchs);
    }

    const LABELS = {place: "place", add: "add new", ref: "from reference", remove: "remove"};
    const FORMAT_LABELS = {auto: "Auto (by the loaded model or the Cloud API model)", coords: "FLUX 3 Image Klein (coordinates in the prompt)", marks: "Qwen-Image 2.1 (marks on the picture)",
        moss: "MOSS-Image (layout JSON in the prompt)", ming: "Ming-Image (layers JSON in the prompt)",
        ideogram: "Ideogram 4 / 4.6 (JSON caption in the prompt)", pan2: "PAN 2 (timeline of the clip in the prompt)",
        h3: "MiniMax H3 video (timeline of the shots in the prompt)", magi2: "MAGI-2 (timeline of the shots in the prompt)"};

    function el(tag, attrs, ...children) {
        const node = document.createElement(tag);
        for (const [k, v] of Object.entries(attrs || {})) {
            if (k === "class") node.className = v;
            else if (k.startsWith("on")) node.addEventListener(k.slice(2), v);
            else if (v !== undefined && v !== null && v !== false) node.setAttribute(k, v === true ? "" : v);
        }
        for (const c of children) node.append(c);
        return node;
    }

    // a field Tag Autocomplete may complete, in a box of its own: its results are placed from the field's offset in
    // its container, which is right only when the field starts at the container's left edge
    function suggesting(field) {
        return el("span", {class: "regional-boxes-ac-wrap"}, field);
    }

    // a label's words in the accordion and its short form in the workspace's toolbar (style.css shows one of them)
    function longShort(long, short) {
        return [el("span", {class: "regional-boxes-long"}, long), el("span", {class: "regional-boxes-short"}, short)];
    }

    // a describing field: a line in a row of the accordion's list that grows with its words (see growField), a few
    // lines in the workspace's selected box
    function textField(wide, attrs, value) {
        const node = wide ? el("textarea", {...attrs, rows: "4"})
            : el("textarea", {...attrs, rows: "1", class: `${attrs.class || ""} regional-boxes-grow`.trim()});
        node.value = value || "";
        return node;
    }

    // a field that grows with its words up to a few lines, then scrolls: CSS field-sizing where the browser has it,
    // else its height follows its text as it is typed or focused
    const GROWS_BY_CSS = typeof CSS !== "undefined" && typeof CSS.supports === "function" && CSS.supports("field-sizing", "content");

    function growField(node) {
        if (GROWS_BY_CSS || !node || !node.classList || !node.classList.contains("regional-boxes-grow") || !node.offsetParent) return;
        node.style.height = "auto";
        if (!node.value) return;
        const max = parseFloat(getComputedStyle(node).maxHeight) || Infinity;
        node.style.height = `${Math.min(node.scrollHeight + 2, max)}px`;
    }

    // a field of a row as it goes into the row: in the selected box of the workspace (wide), under a caption of its own
    // with the extras (a + LoRA) beside the caption; in the accordion's list, as it was, the extras after it
    function fieldParts(wide, label, node, ...extras) {
        if (!wide) return [node, ...extras];
        const input = node.matches("input, textarea, select") ? node : node.querySelector("input, textarea, select");
        if (input && !input.getAttribute("aria-label")) input.setAttribute("aria-label", label);
        return [el("div", {class: "regional-boxes-field"}, el("div", {class: "regional-boxes-field-head"}, el("span", {}, label), ...extras), node)];
    }

    function setValue(textarea, value) {
        if (!textarea || textarea.value === value) return;
        textarea.value = value;
        textarea.dispatchEvent(new Event("input", {bubbles: true}));
    }

    const GUIDES_KEY = "regional-boxes-guides";
    const PICTURE_KEY = "regional-boxes-picture";

    function savedGuides() {
        try {
            const saved = localStorage.getItem(GUIDES_KEY);
            return saved in GUIDES ? saved : "off";
        } catch (e) {
            return "off";
        }
    }

    const SNAP_KEY = "regional-boxes-snap";

    // whether the boxes snap to the lines (on unless turned off)
    function savedSnap() {
        try {
            return localStorage.getItem(SNAP_KEY) !== "off";
        } catch (e) {
            return true;
        }
    }

    // how strong the picture behind the boxes is, in percent
    function savedPicture() {
        try {
            const saved = parseInt(localStorage.getItem(PICTURE_KEY), 10);
            return saved >= 0 && saved <= 100 ? saved : 75;
        } catch (e) {
            return 75;
        }
    }

    const BOX_LABELS_KEY = "regional-boxes-labels";
    // what the boxes' tags show on the frame: their words, only their number, or nothing but the selected box's
    const BOX_LABELS = {words: "Words", number: "Numbers", none: "None"};

    function savedBoxLabels() {
        try {
            const saved = localStorage.getItem(BOX_LABELS_KEY);
            return saved in BOX_LABELS ? saved : "words";
        } catch (e) {
            return "words";
        }
    }

    function keep(key, value) {
        try {
            localStorage.setItem(key, value);
        } catch (e) {
            // no storage (a private window): the choice lasts until the page is reloaded
        }
    }

    function numberOf(root, id, fallback) {
        const input = root.querySelector(`#${id} input[type=number]`);
        const v = input ? parseFloat(input.value) : NaN;
        return v > 0 ? v : fallback;
    }

    // ---- the LoRA picker: the cards of Forge's Lora tab, in a list to search, for a field of the panel ----
    // open(anchor, field, apply): shown under anchor; a pick hands apply() the field's value with the card's text
    // added, or taken out when that LoRA is already in it. The card's negative text goes to the negative prompt, as a
    // click on the card would add it.

    const LORA_SHOWN = 80;

    // Forge's settings: script.js declares them with `let opts`, so they are a global name but not window.opts
    function forgeOpts() {
        try {
            // eslint-disable-next-line no-undef
            return (typeof opts !== "undefined" && opts) || window.opts || {};
        } catch (e) {
            return {};
        }
    }

    function createLoraPicker(app, tab, host) {
        const search = el("input", {type: "text", class: "regional-boxes-lora-search", placeholder: "Search the LoRAs: name or folder"});
        const listNode = el("div", {class: "regional-boxes-lora-list"});
        const node = el("div", {class: "regional-boxes-lora"}, search, listNode);
        node.style.display = "none";
        host.append(node);
        let target = null, cards = [];

        function load() {
            cards = Array.from(app.querySelectorAll(`#${tab}_lora_cards_html .card[onclick]`)).map((card) => {
                const name = card.dataset.name || card.querySelector(".name")?.textContent || "";
                const parts = String(card.dataset.sortPath || "").split(/[\\/]/);
                const folder = parts.length > 1 && !/^loras?$/i.test(parts[parts.length - 2]) ? parts[parts.length - 2] : "";
                return {card, name, folder, preview: card.querySelector("img.preview")?.getAttribute("src") || "",
                    words: `${name} ${folder} ${card.querySelector(".additional")?.textContent || ""}`.toLowerCase()};
            });
        }

        function show() {
            const words = search.value.toLowerCase().split(/\s+/).filter(Boolean);
            const found = cards.filter((c) => words.every((w) => c.words.includes(w)));
            const value = target ? target.field.value : "";
            const rows = found.slice(0, LORA_SHOWN).map((c) => {
                const text = cardPrompt(c.card.getAttribute("onclick"), forgeOpts());
                const there = !!text && hasNetwork(value, text.text);
                return el("div", {class: `regional-boxes-lora-item${there ? " there" : ""}`,
                    title: text ? (there ? `Take ${text.text} out` : `Add ${text.text}`) : "", onclick: () => pick(text)},
                c.preview ? el("img", {src: c.preview, alt: "", loading: "lazy"}) : el("span", {class: "regional-boxes-lora-blank"}),
                el("span", {class: "regional-boxes-lora-name"}, c.name), el("span", {class: "regional-boxes-lora-folder"}, c.folder),
                el("span", {class: "regional-boxes-lora-mark"}, there ? "✓" : ""));
            });
            const empty = !cards.length ? "No LoRA cards on the page: open Forge's Lora tab once, or refresh it."
                : !found.length ? "No LoRA matches." : "";
            const more = found.length > LORA_SHOWN ? `${found.length - LORA_SHOWN} more: type to narrow the list.` : "";
            listNode.replaceChildren(...rows, ...[empty, more].filter(Boolean).map((t) => el("div", {class: "regional-boxes-lora-note"}, t)));
            listNode.scrollTop = 0;
        }

        function pick(text) {
            if (!text || !target) return;
            const {field, apply} = target;
            apply(toggleNetwork(field.value, text.text, forgeOpts().extra_networks_add_text_separator || " "));
            const negative = app.querySelector(`#${tab}_neg_prompt textarea`);
            if (text.negative && negative && !negative.value.includes(text.negative)) {
                setValue(negative, negative.value.trim() ? `${negative.value.trim()}, ${text.negative}` : text.negative);
            }
            close();
        }

        function open(anchor, field, apply) {
            if (target && target.field === field && node.style.display !== "none") return close();
            target = {field, apply};
            load();
            node.style.display = "";
            const box = host.getBoundingClientRect(), at = anchor.getBoundingClientRect();
            node.style.top = `${at.bottom - box.top + 4}px`;
            node.style.left = `${Math.max(0, Math.min(at.left - box.left, box.width - node.offsetWidth))}px`;
            show();
            search.focus();
            search.select();
        }

        function close() {
            node.style.display = "none";
            target = null;
        }

        search.addEventListener("input", show);
        search.addEventListener("keydown", (ev) => {
            if (ev.key === "Escape") {
                close();
                ev.preventDefault();
                ev.stopPropagation();
            } else if (ev.key === "Enter") {
                listNode.querySelector(".regional-boxes-lora-item")?.click();
                ev.preventDefault();
            }
        });
        // a click anywhere else closes it (the button that opened it toggles it)
        document.addEventListener("pointerdown", (ev) => {
            if (node.style.display !== "none" && !node.contains(ev.target) && !ev.target.closest?.(".regional-boxes-lora-button")) close();
        }, true);
        return {open, close};
    }

    // a "+ LoRA" button for a field: the picker opens under it, and apply(value) puts the new value in place
    function loraButton(picker, field, apply, title) {
        const button = el("button", {class: "secondary gradio-button regional-boxes-lora-button", title,
            onclick: (ev) => { ev.preventDefault(); picker.open(button, field, apply); }}, "+ LoRA");
        return button;
    }

    // A LoRA in an item's caption stays inside that item's box with the MOSS-Image extension 0.1.8+ (its setting
    // moss_image_regional_lora) or with SillySilk's MOSS Regional LoRA (moss_regional_lora); each setting is in Forge's
    // opts when its extension is installed
    function mossLoraSettings() {
        const o = forgeOpts();
        return [o.moss_image_regional_lora, o.moss_regional_lora].filter((v) => typeof v === "boolean");
    }

    // whether a layout reaches MOSS-Image whole with sd-dynamic-prompts on: the MOSS-Image extension (0.1.2 and newer;
    // seen by the setting 0.1.8 added) puts back the { } it takes out, and SillySilk's fork keeps them in its own copy
    // of sd-dynamic-prompts
    function mossKeepsLayout() {
        return mossLoraSettings().length > 0;
    }

    function regionalLoraTitle() {
        const settings = mossLoraSettings();
        if (settings.includes(true)) return "Add a LoRA to this box's description: it acts only inside this box";
        if (settings.length) {
            return "Add a LoRA to this box's description. Keeping LoRAs in their boxes is turned off in Settings → Stable Diffusion → "
                + "MOSS-Image, so Forge applies it to the whole picture";
        }
        return "Add a LoRA to this box's description. Forge applies it to the whole picture; with the MOSS-Image extension 0.1.8 or "
            + "newer it acts only inside this box";
    }

    // the same for an Ideogram element: the Ideogram extension's "[Ideogram] Regional LoRA" keeps the LoRA in the box
    function ideogramLoraTitle() {
        const setting = forgeOpts().ideogram_regional_lora;
        if (setting === true) return "Add a LoRA to this element's description: it acts only inside its box";
        if (setting === false) {
            return "Add a LoRA to this element's description. Regional LoRA is turned off in Settings → Extensions → Ideogram, "
                + "so Forge applies it to the whole picture";
        }
        return "Add a LoRA to this element's description. Forge applies it to the whole picture; with the Ideogram extension it "
            + "acts only inside this box";
    }

    // ---- the PAN 2 editor: the description's fields, its subjects and a timeline of events, camera moves and actions ----
    // ctx: prompt() the prompt's textarea, duration() the clip's length in tenths (from Frames), picture() the img2img
    // input picture's element or null, changed() after anything that may change the warnings

    const PAN2_SHORT = {static: "static", pan_left: "pan ←", pan_right: "pan →", tilt_up: "tilt ↑", tilt_down: "tilt ↓",
        track_left: "track ←", track_right: "track →", dolly_forward: "dolly in", dolly_backward: "dolly out", dolly_up: "dolly ↑",
        dolly_down: "dolly ↓", zoom_in: "zoom in", zoom_out: "zoom out", roll_clockwise: "roll ↻", roll_counterclockwise: "roll ↺",
        unstable: "shaky"};

    function createPan2Editor(ctx) {
        // model: the description; selected: the event shown below the timeline; action: the action selected in it
        // written: the caption the panel last wrote or read, to tell when the prompt was edited by hand
        // note: what the panel did on its own (times fitted to a new length), shown until the prompt changes
        // extra / extraEdited: the Additional prompt field, and whether it was typed into since the last Write or Read
        const st = {model: newPan2(ctx.duration()), selected: 0, action: -1, written: null, note: "", extra: "", extraEdited: false};
        const node = el("div", {class: "regional-boxes-pan2"});
        let held = null;

        const D = () => st.model.events[st.model.events.length - 1].end;
        const startOf = (k) => pan2Start(st.model, k);
        const color = (i) => PALETTE[i % PALETTE.length][1];
        const seconds = (t) => `${pan2Time(t)} s`;

        function field(label, key, attrs) {
            const multi = attrs && attrs.rows;
            const input = el(multi ? "textarea" : "input", {type: multi ? undefined : "text", class: "regional-boxes-pan2-input", ...attrs,
                oninput: (ev) => { st.model[key] = ev.target.value; ctx.changed(); }});
            input.value = st.model[key] || "";
            return el("label", {class: `regional-boxes-pan2-field${multi ? " wide" : ""}`}, el("span", {}, label), input);
        }

        function words(text, max) {
            const n = wordCount(text);
            return `${n} word${n === 1 ? "" : "s"}${n > max ? ` - over ${max}` : ""}`;
        }

        function render() {
            if (st.selected >= st.model.events.length) st.selected = st.model.events.length - 1;
            node.replaceChildren(fields(), subjects(), timeline(), eventEditor());
        }

        // ---- the scene: look, light, framing, first frame, quality ----
        function fields() {
            const extra = el("input", {type: "text", class: "regional-boxes-pan2-input regional-boxes-ac", placeholder: "<lora:...> tags, after the description",
                title: "Written after the description, outside it: LoRA tags. Any words here reach the model too.",
                oninput: (ev) => { st.extra = ev.target.value; st.extraEdited = true; }});
            extra.value = st.extra;
            const addLora = loraButton(ctx.lora, extra, (v) => { extra.value = st.extra = v; st.extraEdited = true; },
                "Add a LoRA from Forge's Lora tab, with its weight and trigger words");
            const first = field("First frame", "firstFrame", {rows: "3",
                placeholder: "The opening picture, as a still: who and what is where, how it looks, the light and the framing. No IDs here.",
                title: "init_frame_visual_description: one still-state paragraph, up to 200 words"});
            const count = el("span", {class: "regional-boxes-pan2-count"}, words(st.model.firstFrame, PAN2_MAX_WORDS));
            first.querySelector("textarea").addEventListener("input", (ev) => { count.textContent = words(ev.target.value, PAN2_MAX_WORDS); });
            first.append(count);
            const picture = ctx.picture();
            if (picture && picture.getAttribute("src")) {
                first.prepend(el("img", {class: "regional-boxes-pan2-picture", src: picture.getAttribute("src"), alt: "", title: "The img2img picture: describe it here"}));
            }
            return el("div", {class: "regional-boxes-pan2-fields"},
                field("Video style", "style", {placeholder: "realistic handheld footage, one continuous shot", title: "video_style: the medium and look; say once that it is one continuous shot"}),
                field("Lighting", "lighting", {placeholder: "soft overcast daylight from the left", title: "lighting: the light and color of the scene"}),
                field("Perspective", "view", {placeholder: "eye-level medium shot", title: "perspective_view: viewpoint and framing"}),
                field("Quality", "quality", {placeholder: "sharp natural detail", title: "quality.video_quality: the finish, in a few words"}),
                field("Text and logos", "overlays", {placeholder: "none", title: "quality.text_logos_overlays: on-screen text, logos or overlays; empty for none"}),
                el("label", {class: "regional-boxes-pan2-field"}, el("span", {}, "Additional prompt"),
                    el("span", {class: "regional-boxes-with-lora"}, suggesting(extra), addLora)),
                first);
        }

        // ---- subjects: the people and moving things, <|Subject1|>, <|Subject2|>... by their order ----
        function subjects() {
            const rows = st.model.subjects.map((s, i) => {
                const swatch = el("span", {class: "regional-boxes-swatch"});
                swatch.style.background = color(i);
                const name = el("input", {type: "text", class: "regional-boxes-pan2-input", placeholder: "name: potter, red car...",
                    title: "display_name", oninput: (ev) => { s.name = ev.target.value; renderLaneLabels(); ctx.changed(); }});
                name.value = s.name;
                const look = el("input", {type: "text", class: "regional-boxes-pan2-input regional-boxes-pan2-grow", placeholder: "how it looks, and stays: a woman in a clay-stained apron",
                    title: "subject_attribute: the appearance that stays the same through the clip", oninput: (ev) => { s.attribute = ev.target.value; ctx.changed(); }});
                look.value = s.attribute;
                return el("div", {class: "regional-boxes-pan2-subject"}, swatch, el("code", {}, pan2Id(i)), name, look,
                    el("button", {class: "secondary gradio-button", title: "Delete the subject and its actions", onclick: () => removeSubject(i)}, "✕"));
            });
            return el("div", {class: "regional-boxes-pan2-section"},
                el("div", {class: "regional-boxes-pan2-heading"}, el("b", {}, "Subjects"),
                    el("span", {}, "People and things that move or change; incidental scenery stays out"),
                    el("button", {class: "secondary gradio-button", onclick: () => {
                        st.model.subjects.push({name: "", attribute: ""});
                        render();
                        ctx.changed();
                    }}, "+ Subject")),
                ...rows);
        }

        function removeSubject(i) {
            st.model.subjects.splice(i, 1);
            for (const e of st.model.events) {
                e.actions = e.actions.filter((a) => a.subject !== i);
                for (const a of e.actions) if (a.subject > i) a.subject -= 1;
            }
            st.action = -1;
            render();
            ctx.changed();
        }

        // ---- the timeline ----
        let track = null, laneLabels = [];

        function at(ev) {
            const r = track.getBoundingClientRect();
            return Math.round(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * D());
        }

        function place(seg, from, to) {
            seg.style.left = `${from / D() * 100}%`;
            seg.style.width = `${(to - from) / D() * 100}%`;
            return seg;
        }

        function edgeHandle(left, onDown, title) {
            const h = el("div", {class: "regional-boxes-pan2-edge", title, onpointerdown: (ev) => {
                if (ev.button !== 0 || !ev.isPrimary) return;
                ev.preventDefault();
                ev.stopPropagation();
                onDown(ev);
            }});
            h.style.left = `${left / D() * 100}%`;
            return h;
        }

        function ruler() {
            const r = el("div", {class: "regional-boxes-pan2-ruler"});
            const total = D() / 10;
            const step = total > 20 ? 5 : total > 8 ? 2 : 1;
            for (let s = 0; s <= total + 1e-9; s += step) {
                const tick = el("span", {}, `${s}s`);
                tick.style.left = `${s * 10 / D() * 100}%`;
                r.append(tick);
            }
            return r;
        }

        function lane(label, cls, ...children) {
            const body = el("div", {class: `regional-boxes-pan2-track ${cls}`}, ...children);
            const name = el("div", {class: "regional-boxes-pan2-lane-label"}, label);
            return [el("div", {class: "regional-boxes-pan2-lane"}, name, body), body, name];
        }

        function timeline() {
            const m = st.model;
            const events = m.events.map((e, k) => place(el("div", {class: `regional-boxes-pan2-seg event${k === st.selected ? " selected" : ""}`,
                title: `Event ${k + 1}: ${pan2Range(startOf(k), e.end)} s`, onpointerdown: (ev) => select(ev, k, -1)},
            el("span", {}, `${k + 1} ${trimmed(e.desc).slice(0, 40)}`)), startOf(k), e.end));
            const eventEdges = m.events.slice(0, -1).map((e, k) => edgeHandle(e.end, () => { held = {type: "event", k}; }, "Drag to move the change of event"));
            const [eventLane, eventTrack] = lane("Events", "events", ...events, ...eventEdges);
            track = eventTrack;

            const cams = [], camEdges = [];
            m.events.forEach((e, k) => {
                let from = startOf(k);
                e.camera.forEach((c, j) => {
                    cams.push(place(el("div", {class: `regional-boxes-pan2-seg camera${k === st.selected ? " selected" : ""}`,
                        title: `${pan2Range(from, c.end)} s: ${c.tags.join(", ") || "no move"}`, onpointerdown: (ev) => select(ev, k, -1)},
                    el("span", {}, c.tags.map((t) => PAN2_SHORT[t] || t).join(" + ") || "?")), from, c.end));
                    if (j < e.camera.length - 1) camEdges.push(edgeHandle(c.end, () => { held = {type: "camera", k, j}; }, "Drag to move the change of camera move"));
                    from = c.end;
                });
            });
            const [cameraLane] = lane("Camera", "camera", ...cams, ...camEdges);

            laneLabels = [];
            const subjectLanes = m.subjects.map((s, i) => {
                const segs = [];
                m.events.forEach((e, k) => e.actions.forEach((a, j) => {
                    if (a.subject !== i) return;
                    const chosen = k === st.selected && j === st.action;
                    const seg = place(el("div", {class: `regional-boxes-pan2-seg action${chosen ? " selected" : ""}`,
                        title: `${pan2Range(a.start, a.end)} s: ${trimmed(a.text)}`, onpointerdown: (ev) => select(ev, k, j)},
                    el("span", {}, trimmed(a.text) || "…")), a.start, a.end);
                    seg.style.background = color(i);
                    segs.push(seg);
                    if (chosen) {
                        segs.push(edgeHandle(a.start, () => { held = {type: "action", k, j, side: "start"}; }, "Drag to change when it starts"));
                        segs.push(edgeHandle(a.end, () => { held = {type: "action", k, j, side: "end"}; }, "Drag to change when it ends"));
                    }
                }));
                const [row, body, name] = lane(s.name || pan2Id(i), "subject", ...segs);
                name.style.borderLeftColor = color(i);
                laneLabels.push(name);
                // a drag on the empty lane adds an action, inside the event where it starts
                body.addEventListener("pointerdown", (ev) => {
                    if (ev.target !== body || ev.button !== 0 || !ev.isPrimary) return;
                    ev.preventDefault();
                    const t = at(ev);
                    const k = Math.max(0, m.events.findIndex((e) => t < e.end));
                    held = {type: "new", subject: i, k, from: Math.max(startOf(k), Math.min(t, m.events[k].end - 1))};
                });
                return row;
            });
            return el("div", {class: "regional-boxes-pan2-section"},
                el("div", {class: "regional-boxes-pan2-heading"}, el("b", {}, "Timeline"),
                    el("span", {}, `${seconds(D())} - drag the lines to change the times, and drag on a subject's lane to add what it does`)),
                el("div", {class: "regional-boxes-pan2-timeline"},
                    el("div", {class: "regional-boxes-pan2-lane"}, el("div", {class: "regional-boxes-pan2-lane-label"}), ruler()),
                    eventLane, cameraLane, ...subjectLanes));
        }

        function renderLaneLabels() {
            laneLabels.forEach((name, i) => { name.textContent = st.model.subjects[i]?.name || pan2Id(i); });
        }

        function select(ev, k, j) {
            if (ev.button !== 0 || !ev.isPrimary) return;
            ev.stopPropagation();
            st.selected = k;
            st.action = j;
            render();
        }

        // drags of the lines between events, camera moves, the ends of an action, or a new action
        window.addEventListener("pointermove", (ev) => {
            if (!held || !ev.isPrimary || !track) return;
            // the button was let go where no pointerup reached us (outside the window, a lost event): the drag is over,
            // or the next move of the mouse would drag the line along with it
            if (ev.pointerType === "mouse" && ev.buttons === 0) {
                release();
                return;
            }
            const m = st.model, t = at(ev);
            if (held.type === "event") {
                const k = held.k, e = m.events[k], next = m.events[k + 1];
                const low = Math.max(startOf(k) + 1, ...(e.camera.length > 1 ? [e.camera[e.camera.length - 2].end + 1] : []));
                const high = next.camera.length > 1 ? next.camera[0].end - 1 : next.end - 1;
                const end = Math.max(low, Math.min(high, t));
                e.end = e.camera[e.camera.length - 1].end = end;
                for (const a of e.actions) { a.end = Math.min(a.end, end); a.start = Math.min(a.start, end - 1); }
                for (const a of next.actions) { a.start = Math.max(a.start, end); a.end = Math.max(a.end, a.start + 1); }
            } else if (held.type === "camera") {
                const e = m.events[held.k], j = held.j;
                const low = (j > 0 ? e.camera[j - 1].end : startOf(held.k)) + 1;
                e.camera[j].end = Math.max(low, Math.min(e.camera[j + 1].end - 1, t));
            } else if (held.type === "action") {
                const a = m.events[held.k].actions[held.j], from = startOf(held.k), to = m.events[held.k].end;
                if (held.side === "start") a.start = Math.max(from, Math.min(a.end - 1, t));
                else a.end = Math.min(to, Math.max(a.start + 1, t));
            } else if (held.type === "new") {
                const e = m.events[held.k], from = startOf(held.k);
                if (!held.action) {
                    held.action = {subject: held.subject, start: held.from, end: held.from + 1, text: ""};
                    e.actions.push(held.action);
                    st.selected = held.k;
                    st.action = e.actions.length - 1;
                }
                const lo = Math.max(from, Math.min(held.from, t)), hi = Math.min(e.end, Math.max(held.from, t));
                held.action.start = lo;
                held.action.end = Math.max(lo + 1, hi);
            }
            render();
        });
        function release() {
            if (!held) return;
            if (held.type === "new" && !held.action) {
                // a click on the lane, not a drag: an action over the rest of the event
                const e = st.model.events[held.k];
                e.actions.push({subject: held.subject, start: held.from, end: e.end, text: ""});
                st.selected = held.k;
                st.action = e.actions.length - 1;
            }
            const created = held.type === "new";
            held = null;
            render();
            ctx.changed();
            if (created) node.querySelector(".regional-boxes-pan2-action.selected input.regional-boxes-pan2-grow")?.focus();
        }
        window.addEventListener("pointerup", release);
        window.addEventListener("pointercancel", () => { held = null; });

        // ---- the selected event: what happens, its camera moves and the subjects' actions ----
        function eventEditor() {
            const m = st.model, k = st.selected, e = m.events[k], from = startOf(k);
            const desc = el("textarea", {class: "regional-boxes-pan2-input", rows: "3",
                placeholder: "What changes in this part of the clip and what it leads to, in plain words (no IDs), with any camera move that explains the picture",
                title: "event_description: up to 200 words"});
            desc.value = e.desc;
            const count = el("span", {class: "regional-boxes-pan2-count"}, words(e.desc, PAN2_MAX_WORDS));
            desc.addEventListener("input", (ev) => {
                e.desc = ev.target.value;
                count.textContent = words(e.desc, PAN2_MAX_WORDS);
                const seg = node.querySelectorAll(".regional-boxes-pan2-seg.event")[k]?.querySelector("span");
                if (seg) seg.textContent = `${k + 1} ${trimmed(e.desc).slice(0, 40)}`;
                ctx.changed();
            });
            const tools = el("div", {class: "regional-boxes-pan2-tools"},
                el("b", {}, `Event ${k + 1}`), el("span", {}, `${pan2Range(from, e.end)} s`),
                el("button", {class: "secondary gradio-button", disabled: e.end - from < 2, title: "Split this event in two at its middle", onclick: () => splitEvent(k)}, "Split"),
                el("button", {class: "secondary gradio-button", disabled: k === m.events.length - 1, title: "Join this event with the next one", onclick: () => mergeEvent(k)}, "Merge with next"),
                el("button", {class: "secondary gradio-button", disabled: m.events.length === 1, title: "Delete this event; the one before (or after) takes its time", onclick: () => deleteEvent(k)}, "Delete"));
            let cf = from;
            const cameras = e.camera.map((c, j) => {
                const start = cf;
                cf = c.end;
                const chips = PAN2_CAMERA.map((tag) => el("button", {class: `regional-boxes-pan2-chip${c.tags.includes(tag) ? " on" : ""}`, title: tag,
                    onclick: () => {
                        if (tag === "static") c.tags = c.tags.includes("static") ? [] : ["static"];
                        else c.tags = c.tags.includes(tag) ? c.tags.filter((t) => t !== tag) : [...c.tags.filter((t) => t !== "static"), tag];
                        render();
                        ctx.changed();
                    }}, PAN2_SHORT[tag]));
                return el("div", {class: "regional-boxes-pan2-camera"},
                    el("span", {class: "regional-boxes-pan2-range"}, `${pan2Range(start, c.end)} s`), ...chips,
                    el("button", {class: "secondary gradio-button", disabled: c.end - start < 2, title: "Split this camera move in two", onclick: () => splitCamera(k, j)}, "Split"),
                    e.camera.length > 1 ? el("button", {class: "secondary gradio-button", title: "Delete this camera move", onclick: () => deleteCamera(k, j)}, "✕") : "");
            });
            const actions = e.actions.map((a, j) => {
                const who = el("select", {title: "Who does it", onchange: (ev) => { a.subject = parseInt(ev.target.value, 10); render(); ctx.changed(); }},
                    ...m.subjects.map((s, i) => el("option", {value: String(i)}, `${pan2Id(i)} ${s.name}`)));
                who.value = String(a.subject);
                const time = (side) => {
                    const input = el("input", {type: "text", inputmode: "decimal", class: "regional-boxes-coord", title: side === "start" ? "Starts at (seconds)" : "Ends at (seconds)",
                        onchange: (ev) => {
                            const v = Math.round(parseFloat(ev.target.value) * 10);
                            if (Number.isFinite(v)) {
                                if (side === "start") a.start = Math.max(from, Math.min(a.end - 1, v));
                                else a.end = Math.min(e.end, Math.max(a.start + 1, v));
                            }
                            render();
                            ctx.changed();
                        }});
                    input.value = pan2Time(a[side]);
                    return input;
                };
                const text = el("input", {type: "text", class: "regional-boxes-pan2-input regional-boxes-pan2-grow",
                    placeholder: "what it does: shapes the clay into a cylinder", title: "The action; the subject's ID goes before it",
                    oninput: (ev) => {
                        a.text = ev.target.value;
                        ctx.changed();
                    }});
                text.value = a.text;
                return el("div", {class: `regional-boxes-pan2-action${j === st.action ? " selected" : ""}`,
                    onfocusin: () => {
                        if (st.action === j) return;
                        st.action = j;
                        node.querySelectorAll(".regional-boxes-pan2-action").forEach((r, n) => r.classList.toggle("selected", n === j));
                    }},
                who, time("start"), el("span", {}, "to"), time("end"), el("span", {}, "s"), text,
                el("button", {class: "secondary gradio-button", title: "Delete the action", onclick: () => { e.actions.splice(j, 1); st.action = -1; render(); ctx.changed(); }}, "✕"));
            });
            const addAction = el("button", {class: "secondary gradio-button", disabled: !m.subjects.length,
                title: m.subjects.length ? "An action of the first subject over the whole event" : "Add a subject first",
                onclick: () => {
                    e.actions.push({subject: 0, start: from, end: e.end, text: ""});
                    st.action = e.actions.length - 1;
                    render();
                    ctx.changed();
                }}, "+ Action");
            return el("div", {class: "regional-boxes-pan2-section regional-boxes-pan2-event"}, tools,
                el("label", {class: "regional-boxes-pan2-field wide"}, el("span", {}, "What happens"), desc, count),
                el("div", {class: "regional-boxes-pan2-heading"}, el("b", {}, "Camera")), ...cameras,
                el("div", {class: "regional-boxes-pan2-heading"}, el("b", {}, "Actions"), addAction), ...actions);
        }

        function splitEvent(k) {
            const m = st.model, e = m.events[k], from = startOf(k);
            const mid = Math.round((from + e.end) / 2);
            let cf = from;
            const first = [], second = [];
            for (const c of e.camera) {
                if (c.end <= mid) first.push({end: c.end, tags: [...c.tags]});
                else {
                    if (cf < mid) first.push({end: mid, tags: [...c.tags]});
                    second.push({end: c.end, tags: [...c.tags]});
                }
                cf = c.end;
            }
            const before = e.actions.filter((a) => a.start < mid).map((a) => ({...a, end: Math.min(a.end, mid)}));
            const after = e.actions.filter((a) => a.start >= mid);
            m.events.splice(k, 1, {end: mid, desc: e.desc, camera: first, actions: before}, {end: e.end, desc: "", camera: second, actions: after});
            st.selected = k + 1;
            st.action = -1;
            render();
            ctx.changed();
        }

        function mergeEvent(k) {
            const m = st.model, e = m.events[k], next = m.events[k + 1];
            m.events.splice(k, 2, {end: next.end, desc: [trimmed(e.desc), trimmed(next.desc)].filter(Boolean).join(" "),
                camera: [...e.camera, ...next.camera], actions: [...e.actions, ...next.actions]});
            st.selected = k;
            st.action = -1;
            render();
            ctx.changed();
        }

        function deleteEvent(k) {
            const m = st.model;
            if (k > 0) {
                const prev = m.events[k - 1];
                prev.end = prev.camera[prev.camera.length - 1].end = m.events[k].end;
            }
            m.events.splice(k, 1);
            st.selected = Math.max(0, k - 1);
            st.action = -1;
            render();
            ctx.changed();
        }

        function splitCamera(k, j) {
            const e = st.model.events[k], from = j > 0 ? e.camera[j - 1].end : startOf(k);
            e.camera.splice(j, 0, {end: Math.round((from + e.camera[j].end) / 2), tags: [...e.camera[j].tags]});
            render();
            ctx.changed();
        }

        function deleteCamera(k, j) {
            const e = st.model.events[k];
            if (j > 0) e.camera[j - 1].end = e.camera[j].end;
            e.camera.splice(j, 1);
            render();
            ctx.changed();
        }

        // ---- the prompt ----

        // the clip's length changed (Frames): the times keep their share of it; a description the panel wrote follows in
        // the prompt, one changed by hand is left for the warning
        function fit() {
            const duration = ctx.duration();
            if (D() === duration) return;
            const before = D();
            st.model = fitPan2(st.model, duration);
            const ta = ctx.prompt();
            if (ta && st.written && parsePan2(ta.value) && buildPan2(readPan2(ta.value)) === st.written) {
                st.written = buildPan2(st.model);
                setValue(ta, writePan2(ta.value, st.model));
                st.note = `The description's times were fitted to the new length: ${seconds(before)} → ${seconds(duration)}.`;
            }
            render();
        }

        function write() {
            const ta = ctx.prompt();
            if (!ta) return;
            st.model = fitPan2(st.model, ctx.duration());
            const current = parsePan2(ta.value);
            const extra = st.extraEdited || !current ? st.extra : undefined;
            setValue(ta, writePan2(ta.value, st.model, {extra, seenExtra: st.seenExtra}));
            st.written = buildPan2(st.model);
            st.extra = st.seenExtra = pan2Extra(ta.value);
            st.extraEdited = false;
            st.note = "";
            render();
        }

        function read() {
            const ta = ctx.prompt();
            if (!ta) return;
            const model = readPan2(ta.value);
            st.note = "";
            if (model) {
                const length = model.events[model.events.length - 1].end;
                st.model = fitPan2(model, ctx.duration());
                if (length !== ctx.duration()) {
                    st.note = `The description in the prompt was for ${seconds(length)}; its times were fitted to the clip's ${seconds(ctx.duration())}. Write to prompt to update it.`;
                }
                st.written = buildPan2(model);
            } else {
                st.model = newPan2(ctx.duration());
                st.written = null;
            }
            st.extra = st.seenExtra = pan2Extra(ta.value);
            st.extraEdited = false;
            st.selected = 0;
            st.action = -1;
            render();
        }

        function clear() {
            st.model = newPan2(ctx.duration());
            st.selected = 0;
            st.action = -1;
            render();
        }

        // the warnings of the PAN 2 format: the prompt against the panel, then what the prompt guide asks
        function warnings() {
            const ta = ctx.prompt();
            const lines = [];
            const inPrompt = ta && parsePan2(ta.value);
            if (inPrompt && st.written && buildPan2(readPan2(ta.value)) !== st.written) {
                lines.push("⚠ The description in the prompt was changed by hand since the panel wrote it: Read from prompt to edit it here, or Write to prompt to replace it.");
            } else if (inPrompt && st.written && st.written !== buildPan2(fitPan2(st.model, ctx.duration()))) {
                lines.push("The panel has changes the prompt does not have yet: Write to prompt.");
            }
            if (st.note && inPrompt) lines.push(`✓ ${st.note}`);
            const problems = checkPan2(st.model);
            if (problems.length) lines.push(`Before you generate: ${problems.join(" ")}`);
            return lines;
        }

        function forgetNote() {
            st.note = "";
        }

        render();
        return {node, render, fit, write, read, clear, warnings, forgetNote};
    }

    // ---- the MiniMax H3 editor: a timeline of shots with their camera moves, actions and spoken lines, the selected shot's
    // parts below it, and the sound of the whole clip ----
    // ctx: prompt() the prompt's textarea, duration() the clip's length in milliseconds (from Frames), 0 while Frames asks for
    // a still picture: the timeline then keeps the length it had; changed() after
    // anything that may change the warnings, remembered() after a change that can be undone, lora the LoRA picker

    const H3_COLORS = ["#f87171", "#60a5fa", "#4ade80", "#fbbf24", "#c084fc", "#fb923c", "#22d3ee", "#f472b6"];
    const H3_LANGUAGES = ["English", "Portuguese", "Spanish", "French", "German", "Italian", "Japanese", "Korean", "Chinese", "Cantonese", "Russian", "Arabic", "Hindi"];
    const H3_KINDS = {action: "Action", camera: "Camera", speech: "Speech"};
    let h3Editors = 0;

    function createH3Editor(ctx) {
        // model: the shots and the two sound fields; duration: the clip's length they are placed in; selected: the shot
        // shown below the timeline; part: the part selected in it
        // written: the fields the panel last wrote or read, to tell when the prompt was changed by hand
        // seen: the scene in the prompt the panel last wrote or read (h3Scene); asked: one a Write would have replaced
        // unread, so that a second Write does it; alert: says so
        // note, extra, extraEdited, seenExtra: as in the PAN 2 editor
        const st = {model: newH3(), duration: ctx.duration() || h3Duration(H3_FRAMES), selected: 0, part: -1, written: null, seen: null, asked: null, alert: "", note: "", extra: "",
            extraEdited: false, seenExtra: "", textOpen: false, reference: false, pre: ""};
        const node = el("div", {class: "regional-boxes-pan2 regional-boxes-h3"});
        const languages = `regional-boxes-h3-languages-${h3Editors++}`;
        const clipLength = () => ctx.duration() || st.duration;
        const snap = (ms) => Math.round(ms / H3_MIN_SHOT) * H3_MIN_SHOT;
        const shotOf = () => st.model.shots[st.selected];
        const endOf = (k) => h3End(st.model, k, st.duration);
        const color = (who) => H3_COLORS[(Number(who.slice(1)) - 1 + H3_COLORS.length) % H3_COLORS.length];
        const seconds = (ms) => `${h3Seconds(Math.round(ms / 10) * 10)} s`;
        const button = (label, title, onclick, disabled) => el("button", {class: "secondary gradio-button", title, disabled, onclick: (ev) => { ev.preventDefault(); onclick(); }}, label);
        // undo and redo, as for the boxes: the state before each change; typing in one field is one step
        const history = createHistory();
        // what keeps the fields of the selected shot's parts as the parts are, when a change elsewhere reaches them
        let follows = [];
        let held = null, head, timelineNode, shotNode, textNode, track = null;

        function render() {
            st.selected = Math.min(st.selected, st.model.shots.length - 1);
            if (st.reference) {
                node.replaceChildren(el("div", {class: "regional-boxes-h3-note"}, "The prompt uses the six-section reference layout (subject_definitions to "
                    + "non_diegetic_music). The timeline does not edit this layout, so Write to prompt is off and the prompt stays as it is."));
                return;
            }
            [head, timelineNode, shotNode, textNode] = [headPart(), timeline(), shotEditor(), textPart()];
            node.replaceChildren(head, timelineNode, shotNode, clipPart(), textNode);
        }

        function remember(key = null, before = saveH3(st)) {
            history.remember(before, key);
            ctx.remembered();
        }
        node.addEventListener("input", (ev) => remember(ev.target), true);

        // a step that changed nothing (a drag let go where it began, a time typed and refused) is passed over
        function step(back) {
            const same = (saved) => saved.extra === st.extra && JSON.stringify(saved.model) === JSON.stringify(st.model);
            let saved;
            do saved = back ? history.undo(saveH3(st)) : history.redo(saveH3(st)); while (saved && same(saved));
            if (!saved) return;
            held = null;
            restoreH3(st, saved);
            changed();
        }

        function redraw(old, next) {
            old.replaceWith(next);
            return next;
        }

        // after typing: the timeline and the text follow, and the field being typed in stays
        function typed() {
            timelineNode = redraw(timelineNode, timeline());
            textNode = redraw(textNode, textPart());
            follows.forEach((follow) => follow());
            ctx.changed();
        }

        function changed() {
            render();
            ctx.changed();
        }

        // ---- what the prompt has before the description, kept as it is ----
        function headPart() {
            const out = el("div", {class: "regional-boxes-h3-head"});
            if (st.pre) {
                out.append(el("div", {class: "regional-boxes-h3-line", title: `${st.pre}\n\nKept at the start of the prompt, as it is`},
                    el("b", {}, H3_PICTURE_LINE.test(st.pre) ? "Picture line" : "Before the shots"), el("code", {}, st.pre), el("span", {}, "kept as it is")));
            }
            if (st.model.intro) {
                out.append(el("label", {class: "regional-boxes-pan2-field"}, el("span", {}, "Before Shot 1"),
                    area(st.model.intro, {title: "Words the description has before [Shot 1]"}, (v) => { st.model.intro = v; typed(); })));
            }
            return out;
        }

        function area(value, attrs, oninput, onchange) {
            const input = el("textarea", {rows: "1", ...attrs, class: `regional-boxes-pan2-input regional-boxes-grow ${attrs.class || ""}`.trim(),
                oninput: (ev) => oninput(ev.target.value), onchange: (ev) => { if (onchange) onchange(ev.target); }});
            input.value = value || "";
            return input;
        }

        // ---- the timeline ----
        function at(ev) {
            const r = track.getBoundingClientRect();
            return Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * st.duration;
        }

        function place(seg, from, to) {
            seg.style.left = `${from / st.duration * 100}%`;
            seg.style.width = `${(to - from) / st.duration * 100}%`;
            return seg;
        }

        function ruler() {
            const r = el("div", {class: "regional-boxes-pan2-ruler"});
            const total = st.duration / 1000;
            const step = total > 20 ? 5 : total > 8 ? 2 : 1;
            for (let s = 0; s <= total + 1e-9; s += step) {
                const tick = el("span", {}, `${s}s`);
                tick.style.left = `${s / total * 100}%`;
                r.append(tick);
            }
            return r;
        }

        // the cuts run through every lane, so a part is seen in its shot
        function lane(label, segs, add) {
            const cuts = st.model.shots.slice(1).map((s) => {
                const line = el("div", {class: "regional-boxes-h3-cut"});
                line.style.left = `${s.start / st.duration * 100}%`;
                return line;
            });
            const body = el("div", {class: `regional-boxes-pan2-track${add ? " subject" : ""}`, title: add ? "Click an empty place to add one there" : undefined}, ...cuts, ...segs);
            if (add) body.addEventListener("pointerdown", (ev) => {
                if (ev.target !== body || ev.button !== 0 || !ev.isPrimary) return;
                ev.preventDefault();
                held = {type: "add", make: add, t: at(ev)};
            });
            const name = el("div", {class: "regional-boxes-pan2-lane-label"}, label);
            return [el("div", {class: "regional-boxes-pan2-lane"}, name, body), body, name];
        }

        function timeline() {
            const m = st.model;
            const spans = m.shots.map((s, k) => layoutH3(s.parts, s.start, endOf(k)));
            const segs = (test, label, background) => m.shots.flatMap((s, k) => s.parts.map((p, j) => {
                if (!test(p)) return null;
                const timed = typeof p.at === "number";
                const seg = place(el("div", {"data-part": `${k}-${j}`, class: `regional-boxes-pan2-seg ${p.kind === "speech" ? "speech" : "camera"} ${timed ? "timed" : "loose"}${k === st.selected && j === st.part ? " selected" : ""}`,
                    title: `${h3PartText(p)}\n\n${timed ? `At ${seconds(p.at)}` : "Its place in the shot is its order in the text"}. Drag to move it`,
                    onpointerdown: (ev) => {
                        if (ev.button !== 0 || !ev.isPrimary) return;
                        ev.preventDefault();
                        ev.stopPropagation();
                        held = {type: "part", k, j, x: ev.clientX, grip: at(ev) - spans[k][j].from, span: spans[k][j], timed, moved: false};
                    }}, el("span", {}, label(p) || "…")), spans[k][j].from, spans[k][j].to);
                if (background) seg.style.background = background;
                return seg;
            }).filter(Boolean));

            const shots = m.shots.map((s, k) => place(el("div", {class: `regional-boxes-pan2-seg event${k === st.selected ? " selected" : ""}`,
                title: `Shot ${k + 1}: ${seconds(s.start)} to ${seconds(endOf(k))}`, onpointerdown: (ev) => {
                    if (ev.button !== 0 || !ev.isPrimary) return;
                    select(k, -1);
                }}, el("span", {}, `Shot ${k + 1} ${h3PartsText(s.parts).slice(0, 60)}`)), s.start, endOf(k)));
            const edges = m.shots.slice(1).map((s, i) => {
                const h = el("div", {class: "regional-boxes-pan2-edge", title: "Drag to move the cut", onpointerdown: (ev) => {
                    if (ev.button !== 0 || !ev.isPrimary) return;
                    ev.preventDefault();
                    ev.stopPropagation();
                    held = {type: "cut", k: i + 1, before: saveH3(st)};
                }});
                h.style.left = `${s.start / st.duration * 100}%`;
                return h;
            });
            const [shotLane, shotTrack] = lane("Shots", [...shots, ...edges]);
            track = shotTrack;
            const speakers = h3Speakers(m);
            const speech = speakers.map((who) => {
                const [row, , name] = lane(`${who} speech`, segs((p) => h3SpeakersOf(p).includes(who), (p) => p.line, color(who)), () => newSpeech(who));
                name.style.borderLeftColor = color(who);
                return row;
            });
            const others = segs((p) => p.kind === "speech" && !h3SpeakersOf(p).length, (p) => p.line, "#9ca3af");
            if (!speakers.length || others.length) speech.push(lane("Speech", others, () => newSpeech())[0]);
            return el("div", {class: "regional-boxes-pan2-section"},
                el("div", {class: "regional-boxes-pan2-heading"}, el("b", {}, "Timeline"),
                    el("span", {}, `${seconds(st.duration)} - drag the lines between the shots to move the cuts. Dashed parts have no time of their own: the prompt only gives their order`)),
                el("div", {class: "regional-boxes-pan2-timeline"},
                    el("div", {class: "regional-boxes-pan2-lane"}, el("div", {class: "regional-boxes-pan2-lane-label"}), ruler()),
                    shotLane, lane("Camera", segs((p) => p.kind === "camera", (p) => p.move), newCamera)[0],
                    lane("Action", segs((p) => p.kind === "action", (p) => p.text), newAction)[0], ...speech));
        }

        function select(k, j) {
            st.selected = k;
            st.part = j;
            render();
        }

        // ---- new parts ----
        function newAction() {
            return {kind: "action", text: "", at: null};
        }

        function newCamera() {
            return {kind: "camera", move: "Push In", say: "", amp: "", speed: "", rest: "", end: ".", at: null};
        }

        function newSpeech(who) {
            const said = st.model.shots.flatMap((s) => s.parts).filter((p) => p.kind === "speech");
            const last = said[said.length - 1];
            return {kind: "speech", lead: h3Lead(who || (last && h3SpeakersOf(last)[0]) || "S1"), lang: last?.lang || "English", line: "", after: "", at: null};
        }

        function nextSpeaker() {
            return `S${Math.max(0, ...h3Known(st.model).map((s) => Number(s.slice(1)))) + 1}`;
        }

        function add(part, t) {
            remember();
            shotOf().parts.push(part);
            st.part = shotOf().parts.length - 1;
            if (t !== undefined) [st.selected, st.part] = moveH3(st.model, st.selected, st.part, t, st.duration);
            else tidyH3(shotOf(), st.selected);
            changed();
            // an action is typed in right away; a spoken line too, in its words
            const row = shotNode.querySelectorAll(".regional-boxes-h3-part")[st.part];
            row?.querySelector(".regional-boxes-h3-first")?.focus();
        }

        // ---- drags: a cut, a part along the lanes, a row of the selected shot ----
        window.addEventListener("pointermove", (ev) => {
            if (!held || !ev.isPrimary || !track) return;
            // the button was let go where no pointerup reached us: the drag is over
            if (ev.pointerType === "mouse" && ev.buttons === 0) {
                release();
                return;
            }
            const m = st.model;
            if (held.type === "cut") {
                const s = m.shots[held.k];
                const low = m.shots[held.k - 1].start + H3_MIN_SHOT, high = endOf(held.k) - H3_MIN_SHOT;
                if (high < low) return;
                s.start = Math.max(low, Math.min(high, snap(at(ev))));
                for (const k of [held.k - 1, held.k]) keepInside(k);
                timelineNode = redraw(timelineNode, timeline());
            } else if (held.type === "part") {
                if (!held.moved && Math.abs(ev.clientX - held.x) < 5) return;
                held.moved = true;
                const length = held.span.to - held.span.from;
                held.to = Math.max(0, Math.min(st.duration - Math.min(length, st.duration), at(ev) - held.grip));
                // both lanes of a line two speakers say together; the lanes are drawn again when a field being left changes
                for (const seg of timelineNode.querySelectorAll(`[data-part="${held.k}-${held.j}"]`)) {
                    seg.classList.add("moving");
                    place(seg, held.to, held.to + length);
                }
            } else if (held.type === "row") {
                const rows = [...shotNode.querySelectorAll(".regional-boxes-h3-part")];
                const over = rows.findIndex((r) => ev.clientY < r.getBoundingClientRect().bottom);
                moveRow(held.j, over < 0 ? rows.length - 1 : over);
            }
        });

        function release() {
            if (!held) return;
            const done = held;
            held = null;
            if (done.type === "add") {
                const k = st.model.shots.findIndex((s, i) => done.t < endOf(i));
                st.selected = k < 0 ? st.model.shots.length - 1 : k;
                add(done.make(), done.t);
            } else if (done.type === "part" && !done.moved) {
                select(done.k, done.j);
            } else if (done.type === "part") {
                // a part with a time goes to the time it was let go at, any other among the parts drawn around it
                remember();
                const t = done.timed ? snap(done.to) : done.to + (done.span.to - done.span.from) / 2;
                [st.selected, st.part] = moveH3(st.model, done.k, done.j, Math.min(t, st.duration - 1), st.duration);
                changed();
            } else {
                moved(done);
            }
        }

        // a cut or a row let go: one step of undo, when it went anywhere
        function moved(done) {
            if (done.before && JSON.stringify(done.before.model) !== JSON.stringify(st.model)) remember(null, done.before);
            changed();
        }
        window.addEventListener("pointerup", release);
        window.addEventListener("pointercancel", () => {
            const done = held;
            held = null;
            if (done) moved(done);
        });

        // a moved cut takes the times said in its shots along
        function keepInside(k) {
            const s = st.model.shots[k], end = endOf(k);
            for (const p of s.parts) if (typeof p.at === "number") p.at = Math.max(s.start, Math.min(end - H3_MIN_SHOT, p.at));
        }

        function moveRow(from, to) {
            const parts = shotOf().parts;
            if (to === from || to < 0 || to >= parts.length) return false;
            parts.splice(to, 0, ...parts.splice(from, 1));
            if (held) held.j = to;
            st.part = to;
            tidyH3(shotOf(), st.selected);
            shotNode = redraw(shotNode, shotEditor());
            typed();
            return true;
        }

        // ---- the selected shot: when it starts, how the cut is said, and its parts in their order ----
        function shotEditor() {
            const m = st.model, k = st.selected, shot = m.shots[k], end = endOf(k);
            follows = [];
            const tools = el("div", {class: "regional-boxes-pan2-tools"}, el("b", {}, `Shot ${k + 1}`));
            if (k > 0) {
                const time = el("input", {type: "text", class: "regional-boxes-coord regional-boxes-h3-time", title: "When the shot starts: minutes:seconds.milliseconds, or seconds",
                    onchange: (ev) => {
                        const v = parseH3Stamp(ev.target.value);
                        const low = m.shots[k - 1].start + H3_MIN_SHOT, high = end - H3_MIN_SHOT;
                        if (v !== null && high >= low) {
                            shot.start = Math.max(low, Math.min(high, v));
                            for (const i of [k - 1, k]) keepInside(i);
                        }
                        ev.target.value = h3Stamp(shot.start);
                        length.textContent = `${seconds(end - shot.start)} long`;
                        typed();
                    }});
                time.value = h3Stamp(shot.start);
                const cut = el("select", {title: "How the text says the cut", onchange: (ev) => {
                    shot.cut = ev.target.value;
                    typed();
                }}, ...H3_CUTS.map((c) => el("option", {value: c}, c)), el("option", {value: ""}, "in my own words"));
                cut.value = shot.cut;
                tools.append("At", time, cut);
            } else {
                tools.append(el("span", {}, "opens the clip, so it has no time"));
            }
            const length = el("span", {class: "regional-boxes-h3-faint"}, `${seconds(end - shot.start)} long`);
            tools.append(length,
                button("Split", "Cut this shot in two at its middle", () => { remember(); splitH3(m, k, st.duration); select(k + 1, -1); ctx.changed(); }, end - shot.start < 2 * H3_MIN_SHOT),
                button("Merge with next", "Join this shot with the next one", () => { remember(); mergeH3(m, k); select(k, -1); ctx.changed(); }, k === m.shots.length - 1),
                button("Delete", "Delete this shot and what it says; the one before (or after) takes its time. ↶ Undo brings it back", () => { remember(); deleteH3(m, k); select(Math.max(0, k - 1), -1); ctx.changed(); }, m.shots.length === 1));
            return el("div", {class: "regional-boxes-pan2-section regional-boxes-pan2-event"}, tools,
                el("div", {}, ...shot.parts.map((p, j) => partRow(shot, p, j))),
                el("div", {class: "regional-boxes-pan2-tools"},
                    button("+ Action", "What we see happen: people, things, light, in a sentence or two", () => add(newAction())),
                    button("+ Camera", "A camera move", () => add(newCamera())),
                    button("+ Speech", "A spoken or sung line", () => add(newSpeech()))),
                el("datalist", {id: languages}, ...H3_LANGUAGES.map((l) => el("option", {value: l}))));
        }

        function partRow(shot, p, j) {
            const menu = (options, value, title, onchange) => {
                const node = el("select", {title, onchange: (ev) => onchange(ev.target.value)}, ...options.map(([v, label]) => el("option", {value: v}, label)));
                node.value = value;
                return node;
            };
            const update = () => {
                shotNode = redraw(shotNode, shotEditor());
                typed();
            };
            // an amplitude or a speed picked here is said in the guide's words
            const how = (choice) => {
                Object.assign(p, choice);
                delete p.how;
            };
            // a field shows its part again when a change elsewhere reached the part
            const follow = (input, value) => follows.push(() => {
                if (input !== document.activeElement && input.value !== value()) input.value = value();
            });
            const body = el("div", {class: "regional-boxes-h3-body"});
            if (p.kind === "camera") {
                body.append(menu(Object.keys(H3_MOVES).map((m) => [m, m]), p.move, "The camera move", (v) => {
                    Object.assign(p, {move: v, say: ""});
                    if (v === "Static Shot") how({amp: "", speed: ""});
                    update();
                }));
                if (p.move !== "Static Shot" || p.amp || p.speed || p.how) {
                    body.append(menu([["", "medium amplitude"], ["small", "small amplitude"], ["large", "large amplitude"]], p.amp, "How far it goes; medium is not written", (v) => { how({amp: v}); typed(); }),
                        menu([["", "normal speed"], ["slow", "slow speed"], ["fast", "fast speed"]], p.speed, "How fast it goes; normal is not written", (v) => { how({speed: v}); typed(); }));
                }
                body.append(area(p.rest, {class: "regional-boxes-pan2-grow regional-boxes-h3-first", placeholder: p.move === "Static Shot" ? "as the runner leaves" : "toward the letter",
                    title: "Where it goes or what happens meanwhile: the end of the sentence"}, (v) => { p.rest = v.trim(); typed(); },
                (input) => {
                    if (p.end) p.rest = input.value = trimmed(p.rest).replace(/\.+$/, "");
                    typed();
                }));
            } else if (p.kind === "speech") {
                // everyone with an ID so far, in an action too ("a tall woman (S1)"), and no ID at all: always what the words say
                const choices = () => {
                    const known = h3Known(st.model), own = h3SpeakersOf(p).join(","), fresh = nextSpeaker();
                    const out = [...known.map((s) => [s, s]), ...(known.length > 1 ? [[known.join(","), "together"]] : []), [fresh, `new: ${fresh}`], ["", "no ID"]];
                    if (!out.some(([v]) => v === own)) out.unshift([own, own]);
                    return [out, own];
                };
                const who = menu([], "", "Who speaks: each one keeps their ID through the clip", (v) => { speakerH3(p, v); update(); });
                const showWho = () => {
                    const [out, own] = choices(), key = JSON.stringify(out);
                    if (who.dataset.choices !== key) {
                        who.dataset.choices = key;
                        who.replaceChildren(...out.map(([v, label]) => el("option", {value: v}, label)));
                    }
                    who.value = own;
                };
                showWho();
                follows.push(showWho);
                const lead = area(p.lead, {class: "regional-boxes-pan2-grow", placeholder: "The young woman with a quiet, breathy voice (S1) says:",
                    title: "Who speaks and how, with their ID. The first time, say their age, look and voice"}, (v) => { p.lead = v; typed(); },
                (input) => { p.lead = input.value = h3Case(trimmed(p.lead), !startsInside(shot, j)); typed(); });
                follow(lead, () => p.lead);
                const lang = el("input", {type: "text", class: "regional-boxes-pan2-input regional-boxes-h3-language", list: languages, placeholder: "language", title: "The language of the line",
                    oninput: (ev) => { p.lang = ev.target.value.replace(/[[\]]/g, "").trim(); typed(); }});
                lang.value = p.lang;
                body.append(who, lead, lang, area(p.line, {class: "regional-boxes-pan2-grow regional-boxes-h3-first", placeholder: "The exact words, in their language", title: "The words spoken or sung, exactly"},
                    (v) => { p.line = v; typed(); }));
                if (trimmed(p.after) || /voice-?over|off-screen/i.test(p.lead)) {
                    body.append(area(trimmed(p.after), {class: "regional-boxes-pan2-grow", placeholder: "while her lips remain completely closed.", title: "What the sentence says after the line"},
                        (v) => { p.after = v.trim() ? `${/^[,.;:!?]/.test(v.trim()) ? "" : " "}${v.trim()}` : ""; typed(); }));
                }
            } else {
                // whether the next part goes on with this one's sentence ("she steps back;"), which an edit can change
                let goesOn = h3GoesOn(p);
                const text = area(p.text, {class: "regional-boxes-pan2-grow regional-boxes-h3-first", placeholder: st.selected === 0 && j === 0
                    ? "Live-action, cinematic, a medium shot frames..." : startsInside(shot, j) && !h3GoesOn(shot.parts[j - 1]) ? "a close-up of the woman with black hair." : "She lifts her gaze toward the window.",
                title: st.selected === 0 && j === 0 ? "The style and the opening picture, then what happens" : "What we see happen"}, (v) => { p.text = v; typed(); },
                (input) => {
                    // a sentence of its own: the next part starts another
                    const words = trimmed(p.text);
                    p.text = input.value = h3Case(words && !/[.!?…:;,"”’)\]>—-]$/.test(words) ? `${words}.` : words, !startsInside(shot, j));
                    if (h3GoesOn(p) !== goesOn) {
                        goesOn = !goesOn;
                        if (shot.parts[j + 1]) h3Begin(shot.parts[j + 1], !startsInside(shot, j + 1));
                    }
                    typed();
                });
                follow(text, () => p.text);
                body.append(text);
            }
            const kind = el("span", {class: "regional-boxes-h3-kind"}, H3_KINDS[p.kind]);
            const showColor = () => { kind.style.color = h3SpeakersOf(p).length ? color(h3SpeakersOf(p)[0]) : ""; };
            showColor();
            follows.push(showColor);
            const grip = el("button", {class: "regional-boxes-h3-grip", title: "Drag to change the order (or the ↑ and ↓ keys)", "aria-label": "Change the order",
                onclick: (ev) => ev.preventDefault(),
                onpointerdown: (ev) => {
                    if (ev.button !== 0 || !ev.isPrimary) return;
                    ev.preventDefault();
                    held = {type: "row", j, before: saveH3(st)};
                },
                onkeydown: (ev) => {
                    const to = ev.key === "ArrowUp" ? j - 1 : ev.key === "ArrowDown" ? j + 1 : -1;
                    if (to < 0) return;
                    ev.preventDefault();
                    if (to < shot.parts.length) remember();
                    if (moveRow(j, to)) shotNode.querySelectorAll(".regional-boxes-h3-grip")[to]?.focus();
                }}, "⠿");
            return el("div", {class: `regional-boxes-h3-part${j === st.part ? " selected" : ""}`, onfocusin: () => {
                if (st.part === j) return;
                st.part = j;
                shotNode.querySelectorAll(".regional-boxes-h3-part").forEach((r, n) => r.classList.toggle("selected", n === j));
                if (!held) timelineNode = redraw(timelineNode, timeline());
            }}, grip, kind, body, timeOf(shot, p, j, update),
            button("✕", "Delete it (↶ Undo brings it back)", () => { remember(); shot.parts.splice(j, 1); st.part = -1; tidyH3(shot, st.selected); changed(); }));
        }

        // whether part j goes on with a sentence (h3Inside); a shot whose cut is said in one's own words begins one
        function startsInside(shot, j) {
            return h3Inside(shot, j, shot.cut ? st.selected : 0);
        }

        // "say the time": "At 7 seconds ..." before the part. The first part of a shot starts with it
        function timeOf(shot, p, j, update) {
            if (j === 0 && typeof p.at !== "number") return el("span", {class: "regional-boxes-h3-when empty"});
            const timed = typeof p.at === "number";
            const box = el("input", {type: "checkbox", checked: timed, onchange: (ev) => {
                p.at = ev.target.checked ? Math.max(shot.start, Math.min(endOf(st.selected) - H3_MIN_SHOT, snap(layoutH3(shot.parts, shot.start, endOf(st.selected))[j].from))) : null;
                if (p.at !== null) p.comma = p.comma || "";
                tidyH3(shot, st.selected);
                update();
            }});
            const out = el("span", {class: "regional-boxes-h3-when"}, el("label", {title: "Write \"At ... seconds\" before it. MiniMax's guide only gives times to cuts"}, box, timed ? " at" : " say the time"));
            if (timed) {
                const field = el("input", {type: "text", inputmode: "decimal", class: "regional-boxes-coord", title: "Seconds from the start of the clip", onchange: (ev) => {
                    const v = parseH3Stamp(ev.target.value);
                    if (v !== null) p.at = Math.max(shot.start, Math.min(endOf(st.selected) - H3_MIN_SHOT, v));
                    ev.target.value = h3Seconds(p.at);
                    typed();
                }});
                field.value = h3Seconds(p.at);
                out.append(field, "s");
            }
            return out;
        }

        // ---- the whole clip: its two sounds and the Additional prompt ----
        function clipPart() {
            const extra = el("input", {type: "text", class: "regional-boxes-pan2-input regional-boxes-ac", placeholder: "<lora:...> tags, after the fields",
                title: "Written after the fields: LoRA tags. Any words here reach the model too", oninput: (ev) => setExtra(ev.target.value)});
            extra.value = st.extra;
            function setExtra(v) {
                extra.value = st.extra = v;
                st.extraEdited = true;
                textNode = redraw(textNode, textPart());
            }
            const sound = (label, key, attrs) => el("label", {class: "regional-boxes-pan2-field"}, el("span", {}, label),
                area(st.model[key], {rows: "2", ...attrs}, (v) => { st.model[key] = v; typed(); }));
            return el("div", {class: "regional-boxes-h3-clip"},
                sound("Soundscape, whole clip", "sound", {placeholder: "Rain taps against the windows, wet footsteps, the scrape of a chair", title: "overall_soundscape: ambience and physical sounds, in 1 to 4 sentences. N/A asks for silence"}),
                sound("Music the characters do not hear", "music", {placeholder: "Empty: written as N/A", title: "non_diegetic_music: instruments, tempo and dynamics, in 1 to 3 sentences"}),
                el("label", {class: "regional-boxes-pan2-field wide"}, el("span", {}, "Additional prompt"),
                    el("span", {class: "regional-boxes-with-lora"}, suggesting(extra), loraButton(ctx.lora, extra, (v) => { remember(); setExtra(v); }, "Add a LoRA from Forge's Lora tab, with its weight and trigger words"))));
        }

        // the words an unchanged Additional prompt leaves to the prompt, as the PAN 2 editor does
        const extraOptions = (ta) => ({extra: st.extraEdited || !h3Parts(ta.value).fields ? st.extra : undefined, seenExtra: st.seenExtra});

        // ---- what Write to prompt would write, with the selected shot marked; folded until it is opened ----
        function textPart() {
            const ta = ctx.prompt();
            const out = el("details", {class: "regional-boxes-h3-text", open: st.textOpen}, el("summary", {}, "Text for the prompt"));
            const fill = () => {
                const text = writeH3(ta ? ta.value : "", st.model, ta ? extraOptions(ta) : {});
                const own = h3ShotText(shotOf(), st.selected), from = text.indexOf(own);
                out.append(el("pre", {}, text.slice(0, from), el("mark", {}, own), text.slice(from + own.length)));
            };
            if (st.textOpen) fill();
            out.addEventListener("toggle", () => {
                if (out.open === st.textOpen) return;
                st.textOpen = out.open;
                out.querySelector("pre")?.remove();
                if (out.open) fill();
            });
            return out;
        }

        // ---- the prompt ----

        // whether the fields in the prompt are the ones the panel wrote or read
        function mine(ta) {
            const model = st.written && h3Parts(ta.value).fields ? readH3(ta.value) : null;
            return !!model && buildH3(model) === st.written;
        }

        // the clip's length changed (Frames): the cuts keep their share of it, in the prompt too when the panel wrote it
        function fit() {
            const duration = clipLength();
            if (duration === st.duration) return;
            const before = st.duration, ta = ctx.prompt();
            const follow = ta && mine(ta) && buildH3(st.model) === st.written;
            st.model = fitH3(st.model, before, duration);
            st.duration = duration;
            if (follow) {
                const next = buildH3(st.model);
                if (next !== st.written) {
                    st.written = next;
                    setValue(ta, writeH3(ta.value, st.model));
                    st.seen = h3Scene(ta.value);
                    st.note = `The cuts were fitted to the new length: ${seconds(before)} → ${seconds(duration)}.`;
                }
            }
            render();
        }

        function write() {
            const ta = ctx.prompt();
            if (!ta || h3Parts(ta.value).reference) return;
            fit();
            // words the panel never read are not thrown away at the first click
            const scene = h3Scene(ta.value);
            if (scene && scene !== st.seen && scene !== st.asked) {
                st.asked = scene;
                st.alert = "⚠ The prompt has text the panel has not read, and nothing was written. Read from prompt brings it here (in place of what the panel has); "
                    + "Write to prompt again replaces it.";
                return;
            }
            const next = writeH3(ta.value, st.model, extraOptions(ta));
            setValue(ta, next);
            st.written = buildH3(st.model);
            st.seen = h3Scene(next);
            st.extra = st.seenExtra = h3Extra(next);
            Object.assign(st, {extraEdited: false, note: "", alert: "", asked: null});
            render();
        }

        function read() {
            const ta = ctx.prompt();
            if (!ta) return;
            Object.assign(st, {note: "", alert: "", asked: null});
            const duration = clipLength();
            const model = readH3(ta.value, duration);
            if (model) {
                remember();
                const length = h3Length(model, duration);
                st.written = h3Parts(ta.value).fields ? buildH3(model) : null;
                st.seen = h3Scene(ta.value);
                if (model.untimed) st.note = `${model.untimed === 1 ? "1 shot had" : `${model.untimed} shots had`} no time of ${model.untimed === 1 ? "its" : "their"} own in the prompt and got one here.`;
                if (length !== duration) st.note = `The prompt has cuts past the clip's ${seconds(duration)}: all of them were fitted to it. Write to prompt to update it.`;
                st.model = fitH3(model, length, duration);
                st.duration = duration;
                Object.assign(st, {selected: 0, part: -1, extraEdited: false});
                st.extra = st.seenExtra = h3Extra(ta.value);
            }
            render();
        }

        function clear() {
            if (buildH3(st.model) !== buildH3(newH3())) remember();
            Object.assign(st, {model: newH3(), duration: clipLength(), selected: 0, part: -1, alert: "", asked: null, note: ""});
            render();
        }

        // the prompt's line about the pictures and its layout, shown as they are now
        function follow() {
            const ta = ctx.prompt();
            const parts = h3Parts(ta ? ta.value : "");
            if (parts.reference === st.reference && parts.pre === st.pre) return;
            const turned = parts.reference !== st.reference;
            Object.assign(st, {reference: parts.reference, pre: parts.pre});
            if (turned) render();
            else if (!st.reference) head = redraw(head, headPart());
        }

        function warnings() {
            follow();
            const ta = ctx.prompt();
            if (!ta || st.reference) return [];
            const lines = [];
            const scene = h3Scene(ta.value), own = scene === st.seen;
            const empty = buildH3(st.model) === buildH3(newH3());
            if (!ctx.duration()) lines.push(`⚠ Frames is set for a still picture. Set it for the video: the timeline stays at ${seconds(st.duration)} until then.`);
            if (st.alert) lines.push(st.alert);
            else if (scene && st.seen !== null && !own) lines.push("⚠ The shots in the prompt were changed by hand since the panel wrote or read them: Read from prompt to edit them here.");
            else if (scene && own && st.written !== buildH3(st.model)) lines.push("The panel has changes the prompt does not have: Write to prompt.");
            if (st.note && scene) lines.push(`✓ ${st.note}`);
            if (empty) {
                if (scene && !st.alert && st.seen === null) lines.push("The prompt has text already: Read from prompt turns it into shots.");
                return lines;
            }
            const problems = checkH3(st.model, st.duration, st.pre);
            if (problems.length) lines.push(`Before you generate: ${problems.join(" ")}`);
            return lines;
        }

        // the prompt was typed into
        function forgetNote() {
            const ta = ctx.prompt();
            st.note = "";
            if (st.asked !== null && ta && h3Scene(ta.value) !== st.asked) Object.assign(st, {alert: "", asked: null});
            if (st.textOpen && !st.reference) textNode = redraw(textNode, textPart());
        }

        render();
        return {node, render, fit, write, read, clear, warnings, forgetNote, blocked: () => st.reference, undo: () => step(true), redo: () => step(false), history};
    }

    // ---- the MAGI-2 editor: the scene, who and what is in it, a timeline of shots and the selected shot, where everyone
    // in the picture has a line for what they do. Laid out as the PAN 2 editor ----
    // ctx: as PAN 2's, with aspect() the picture's proportions ("16:9") and tab, for the lists of suggestions

    function createMagi2Editor(ctx) {
        // written: the caption the panel last wrote or read; note, extra, extraEdited, seenExtra: as in the PAN 2 editor
        // built: the panel's own caption at that moment, to tell when the panel has changed since; line: the spoken line
        // selected in the shot
        const st = {model: newMagi2(ctx.duration() || magi2Duration(MAGI2_FRAMES)), selected: 0, line: -1, written: null, built: null, note: "", extra: "", extraEdited: false};
        const node = el("div", {class: "regional-boxes-pan2 regional-boxes-magi2"});
        let held = null, track = null, timelineNode = null;

        const D = () => st.model.shots[st.model.shots.length - 1].end;
        // without a MAGI-2 checkpoint Frames is a Batch Size of 1 and says nothing of the clip: the timeline stays as it is
        const length = () => ctx.duration() || D();
        const startOf = (k) => magi2Start(st.model, k);
        const color = (i) => PALETTE[i % PALETTE.length][1];
        const seconds = (t) => `${t / 10} s`;
        const nameOf = (i) => `${magi2Id(st.model, i).slice(1, -1)}${st.model.cast[i].look ? ` · ${trimmed(st.model.cast[i].look).slice(0, 28)}` : ""}`;
        const button = (text, title, onclick, disabled = false) => el("button", {class: "secondary gradio-button", title, disabled, onclick}, text);

        function suggestions(id, values) {
            return el("datalist", {id: `regional_boxes_${ctx.tab}_${id}`}, ...values.map((v) => el("option", {value: v})));
        }

        // a field bound to target[key]
        function bound(target, key, attrs, after) {
            const area = attrs.rows;
            const input = el(area ? "textarea" : "input", {type: area ? undefined : "text", ...attrs, class: `regional-boxes-pan2-input ${attrs.class || ""}`.trim(),
                oninput: (ev) => { target[key] = ev.target.value; after?.(ev.target.value); ctx.changed(); }});
            input.value = target[key] || "";
            return input;
        }

        function field(label, input, wide = false) {
            return el("label", {class: `regional-boxes-pan2-field${wide ? " wide" : ""}`}, el("span", {}, label), input);
        }

        function changed(model) {
            if (model) st.model = model;
            render();
            ctx.changed();
        }

        function render() {
            st.selected = Math.max(0, Math.min(st.selected, st.model.shots.length - 1));
            timelineNode = timeline();
            node.replaceChildren(fields(), cast(), timelineNode, shotEditor(), suggestions("magi2_moves", MAGI2_MOVES), suggestions("magi2_framings", MAGI2_FRAMINGS));
        }

        // the lanes alone, while a field of the shot is typed into
        function redraw() {
            const next = timeline();
            timelineNode.replaceWith(next);
            timelineNode = next;
        }

        // ---- the scene: what stays the same through the clip ----
        function fields() {
            const m = st.model;
            const extra = el("input", {type: "text", class: "regional-boxes-pan2-input regional-boxes-ac", placeholder: "<lora:...> tags, after the caption",
                title: "Written after the caption, outside it: LoRA tags. Any words here reach the model too.",
                oninput: (ev) => { st.extra = ev.target.value; st.extraEdited = true; }});
            extra.value = st.extra;
            const addLora = loraButton(ctx.lora, extra, (v) => { extra.value = st.extra = v; st.extraEdited = true; },
                "Add a LoRA from Forge's Lora tab, with its weight and trigger words");
            return el("div", {class: "regional-boxes-pan2-fields"},
                field("Scene", bound(m, "scene", {rows: "2", title: "global_layer.description",
                    placeholder: "The whole clip in two or three sentences: who, where, what happens and how it ends"}), true),
                field("Style", bound(m, "style", {placeholder: "3D animated comedy, expressive faces", title: "aesthetics.style"})),
                field("Place", bound(m, "setting", {placeholder: "a crowded pirate cabin, rain on the windows", title: "environment_baseline.background_setting"})),
                field("Light", bound(m, "light", {placeholder: "warm swinging oil lamps", title: "lighting_baseline.conditions"})),
                field("Background sound", bound(m, "ambience", {placeholder: "rain, creaking wood, a cheering crew", title: "audio_baseline.ambience"})),
                field("Language spoken", bound(m, "language", {placeholder: "English", title: "audio_baseline.dialogue.language"})),
                el("label", {class: "regional-boxes-pan2-field"}, el("span", {}, "Additional prompt"),
                    el("span", {class: "regional-boxes-with-lora"}, suggesting(extra), addLora)));
        }

        // ---- who and what is in it ----
        function cast() {
            const rows = st.model.cast.map((c, i) => {
                const swatch = el("span", {class: "regional-boxes-swatch"});
                swatch.style.background = color(i);
                const kind = el("select", {title: "Someone who acts, or a thing", onchange: (ev) => changed(setMagi2Kind(st.model, i, ev.target.value))},
                    el("option", {value: "subject"}, "someone"), el("option", {value: "object"}, "a thing"));
                kind.value = c.kind;
                return el("div", {class: "regional-boxes-pan2-subject"}, swatch, el("code", {title: "Its name in the texts: write it as it is"}, magi2Id(st.model, i)), kind,
                    bound(c, "look", {class: "regional-boxes-pan2-grow", title: "description: how it looks, the same through the clip",
                        placeholder: c.kind === "subject" ? "how they look: a tiny old woman in a red pirate coat, or @Image1" : "how it looks: a dented wooden barrel, or @Image2"}, redraw),
                    bound(c, "place", {class: "regional-boxes-magi2-place", placeholder: "where: left, facing right", title: "position: the side of the picture, and where they look"}),
                    button("✕", "Take it out of the whole clip", () => changed(removeMagi2Member(st.model, i))));
            });
            const add = (kind) => { addMagi2Member(st.model, kind); changed(); };
            return el("div", {class: "regional-boxes-pan2-section"},
                el("div", {class: "regional-boxes-pan2-heading"}, el("b", {}, "Who and what is in it"),
                    button("+ Someone", "A person, an animal, a creature", () => add("subject")), button("+ Thing", "Something that matters in the scene", () => add("object"))),
                ...rows);
        }

        // ---- the timeline ----
        function at(ev) {
            const r = track.getBoundingClientRect();
            return Math.round(Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width)) * D());
        }

        function place(seg, from, to) {
            seg.style.left = `${from / D() * 100}%`;
            seg.style.width = `${(to - from) / D() * 100}%`;
            return seg;
        }

        function edge(t, drag, title) {
            const handle = el("div", {class: "regional-boxes-pan2-edge", title, onpointerdown: (ev) => {
                if (ev.button !== 0 || !ev.isPrimary) return;
                ev.preventDefault();
                ev.stopPropagation();
                held = drag;
            }});
            handle.style.left = `${t / D() * 100}%`;
            return handle;
        }

        function segment(cls, title, text, from, to, onpointerdown) {
            return place(el("div", {class: `regional-boxes-pan2-seg ${cls}`, title, onpointerdown: (ev) => {
                if (ev.button !== 0 || !ev.isPrimary) return;
                ev.stopPropagation();
                onpointerdown();
            }}, el("span", {}, text)), from, to);
        }

        function lane(label, member, ...children) {
            const name = el("div", {class: "regional-boxes-pan2-lane-label", title: label}, label);
            if (member !== undefined) name.style.borderLeftColor = color(member);
            const body = el("div", {class: "regional-boxes-pan2-track"}, ...children);
            return {row: el("div", {class: "regional-boxes-pan2-lane"}, name, body), body};
        }

        function ruler() {
            const r = el("div", {class: "regional-boxes-pan2-ruler"}), total = D() / 10, step = total > 20 ? 5 : total > 8 ? 2 : 1;
            for (let s = 0; s <= total + 1e-9; s += step) {
                const tick = el("span", {}, `${s}s`);
                tick.style.left = `${s * 10 / D() * 100}%`;
                r.append(tick);
            }
            return r;
        }

        function timeline() {
            const m = st.model;
            const show = (k, focus = "") => {
                st.selected = k;
                st.line = -1;
                render();
                if (focus) setTimeout(() => node.querySelector(focus)?.focus(), 0);
            };
            const shots = lane("Shots", undefined, ...m.shots.map((s, k) => segment(`event${k === st.selected ? " selected" : ""}`,
                `Shot ${k + 1}: ${seconds(startOf(k))} to ${seconds(s.end)}`, `${k + 1} ${trimmed(s.desc).slice(0, 60)}`, startOf(k), s.end, () => show(k))),
            ...m.shots.slice(0, -1).map((s, k) => edge(s.end, {type: "cut", k}, "Drag to move the cut")));
            track = shots.body;
            const members = m.cast.map((c, i) => {
                const segs = m.shots.map((s, k) => {
                    const part = s.parts[i], action = trimmed(part.action), row = `[data-part="${i}"] input[type=text]`;
                    if (!part.on) {
                        return segment("away", `Not in shot ${k + 1}: click to put it there`, "", startOf(k), s.end, () => { part.on = true; show(k, row); ctx.changed(); });
                    }
                    const still = !action && c.kind === "subject";
                    const seg = segment(`action${k === st.selected ? " selected" : ""}${still ? " still" : ""}`, action || (still ? "No action yet: MAGI-2 would leave them standing still" : "In the picture"),
                        action || (still ? "⚠ does what?" : "·"), startOf(k), s.end, () => show(k, row));
                    if (!still) seg.style.background = `${color(i)}55`;
                    return seg;
                });
                return lane(nameOf(i), i, ...segs).row;
            });
            const lines = m.shots.flatMap((s, k) => s.lines.flatMap((l, j) => {
                const chosen = k === st.selected && j === st.line;
                const seg = segment(`speech${chosen ? " selected" : ""}`, `${magi2Id(m, l.who)}: ${trimmed(l.text)}`, trimmed(l.text) || "…", l.start, l.end, () => {
                    st.selected = k;
                    st.line = j;
                    render();
                });
                seg.style.background = `${color(l.who)}55`;
                return chosen ? [seg, edge(l.start, {type: "line", k, j, side: "start"}, "Drag to change when it starts"),
                    edge(l.end, {type: "line", k, j, side: "end"}, "Drag to change when it ends")] : [seg];
            }));
            return el("div", {class: "regional-boxes-pan2-section"},
                el("div", {class: "regional-boxes-pan2-heading"}, el("b", {}, "Timeline"),
                    el("span", {}, `${seconds(D())} - drag the lines to move the cuts; click a lane to say what they do in that shot`)),
                el("div", {class: "regional-boxes-pan2-timeline"},
                    el("div", {class: "regional-boxes-pan2-lane"}, el("div", {class: "regional-boxes-pan2-lane-label"}), ruler()),
                    shots.row, ...members, ...(lines.length ? [lane("Speech", undefined, ...lines).row] : [])));
        }

        window.addEventListener("pointermove", (ev) => {
            if (!held || !ev.isPrimary || !track) return;
            if (ev.pointerType === "mouse" && ev.buttons === 0) {  // let go where no pointerup reached us
                release();
                return;
            }
            const t = at(ev);
            if (held.type === "cut") cutMagi2(st.model, held.k, t);
            else {
                const line = st.model.shots[held.k].lines[held.j];
                if (held.side === "start") line.start = Math.max(startOf(held.k), Math.min(line.end - 1, t));
                else line.end = Math.min(st.model.shots[held.k].end, Math.max(line.start + 1, t));
            }
            render();
        });
        function release() {
            if (!held) return;
            held = null;
            changed();
        }
        window.addEventListener("pointerup", release);
        window.addEventListener("pointercancel", () => { held = null; });

        // ---- the selected shot ----
        function timeInput(value, title, set) {
            const input = el("input", {type: "text", inputmode: "decimal", class: "regional-boxes-coord", title, onchange: (ev) => {
                const v = Math.round(parseFloat(ev.target.value.replace(",", ".")) * 10);
                if (Number.isFinite(v)) set(v);
                changed();
            }});
            input.value = String(value / 10);
            return input;
        }

        function shotEditor() {
            const m = st.model, k = st.selected, s = m.shots[k], from = startOf(k);
            const redrawn = (fn) => () => { fn(m, k); st.line = -1; changed(); };
            const tools = el("div", {class: "regional-boxes-pan2-tools"}, el("b", {}, `Shot ${k + 1}`), el("span", {}, `${seconds(from)} to`),
                k === m.shots.length - 1 ? el("span", {}, seconds(s.end)) : timeInput(s.end, "Ends at (seconds)", (v) => cutMagi2(m, k, v)),
                button("Split", "Cut this shot in two at its middle", () => { splitMagi2(m, k); st.selected = k + 1; st.line = -1; changed(); }, s.end - from < 2),
                button("Merge with next", "Join this shot with the next one", redrawn(mergeMagi2), k === m.shots.length - 1),
                button("Delete", "Delete this shot; the one before (or after) takes its time", redrawn(deleteMagi2), m.shots.length === 1));
            const desc = bound(s, "desc", {rows: "2", title: "segment_description",
                placeholder: "What we see from the start to the end of this shot, and what it leads to"}, redraw);

            const parts = m.cast.map((c, i) => {
                const part = s.parts[i];
                const shown = el("input", {type: "checkbox", title: "In the picture in this shot", onchange: (ev) => { part.on = ev.target.checked; changed(); }});
                shown.checked = part.on;
                const swatch = el("span", {class: "regional-boxes-swatch"});
                swatch.style.background = color(i);
                const row = el("div", {class: "regional-boxes-pan2-action", "data-part": i}, shown, swatch, el("span", {class: "regional-boxes-magi2-name", title: trimmed(c.look)}, nameOf(i)));
                if (!part.on) return row;
                const still = () => row.classList.toggle("still", c.kind === "subject" && !trimmed(part.action));
                const typed = () => { still(); redraw(); };
                row.append(bound(part, "action", {class: "regional-boxes-pan2-grow", title: c.kind === "subject" ? "primary_action" : "state_change",
                    placeholder: c.kind === "subject" ? "what they do all through the shot, even far away: keeps shouting, fists shaking" : "what happens to it, or nothing"}, typed),
                bound(part, "place", {class: "regional-boxes-magi2-place", placeholder: trimmed(c.place) || "where, if it changes", title: "location in this shot"}));
                still();
                return row;
            });

            const lines = s.lines.map((l, j) => {
                const who = el("select", {title: "Who says it", onchange: (ev) => { l.who = parseInt(ev.target.value, 10); changed(); }},
                    ...m.cast.map((c, i) => el("option", {value: String(i)}, nameOf(i))));
                who.value = String(l.who);
                return el("div", {class: `regional-boxes-pan2-action${j === st.line ? " selected" : ""}`}, who,
                    timeInput(l.start, "Starts at (seconds)", (v) => { l.start = Math.max(from, Math.min(l.end - 1, v)); }), el("span", {}, "to"),
                    timeInput(l.end, "Ends at (seconds)", (v) => { l.end = Math.min(s.end, Math.max(l.start + 1, v)); }), el("span", {}, "s"),
                    bound(l, "text", {class: "regional-boxes-pan2-grow", placeholder: "the exact words", title: "text"}, redraw),
                    bound(l, "delivery", {class: "regional-boxes-magi2-place", placeholder: "how: tired, whispering", title: "delivery"}),
                    button("✕", "Delete the line", () => { s.lines.splice(j, 1); st.line = -1; changed(); }));
            });
            const speaker = Math.max(0, m.cast.findIndex((c, i) => c.kind === "subject" && s.parts[i].on));
            const addLine = button("+ Spoken line", m.cast.length ? "Exact words, and when" : "Add someone first", () => {
                s.lines.push({who: speaker, start: from, end: Math.min(s.end, from + 30), text: "", delivery: "", raw: null});
                st.line = s.lines.length - 1;
                changed();
            }, !m.cast.length);
            const sounds = s.sounds.map((x, j) => el("div", {class: "regional-boxes-pan2-action"}, el("span", {}, "at"),
                timeInput(x.at, "When (seconds)", (v) => { x.at = Math.max(from, Math.min(s.end, v)); }), el("span", {}, "s"),
                bound(x, "text", {class: "regional-boxes-pan2-grow", placeholder: "one loud wooden slam", title: "sound_description"}),
                button("✕", "Delete the sound", () => { s.sounds.splice(j, 1); changed(); })));
            const addSound = button("+ Sound", "A sound at a moment of this shot", () => { s.sounds.push({at: from, text: "", raw: null}); changed(); });

            return el("div", {class: "regional-boxes-pan2-section regional-boxes-pan2-event"}, tools,
                el("div", {class: "regional-boxes-pan2-fields"}, field("What we see", desc, true),
                    field("Framing", bound(s, "framing", {placeholder: "medium shot", list: `regional_boxes_${ctx.tab}_magi2_framings`, title: "camera_delta.composition"})),
                    field("Camera", bound(s, "camera", {placeholder: "slow push in", list: `regional_boxes_${ctx.tab}_magi2_moves`, title: "camera_movement.type"}))),
                ...(parts.length ? [el("div", {class: "regional-boxes-pan2-heading"}, el("b", {}, "What everyone does"),
                    el("span", {}, "MAGI-2 only moves what the text moves"))] : []), ...parts,
                el("div", {class: "regional-boxes-pan2-heading"}, el("b", {}, "Voices and sounds"), addLine, addSound), ...lines, ...sounds);
        }

        // ---- the prompt ----

        // the clip's length changed (Frames, FPS): a caption the panel wrote follows in the prompt
        function fit() {
            const duration = length();
            if (held || D() === duration) return;
            const before = D(), ta = ctx.prompt();
            st.model = fitMagi2(st.model, duration);
            if (ta && st.written !== null && inPrompt(ta) === st.written) {
                setValue(ta, writeMagi2(ta.value, st.model, {aspect: ctx.aspect()}));
                Object.assign(st, {written: inPrompt(ta), built: buildMagi2(st.model, ctx.aspect())});
                st.note = `The caption's times were fitted to the new length: ${seconds(before)} → ${seconds(duration)}.`;
            }
            render();
        }

        // the caption in the prompt as one string, null without one
        function inPrompt(ta) {
            const caption = ta && parseMagi2(ta.value);
            return caption ? JSON.stringify(caption) : null;
        }

        function write() {
            const ta = ctx.prompt();
            if (!ta) return;
            st.model = fitMagi2(st.model, length());
            const plain = inPrompt(ta) === null;
            // a plain prompt and an empty Scene: its words are the scene, and nothing typed is lost
            if (plain && !trimmed(st.model.scene)) st.model.scene = splitTags(ta.value).text;
            const extra = st.extraEdited || plain ? st.extra : undefined;
            setValue(ta, writeMagi2(ta.value, st.model, {extra, seenExtra: st.seenExtra, aspect: ctx.aspect()}));
            Object.assign(st, {written: inPrompt(ta), built: buildMagi2(st.model, ctx.aspect())});
            st.extra = st.seenExtra = magi2Extra(ta.value);
            Object.assign(st, {extraEdited: false, note: ""});
            render();
        }

        function read() {
            const ta = ctx.prompt();
            if (!ta) return;
            const model = readMagi2(ta.value);
            Object.assign(st, {note: "", selected: 0, line: -1, extraEdited: false, written: inPrompt(ta)});
            if (model) {
                const before = model.shots[model.shots.length - 1].end, duration = ctx.duration() || before;
                st.built = buildMagi2(model, ctx.aspect());
                st.model = fitMagi2(model, duration);
                if (before !== duration) st.note = `The caption in the prompt was for ${seconds(before)}; its times were fitted to the clip's ${seconds(duration)}. Write to prompt to update it.`;
            } else {
                st.model = {...newMagi2(length()), scene: splitTags(ta.value).text};
            }
            st.extra = st.seenExtra = magi2Extra(ta.value);
            render();
        }

        function clear() {
            Object.assign(st, {model: newMagi2(length()), selected: 0, line: -1});
            render();
        }

        function warnings() {
            const ta = ctx.prompt(), now = inPrompt(ta), lines = [];
            if (now !== null && st.written !== null && now !== st.written) {
                lines.push("⚠ The caption in the prompt was changed by hand since the panel wrote it: Read from prompt to edit it here, or Write to prompt to replace it.");
            } else if (now !== null && st.written !== null && buildMagi2(st.model, ctx.aspect()) !== st.built) {
                lines.push("The panel has changes the prompt does not have yet: Write to prompt.");
            } else if (now === null && ta && splitTags(ta.value).text && trimmed(st.model.scene) && splitTags(ta.value).text !== trimmed(st.model.scene)) {
                lines.push("The prompt has a text of its own: Write to prompt replaces it, Read from prompt brings it here as the Scene.");
            }
            if (st.note && now !== null) lines.push(`✓ ${st.note}`);
            const problems = checkMagi2(st.model);
            if (problems.length) lines.push(`Before you generate: ${problems.join(" ")}`);
            return lines;
        }

        render();
        return {node, render, fit, write, read, clear, warnings, forgetNote: () => { st.note = ""; }};
    }

    function initPanel(host) {
        const tab = host.dataset.tab;
        const app = gradioApp();
        // armed: {i, which} for the next drag; color: palette index, kept for life so a note's color never changes
        // written: the [Width, Height] the MOSS layout in the prompt was written or read at
        // alert: why the last Write to prompt did nothing, shown until the prompt changes
        // caption, extra: the Scene and Additional prompt fields, the layout's caption and what follows the layout; style,
        // lighting: Ming-Image's Style and Lighting (canvas_settings); edited: which of them were typed into since the last
        // Write or Read (the others follow the prompt); ownScene: the words the last Write left in the prompt in place of a
        // layout; seenScene: the prompt's words as last seen, to tell when a scene was typed there after the field;
        // seenExtra: the Additional prompt as last read from the prompt, to tell a LoRA taken out of it since
        // last: txt2img shows its last picture behind the boxes; hidden: the boxes are hidden, to see the picture whole
        // which: the selected element's box the arrow keys move ("tgt", or "src" where it is in a reference)
        // guides: the composition guides over the frame (a key of GUIDES), remembered by the browser
        // snap: the boxes snap to the lines while drawn, moved or resized (Alt leaves them free), remembered by the browser
        // labels: what the boxes' tags show (a key of BOX_LABELS), remembered by the browser
        const state = {elements: [], selected: -1, armed: null, counter: 0, format: FORMATS.auto, draw: true,
            meta: "", canvas: "single", written: null, note: "", alert: "", skipped: [], caption: "", extra: "", style: "", lighting: "", background: "",
            edited: untyped(), ownScene: null, seenScene: "", seenExtra: "", last: true, hidden: false, which: "tgt",
            guides: savedGuides(), snap: savedSnap(), labels: savedBoxLabels()};
        let listedSize = "";
        const history = createHistory();

        function untyped() {
            return {caption: false, extra: false, style: false, lighting: false, background: false, meta: false};
        }

        const formatSelect = el("select", {class: "regional-boxes-format", onchange: (ev) => { state.format = ev.target.value; render(); }},
            ...Object.keys(FORMAT_LABELS).map((k) => el("option", {value: k}, FORMAT_LABELS[k])));
        const drawToggle = el("input", {type: "checkbox", checked: true, onchange: (ev) => { state.draw = ev.target.checked; syncData(); }});
        const drawLabel = el("label", {class: "regional-boxes-draw", title: "Draw the boxes on the input picture when generating"},
            drawToggle, ...longShort(" Draw the boxes on the input picture when generating", "Draw on the input"));
        const lastToggle = el("input", {type: "checkbox", checked: true, onchange: (ev) => { state.last = ev.target.checked; showBackground(); }});
        const lastLabel = el("label", {class: "regional-boxes-draw", title: "Stretched to the current Width and Height"},
            lastToggle, ...longShort(" Show the last picture behind the boxes", "Last picture"));
        const hideToggle = el("input", {type: "checkbox", onchange: (ev) => {
            state.hidden = ev.target.checked;
            frame.classList.toggle("boxes-hidden", state.hidden);
        }});
        const hideLabel = el("label", {class: "regional-boxes-draw", title: "The picture behind them, whole; no box can be drawn meanwhile"},
            hideToggle, ...longShort(" Hide the boxes", "Hide boxes"));
        const resolved = el("span", {class: "regional-boxes-resolved"});
        const metaInput = el("input", {type: "text", class: "regional-boxes-meta", placeholder: "poster, flat illustration...",
            title: "Medium and genre of the picture, separated by commas (summary.meta)", oninput: (ev) => { state.meta = ev.target.value; state.edited.meta = true; }});
        const canvasSelect = el("select", {title: "One picture, panels, or a collage (summary.canvas)", onchange: (ev) => { state.canvas = ev.target.value; }},
            ...MOSS_CANVASES.map((k) => el("option", {value: k}, k.replace("_", " "))));
        const mossOptions = el("span", {class: "regional-boxes-moss"}, "Meta ", metaInput, " Canvas ", canvasSelect);
        const guideSelect = el("select", {title: "Lines over the frame to help place the boxes", onchange: (ev) => {
            state.guides = ev.target.value;
            showGuides();
            keep(GUIDES_KEY, state.guides);
        }}, ...Object.keys(GUIDE_LABELS).map((k) => el("option", {value: k}, GUIDE_LABELS[k])));
        guideSelect.value = state.guides;
        const guideLabel = el("label", {class: "regional-boxes-draw"}, "Guides ", guideSelect);
        const labelsSelect = el("select", {title: "What the boxes' tags show on the frame: their words, only their number, "
            + "or none (the selected box keeps its tag, to move it). The boxes' lines stay", onchange: (ev) => {
            state.labels = ev.target.value;
            keep(BOX_LABELS_KEY, state.labels);
            showLabels();
            renderBoxes();
        }}, ...Object.keys(BOX_LABELS).map((k) => el("option", {value: k}, BOX_LABELS[k])));
        labelsSelect.value = state.labels;
        const labelsLabel = el("label", {class: "regional-boxes-draw"}, "Labels ", labelsSelect);
        const snapToggle = el("input", {type: "checkbox", checked: state.snap, onchange: (ev) => {
            state.snap = ev.target.checked;
            keep(SNAP_KEY, state.snap ? "on" : "off");
        }});
        const snapLabel = el("label", {class: "regional-boxes-draw",
            title: "While a box is drawn, moved or resized, its edges and middle snap to the picture's edges and middle, the guides "
                + "and the other boxes. Hold Alt to place it freely"}, snapToggle, " Snap");
        // the same panel over the whole window (see openFull)
        const fullButton = el("button", {class: "secondary gradio-button regional-boxes-full-button",
            title: "Open the panel over the whole window: a bigger frame to draw on (Esc or ✕ brings it back)",
            onclick: (ev) => {
                ev.preventDefault();
                openFull();
            }}, "⛶ Full screen");
        // the picture behind the boxes, from faint to full strength; remembered by the browser
        const pictureRange = el("input", {type: "range", min: "0", max: "100", step: "5", value: String(savedPicture()),
            class: "regional-boxes-opacity", title: "How strong the picture behind the boxes is",
            oninput: (ev) => {
                showOpacity();
                keep(PICTURE_KEY, ev.target.value);
            }});
        const pictureLabel = el("label", {class: "regional-boxes-draw"}, "Picture ", pictureRange);
        // Width and Height swapped, as Forge's own ⇅ does: the frame, and a MOSS layout written by the panel, follow
        const swapButton = el("button", {class: "secondary gradio-button regional-boxes-swap", title: "Swap Width and Height: portrait ⇄ landscape",
            onclick: (ev) => {
                ev.preventDefault();
                swapSize();
            }}, "⇅ W×H");
        const formatText = el("span", {}, "Format ");
        const top = el("div", {class: "regional-boxes-top"}, fullButton, formatText, formatSelect, resolved, drawLabel, lastLabel,
            hideLabel, labelsLabel, guideLabel, snapLabel, pictureLabel, swapButton, mossOptions);
        const sceneInput = el("textarea", {class: "regional-boxes-scene-text regional-boxes-ac regional-boxes-grow", rows: "2",
            placeholder: "The whole picture in a sentence or two: who is there, doing what, where, in what light...",
            title: "The scene, the layout's caption (summary.caption)",
            oninput: (ev) => { state.caption = ev.target.value; state.edited.caption = true; state.alert = ""; checkSize(); }});
        const extraInput = el("input", {type: "text", class: "regional-boxes-extra regional-boxes-ac", placeholder: "<lora:...>, trigger words, anything else",
            title: "Written after the layout, outside it: LoRA tags, trigger words or any other words",
            oninput: (ev) => { state.extra = ev.target.value; state.edited.extra = true; }});
        const picker = createLoraPicker(app, tab, host);
        const extraLora = loraButton(picker, extraInput, (v) => { remember(); extraInput.value = state.extra = v; state.edited.extra = true; },
            "Add a LoRA from Forge's Lora tab, with its weight and trigger words: after the layout, it acts on the whole picture");
        // Ming-Image's canvas settings: the look of the whole picture and its light (the aspect ratio comes from Width x Height)
        const styleInput = el("textarea", {class: "regional-boxes-scene-text regional-boxes-ac regional-boxes-grow", rows: "2",
            placeholder: "The whole picture: medium, style, composition, camera... (a plain prompt typed instead of the layers lands here)",
            title: "The picture's style and composition (canvas_settings.image_style)",
            oninput: (ev) => { state.style = ev.target.value; state.edited.style = true; state.alert = ""; checkSize(); }});
        const lightingInput = el("textarea", {class: "regional-boxes-scene-text regional-boxes-ac regional-boxes-grow", rows: "2",
            placeholder: "Soft diffuse daylight from the left, warm and even...",
            title: "The light over the whole picture (canvas_settings.ambient_lighting)",
            oninput: (ev) => { state.lighting = ev.target.value; state.edited.lighting = true; }});
        // Ideogram's background: the scene shell behind the boxes (compositional_deconstruction.background)
        const backgroundInput = el("textarea", {class: "regional-boxes-scene-text regional-boxes-ac regional-boxes-grow", rows: "2",
            placeholder: "What fills the picture behind the boxes: a white paper background, a sunlit street with stone walls...",
            title: "The background of the whole picture, behind the boxes (compositional_deconstruction.background)",
            oninput: (ev) => { state.background = ev.target.value; state.edited.background = true; state.alert = ""; checkSize(); }});
        const sceneLabel = el("label", {}, "Scene", suggesting(sceneInput));
        const backgroundLabel = el("label", {class: "regional-boxes-ming-field"}, "Background", suggesting(backgroundInput));
        const styleLabel = el("label", {class: "regional-boxes-ming-field"}, "Style", suggesting(styleInput));
        const lightingLabel = el("label", {class: "regional-boxes-ming-field"}, "Lighting", suggesting(lightingInput));
        const sceneRow = el("div", {class: "regional-boxes-scene"},
            sceneLabel, backgroundLabel, styleLabel, lightingLabel, el("label", {}, "Additional prompt", suggesting(extraInput), extraLora));

        const frame = el("div", {class: "regional-boxes-frame", title: "Drag to draw a box. The selected box: drag its tag to move it "
            + "and its handles to resize it (Shift keeps its shape, Alt does not snap); the arrow keys move it, Delete removes it, "
            + "Ctrl+D duplicates it, Esc lets it go. Ctrl+Z and Ctrl+Y undo and redo. Double-click a box to describe it. "
            + "Zoom: Ctrl + wheel, or two fingers; move around: the middle button or Space + drag"});
        const background = el("img", {class: "regional-boxes-bg", draggable: "false", alt: ""});
        const guidesLayer = el("div", {class: "regional-boxes-guides"});
        const layer = el("div", {class: "regional-boxes-boxes"});
        // the lines a box being dragged snapped to
        const snapLayer = el("div", {class: "regional-boxes-snaps"});
        // the picture and the boxes, zoomed and moved as one (see showView): the frame is the window onto them
        const stage = el("div", {class: "regional-boxes-stage"}, background, guidesLayer, layer, snapLayer);
        const zoomLabel = el("button", {class: "secondary gradio-button", title: "Back to the whole picture"}, "100%");
        const zoomBar = el("div", {class: "regional-boxes-zoom"},
            el("button", {class: "secondary gradio-button", title: "Zoom out (Ctrl + wheel, or two fingers)", onclick: () => zoomBy(1 / 1.5)}, "−"),
            zoomLabel,
            el("button", {class: "secondary gradio-button", title: "Zoom in (Ctrl + wheel, or two fingers)", onclick: () => zoomBy(1.5)}, "+"));
        zoomLabel.addEventListener("click", () => setView({scale: 1, x: 0, y: 0}));
        // a click on the zoom buttons draws no box
        zoomBar.addEventListener("pointerdown", (ev) => ev.stopPropagation());
        frame.append(stage, zoomBar);
        const hint = el("div", {class: "regional-boxes-hint"});
        const warning = el("div", {class: "regional-boxes-warning"});
        const list = el("div", {class: "regional-boxes-list"});
        const readButton = el("button", {class: "lg secondary gradio-button", onclick: () => read()}, "Read from prompt");
        const writeButton = el("button", {class: "lg secondary gradio-button", onclick: () => write()}, "Write to prompt");
        const undoButton = el("button", {class: "lg secondary gradio-button", title: "Undo the last change to the boxes or the fields (Ctrl+Z)",
            onclick: () => undo()}, "↶ Undo");
        const redoButton = el("button", {class: "lg secondary gradio-button", title: "Redo it (Ctrl+Y)", onclick: () => redo()}, "↷ Redo");
        const clearTitle = "Empty the panel: every box, and Scene, Background, Style, Lighting, the Additional prompt, Meta and Canvas "
            + "(the prompt stays as it is; ↶ Undo brings them back)";
        const clearButton = el("button", {class: "lg secondary gradio-button", title: clearTitle, onclick: () => clear()}, "Clear");
        const buttons = el("div", {class: "regional-boxes-buttons"}, writeButton, readButton, clearButton, undoButton, redoButton);
        host.append(top, sceneRow, hint, warning, frame, list, buttons);

        // Tag Autocomplete, when installed, on the fields that describe things: hooked on their first focus, since the
        // rows are rebuilt and Tag Autocomplete only finds the fields that are there when the page loads
        host.addEventListener("focusin", (ev) => {
            if (!ev.target.classList.contains("regional-boxes-ac") || typeof window.addAutocompleteToArea !== "function") return;
            try {
                window.addAutocompleteToArea(ev.target);
            } catch (e) {
                // not set up yet: the next focus tries again
            }
        });

        // the fields that grow with their words, where the browser has no CSS field-sizing (see growField)
        for (const type of ["input", "focusin"]) host.addEventListener(type, (ev) => growField(ev.target));

        const prompt = () => app.querySelector(`#${tab}_prompt textarea`);
        const dataBox = () => app.querySelector(`#regional_boxes_${tab}_data textarea`);
        // reForge makes videos in a tab of its own (scripts/regional_boxes.py says so): in the others H3 makes a still picture
        const videoElsewhere = () => state.format === FORMATS.auto && host.dataset.video === "tab" && tab !== "video" && loadedFormat() === FORMATS.h3;
        const cloud = () => (window.sdCloudApi && window.sdCloudApi[tab]) || null;
        const loadedFormat = () => resolveFormat(state.format, currentPresetArch(), app.querySelector("#setting_sd_model_checkpoint input")?.value, cloud());
        const format = () => (videoElsewhere() ? FORMATS.none : loadedFormat());
        // reForge: Qwen-Image 2.1 edits the first picture of its "Reference images" field, in txt2img and img2img alike;
        // the field is there only for a model that takes reference pictures (Forge Neo has none)
        const referenceField = () => app.querySelector(`#${tab}_family_reference_1`);
        const referencePicture = () => referenceField()?.querySelector("img[src]") || null;
        const editsReference = () => format() === FORMATS.marks && !!referenceField();
        // the boxes are drawn on a picture: img2img's input on Forge Neo, the reference on reForge
        const drawsMarks = () => format() === FORMATS.marks && (tab === "img2img" || editsReference());

        // PAN 2: the timeline takes the frame's place; the clip's length is Forge's Frames (the batch size slider)
        const pan2 = createPan2Editor({
            prompt,
            duration: () => pan2Duration(numberOf(app, `${tab}_batch_size`, 241)),
            picture: () => (tab === "img2img" ? app.querySelector("#img2img_image img.forge-image") : null),
            changed: () => checkSize(),
            lora: picker,
        });
        // MiniMax H3: the same for its shots. Frames is the batch size slider on Forge Neo and a field of its own in
        // reForge's Video tab
        const framesId = tab === "video" ? "video_family_frames" : `${tab}_batch_size`;
        const h3 = createH3Editor({
            prompt,
            duration: () => h3Duration(numberOf(app, framesId, H3_FRAMES)),
            changed: () => checkSize(),
            remembered: () => showHistory(),
            lora: picker,
        });
        // MAGI-2: as PAN 2. How long Frames is depends on the FPS of the MAGI-2 extension's panel
        const magi2 = createMagi2Editor({
            prompt,
            tab,
            duration: () => {
                const frames = numberOf(app, `${tab}_batch_size`, MAGI2_FRAMES);
                return frames < 5 ? null : magi2Duration(frames, app.querySelector(`#${tab}_magi2_fps input:checked`)?.value);
            },
            aspect: () => magi2Aspect(numberOf(app, `${tab}_width`, 640), numberOf(app, `${tab}_height`, 352)),
            changed: () => checkSize(),
            lora: picker,
        });
        const timelines = [pan2, h3, magi2];
        for (const editor of timelines) host.insertBefore(editor.node, frame);
        // the timeline of the format in use, or undefined: the other formats place boxes on the frame
        const timeline = (fmt = format()) => ({[FORMATS.pan2]: pan2, [FORMATS.h3]: h3, [FORMATS.magi2]: magi2})[fmt];

        // ---- the workspace: the Regional Boxes tab (Settings > Regional Boxes) and full screen. A toolbar over the frame
        // and, beside it, the scene, the boxes one line each, and the selected box with room to describe it. The same
        // nodes as in the accordion, moved (see arrange): nothing is built twice ----
        const tabbed = host.dataset.layout === "tab";
        const workspace = () => tabbed || host.classList.contains("full");
        const sizeText = el("span", {class: "regional-boxes-size", title: "Width × Height of the picture"});
        // the toolbar's actions, kept together at its right end when it wraps
        const barActions = el("span", {class: "regional-boxes-bar-actions"});
        const barSep = () => el("span", {class: "regional-boxes-bar-sep"});

        // a part of the side column, folded by a click on its title
        function section(title, ...extra) {
            const head = el("button", {class: "regional-boxes-section-title", "aria-expanded": "true"}, title);
            const body = el("div", {class: "regional-boxes-section-body"});
            const node = el("div", {class: "regional-boxes-section"}, el("div", {class: "regional-boxes-section-head"}, head, ...extra), body);
            head.addEventListener("click", (ev) => {
                ev.preventDefault();
                head.setAttribute("aria-expanded", String(!node.classList.toggle("closed")));
            });
            return {node, head, body};
        }
        const addButton = el("button", {class: "secondary gradio-button", title: "A new box in the middle of the picture, to place and describe",
            onclick: (ev) => {
                ev.preventDefault();
                addBox();
            }}, "+ Add box");
        const sceneSection = section("Scene");
        const boxesSection = section("Boxes", addButton);
        const inspector = el("div", {class: "regional-boxes-inspector"});
        const inspectorSection = section("Selected box");
        inspectorSection.body.append(inspector);
        const side = el("div", {class: "regional-boxes-side"}, sceneSection.node, boxesSection.node, inspectorSection.node);
        const canvasCol = el("div", {class: "regional-boxes-canvas"});
        const grid = el("div", {class: "regional-boxes-grid"}, canvasCol, side);
        const bar = el("div", {class: "regional-boxes-bar"});

        // the panel's nodes where the layout puts them: the workspace (the tab, or full screen), else the accordion
        function arrange() {
            // "Draw on the input" where the marks are drawn, else "Last picture": updateHint shows one of the two
            const shown = [drawLabel, lastLabel];
            // the toolbar's main action
            writeButton.classList.toggle("primary", workspace());
            writeButton.classList.toggle("secondary", !workspace());
            if (workspace()) {
                host.classList.add("workspace");
                bar.replaceChildren(formatText, formatSelect, resolved, barSep(), sizeText, swapButton, barSep(), undoButton, redoButton, barSep(),
                    guideLabel, snapLabel, hideLabel, labelsLabel, ...shown, pictureLabel, barActions);
                barActions.replaceChildren(clearButton, readButton, writeButton, fullButton);
                sceneSection.body.replaceChildren(sceneRow, mossOptions);
                boxesSection.body.replaceChildren(list);
                canvasCol.replaceChildren(warning, ...timelines.map((editor) => editor.node), frame, hint);
                top.remove();
                buttons.remove();
                host.prepend(bar, grid);
            } else {
                host.classList.remove("workspace");
                top.replaceChildren(fullButton, formatText, formatSelect, resolved, ...shown, hideLabel, labelsLabel, guideLabel, snapLabel, pictureLabel, swapButton, mossOptions);
                buttons.replaceChildren(writeButton, readButton, clearButton, undoButton, redoButton);
                host.prepend(top, sceneRow, hint, warning, ...timelines.map((editor) => editor.node), frame, list, buttons);
                bar.remove();
                grid.remove();
            }
            render();
        }

        // a box in the middle of the picture, selected, for one who starts from the list rather than the frame
        function addBox() {
            if (format() === FORMATS.marks && state.elements.length >= PALETTE.length) return;
            remember();
            state.counter += 1;
            const shift = (state.elements.length % 8) * 25;
            state.elements.push({id: `obj_${state.counter}`, desc: "", kind: tab === "img2img" ? KINDS.add : KINDS.place,
                tgt: [350 + shift, 300 + shift, 650 + shift, 700 + shift], src: null, ref: 0, color: nextColor(), label: "object",
                text: "", relation: "", colors: []});
            select(state.elements.length - 1);
        }

        function select(i) {
            state.selected = i;
            state.which = state.elements[i] && !state.elements[i].tgt ? "src" : "tgt";
            state.armed = null;
            render();
        }

        // the workspace's list: one line per box (its color, number, what it is and the start of its description); a
        // click selects it, and the selected box opens below with all its fields (renderInspector)
        function renderCompact() {
            const fmt = format();
            const marked = fmt === FORMATS.marks ? marksOf(state.elements) : [];
            list.replaceChildren(...state.elements.map((e, i) => {
                const swatch = el("span", {class: "regional-boxes-swatch"});
                swatch.style.background = colorOf(e);
                const isText = (fmt === FORMATS.moss && mossLabel(e) === "text") || (fmt === FORMATS.ideogram && ideogramType(e) === "text");
                const what = fmt === FORMATS.marks ? colorName(e) : fmt === FORMATS.moss ? mossLabel(e)
                    : fmt === FORMATS.ideogram ? (isText ? "text" : "object") : fmt === FORMATS.ming ? "" : `<${e.id}>`;
                const words = String((isText && String(e.text || "").trim()) || splitTags(e.desc || "").text).replace(/\s+/g, " ").trim();
                const complete = fmt === FORMATS.marks ? marked.includes(e) : fmt === FORMATS.moss ? isMossComplete(e)
                    : fmt === FORMATS.ming ? isMingComplete(e) : fmt === FORMATS.ideogram ? isIdeogramComplete(e) : isComplete(e);
                // why the line is dimmed; an empty description says so itself ("No description yet")
                const missing = missingField(e, fmt);
                const needs = missing && (words || missing !== "Description") ? missing : "";
                const pick = el("button", {class: "regional-boxes-pick", title: missing ? `Not written to the prompt yet, it needs: ${missing}` : "Select the box", onclick: (ev) => {
                    ev.preventDefault();
                    select(i);
                }}, swatch, el("span", {class: "regional-boxes-number"}, String(i + 1)),
                what ? el("span", {class: "regional-boxes-what"}, what) : "",
                el("span", {class: "regional-boxes-words"}, words ? (isText && e.text ? `"${words}"` : words) : "No description yet"),
                needs ? el("span", {class: "regional-boxes-needs"}, `⚠ ${needs}`) : "");
                const row = el("div", {class: `regional-boxes-row compact${i === state.selected ? " selected" : ""}${complete ? "" : " incomplete"}`}, pick);
                if (fmt === FORMATS.ming) {
                    row.append(el("button", {class: "secondary gradio-button regional-boxes-order", title: "One layer back, toward the background",
                        disabled: i === 0, onclick: () => moveLayer(i, -1)}, "▲"),
                    el("button", {class: "secondary gradio-button regional-boxes-order", title: "One layer forward, toward the top",
                        disabled: i === state.elements.length - 1, onclick: () => moveLayer(i, 1)}, "▼"));
                }
                return row;
            }));
            if (!state.elements.length) list.append(el("div", {class: "regional-boxes-empty"}, "Drag on the frame to draw a box, or add one with + Add box."));
            boxesSection.head.textContent = `${fmt === FORMATS.ming ? "Layers, back to front" : "Boxes"} · ${state.elements.length}`;
            addButton.disabled = fmt === FORMATS.marks && state.elements.length >= PALETTE.length;
        }

        // the selected box with all its fields, as its row in the accordion's list, laid out in a column
        function renderInspector() {
            const i = state.selected, e = state.elements[i];
            const fmt = format();
            if (!e) {
                inspectorSection.head.textContent = "Selected box";
                inspector.replaceChildren(el("div", {class: "regional-boxes-empty"}, "Select a box on the frame or in the list to describe it here."));
                return;
            }
            inspectorSection.head.textContent = fmt === FORMATS.marks ? `The ${colorName(e)} box`
                : fmt === FORMATS.ming ? `Layer ${i + 1} of ${state.elements.length}` : `Box ${i + 1}`;
            inspector.replaceChildren(rowFor(e, i, true));
        }

        // typing in the selected box shows in its line of the list
        host.addEventListener("input", (ev) => {
            if (workspace() && inspector.contains(ev.target)) renderCompact();
            if (state.skipped.length) checkSize();
        });
        // a menu fires input before the change that stores its value, so its line is drawn again after it. Menus only: a
        // text field's change comes with the press on a line of the list, and drawing the list again would lose that click
        host.addEventListener("change", (ev) => {
            if (ev.target.tagName !== "SELECT") return;
            if (workspace() && inspector.contains(ev.target)) renderCompact();
            if (state.skipped.length) checkSize();
        });

        // the size of the picture to make: Width x Height, or in img2img's "Resize by" tab the size Forge shows it will be
        function size() {
            if (tab === "img2img" && /resize by/i.test(app.querySelector("#img2img_tabs_resize button.selected")?.textContent || "")) {
                const by = resizeByTarget(app.querySelector("#img2img_scale_resolution_preview")?.textContent);
                if (by) return by;
            }
            return [numberOf(app, `${tab}_width`, 1024), numberOf(app, `${tab}_height`, 1024)];
        }

        // a new size: the MOSS layout in the prompt follows it, when its boxes are still the panel's
        function rescale() {
            const ta = prompt();
            const [w, h] = size();
            if (format() === FORMATS.ming) {
                // Ming-Image's boxes are shares of the picture: only the aspect ratio follows the new size, when the panel
                // wrote or read the layers
                if (!ta || !state.written || (state.written[0] === w && state.written[1] === h)) return;
                const next = rescaleMing(ta.value, w, h);
                state.written = [w, h];
                if (next) {
                    state.note = `The layers' aspect_ratio now says ${mingAspect(w, h)}.`;
                    setValue(ta, next);
                }
                return;
            }
            if (format() !== FORMATS.moss || !ta || !state.written || (state.written[0] === w && state.written[1] === h)) return;
            const next = rescaleMoss(ta.value, state.elements, state.written, [w, h]);
            if (!next) return;
            state.note = `The layout's boxes were moved to fit the new size, ${w}x${h}.`;
            state.written = [w, h];
            setValue(ta, next);
        }

        // sd-dynamic-prompts' own switch in this tab: on, it drops the braces of the layout before the model reads it
        const dynamicPrompts = () => app.querySelector(`#tab_${tab} #sddp-dynamic-prompts-enabled input[type=checkbox]`);
        // and its Jinja templates switch, in an accordion Gradio 6 (reForge) builds only once it is open: not there, off
        const jinjaTemplates = () => app.querySelector(`#tab_${tab} #sddp-enable-jinja-templates input[type=checkbox]`);

        // whether the layout's braces reach the model with Dynamic Prompts on: the extension escapes them before it runs
        // (lib_regional_boxes/dynamic_prompts.py), when its library reads the escapes, with its standard { } delimiters
        // and Jinja templates off
        function dynamicPromptsKeepsLayout() {
            const o = forgeOpts();
            return dynamicPromptsEscapes && (o.dp_parser_variant_start ?? "{") === "{" && (o.dp_parser_variant_end ?? "}") === "}" && !jinjaTemplates()?.checked;
        }

        // the warnings the formats that write JSON share, then MOSS's own about the size
        function checkSize() {
            const lines = [];
            // with MOSS-Image, the MOSS-Image extension also puts the { } back before the model reads the layout
            if (dynamicPrompts()?.checked && !dynamicPromptsKeepsLayout()
                && (format() === FORMATS.coords || format() === FORMATS.ideogram || (format() === FORMATS.moss && !mossKeepsLayout()))) {
                // its library reads the escaped braces, so only Jinja or delimiters of its own are in the way
                const cause = dynamicPromptsEscapes ? " with Jinja templates or variant delimiters of its own" : "";
                const fix = dynamicPromptsEscapes ? "Turn off Jinja templates, or Dynamic Prompts enabled," : "Turn off Dynamic Prompts enabled";
                lines.push(`⚠ Dynamic Prompts is on${cause}: it removes the layout's { } before the model reads it, and the boxes can be lost. `
                    + `${fix} in its accordion below`
                    + (format() === FORMATS.moss ? ", or install the MOSS-Image extension (0.1.8 or newer), which puts them back." : "."));
            }
            const ta = prompt();
            if (ta && [FORMATS.coords, FORMATS.moss, FORMATS.ming, FORMATS.ideogram].includes(format()) && layoutStripped(ta.value)) {
                lines.push("⚠ The layout in the prompt lost its { }: click Read from prompt, then Write to prompt, to put them back.");
            }
            if (format() === FORMATS.marks) lines.push(marksWarning());
            // PAN 2 and Dynamic Prompts: the PAN 2 extension uses the description as written, so nothing to warn about
            // H3's text has no { } to lose
            if (timeline()) lines.push(...timeline().warnings());
            if (format() === FORMATS.h3) writeButton.disabled = h3.blocked();
            lines.push(mossWarning());
            lines.push(mingWarning());
            lines.push(skippedWarning(state.elements, state.skipped, format()));
            const text = lines.filter(Boolean).join("\n");
            warning.textContent = text;
            warning.style.display = text ? "" : "none";
        }

        // marks have one color per box, 8 in all: no 9th box is drawn, and a box sharing a color with an earlier one
        // (drawn in another format, or read from a prompt) is left out of the notes and the picture
        function marksWarning() {
            const shared = state.elements.filter((e, i) => state.elements.findIndex((o) => colorName(o) === colorName(e)) < i).length;
            if (shared) {
                return `⚠ Marks have ${PALETTE.length} colors, one per box: ${shared === 1 ? "1 box shares its color" : `${shared} boxes share their color`} `
                    + `with an earlier one and ${shared === 1 ? "is" : "are"} left out of the prompt and the picture. Delete ${shared === 1 ? "it" : "them"}.`;
            }
            return state.elements.length >= PALETTE.length ? `All ${PALETTE.length} colors are in use: delete a box to draw another.` : "";
        }

        // MOSS boxes are pixels of the Width x Height they were written at: say so when the size has changed since
        function mossWarning() {
            const ta = prompt();
            const [w, h] = size();
            let text = format() === FORMATS.moss ? state.alert : "";
            if (!text && format() === FORMATS.moss && ta && parseMoss(ta.value)) {
                const [ww, wh] = state.written || [];
                if (state.written && (ww !== w || wh !== h)) {
                    text = `⚠ The layout in the prompt was written for ${ww}x${wh}, and the picture is now ${w}x${h}; its boxes were changed by hand, so they were not moved: click Write to prompt again so they match.`;
                } else if (mossOutOfBounds(ta.value, w, h)) {
                    text = `⚠ The layout in the prompt has boxes past the ${w}x${h} picture: it was written for another size. Set that size, or Read it and Write to prompt again.`;
                } else if (state.written && !rescaleMoss(ta.value, state.elements, state.written, state.written)) {
                    text = "⚠ The boxes in the panel are not the ones in the prompt any more: click Write to prompt to update the layout.";
                }
            }
            if (!text && state.note && format() === FORMATS.moss && ta && parseMoss(ta.value)) text = `✓ ${state.note}`;
            return text;
        }

        // Ming-Image's boxes do not depend on the size, but its aspect_ratio names one: say so when it is another. With
        // Dynamic Prompts on there is nothing to warn about: the Ming-Image extension, the only way to run the model in
        // Forge, puts the { } back
        function mingWarning() {
            if (format() !== FORMATS.ming) return "";
            if (state.alert) return state.alert;
            const ta = prompt();
            if (!ta || !parseMing(ta.value)) return "";
            const [w, h] = size();
            const aspect = mingWrittenAspect(ta.value);
            if (aspect !== null && aspect !== mingAspect(w, h)) {
                return `⚠ The layers' aspect_ratio says "${aspect}", and the picture is ${w}x${h}: click Write to prompt so it says "${mingAspect(w, h)}".`;
            }
            return state.note ? `✓ ${state.note}` : "";
        }

        function syncData() {
            // only "Marks on image" draws anything (on img2img's input on Forge Neo, on the first reference picture on
            // reForge: the script finds which); anything else clears the boxes the script would draw
            const marks = format() === FORMATS.marks;
            setValue(dataBox(), marks ? marksPayload(state.elements, state.draw) : "");
        }

        function fitFrame() {
            rescale();
            const [w, h] = size();
            frame.style.aspectRatio = `${w} / ${h}`;
            // a tall picture hits the frame's max-height (640px, style.css) first: narrow it too, or it would lose its shape
            frame.style.maxWidth = `min(512px, ${Math.round(640 * w / h)}px)`;
            // in full screen the frame fills the window instead, by this shape (style.css)
            host.style.setProperty("--regional-boxes-ratio", String(w / h));
            if (full) full.size.textContent = `${w}×${h}`;
            sizeText.textContent = `${w} × ${h}`;
            // the MOSS rows show pixels of the current size: rebuild them when it changes (only then, or the focus of the
            // field being clicked would be lost)
            if (`${w}x${h}` !== listedSize && format() === FORMATS.moss) renderList();
            checkSize();
            showBackground();
        }

        // the picture behind the boxes: img2img's input, or in txt2img the picture the gallery shows (the selected one,
        // else the first), never the live preview of a generation still running
        function backgroundImage() {
            // reForge: the reference picture the marks are drawn on
            const reference = editsReference() ? referencePicture() : null;
            if (reference) return reference;
            if (tab === "img2img") return app.querySelector("#img2img_image img.forge-image");
            if (!state.last) return null;
            const gallery = app.querySelector("#txt2img_gallery");
            if (!gallery) return null;
            const pick = (selector) => Array.from(gallery.querySelectorAll(selector)).find((img) => !img.closest(".livePreview"));
            return pick("[data-testid='detailed-image']") || pick(".thumbnail-item.selected img") || pick(".thumbnail-item img");
        }

        function showBackground() {
            const img = backgroundImage();
            const src = img && img.getAttribute("src");
            if (src) {
                // called once a second for a reference picture: only a new one is loaded
                if (background.getAttribute("src") !== src) background.src = src;
                background.style.display = "";
            } else {
                background.removeAttribute("src");
                background.style.display = "none";
            }
            frame.classList.toggle("has-picture", !!src);
            showOpacity();
        }

        // the Picture slider: only when there is a picture behind the boxes
        function showOpacity() {
            frame.style.setProperty("--regional-boxes-picture", String(Number(pictureRange.value) / 100));
            pictureLabel.style.display = !timeline() && frame.classList.contains("has-picture") ? "" : "none";
        }

        // Labels: None hides every tag but the selected box's (CSS); a timeline has no boxes to label
        function showLabels() {
            frame.classList.toggle("labels-none", state.labels === "none");
            labelsLabel.style.display = !timeline() ? "" : "none";
        }

        // Forge's own switchWidthHeight when it is there, else the same by hand: both fields, then an input event each
        function swapSize() {
            if (typeof window.switchWidthHeight === "function") {
                window.switchWidthHeight(tab);
            } else {
                const width = app.querySelector(`#${tab}_width input[type=number]`), height = app.querySelector(`#${tab}_height input[type=number]`);
                if (!width || !height) return;
                [width.value, height.value] = [height.value, width.value];
                for (const input of [width, height]) input.dispatchEvent(new Event("input", {bubbles: true}));
            }
            fitFrame();
        }

        function colorOf(e) {
            return PALETTE[e.color % PALETTE.length][1];
        }

        function nextColor() {
            const used = new Set(state.elements.map((e) => e.color % PALETTE.length));
            for (let i = 0; i < PALETTE.length; i++) if (!used.has(i)) return i;
            return state.elements.length;
        }

        function updateHint() {
            const fmt = format();
            resolved.textContent = state.format !== FORMATS.auto ? ""
                : fmt === FORMATS.coords ? "→ FLUX 3: coordinates" : fmt === FORMATS.marks ? "→ Qwen-Image 2.1: marks"
                    : fmt === FORMATS.moss ? "→ MOSS-Image: layout JSON" : fmt === FORMATS.ming ? "→ Ming-Image: layers JSON"
                        : fmt === FORMATS.ideogram ? "→ Ideogram: JSON caption" : fmt === FORMATS.pan2 ? "→ PAN 2: timeline"
                            : fmt === FORMATS.h3 ? "→ MiniMax H3: timeline" : fmt === FORMATS.magi2 ? "→ MAGI-2: timeline" : videoElsewhere() ? "→ MiniMax H3: in the Video tab" : "→ this model reads no boxes";
            if (state.format === FORMATS.auto && cloud()?.active) resolved.textContent += " (Cloud API model)";
            const timed = !!timeline(fmt);
            const draws = drawsMarks();
            drawLabel.style.display = draws ? "" : "none";
            mossOptions.style.display = fmt === FORMATS.moss ? "" : "none";
            sceneRow.style.display = fmt === FORMATS.moss || fmt === FORMATS.ming || fmt === FORMATS.ideogram ? "" : "none";
            // the workspace: no Scene part where the format has none, and the timeline as wide as the panel
            sceneSection.node.style.display = sceneRow.style.display;
            host.classList.toggle("timeline", timed);
            sceneLabel.style.display = fmt === FORMATS.moss || fmt === FORMATS.ideogram ? "" : "none";
            backgroundLabel.style.display = fmt === FORMATS.ideogram ? "" : "none";
            for (const node of [styleLabel, lightingLabel]) node.style.display = fmt === FORMATS.ming ? "" : "none";
            // PAN 2 and MiniMax H3 place nothing in the picture: their timeline takes the place of the frame and the boxes
            for (const node of [frame, list]) node.style.display = timed ? "none" : "";
            for (const node of [hideLabel, guideLabel]) node.style.display = timed ? "none" : "";
            for (const node of [undoButton, redoButton]) node.style.display = timed && fmt !== FORMATS.h3 ? "none" : "";
            undoButton.title = `Undo the last change to the ${fmt === FORMATS.h3 ? "shots" : "boxes"} or the fields (Ctrl+Z)`;
            clearButton.title = fmt === FORMATS.h3 ? "Empty the timeline: every shot and the two sounds (the prompt stays as it is; ↶ Undo brings them back)" : clearTitle;
            // MiniMax H3's looks (style.css) are for its timeline only
            host.classList.toggle("regional-boxes-h3-shown", fmt === FORMATS.h3);
            // the last picture is txt2img's, and not where the marks' picture is shown instead
            lastLabel.style.display = timed || draws || tab === "img2img" ? "none" : "";
            for (const editor of timelines) editor.node.style.display = timeline(fmt) === editor ? "" : "none";
            snapLabel.style.display = fmt === FORMATS.h3 ? "none" : "";
            // under the shots, a warning that comes or goes does not move the timeline away from the pointer
            if (fmt === FORMATS.h3 || fmt === FORMATS.magi2) {
                if (timeline(fmt).node.nextSibling !== warning) timeline(fmt).node.after(warning);
            } else if (pan2.node.previousSibling !== warning) pan2.node.before(warning);
            showOpacity();
            readButton.style.display = fmt === FORMATS.coords || fmt === FORMATS.moss || fmt === FORMATS.ming || fmt === FORMATS.ideogram || timed ? "" : "none";
            writeButton.disabled = fmt === FORMATS.none || (fmt === FORMATS.h3 && h3.blocked());
            const armed = state.armed && state.elements[state.armed.i];
            if (fmt === FORMATS.none) {
                hint.textContent = videoElsewhere() ? "MiniMax H3 makes videos in the Video tab: its timeline of shots is in the Regional Boxes there."
                    : "Regional Boxes works with FLUX 3 Image Klein, Qwen-Image 2.1, MOSS-Image, Ming-Image, Ideogram, PAN 2, MiniMax H3 and MAGI-2: load one of them, or pick its format above.";
            } else if (fmt === FORMATS.h3) {
                hint.textContent = "Build the clip shot by shot: split the timeline, drag the cuts, and say in each shot what we see, how the camera moves and who speaks. "
                    + "Write to prompt turns it into the text MiniMax H3 was trained on, for the clip's length (Frames); Read from prompt brings any prompt here.";
            } else if (fmt === FORMATS.magi2) {
                hint.textContent = "Say who and what is in the clip, cut it into shots on the timeline, and give everyone in each shot something to do: MAGI-2 leaves whoever has no action standing still. "
                    + "Write to prompt turns it into the caption MAGI-2 was trained on, for the clip's length (Frames and FPS); Read from prompt brings a caption, or a plain prompt as the Scene.";
            } else if (timed) {
                hint.textContent = "Describe the look and the first frame, add who or what moves under Subjects, then build the clip on the timeline: "
                    + "split it into events and drag the lines between them, pick the camera moves, and drag on a subject's lane to add what it does. "
                    + "Write to prompt turns it all into PAN 2's description for the clip's length (Frames).";
            } else if (fmt === FORMATS.marks && !draws) {
                hint.textContent = "Marks are drawn on an input picture: use them in img2img. For a new picture, pick a model that reads coordinates (FLUX 3).";
            } else if (!armed && fmt === FORMATS.marks && editsReference()) {
                hint.textContent = "The boxes are drawn on Reference 1 (Reference images), the picture Qwen-Image 2.1 edits: drag on it to mark "
                    + "each area and say what changes there. Write to prompt adds the notes to the prompt.";
            } else if (!armed && fmt === FORMATS.moss) {
                hint.textContent = "Describe the whole picture in Scene (or as the prompt), then drag on the frame to place each thing or text. "
                    + "Write to prompt turns it all into a MOSS-Image layout for the current Width and Height, with the Additional prompt after it.";
            } else if (!armed && fmt === FORMATS.ideogram) {
                hint.textContent = "Describe the whole picture in Scene (or as the prompt) and what fills it in Background, then drag on the frame "
                    + "to place each thing or text. Write to prompt turns it all into Ideogram's JSON caption, with the Additional prompt after it; "
                    + "Read from prompt loads a caption back, also one Magic Prompt wrote, whose elements come without boxes: draw them.";
            } else if (!armed && fmt === FORMATS.ming) {
                hint.textContent = "Describe the whole picture in Style (or as the prompt) and its light, then drag on the frame to place each layer, "
                    + "from the background up: the first box is the bottom layer, the last one is on top (▲ ▼ change the order). "
                    + "Write to prompt turns it all into Ming-Image's layers for the current Width and Height, with the Additional prompt after it.";
            } else if (!armed && fmt === FORMATS.marks) {
                hint.textContent = "Drag over the input picture to draw a box, and say what to do inside it. Write to prompt adds one note per box.";
            } else if (!armed) {
                hint.textContent = "Drag on the frame to draw a box: each one becomes an element below. Name it, describe it, then Write to prompt.";
            } else if (state.armed.which === "src") {
                hint.textContent = `Drag where "${armed.id}" is now, in reference image ${Number(armed.ref) + 1}.`;
            } else {
                hint.textContent = `Drag where "${armed.id}" should go.`;
            }
        }

        function renderBoxes() {
            const fmt = format();
            const marks = fmt === FORMATS.marks, moss = fmt === FORMATS.moss, ming = fmt === FORMATS.ming, ideogram = fmt === FORMATS.ideogram;
            layer.replaceChildren();
            state.elements.forEach((e, i) => {
                // the type is shown on where the box goes, or where it is in the reference when it is removed
                const typedOn = !moss && !ideogram && (e.kind === KINDS.remove || !e.tgt) ? "src" : "tgt";
                for (const which of ["src", "tgt"]) {
                    const b = e[which];
                    const hidden = marks || moss || ming || ideogram ? which === "src"
                        : (which === "tgt" && e.kind === KINDS.remove) || (which === "src" && (e.kind === KINDS.place || e.kind === KINDS.add));
                    if (!b || hidden) continue;
                    const [t, l, bo, r] = normBox(b);
                    // Labels: Numbers keeps only the number of a tag that shows the box's words
                    const words = state.labels === "words";
                    const label = marks ? colorName(e) : moss || ming || ideogram ? (words ? (moss ? mossTag : ming ? mingTag : ideogramTag)(e, i) : String(i + 1))
                        : which === "src" ? `${e.id} (from)` : e.id;
                    // the name tag moves the box and the handles of the selected box (corners and sides) resize it; the
                    // rest of the box stays free, so a box can be drawn inside another
                    const tag = el("span", {class: "regional-boxes-tag", title: "Drag to move the box",
                        onpointerdown: (ev) => grab(ev, i, which, "move")}, label);
                    const box = el("div", {class: `regional-boxes-box ${which}${i === state.selected ? " selected" : ""}`}, tag);
                    Object.assign(box.style, {top: `${t / 10}%`, left: `${l / 10}%`, height: `${(bo - t) / 10}%`, width: `${(r - l) / 10}%`, borderColor: colorOf(e)});
                    tag.style.background = colorOf(e);
                    if (i === state.selected) {
                        for (const side of ["nw", "n", "ne", "e", "se", "s", "sw", "w"]) {
                            const handle = el("div", {class: `regional-boxes-handle ${side}`, title: "Drag to resize the box (Shift keeps its shape)",
                                onpointerdown: (ev) => grab(ev, i, which, side)});
                            handle.style.borderColor = colorOf(e);
                            box.append(handle);
                        }
                        if (which === typedOn && !marks && !ming) box.append(boxType(e, i, moss ? MOSS_LABELS : ideogram ? IDEOGRAM_LABELS : null));
                    }
                    layer.append(box);
                }
            });
        }

        // what the selected box is, changed on the frame as in its row: a click takes the next of MOSS-Image's object,
        // character and text, or of FLUX 3's place, add new, from reference and remove (a box from a reference then asks
        // where it is in it). A button, not a menu: a drop-down's list would cover the frame, and a tap on it could reach
        // the frame below
        function boxType(e, i, labels) {
            // labels: MOSS-Image's or Ideogram's list of what a box holds; null for FLUX 3's kinds
            const moss = !!labels;
            const keys = moss ? labels : Object.keys(LABELS);
            const current = moss ? (labels.includes(e.label) ? e.label : labels[0]) : e.kind;
            const next = keys[(keys.indexOf(current) + 1) % keys.length];
            const name = (k) => (moss ? k : LABELS[k]);
            const button = el("button", {class: "regional-boxes-box-type", title: `${moss ? "What the box holds" : "What to do with the box"}: click for ${name(next)}`,
                onpointerdown: (ev) => ev.stopPropagation(),
                onclick: (ev) => {
                    ev.preventDefault();
                    remember();
                    if (moss) {
                        e.label = next;
                    } else {
                        e.kind = next;
                        if ((e.kind === KINDS.ref || e.kind === KINDS.remove) && !e.src) return arm(i, "src");
                    }
                    render();
                }}, `${name(current)} ▸`);
            button.style.background = colorOf(e);
            return button;
        }

        function renderList() {
            listedSize = size().join("x");
            if (workspace()) {
                renderCompact();
                renderInspector();
                return;
            }
            list.replaceChildren(...state.elements.map((e, i) => rowFor(e, i, false)));
        }

        // a box's row with all its fields: a line of the accordion's list, or the workspace's selected box (wide)
        function rowFor(e, i, wide) {
            const fmt = format();
            const marks = fmt === FORMATS.marks;
            const copyButton = el("button", {class: "secondary gradio-button", title: "Duplicate the box (Ctrl+D)",
                disabled: marks && state.elements.length >= PALETTE.length, onclick: () => duplicate(i)}, wide ? "⧉ Duplicate" : "⧉");
            const deleteButton = el("button", {class: "secondary gradio-button", title: "Delete (Delete)", onclick: () => remove(i)}, wide ? "✕ Delete" : "✕");
            const actions = [copyButton, deleteButton];
            const swatch = el("span", {class: "regional-boxes-swatch", title: colorName(e), onclick: () => { state.selected = i; render(); }});
            swatch.style.background = colorOf(e);
            if (fmt === FORMATS.moss) return mossRow(e, i, swatch, actions, wide);
            if (fmt === FORMATS.ming) return mingRow(e, i, swatch, actions, wide);
            if (fmt === FORMATS.ideogram) return ideogramRow(e, i, swatch, actions, wide);
            if (marks) {
                // typing updates the state in place: rebuilding the list would drop the focus and the next click
                const row = el("div", {class: `regional-boxes-row${i === state.selected ? " selected" : ""}${marksOf(state.elements).includes(e) ? "" : " incomplete"}`});
                const desc = textField(wide, {class: "regional-boxes-desc regional-boxes-ac", placeholder: "What to do inside the box: add a red beanie, change the shirt to denim, remove it...",
                    oninput: (ev) => { e.desc = ev.target.value; row.classList.toggle("incomplete", !marksOf(state.elements).includes(e)); syncData(); }}, e.desc);
                row.append(swatch, el("span", {class: "regional-boxes-color"}, colorName(e)),
                    ...fieldParts(wide, "What to do inside the box", suggesting(desc)),
                    ...centerButtons(e),
                    el("button", {class: "secondary gradio-button", title: "Draw the box again", onclick: () => arm(i, "tgt")}, "Redraw"),
                    ...actions);
                return row;
            }
            const kind = el("select", {title: "What to do with the box", onchange: (ev) => {
                e.kind = ev.target.value;
                if ((e.kind === KINDS.ref || e.kind === KINDS.remove) && !e.src) arm(i, "src");
                render();
            }}, ...Object.keys(LABELS).map((k) => el("option", {value: k}, LABELS[k])));
            kind.value = e.kind;
            const ref = el("select", {title: "The reference picture it is in", onchange: (ev) => { e.ref = parseInt(ev.target.value, 10); render(); }},
                ...Array.from({length: 10}, (_, n) => el("option", {value: String(n)}, `ref ${n + 1}`)));
            ref.value = String(e.ref || 0);
            ref.style.display = e.kind === KINDS.ref || e.kind === KINDS.remove ? "" : "none";
            const needsSrc = e.kind === KINDS.ref || e.kind === KINDS.remove;
            const tagButton = el("button", {class: "secondary gradio-button", title: "Insert <name> at the cursor in the prompt", onclick: () => insertTag(e.id)}, `<${e.id}>`);
            const row = el("div", {class: `regional-boxes-row${i === state.selected ? " selected" : ""}${isComplete(e) ? "" : " incomplete"}`});
            const name = el("input", {type: "text", class: "regional-boxes-name", value: e.id, title: "Name: the caption mentions it as <name>", oninput: (ev) => {
                e.id = ev.target.value.trim().replace(/[\s<>"]+/g, "_");
                tagButton.textContent = `<${e.id}>`;
                row.classList.toggle("incomplete", !isComplete(e));
                renderBoxes();
            }});
            const desc = textField(wide, {class: "regional-boxes-desc regional-boxes-ac", placeholder: "Short description: look, colors, material",
                oninput: (ev) => { e.desc = ev.target.value; }}, e.desc);
            row.append(swatch,
                // the <name> button: beside the name in the selected box, near the end of the accordion's line as before
                ...(wide ? fieldParts(wide, "Name, written as <name> in the prompt", name, tagButton) : [name]),
                ...fieldParts(wide, "Description", suggesting(desc)),
                kind, ref,
                needsSrc ? el("button", {class: "secondary gradio-button", title: "Draw where it is in the reference", onclick: () => arm(i, "src")}, e.src ? "Redraw from" : "Draw from") : "",
                e.kind !== KINDS.remove ? el("button", {class: "secondary gradio-button", title: "Draw where it goes", onclick: () => arm(i, "tgt")}, e.tgt ? "Redraw" : "Draw") : "",
                ...(e.kind !== KINDS.remove ? centerButtons(e) : []), ...(wide ? [] : [tagButton]), ...actions);
            return row;
        }

        // centers the box across or down the picture, keeping its size
        function centerButtons(e) {
            if (!e.tgt) return [];
            const go = (axis) => {
                const [w, h] = size();
                remember();
                e.tgt = centerBox(e.tgt, axis, w, h);
                render();
            };
            return [el("button", {class: "secondary gradio-button regional-boxes-center", title: "Center the box across the picture",
                onclick: () => go("x")}, "⇔"),
            el("button", {class: "secondary gradio-button regional-boxes-center", title: "Center the box down the picture",
                onclick: () => go("y")}, "⇕")];
        }

        function mossRow(e, i, swatch, actions, wide) {
            // typing updates the state in place, as in the marks list: rebuilding the list would drop the focus
            const row = el("div", {class: `regional-boxes-row${i === state.selected ? " selected" : ""}${isMossComplete(e) ? "" : " incomplete"}`});
            const touch = () => row.classList.toggle("incomplete", !isMossComplete(e));
            const text = el("textarea", {class: "regional-boxes-text", rows: wide ? "2" : "1", placeholder: "The exact words to write (Enter for a new line)",
                oninput: (ev) => { e.text = ev.target.value; touch(); renderBoxes(); }});
            text.value = e.text || "";
            const [textPart] = fieldParts(wide, "Exact words to write", text);
            const label = el("select", {title: "What the box holds", onchange: (ev) => {
                e.label = ev.target.value;
                textPart.style.display = e.label === "text" ? "" : "none";
                touch();
                renderBoxes();
            }}, ...MOSS_LABELS.map((k) => el("option", {value: k}, k)));
            label.value = mossLabel(e);
            textPart.style.display = label.value === "text" ? "" : "none";
            const desc = textField(wide, {class: "regional-boxes-desc regional-boxes-ac",
                placeholder: "How it looks: a flat blue mountain, a large dark-blue uppercase title...",
                oninput: (ev) => { e.desc = ev.target.value; touch(); renderBoxes(); }}, e.desc);
            // the LoRA goes into the box's caption, inside the layout: one step of undo
            const lora = loraButton(picker, desc, (v) => {
                remember();
                desc.value = e.desc = v;
                touch();
                renderBoxes();
                if (wide) renderCompact();
            }, regionalLoraTitle());
            // the item's tags: keywords for this box, separated by commas; optional
            const tags = el("input", {type: "text", class: "regional-boxes-tags regional-boxes-ac", value: mossTags(e.tags).join(", "),
                placeholder: "Tags, optional: red scarf, smiling...",
                title: "Keywords for this box, separated by commas (the item's tags): MOSS-Image follows them closely",
                oninput: (ev) => { e.tags = mossTags(parseMeta(ev.target.value)); }});
            row.append(swatch, el("span", {class: "regional-boxes-number"}, String(i + 1)), label,
                ...fieldParts(wide, "Description", suggesting(desc), lora),
                textPart, ...fieldParts(wide, "Tags, optional", suggesting(tags)),
                el("button", {class: "secondary gradio-button", title: "Draw the box again", onclick: () => arm(i, "tgt")}, "Redraw"),
                ...actions);
            if (e.tgt) row.append(mossCoords(e));
            return row;
        }

        // the box as the layout writes it, [top, left, bottom, right] in pixels from the picture's center; typing a value
        // moves that edge
        function mossCoords(e) {
            const [w, h] = size();
            const names = ["top", "left", "bottom", "right"];
            // text fields, not number ones: Gradio's theme stretches every number input to the full width
            const inputs = names.map((name) => el("input", {type: "text", inputmode: "numeric", class: "regional-boxes-coord",
                title: `${name}, in pixels from the center of the picture`,
                onchange: () => {
                    const values = inputs.map((input) => parseFloat(input.value));
                    if (values.some((v) => !Number.isFinite(v))) return show();
                    e.tgt = gridBox(values, w, h);
                    show();
                    renderBoxes();
                }}));
            function show() {
                mossBox(e.tgt, w, h).forEach((v, k) => { inputs[k].value = String(v); });
            }
            show();
            const cy = Math.floor(h / 2), cx = Math.floor(w / 2);
            return el("div", {class: "regional-boxes-coords", title: `On ${w}x${h}: y from ${-cy} to ${h - cy}, x from ${-cx} to ${w - cx}`},
                ...names.flatMap((name, k) => [el("span", {}, name), inputs[k]]),
                el("span", {class: "regional-boxes-coords-size"}, `px from the center, ${w}x${h}`), ...centerButtons(e));
        }

        // an Ideogram element: what it is (an object, or text with its exact words), how it looks, its colors, and its box on
        // the 0-1000 grid; an element read without a box (Magic Prompt writes none) has a Draw button instead
        function ideogramRow(e, i, swatch, actions, wide) {
            const row = el("div", {class: `regional-boxes-row regional-boxes-ming-row${i === state.selected ? " selected" : ""}${isIdeogramComplete(e) ? "" : " incomplete"}`});
            const touch = () => row.classList.toggle("incomplete", !isIdeogramComplete(e));
            const text = el("textarea", {class: "regional-boxes-text", rows: wide ? "2" : "1", placeholder: "The exact words to write (Enter for a new line)",
                oninput: (ev) => { e.text = ev.target.value; touch(); renderBoxes(); }});
            text.value = e.text || "";
            const [textPart] = fieldParts(wide, "Exact words to write", text);
            const label = el("select", {title: "What the element is (type): an object, or text", onchange: (ev) => {
                e.label = ev.target.value;
                textPart.style.display = e.label === "text" ? "" : "none";
                touch();
                renderBoxes();
            }}, ...IDEOGRAM_LABELS.map((k) => el("option", {value: k}, k)));
            label.value = ideogramType(e) === "text" ? "text" : "object";
            textPart.style.display = label.value === "text" ? "" : "none";
            const desc = textField(wide, {class: "regional-boxes-desc regional-boxes-ac",
                placeholder: "How it looks: an adult woman playing a guitar, a bold red sans-serif title on the sign...",
                title: "The element's description (desc): for text, the lettering, the material and the light",
                oninput: (ev) => { e.desc = ev.target.value; touch(); renderBoxes(); }}, e.desc);
            const lora = loraButton(picker, desc, (v) => {
                remember();
                desc.value = e.desc = v;
                touch();
                renderBoxes();
                if (wide) renderCompact();
            }, ideogramLoraTitle());
            row.append(swatch, el("span", {class: "regional-boxes-number"}, String(i + 1)), label,
                ...fieldParts(wide, "Description", suggesting(desc), lora), textPart,
                el("button", {class: "secondary gradio-button", title: e.tgt ? "Draw the box again" : "Draw where it goes (optional: without a box the model places it)",
                    onclick: () => arm(i, "tgt")}, e.tgt ? "Redraw" : "Draw"),
                ...actions, mingColorsEditor(e));
            if (e.tgt) row.append(ideogramCoords(e));
            if (mingColors(e.colors).length > IDEOGRAM_ELEMENT_COLORS) {
                row.append(el("div", {class: "regional-boxes-coords"}, `⚠ Ideogram reads up to ${IDEOGRAM_ELEMENT_COLORS} colors per element`));
            }
            return row;
        }

        // the box as the caption writes it, [ymin, xmin, ymax, xmax] on the 0-1000 grid of the picture; typing a value moves
        // that edge
        function ideogramCoords(e) {
            const names = ["ymin", "xmin", "ymax", "xmax"];
            const inputs = names.map((name) => el("input", {type: "text", inputmode: "numeric", class: "regional-boxes-coord",
                title: `${name}, from 0 to 1000 across the picture`,
                onchange: () => {
                    const box = parseIdeogramBox(inputs.map((input) => parseFloat(input.value)));
                    if (box) {
                        e.tgt = box;
                        renderBoxes();
                    }
                    show();
                }}));
            function show() {
                ideogramBox(e.tgt).forEach((v, k) => { inputs[k].value = String(v); });
            }
            show();
            return el("div", {class: "regional-boxes-coords", title: "The box on Ideogram's 0-1000 grid (any size)"},
                ...names.flatMap((name, k) => [el("span", {}, name), inputs[k]]),
                el("span", {class: "regional-boxes-coords-size"}, "0-1000 grid"), ...centerButtons(e));
        }

        // a Ming-Image layer: its place in the stack (first = background), what it shows, how it sits among the others and
        // its colors; the box as the layers write it on a line of its own
        function mingRow(e, i, swatch, actions, wide) {
            const row = el("div", {class: `regional-boxes-row regional-boxes-ming-row${i === state.selected ? " selected" : ""}${isMingComplete(e) ? "" : " incomplete"}`});
            const touch = () => row.classList.toggle("incomplete", !isMingComplete(e));
            const last = state.elements.length - 1;
            const back = el("button", {class: "secondary gradio-button regional-boxes-order", title: "One layer back, toward the background",
                disabled: i === 0, onclick: () => moveLayer(i, -1)}, "▲");
            const forward = el("button", {class: "secondary gradio-button regional-boxes-order", title: "One layer forward, toward the top",
                disabled: i === last, onclick: () => moveLayer(i, 1)}, "▼");
            const desc = el("textarea", {class: `regional-boxes-desc regional-boxes-ac${wide ? "" : " regional-boxes-grow"}`, rows: wide ? "4" : "1",
                placeholder: i === 0 ? "The bottom layer: the background, e.g. cream paper with a soft grain filling the canvas..."
                    : "What this layer shows: a person, an object, a panel, a text block (its exact words in quotes)...",
                title: "The layer's description: Ming-Image renders quoted words exactly",
                oninput: (ev) => { e.desc = ev.target.value; touch(); renderBoxes(); }});
            desc.value = e.desc || "";
            const relation = el("input", {type: "text", class: "regional-boxes-relation regional-boxes-ac", value: e.relation || "",
                placeholder: "Relation, optional: above the background, left of layer 3, overlaps the card...",
                title: "How the layer sits among the others: ownership, alignment, containment, stacking, occlusion (hierarchy_and_relation)",
                oninput: (ev) => { e.relation = ev.target.value; }});
            row.append(swatch, el("span", {class: "regional-boxes-number", title: i === 0 ? "The bottom layer" : i === last ? "The top layer" : "Layer"}, String(i + 1)),
                back, forward, ...fieldParts(wide, "Description", suggesting(desc)), ...fieldParts(wide, "Relation, optional", suggesting(relation)),
                el("button", {class: "secondary gradio-button", title: "Draw the box again", onclick: () => arm(i, "tgt")}, "Redraw"),
                ...actions, mingColorsEditor(e));
            if (e.tgt) row.append(mingCoordsRow(e));
            return row;
        }

        // the layer one place back (-1) or forward (+1) in the stack; the selection follows it
        function moveLayer(i, step) {
            const j = i + step;
            if (j < 0 || j >= state.elements.length) return;
            remember();
            const [moved] = state.elements.splice(i, 1);
            state.elements.splice(j, 0, moved);
            if (state.selected === i) state.selected = j;
            else if (state.selected === j) state.selected = i;
            render();
        }

        // the layer's colors (color_specs): a swatch per color to change it, ✕ to drop it, + to add one, a picker from the
        // screen where the browser has one, and the list as text, to paste a palette
        function mingColorsEditor(e) {
            const node = el("div", {class: "regional-boxes-colors", title: "The layer's main colors, as hex (color_specs)"});
            const text = el("input", {type: "text", class: "regional-boxes-color-list", placeholder: "#A9C7D2, #D8E4DE...",
                title: "The colors as text: paste a palette, separated by commas or spaces",
                onchange: (ev) => {
                    e.colors = parseColorList(ev.target.value);
                    show();
                }});
            const chips = el("span", {class: "regional-boxes-color-chips"});
            // the fields typed or picked in were remembered for undo by their input events (see remember); a click on ✕ or
            // on the screen picker has none
            function set(colors, click = false) {
                if (click) remember();
                e.colors = mingColors(colors);
                show();
            }
            function show() {
                e.colors = mingColors(e.colors);
                text.value = e.colors.join(", ");
                chips.replaceChildren(...e.colors.map((c, k) => {
                    const hex = mingHex(c);
                    const picker = el("input", {type: "color", value: (hex || "#000000").toLowerCase(), title: c,
                        onchange: (ev) => set(e.colors.map((o, n) => (n === k ? ev.target.value : o)))});
                    const drop = el("button", {class: "regional-boxes-color-drop", title: `Remove ${c}`,
                        onclick: (ev) => { ev.preventDefault(); set(e.colors.filter((o, n) => n !== k), true); }}, "✕");
                    return el("span", {class: `regional-boxes-color-chip${hex ? "" : " named"}`}, hex ? picker : el("span", {}, c), drop);
                }));
            }
            const add = el("input", {type: "color", class: "regional-boxes-color-add", value: "#808080",
                title: "Add a color", onchange: (ev) => set([...e.colors, ev.target.value])});
            const parts = [el("span", {class: "regional-boxes-colors-label"}, "Colors"), chips,
                el("label", {class: "regional-boxes-color-new", title: "Add a color"}, "+", add)];
            if (typeof window.EyeDropper === "function") {
                parts.push(el("button", {class: "secondary gradio-button regional-boxes-eyedropper",
                    title: "Pick a color from the screen (the picture behind the boxes, a reference...)",
                    onclick: async (ev) => {
                        ev.preventDefault();
                        try {
                            const picked = await new window.EyeDropper().open();
                            if (picked && picked.sRGBHex) set([...e.colors, picked.sRGBHex], true);
                        } catch (err) {
                            // Esc: nothing picked
                        }
                    }}, "⌖"));
            }
            parts.push(text);
            node.append(...parts);
            show();
            return node;
        }

        // the box as the layers write it, its center and size as shares of the picture; typing a value moves it
        function mingCoordsRow(e) {
            const names = ["cx", "cy", "w", "h"];
            const titles = {cx: "center, across the picture", cy: "center, down the picture", w: "width", h: "height"};
            const inputs = names.map((name) => el("input", {type: "text", inputmode: "decimal", class: "regional-boxes-coord",
                title: `${titles[name]}, from 0 to 1`,
                onchange: () => {
                    const box = parseMingCoords(names.map((n, k) => `${n}: ${inputs[k].value}`).join(", "));
                    if (box) {
                        e.tgt = box;
                        renderBoxes();
                    }
                    show();
                }}));
            function show() {
                const found = /cx: (\S+), cy: (\S+), w: (\S+), h: (\S+)/.exec(mingCoords(e.tgt));
                names.forEach((n, k) => { inputs[k].value = found[k + 1]; });
            }
            show();
            return el("div", {class: "regional-boxes-coords", title: "The box's center and size, as shares of the picture (any size)"},
                ...names.flatMap((name, k) => [el("span", {}, name), inputs[k]]),
                el("span", {class: "regional-boxes-coords-size"}, "shares of the picture"), ...centerButtons(e));
        }

        function render() {
            shown = format();
            shownOnReference = editsReference();
            shownElsewhere = videoElsewhere();
            timeline(shown)?.fit();
            showLabels();
            renderBoxes();
            renderList();
            updateHint();
            checkSize();
            syncData();
            showHistory();
        }

        // ---- undo and redo: the boxes, their rows, MOSS-Image's Meta and Canvas, and the fields over the boxes (Scene,
        // Background, Style, Lighting, the Additional prompt) ----

        function snapshot() {
            return {elements: JSON.parse(JSON.stringify(state.elements)), selected: state.selected, counter: state.counter,
                which: state.which, meta: state.meta, canvas: state.canvas, ...sceneFields()};
        }

        // the fields over the boxes, and which of them were typed into (the others follow the prompt, see syncFields)
        function sceneFields() {
            return {caption: state.caption, extra: state.extra, style: state.style, lighting: state.lighting,
                background: state.background, edited: {...state.edited}};
        }

        function showSceneFields() {
            sceneInput.value = state.caption;
            extraInput.value = state.extra;
            styleInput.value = state.style;
            lightingInput.value = state.lighting;
            backgroundInput.value = state.background;
        }

        // before a change: key joins it to the change just before with the same key (see createHistory)
        function remember(key = null) {
            history.remember(snapshot(), key);
            showHistory();
        }

        function restore(saved) {
            if (!saved) return;
            if (held) held = null;
            Object.assign(state, saved, {armed: null, edited: {...state.edited, ...saved.edited}});
            state.seenExtra = promptExtra() ?? state.seenExtra;
            metaInput.value = state.meta;
            canvasSelect.value = state.canvas;
            showSceneFields();
            render();
        }

        // what follows the layout in the prompt; null when it holds none
        function promptExtra() {
            const text = prompt()?.value || "", fmt = format();
            if (fmt === FORMATS.moss && parseMoss(text)) return mossExtra(text);
            if (fmt === FORMATS.ming && parseMing(text)) return mingExtra(text);
            return fmt === FORMATS.ideogram && parseIdeogram(text) ? ideogramExtra(text) : null;
        }

        // MiniMax H3's timeline keeps its own steps; PAN 2's and MAGI-2's have none
        function undo() {
            if (timeline()) {
                timeline().undo?.();
                showHistory();
                return;
            }
            restore(history.undo(snapshot()));
        }

        function redo() {
            if (timeline()) {
                timeline().redo?.();
                showHistory();
                return;
            }
            restore(history.redo(snapshot()));
        }

        function showHistory() {
            const steps = timeline()?.history || history;
            undoButton.disabled = !steps.canUndo;
            redoButton.disabled = !steps.canRedo;
        }

        // typing in a row, in Meta and Canvas or in the fields over the boxes: one step of undo for each field, taken
        // before its first change
        host.addEventListener("input", (ev) => {
            if (list.contains(ev.target) || inspector.contains(ev.target) || mossOptions.contains(ev.target)
                || sceneRow.contains(ev.target)) remember(ev.target);
        }, true);

        // a copy of the box right after it, a little lower and to the right (a box from a reference keeps where it is
        // in the reference, and moves only where it goes)
        function duplicate(i) {
            const e = state.elements[i];
            if (!e || (format() === FORMATS.marks && state.elements.length >= PALETTE.length)) return;
            remember();
            const copy = JSON.parse(JSON.stringify(e));
            state.counter += 1;
            copy.id = `obj_${state.counter}`;
            copy.color = nextColor();
            const which = copy.tgt ? "tgt" : "src";
            if (copy[which]) {
                const moved = moveBox(copy[which], 30, 30);
                copy[which] = moved.every((v, k) => v === exactBox(copy[which])[k]) ? moveBox(copy[which], -30, -30) : moved;
            }
            state.elements.splice(i + 1, 0, copy);
            state.selected = i + 1;
            state.which = which;
            state.armed = null;
            render();
        }

        // the arrow keys move the selected box a thousandth of the picture, Shift ten
        function nudge(key, step) {
            const e = state.elements[state.selected];
            const which = format() === FORMATS.coords && e?.[state.which] ? state.which : "tgt";
            const [dy, dx] = {arrowup: [-step, 0], arrowdown: [step, 0], arrowleft: [0, -step], arrowright: [0, step]}[key];
            if (!e?.[which]) return;
            remember(`nudge:${state.selected}:${which}`);
            e[which] = moveBox(e[which], dy, dx);
            render();
        }

        // Esc: a box being drawn or dragged goes back, and nothing stays selected
        function letGo() {
            if (held) {
                state.elements[held.i][held.which] = held.box;
                held = null;
            }
            start = null;
            if (ghost) ghost.remove();
            ghost = null;
            showSnaps(null);
            state.selected = -1;
            state.armed = null;
            render();
        }

        // the keys work after a click in the panel, until a click elsewhere, and not while typing in a field
        let engaged = false;
        document.addEventListener("pointerdown", (ev) => { engaged = host.contains(ev.target) || !!(full && full.overlay.contains(ev.target)); }, true);
        document.addEventListener("keydown", (ev) => {
            if (!engaged || !host.offsetParent) return;
            const target = ev.target;
            if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
            // full screen: Esc lets the selected box go first, then closes; with a timeline too
            if (ev.key === "Escape" && full && state.selected < 0 && !held && !start && !state.armed) {
                ev.preventDefault();
                closeFull();
                return;
            }
            const ctrl = ev.ctrlKey || ev.metaKey, key = ev.key.toLowerCase();
            if (timeline()) {
                // in a field, Ctrl+Z stays the browser's own (above)
                const back = ctrl && key === "z" && !ev.shiftKey, again = ctrl && (key === "y" || (key === "z" && ev.shiftKey));
                if (!timeline().undo || !(back || again)) return;
                ev.preventDefault();
                (back ? undo : redo)();
                return;
            }
            const selected = state.selected >= 0 && state.selected < state.elements.length;
            if (ctrl && key === "z" && !ev.shiftKey) undo();
            else if (ctrl && (key === "y" || (key === "z" && ev.shiftKey))) redo();
            else if (ctrl && key === "d" && selected) duplicate(state.selected);
            else if (ctrl || ev.altKey) return;
            else if ((key === "delete" || key === "backspace") && selected) remove(state.selected);
            else if (key === "escape") letGo();
            else if (key.startsWith("arrow") && selected) nudge(key, ev.shiftKey ? 10 : 1);
            // Space held: a drag on the zoomed frame moves around the picture instead of drawing
            else if (key === " " && view.scale > 1) holdSpace(true);
            else return;
            ev.preventDefault();
        });
        document.addEventListener("keyup", (ev) => {
            if (ev.key === " ") holdSpace(false);
        });
        window.addEventListener("blur", () => holdSpace(false));

        function holdSpace(on) {
            spaceHeld = on;
            frame.classList.toggle("grab", on);
        }

        // a double click (or tap) on a box takes the cursor to its description
        let lastTap = null;
        function tap(i) {
            const now = Date.now();
            if (lastTap && lastTap.i === i && now - lastTap.time < 400) {
                lastTap = null;
                const field = (workspace() ? inspector : list.children[i])?.querySelector(".regional-boxes-desc");
                if (field) {
                    field.focus();
                    field.scrollIntoView({block: "nearest"});
                }
                return;
            }
            lastTap = {i, time: now};
        }

        function showGuides() {
            guidesLayer.replaceChildren(...(GUIDES[state.guides] || []).flatMap((share) => {
                const across = el("div", {class: "regional-boxes-guide down"}), along = el("div", {class: "regional-boxes-guide across"});
                across.style.left = `${share * 100}%`;
                along.style.top = `${share * 100}%`;
                return [across, along];
            }));
        }
        showGuides();

        function arm(i, which) {
            state.selected = i;
            state.armed = {i, which};
            render();
        }

        function remove(i) {
            remember();
            state.elements.splice(i, 1);
            state.selected = -1;
            state.armed = null;
            render();
        }

        function clear() {
            if (timeline()) {
                timeline().clear();
                checkSize();
                return;
            }
            // every box and every field over them, as one step of undo; the emptied fields count as typed into, so the
            // layout still in the prompt does not fill them again (Read from prompt does). The LoRAs in the prompt stay
            const fields = [state.caption, state.extra, state.style, state.lighting, state.background, state.meta];
            if (state.elements.length || fields.some((v) => v) || state.canvas !== "single") remember();
            state.elements = [];
            state.selected = -1;
            state.armed = null;
            Object.assign(state, {caption: "", extra: "", style: "", lighting: "", background: "", meta: "", canvas: "single", alert: "", seenExtra: "",
                edited: {caption: true, extra: true, style: true, lighting: true, background: true, meta: true}});
            metaInput.value = state.meta;
            canvasSelect.value = state.canvas;
            showSceneFields();
            render();
        }

        function insertTag(id) {
            const ta = prompt();
            if (!ta) return;
            const tag = `<${id}>`;
            const at = ta.selectionStart ?? ta.value.length;
            setValue(ta, ta.value.slice(0, at) + tag + ta.value.slice(ta.selectionEnd ?? at));
            ta.focus();
            ta.selectionStart = ta.selectionEnd = at + tag.length;
        }

        function write() {
            const ta = prompt();
            if (!ta) return;
            if (timeline()) {
                timeline().write();
                checkSize();
                return;
            }
            const fmt = format();
            state.skipped = state.elements.filter((e) => missingField(e, fmt));
            // what the description of the whole picture is weighed by (wholeScene)
            const own = state.ownScene !== null && state.ownScene === plainScene(ta.value);
            const weigh = (field) => ({typed: state.edited[field], own, seenExtra: state.seenExtra});
            if (fmt === FORMATS.marks) setValue(ta, writeNotes(ta.value, buildNotes(state.elements)));
            else if (fmt === FORMATS.coords) setValue(ta, writeLayout(ta.value, buildLayout(state.elements)));
            else if (fmt === FORMATS.moss) {
                const current = parseMoss(ta.value);
                const scene = wholeScene(state.caption, weigh("caption"), current, splitTags(ta.value).text, mossCaption(ta.value));
                // through checkSize, which the click on the panel runs right after and would otherwise clear it
                if (state.elements.some(isMossComplete) && !scene) {
                    state.alert = "⚠ Describe the whole picture in Scene first: it becomes the layout's caption.";
                    checkSize();
                    return;
                }
                state.alert = "";
                const [w, h] = size();
                // without a layout in the prompt (cleared, or a new scene typed there), the Additional prompt is what still remembers the
                // words and tags that followed the last one
                const extra = state.edited.extra || !current ? state.extra : undefined;
                setValue(ta, writeMoss(ta.value, state.elements, w, h, {meta: parseMeta(state.meta), canvas: state.canvas,
                    caption: state.caption, extra, metaTyped: state.edited.meta, ...weigh("caption")}));
                state.written = parseMoss(ta.value) ? [w, h] : null;
                state.note = "";
                wrote();
                checkSize();
            } else if (fmt === FORMATS.ideogram) {
                state.alert = "";
                const current = parseIdeogram(ta.value);
                // without a caption in the prompt, the fields are what still remembers the background and what followed it
                const extra = state.edited.extra || !current ? state.extra : undefined;
                const background = state.edited.background || !current ? state.background : undefined;
                setValue(ta, writeIdeogram(ta.value, state.elements, {scene: state.caption, background, extra, ...weigh("caption")}));
                state.note = "";
                wrote();
                checkSize();
            } else if (fmt === FORMATS.ming) {
                const current = parseMing(ta.value);
                const style = wholeScene(state.style, weigh("style"), current, splitTags(ta.value).text, mingCanvas(ta.value).style);
                // through checkSize, which the click on the panel runs right after and would otherwise clear it
                if (state.elements.some(isMingComplete) && !style) {
                    state.alert = "⚠ Describe the whole picture in Style first: it becomes the layers' image_style.";
                    checkSize();
                    return;
                }
                state.alert = "";
                const [w, h] = size();
                // without layers in the prompt, the fields are what still remembers the light and what followed them
                const extra = state.edited.extra || !current ? state.extra : undefined;
                const lighting = state.edited.lighting || !current ? state.lighting : undefined;
                setValue(ta, writeMing(ta.value, state.elements, w, h, {style: state.style, lighting, extra, ...weigh("style")}));
                state.written = parseMing(ta.value) ? [w, h] : null;
                state.note = "";
                wrote();
                checkSize();
            }
            syncData();
        }

        // after a Write: the panel and the prompt say the same, so nothing counts as typed any more
        function wrote() {
            syncFields(true);
            state.edited = untyped();
            state.seenExtra = state.extra;
            state.ownScene = state.seenScene = plainScene(prompt().value);
        }

        // a scene typed in the prompt itself is newer than the panel's field; a LoRA tag added to the prompt is not one
        function noticeScene() {
            const text = plainScene(prompt()?.value || "");
            if (text && text !== state.seenScene) state.edited.caption = state.edited.style = false;
            state.seenScene = text;
        }

        // Scene and the Additional prompt from the layout in the prompt: all of it after a Write or Read (force), else only the field not
        // typed into since, so a LoRA added from Forge's tab or a caption changed by hand shows up in the panel
        function syncFields(force) {
            const ta = prompt();
            if (format() === FORMATS.ideogram) {
                if (!ta || !parseIdeogram(ta.value)) return;
                const fields = ideogramFields(ta.value);
                if (force || !state.edited.caption) state.caption = sceneInput.value = fields.scene;
                if (force || !state.edited.background) state.background = backgroundInput.value = fields.background;
                if (force || !state.edited.extra) state.extra = extraInput.value = state.seenExtra = ideogramExtra(ta.value);
                if (force) state.edited = untyped();
                return;
            }
            if (format() === FORMATS.ming) {
                if (!ta || !parseMing(ta.value)) return;
                const canvas = mingCanvas(ta.value);
                if (force || !state.edited.style) state.style = styleInput.value = canvas.style;
                if (force || !state.edited.lighting) state.lighting = lightingInput.value = canvas.lighting;
                if (force || !state.edited.extra) state.extra = extraInput.value = state.seenExtra = mingExtra(ta.value);
                if (force) state.edited = untyped();
                return;
            }
            const current = ta && parseMoss(ta.value);
            if (!current) return;
            if (force || !state.edited.caption) state.caption = sceneInput.value = mossCaption(ta.value);
            if (force || !state.edited.extra) state.extra = extraInput.value = state.seenExtra = mossExtra(ta.value);
            if (force) state.edited = untyped();
        }

        function read() {
            const ta = prompt();
            if (!ta) return;
            if (timeline()) {
                timeline().read();
                checkSize();
                return;
            }
            remember();
            if (format() === FORMATS.moss) {
                const [w, h] = size();
                const layout = readMoss(ta.value, w, h);
                state.elements = layout ? layout.elements : [];
                state.meta = metaInput.value = layout ? layout.meta : "";
                state.canvas = canvasSelect.value = layout ? layout.canvas : "single";
                state.written = layout ? [w, h] : null;
                syncFields(true);
                state.note = "";
            } else if (format() === FORMATS.ideogram) {
                const caption = readIdeogram(ta.value);
                state.elements = caption ? caption.elements : [];
                syncFields(true);
                state.note = "";
            } else if (format() === FORMATS.ming) {
                const layers = readMing(ta.value);
                state.elements = layers ? layers.elements : [];
                state.written = layers ? size() : null;
                syncFields(true);
                state.note = "";
            } else {
                state.elements = readLayout(ta.value);
            }
            state.counter = state.elements.length;
            state.selected = -1;
            state.armed = null;
            render();
        }

        // where the pointer is on the picture, on the 0-1000 grid: measured on the stage, so it holds when zoomed
        function point(ev) {
            const r = stage.getBoundingClientRect();
            return [clamp(((ev.clientY - r.top) / r.height) * 1000), clamp(((ev.clientX - r.left) / r.width) * 1000)];
        }

        let start = null, ghost = null;
        // a box taken by its tag (mode "move") or by a handle ("nw", "n", "ne", "e", "se", "s", "sw", "w"):
        // {i, which, mode, from, box, before}, before being the panel as it was, for undo
        let held = null;

        function rawPoint(ev) {
            const r = stage.getBoundingClientRect();
            return [((ev.clientY - r.top) / r.height) * 1000, ((ev.clientX - r.left) / r.width) * 1000];
        }

        // ---- snapping (snapTargets): on with the Snap box, off while Alt is held ----
        const SNAP_PX = 6;

        function snapping(ev) {
            return state.snap && !ev.altKey && !state.hidden;
        }

        // how near counts, in grid units: a few pixels on screen, whatever the zoom
        function tolerance() {
            const r = stage.getBoundingClientRect();
            return [SNAP_PX / Math.max(1, r.height) * 1000, SNAP_PX / Math.max(1, r.width) * 1000];
        }

        function lines(skip) {
            return snapTargets(state.elements, skip, GUIDES[state.guides]);
        }

        // the lines snapped to, shown while the drag lasts; null clears them
        function showSnaps(found) {
            snapLayer.replaceChildren(...(found ? [
                ...found.y.map((v) => el("div", {class: "regional-boxes-snap across", style: `top: ${v / 10}%`})),
                ...found.x.map((v) => el("div", {class: "regional-boxes-snap down", style: `left: ${v / 10}%`})),
            ] : []));
        }

        // a corner of a box being drawn, snapped
        function drawPoint(ev) {
            const p = point(ev);
            if (!snapping(ev)) {
                showSnaps(null);
                return p;
            }
            const s = snapPoint(p, lines(null), tolerance());
            showSnaps(s.lines);
            return s.point;
        }

        // ---- zoom and moving around (zoomView): Ctrl + wheel or two fingers zoom; the middle button, Space + drag,
        // two fingers or the wheel on a zoomed frame move around ----
        let view = {scale: 1, x: 0, y: 0}, spaceHeld = false, panning = null, pinch = null;
        const fingers = new Map();

        function showView() {
            const {scale, x, y} = view;
            stage.style.transform = scale === 1 ? "" : `translate(${x * 100}%, ${y * 100}%) scale(${scale})`;
            frame.style.setProperty("--regional-boxes-zoom", String(scale));
            frame.classList.toggle("zoomed", scale > 1);
            zoomLabel.textContent = `${Math.round(scale * 100)}%`;
        }

        function setView(next) {
            view = clampView(next);
            showView();
        }

        // a share of the frame, [y, x], from a spot on screen
        function share(cx, cy) {
            const r = frame.getBoundingClientRect();
            return [(cy - r.top) / Math.max(1, r.height), (cx - r.left) / Math.max(1, r.width)];
        }

        // around the spot on screen cx, cy, else around the middle of the frame
        function zoomBy(factor, cx, cy) {
            setView(zoomView(view, view.scale * factor, cx === undefined ? [0.5, 0.5] : share(cx, cy)));
        }

        // moved by dx, dy pixels on screen; false when it was already at that edge
        function panBy(dx, dy) {
            const r = frame.getBoundingClientRect();
            const before = `${view.x} ${view.y}`;
            setView({...view, x: view.x + dx / Math.max(1, r.width), y: view.y + dy / Math.max(1, r.height)});
            return `${view.x} ${view.y}` !== before;
        }

        frame.addEventListener("wheel", (ev) => {
            if (timeline()) return;
            // a trackpad's pinch comes as Ctrl + wheel; in full screen the wheel alone zooms too
            if (ev.ctrlKey || ev.metaKey || full) {
                ev.preventDefault();
                zoomBy(Math.exp(-Math.max(-60, Math.min(60, ev.deltaY)) * 0.004), ev.clientX, ev.clientY);
            } else if (view.scale > 1) {
                // in the page, the wheel moves around a zoomed picture, and scrolls the page again at its edge
                const dx = ev.shiftKey ? ev.deltaY : ev.deltaX, dy = ev.shiftKey ? 0 : ev.deltaY;
                if (panBy(-dx, -dy)) ev.preventDefault();
            }
        }, {passive: false});

        // drops a box being drawn, and puts back one being dragged: a pinch or a pan took the pointer over
        function dropDrag() {
            if (held) {
                state.elements[held.i][held.which] = held.box;
                held = null;
                renderBoxes();
            }
            start = null;
            if (ghost) ghost.remove();
            ghost = null;
            showSnaps(null);
        }

        // before the boxes' own handlers (capture): a pan with the middle button or Space, and a second finger, which
        // turns a drag into a pinch
        frame.addEventListener("pointerdown", (ev) => {
            if (ev.pointerType === "touch") fingers.set(ev.pointerId, [ev.clientX, ev.clientY]);
            if (fingers.size === 2) {
                ev.preventDefault();
                ev.stopPropagation();
                dropDrag();
                const [a, b] = [...fingers.values()];
                pinch = {dist: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, mid: share((a[0] + b[0]) / 2, (a[1] + b[1]) / 2), view: {...view}};
                return;
            }
            if (ev.button === 1 || (ev.button === 0 && spaceHeld)) {
                ev.preventDefault();
                ev.stopPropagation();
                panning = {x: ev.clientX, y: ev.clientY};
                frame.classList.add("panning");
            }
        }, true);
        window.addEventListener("pointermove", (ev) => {
            if (fingers.has(ev.pointerId)) fingers.set(ev.pointerId, [ev.clientX, ev.clientY]);
            if (pinch && fingers.size === 2) {
                const [a, b] = [...fingers.values()];
                const mid = share((a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
                const scale = clampView({scale: pinch.view.scale * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch.dist, x: 0, y: 0}).scale;
                // the spot of the picture under the fingers when they landed stays under them
                const u = (pinch.mid[1] - pinch.view.x) / pinch.view.scale, v = (pinch.mid[0] - pinch.view.y) / pinch.view.scale;
                setView({scale, x: mid[1] - u * scale, y: mid[0] - v * scale});
            } else if (panning) {
                panBy(ev.clientX - panning.x, ev.clientY - panning.y);
                panning = {x: ev.clientX, y: ev.clientY};
            }
        });
        for (const type of ["pointerup", "pointercancel"]) {
            window.addEventListener(type, (ev) => {
                fingers.delete(ev.pointerId);
                if (pinch && fingers.size < 2) pinch = null;
                if (panning && (ev.button === 1 || ev.button === 0 || type === "pointercancel")) {
                    panning = null;
                    frame.classList.remove("panning");
                }
            });
        }
        // a middle click would scroll the page by itself
        frame.addEventListener("auxclick", (ev) => ev.preventDefault());

        // ---- full screen: the same panel moved over the whole window and back; nothing is rebuilt, so the boxes,
        // undo and the fields stay as they are. The phone's Back button closes it ----
        let full = null;

        function openFull() {
            if (full) return;
            const placeholder = document.createComment("regional-boxes");
            host.before(placeholder);
            const size = el("span", {class: "regional-boxes-overlay-size"});
            const bar = el("div", {class: "regional-boxes-overlay-bar"},
                el("strong", {}, "Regional Boxes"), el("span", {class: "regional-boxes-overlay-tab"}, tab), size,
                el("span", {class: "regional-boxes-overlay-gap"}),
                el("button", {class: "lg secondary gradio-button", title: "Back to the panel in the page (Esc)", onclick: () => closeFull()}, "✕"));
            const body = el("div", {class: "regional-boxes-overlay-body"});
            const overlay = el("div", {class: "regional-boxes-overlay", role: "dialog", "aria-label": "Regional Boxes"}, bar, body);
            body.append(host);
            (app.querySelector(".gradio-container") || document.body).append(overlay);
            host.classList.add("full");
            document.documentElement.classList.add("regional-boxes-locked");
            full = {overlay, placeholder, size, pushed: false};
            arrange();
            try {
                history.pushState({regionalBoxes: tab}, "");
                full.pushed = true;
            } catch (e) {
                // no history (a sandboxed page): only ✕ and Esc close it
            }
            fitFrame();
        }

        function closeFull(fromHistory) {
            if (!full) return;
            const {overlay, placeholder, pushed} = full;
            full = null;
            host.classList.remove("full");
            placeholder.replaceWith(host);
            arrange();
            overlay.remove();
            document.documentElement.classList.remove("regional-boxes-locked");
            if (!fromHistory && pushed && history.state && history.state.regionalBoxes === tab) history.back();
            fitFrame();
        }

        window.addEventListener("popstate", () => closeFull(true));

        function grab(ev, i, which, mode) {
            // a second finger on a touch screen is not primary: it would take a box while another is held
            if (ev.button !== 0 || !ev.isPrimary) return;
            // the frame below would start a new box
            ev.preventDefault();
            ev.stopPropagation();
            state.selected = i;
            state.which = which;
            state.armed = null;
            held = {i, which, mode, from: rawPoint(ev), box: state.elements[i][which], before: snapshot()};
            renderBoxes();
        }
        frame.addEventListener("pointerdown", (ev) => {
            if (ev.button !== 0 || !ev.isPrimary || state.hidden) return;
            ev.preventDefault();
            fitFrame();
            start = drawPoint(ev);
            ghost = el("div", {class: "regional-boxes-box ghost"});
            layer.append(ghost);
        });
        window.addEventListener("pointermove", (ev) => {
            if (!ev.isPrimary || pinch) return;
            if (held) {
                const [y, x] = rawPoint(ev);
                const skip = {i: held.i, which: held.which};
                let box;
                if (held.mode === "move") {
                    box = moveBox(held.box, Math.round(y - held.from[0]), Math.round(x - held.from[1]));
                    if (snapping(ev)) {
                        const s = snapMove(box, lines(skip), tolerance());
                        box = s.box;
                        showSnaps(s.lines);
                    } else showSnaps(null);
                } else {
                    let p = [clamp(y), clamp(x)];
                    if (snapping(ev)) {
                        const s = snapPoint(p, lines(skip), tolerance());
                        p = s.point;
                        // a side handle moves one edge: only the line across it counts
                        showSnaps({y: /^[ew]$/.test(held.mode) ? [] : s.lines.y, x: /^[ns]$/.test(held.mode) ? [] : s.lines.x});
                    } else showSnaps(null);
                    box = resizeBox(held.box, held.mode, p, ev.shiftKey);
                }
                state.elements[held.i][held.which] = box;
                renderBoxes();
                return;
            }
            if (!start || !ghost) return;
            const [t, l, b, r] = normBox([...start, ...drawPoint(ev)]);
            Object.assign(ghost.style, {top: `${t / 10}%`, left: `${l / 10}%`, height: `${(b - t) / 10}%`, width: `${(r - l) / 10}%`});
        });
        // the browser or the system took the touch (a gesture, a notification): no pointerup follows, so the box
        // held goes back to where it was and a box being drawn is dropped
        window.addEventListener("pointercancel", (ev) => {
            if (!ev.isPrimary) return;
            showSnaps(null);
            if (held) {
                state.elements[held.i][held.which] = held.box;
                held = null;
                render();
                return;
            }
            start = null;
            if (ghost) ghost.remove();
            ghost = null;
        });
        window.addEventListener("pointerup", (ev) => {
            if (!ev.isPrimary) return;
            if (held) {
                showSnaps(null);
                const {i, which, box, before} = held;
                const changed = JSON.stringify(state.elements[i][which]) !== JSON.stringify(box);
                if (changed) {
                    history.remember(before);
                    lastTap = null;
                }
                held = null;
                render();
                if (!changed) tap(i);
                return;
            }
            if (!start) return;
            const box = normBox([...start, ...drawPoint(ev)]);
            showSnaps(null);
            start = null;
            if (ghost) ghost.remove();
            ghost = null;
            if (box[2] - box[0] < 10 || box[3] - box[1] < 10) {
                // a click, not a drag: select the smallest box under it (or nothing), and disarm
                const [y, x] = [box[0], box[1]];
                let best = -1, bestWhich = "tgt", area = Infinity;
                state.elements.forEach((e, i) => {
                    for (const which of ["tgt", "src"]) {
                        if (!e[which]) continue;
                        const [t, l, bo, r] = normBox(e[which]);
                        if (y >= t && y <= bo && x >= l && x <= r && (bo - t) * (r - l) < area) {
                            best = i;
                            bestWhich = which;
                            area = (bo - t) * (r - l);
                        }
                    }
                });
                state.selected = best;
                state.which = bestWhich;
                state.armed = null;
                render();
                if (best >= 0) tap(best);
                else lastTap = null;
                return;
            }
            const armed = state.armed && state.elements[state.armed.i];
            const full = !armed && format() === FORMATS.marks && state.elements.length >= PALETTE.length;
            if (!full) remember();
            lastTap = null;
            if (armed) {
                armed[state.armed.which] = box;
                // an element from a reference still needs where it goes, unless it is removed
                const next = state.armed.which === "src" && armed.kind === KINDS.ref && !armed.tgt ? "tgt" : null;
                state.armed = next ? {i: state.armed.i, which: next} : null;
            } else if (full) {
                // no color left for a new box: the warning says to delete one first
            } else {
                state.counter += 1;
                state.elements.push({id: `obj_${state.counter}`, desc: "", kind: tab === "img2img" ? KINDS.add : KINDS.place,
                    tgt: box, src: null, ref: 0, color: nextColor(), label: "object", text: "", relation: "", colors: []});
                state.selected = state.elements.length - 1;
            }
            render();
        });

        for (const id of [`${tab}_width`, `${tab}_height`]) {
            const node = app.querySelector(`#${id}`);
            if (node) node.addEventListener("input", fitFrame);
        }
        // PAN 2 and MiniMax H3: Frames is the clip's length, and the timeline follows it. Listened for from above the
        // field: reForge builds it when a video model is picked, after the panel
        let framesSeen = null;
        function followFrames() {
            if (!timeline()) return;
            framesSeen = numberOf(app, framesId, 0);
            timeline().fit();
            checkSize();
        }
        app.addEventListener("input", (ev) => {
            if (ev.target.closest?.(`#${framesId}`)) followFrames();
        });
        prompt()?.addEventListener("input", () => {
            state.alert = "";
            noticeScene();
            if (format() === FORMATS.moss || format() === FORMATS.ming || format() === FORMATS.ideogram) syncFields(false);
            timeline()?.forgetNote();
            checkSize();
        });
        dynamicPrompts()?.addEventListener("change", checkSize);
        jinjaTemplates()?.addEventListener("change", checkSize);
        dynamicPromptsListeners.push(checkSize);
        // "Resize to" / "Resize by", the scale and the input picture all change the size Forge's preview shows. Gradio 6
        // (reForge) builds the "Resize by" tab, preview included, only once it is opened: the preview is watched from
        // whenever it is there, and again if Gradio builds a new one
        let watchedPreview = null;
        function watchPreview() {
            const preview = app.querySelector("#img2img_scale_resolution_preview");
            if (!preview || preview === watchedPreview) return;
            watchedPreview = preview;
            new MutationObserver(() => fitFrame()).observe(preview, {childList: true, subtree: true, characterData: true});
            fitFrame();
        }
        if (tab === "img2img") {
            app.querySelector("#img2img_tabs_resize")?.addEventListener("click", () => setTimeout(() => { watchPreview(); fitFrame(); }, 100));
            watchPreview();
        } else {
            // a new picture, or another one picked in the gallery
            const gallery = app.querySelector("#txt2img_gallery");
            if (gallery) new MutationObserver(showBackground).observe(gallery, {childList: true, subtree: true, attributes: true, attributeFilter: ["src", "class"]});
        }
        // in Auto the format follows the loaded model: the list is rebuilt only when the effective format changes, since
        // rebuilding it on every click would drop the focus of the field being clicked
        let shown = null;
        let shownOnReference = null, shownElsewhere = false;
        function refreshFormat() {
            // reForge's Reference images field comes and goes with the model: the toolbar and the hint follow it
            if (format() !== shown || editsReference() !== shownOnReference || videoElsewhere() !== shownElsewhere) render();
        }
        for (const id of ["forge_ui_preset", "setting_sd_model_checkpoint"]) {
            const node = app.querySelector(`#${id}`);
            if (node) node.addEventListener("change", () => setTimeout(refreshFormat, 100));
        }
        // the Cloud API extension says when its preset or model changes (window.sdCloudApi)
        window.addEventListener("sd-cloud-api-change", () => setTimeout(refreshFormat, 50));
        // Gradio 4's dropdowns change their value without a change event, so a new preset or checkpoint went unnoticed
        // until a click in the panel, and a preset sets Frames without an input event, so a PAN 2 timeline kept the
        // length of the preset before it (0.1 s after h3): while the panel is open, it checks both once a second
        setInterval(() => {
            if (!host.offsetParent) return;
            refreshFormat();
            // the FPS of the MAGI-2 panel changes the length too
            if (numberOf(app, framesId, 0) !== framesSeen || format() === FORMATS.magi2) followFrames();
            // a picture put in or taken out of reForge's Reference 1, or the field gone with the model
            if (format() === FORMATS.marks) showBackground();
            if (tab === "img2img") watchPreview();
        }, 1000);
        const refit = () => setTimeout(() => { fitFrame(); refreshFormat(); }, 50);
        if (tabbed) {
            // the Regional Boxes tab (an empty Extra Networks page, scripts/regional_boxes.py): the panel moves into it,
            // after the column Forge puts the prompt in when its prompt is compact; the accordion it leaves is hidden
            const mount = () => {
                const pane = app.querySelector(`#${tab}_regional_boxes`);
                if (!pane || host.parentElement === pane || host.classList.contains("full")) return;
                pane.append(host);
                fitFrame();
            };
            mount();
            if (typeof onUiTabChange === "function") onUiTabChange(mount);
            // Gradio 6 builds the tab's pane only when it is first opened
            if (typeof onAfterUiUpdate === "function") onAfterUiUpdate(mount);
            app.querySelector(`#${tab}_extra_tabs`)?.addEventListener("click", refit);
        } else {
            host.closest(".gradio-accordion, .block")?.addEventListener("click", refit);
        }
        arrange();
        fitFrame();
        render();
        state.seenScene = plainScene(prompt()?.value || "");
        syncFields(true);
    }

    // Gradio 6 mounts an accordion's children only when it is first opened, after onUiLoaded:
    // the hosts are looked for again on every UI update, the ready flag keeps each one initialized once
    function mountHosts() {
        gradioApp().querySelectorAll(".regional-boxes[data-tab]").forEach((host) => {
            if (!host.dataset.ready) {
                host.dataset.ready = "1";
                initPanel(host);
            }
        });
    }
    onUiLoaded(() => {
        loadPresetArchs();
        loadDynamicPromptsEscapes();
        mountHosts();
    });
    if (typeof onAfterUiUpdate === "function") onAfterUiUpdate(mountHosts);
})();
