/**
 * The agent tools' inputs (P6-08, ADR-0087 §5): one zod schema per tool, the
 * same object both checking a call and giving the MCP `inputSchema`
 * (`z.toJSONSchema`). Descriptions are what an agent reads, so they say what
 * the tool does and what it answers, in the app's own words.
 */
import {
  SHEET_ANCHOR_POINTS,
  SHEET_DIMENSION_DIRECTIONS,
  SHEET_DIMENSION_TYPES,
  SHEET_PAPER_SIZES,
  SHEET_STANDARD_VIEWS,
  SHEET_VIEW_SIDES,
  z,
} from '@extrudo/core';
import type { AgentToolDefinition } from '../platform/agent';
import { SNAPSHOT_VIEWS } from '../viewport/snapshotView';

const id = (what: string) => z.string().min(1).describe(what);
const expr = (what: string) =>
  z
    .union([z.string(), z.number()])
    .describe(`${what}: an expression ('20 mm', 'width / 2') or a number of mm.`);
const vec2 = z
  .tuple([z.union([z.number(), z.string()]), z.union([z.number(), z.string()])])
  .describe(
    "A point in the sketch plane, [x, y]: numbers of mm, or expressions ('wall_t', '-width / 2 + 3 mm') kept as dimensions from the sketch origin, so the point moves when a parameter changes.",
  );
const geomRef = z
  .object({ kind: z.string(), id: z.string() })
  .describe("A reference: { kind, id }, e.g. { kind: 'face', id: 'extrude:<feature>:cap:end' }.");

const vec3 = z.tuple([z.number(), z.number(), z.number()]);
const at3 = vec3
  .optional()
  .describe(
    'Where on it, world mm (list_annotations and get_feature give points); default: its centre.',
  );
const name = (what: string) => z.string().min(1).describe(what);

/** Where an annotation goes, as an agent names it (ADR-0126 §8). */
const annotationAnchor = z
  .union([
    z.strictObject({ face: name("A face's persistent name."), at: at3 }),
    z.strictObject({ edge: name("An edge's persistent name."), at: at3 }),
    z.strictObject({
      edgeBetween: z
        .array(z.string().min(1))
        .min(2)
        .describe('The edge between two faces, by their persistent names.'),
      at: at3,
    }),
    z.strictObject({ vertex: name("A vertex's persistent name.") }),
    z.strictObject({
      body: name("A body: '<feature id>:<n>' (get_bodies), or a feature id that made one."),
      at: at3,
    }),
    z.strictObject({
      sketchEntity: name("A sketch curve or point in the model: '<sketch id>/<entity id>'."),
      at: at3,
    }),
    z.strictObject({
      plane: name("A plane: 'origin:xy' ('xz', 'yz') or a construction plane's feature id."),
      at: at3,
    }),
    z.strictObject({
      axis: name("An axis: 'origin:x' ('y', 'z') or a construction axis's feature id."),
      at: at3,
    }),
    z.strictObject({
      point: name("A point: 'origin:point' or a construction point's feature id."),
    }),
    z.strictObject({
      sketch: name('The sketch feature id.'),
      at: z.tuple([z.number(), z.number()]).describe('Sketch mm, in the sketch frame.'),
      entity: z
        .string()
        .min(1)
        .optional()
        .describe('A sketch point, curve or text to follow; `at` is then its offset from it.'),
    }),
    z.strictObject({ at: vec3.describe('A point in space, world mm.') }),
  ])
  .describe(
    'On a face, edge (or edgeBetween), vertex, body or sketch entity by its name; in a sketch { sketch, at: [x, y] }; or a free point { at: [x, y, z] }. Names as get_feature, get_bodies and list_annotations give them.',
  );
const annotationNumber = z.int().min(1).describe('The annotation number (#3 is 3).');

const shape = z.discriminatedUnion('shape', [
  z
    .object({
      shape: z.literal('rectangle'),
      from: vec2,
      to: vec2,
      width: expr('A width dimension on the bottom edge').optional(),
      height: expr('A height dimension on the side edge').optional(),
    })
    .describe(
      "A rectangle from two opposite corners, optionally dimensioned. Its four lines come in this order, each from its start to its end: from → (to.x, from.y), → to, → (from.x, to.y), → from; add_sketch's curves list them so.",
    ),
  z
    .object({
      shape: z.literal('centeredRectangle'),
      center: vec2,
      corner: vec2,
      width: expr('A width dimension').optional(),
      height: expr('A height dimension').optional(),
    })
    .describe(
      'A rectangle from its centre and one corner, optionally dimensioned. Its four lines go round from the bottom-left corner (bottom, right, top, left), then two construction diagonals.',
    ),
  z
    .object({
      shape: z.literal('circle'),
      center: vec2,
      diameter: expr('Its diameter, kept as a dimension'),
    })
    .describe('A circle with a diameter dimension.'),
  z.object({ shape: z.literal('line'), from: vec2, to: vec2 }).describe('A line.'),
  z
    .object({
      shape: z.literal('polyline'),
      points: z.array(vec2).min(2),
      closed: z.boolean().optional(),
    })
    .describe('Lines joined end to end; closed joins the last point to the first.'),
  z
    .object({
      shape: z.literal('arc'),
      start: vec2,
      end: vec2,
      through: vec2,
      radius: expr('Its radius, kept as a radius dimension').optional(),
    })
    .describe(
      'An arc from start to end through a third point, on its side; through only places it (no dimension is kept for it). radius keeps its radius as a dimension.',
    ),
  z
    .object({ shape: z.literal('slot'), from: vec2, to: vec2, width: expr('Its width') })
    .describe('A slot between two centres; an expression width is kept as a dimension.'),
]);

export type SketchShape = z.infer<typeof shape>;

// --- Editing a sketch (ADR-0171 slice 3) -----------------------------------------

const mm2 = (what: string) => z.tuple([z.number(), z.number()]).describe(`${what}, sketch mm.`);

/** One curve's new geometry, as `edit_sketch` takes it. */
const sketchSet = z
  .strictObject({
    curve: z.string().min(1).describe("The curve's id (get_feature's curves[].id)."),
    from: mm2('Where its start goes (a line or an arc)').optional(),
    to: mm2('Where its end goes (a line or an arc)').optional(),
    center: mm2('Where its centre goes (a circle, an arc or an ellipse)').optional(),
    radius: z
      .number()
      .positive()
      .optional()
      .describe("Its radius, mm (a circle or an arc: an arc's ends move along their rays)."),
  })
  .describe(
    'An existing curve moved: plain numbers. Points joined to the ones moved (coincident) go along, then the sketch is solved, so a dimension or constraint has the last word.',
  );

export type SketchSet = z.infer<typeof sketchSet>;

// --- Sheets (P6-24 S6) ---------------------------------------------------------

const sheetName = z.string().min(1).describe("The sheet's name or id, as list_sheets gives them.");
const sheetPoint = (what: string) => z.tuple([z.number(), z.number()]).describe(what);
const sheetScale = z
  .string()
  .regex(/^\s*\d+(\.\d+)?\s*:\s*\d+(\.\d+)?\s*$/, "A scale is '1:2', '2:1' or '1:1'.")
  .describe("A scale: '1:2' draws the model at half its size, '2:1' at twice.");
const bodyOnSheet = z
  .string()
  .min(1)
  .optional()
  .describe(
    "The body it is on ('<feature id>:<n>' from get_bodies); absent: whichever of the view's bodies has it.",
  );

/** What a dimension or a leader note is on, as an agent names it in a view. */
const sheetAnchor = z
  .union([
    z.strictObject({
      edge: name("An edge's persistent name ('e[…]')."),
      at: z
        .enum(SHEET_ANCHOR_POINTS)
        .optional()
        .describe(
          "One point of it: start, end, middle or a circle's centre; absent: the whole edge.",
        ),
      body: bodyOnSheet,
    }),
    z.strictObject({
      edgeBetween: z
        .array(z.string().min(1))
        .min(2)
        .describe('The edge between two faces, by their persistent names.'),
      at: z
        .enum(SHEET_ANCHOR_POINTS)
        .optional()
        .describe(
          "One point of it: start, end, middle or a circle's centre; absent: the whole edge.",
        ),
      body: bodyOnSheet,
    }),
    z.strictObject({
      face: name("A face's persistent name."),
      silhouette: z
        .union([z.literal(1), z.literal(-1)])
        .optional()
        .describe(
          "One of a cylinder's or cone's two outlines in the view; absent: the face whole.",
        ),
      body: bodyOnSheet,
    }),
    z.strictObject({ vertex: name("A vertex's persistent name."), body: bodyOnSheet }),
    z.strictObject({
      free: sheetPoint("A point of the view not on the model, in the view's mm."),
    }),
  ])
  .describe(
    'An edge (or edgeBetween two faces), a face or a vertex by its persistent name, as get_feature and the API reference name them; or a free point { free: [x, y] } in view mm.',
  );

const viewPlace = sheetPoint(
  "Where the view's origin (the model's origin, projected) goes: sheet mm from the paper's top-left corner, y down.",
);
const viewMm = (what: string) =>
  sheetPoint(
    `${what}: view mm, at model size from the view's origin, x along the view's right and y along its up (list_sheets gives both as world directions).`,
  );

const empty = z.object({});

/** Where a feature goes in the timeline: after or before another (at most one of them). */
const placement = {
  after: z
    .string()
    .min(1)
    .optional()
    .describe('A feature id: the new feature goes right after it.'),
  before: z
    .string()
    .min(1)
    .optional()
    .describe('A feature id: the new feature goes right before it.'),
};

/** One parameter as `set_parameter` and `set_parameters` take it. */
const parameterFields = {
  name: z.string().min(1).describe("The parameter's name, e.g. width."),
  expression: z
    .string()
    .min(1)
    .optional()
    .describe(
      "Its expression with a unit, e.g. '40 mm' or 'width * 2'. Needed for a new parameter; an existing one keeps its own when this is left out.",
    ),
  comment: z.string().optional().describe("A note shown beside it; '' clears it."),
  group: z
    .string()
    .optional()
    .describe(
      "The heading it is listed under in the Parameters dialog (1–40 characters); '' takes it out.",
    ),
};

/** Every tool: name, description, input schema, and whether it changes the design. */
export const TOOL_SCHEMAS = {
  list_designs: {
    description: 'Lists the designs (id, name, last change); "open" marks the one open now.',
    input: empty,
  },
  new_design: {
    description: 'Makes a new empty design, opens it and answers it as get_design does.',
    input: z.object({ name: z.string().min(1).optional().describe("The design's name.") }),
  },
  open_design: {
    description: 'Opens a design by id (from list_designs) and waits until it is ready.',
    input: z.object({ id: id('The design id.') }),
  },
  rename_design: {
    description:
      'Renames the open design (get_design and list_designs show the new name) and saves it. One undo step.',
    input: z.object({ name: z.string().trim().min(1).describe("The design's new name.") }),
  },
  get_design: {
    description:
      "The open design: id, name, parameters, configurations, the timeline as [{ id, type, name, status, message?, suppressed }] and, when it has any, the annotations as [{ number, text (first line), status, done? }]. Read it first, and after every change: status 'error' or 'warning' says what went wrong.",
    input: empty,
  },
  get_document: {
    description: "The open design's whole document JSON (the file format's document).",
    input: empty,
  },
  get_feature: {
    description:
      "One feature: its type, name, status and inputs as the API's plain values (what add_feature and edit_feature take); a sketch lists its plane, frame (world mm), profiles, regions (each profile's area, box, centroid and loops, as add_sketch answers them) and curves as add_sketch answers them (id, type, from and to, center and radius in sketch mm) with their reference { kind: 'sketchEntity', id: '<sketch id>/<curve id>' } (a revolve's axis takes one; an extrude's side face of curve <c> is side:<c>), dimensions [{ id, parameter? (its model parameter, e.g. d3), expression, value (mm or degrees), driven?, on (the curve ids it measures) }] and freedom as add_sketch answers it (left out while the person has a sketch open; edit_sketch changes a sketch); a Mesh to Solid gives its meshToSolid report (faces, planes, cylinders, cones, spheres, tori, unfit { regions, triangles, fraction }, suggestedTolerance?, tolerance? (the fitting tolerance used in mm; absent for faceted), auto? (the tolerance was picked from the mesh), rebuild? (exact or hybrid: hybrid keeps what fits nothing as facets), facets).",
    input: z.object({ id: id('The feature id.') }),
  },
  get_bodies: {
    description:
      'The bodies at the timeline marker: [{ id, name, color?, opacity?, volume (mm³), box ({ min, max } in mm), visible }]. The id (<feature id>:<n>) is what a body reference takes.',
    input: empty,
  },
  check_interference: {
    description:
      "Finds bodies that overlap: { checked: [body ids], hidden?: [ids left out because hidden], interferences: [{ a, b, volume (mm³), box ({ min, max } mm) }] }, one entry per pair that shares volume; none when the list is empty. Touching faces don't count. Fewer than two bodies to check is an error naming them and the hidden ones. Run it before finishing a model of several bodies: overlapping bodies print badly. Changes nothing.",
    input: z.object({
      bodies: z
        .array(geomRef)
        .optional()
        .describe(
          'The bodies to check against each other (references), hidden ones included; all visible bodies when left out.',
        ),
    }),
  },
  get_topology: {
    description:
      "A body's faces by persistent name, the names measure and the fillet and chamfer inputs take: { body, counts: { faces, edges, vertices }, faces: [{ name, kind: 'face', surface ('plane', 'cylinder', 'cone', 'sphere', 'torus', 'revolution', 'other'), area (mm²), centroid, bbox ({ min, max }), normal? (a plane's, out of the face), axis? ({ origin, direction }), center?, radius?, minorRadius?, halfAngle? }], edges? }. With edges: true each edge too: { name, kind: 'edge', length, curve ('line', 'circle', …), closed, start?, end?, direction?, center?, radius?, sweep?, faces: [face names], edgeBetween? }, edgeBetween being the two faces' names when the edge lies between exactly two (what a fillet's or chamfer's input takes as { edgeBetween: [f, f] }). A body with more than 2000 faces and edges asked for answers { body, counts, over: true, limit }: ask again without edges, or measure a named face. Mm, at the timeline marker. Changes nothing.",
    input: z.object({
      body: name("The body: '<feature id>:<n>' (get_bodies), or a feature id that made one."),
      edges: z
        .boolean()
        .optional()
        .describe(
          'Also list the edges, each with the faces it lies between (default: faces only).',
        ),
    }),
  },
  measure: {
    description:
      "Measures one or two things in the model at the timeline marker, by name, in mm: items: [{ body, face? | edge? | edgeBetween? | vertex? }], a body alone being the body itself. The names come from get_topology (a body's faces and edges), get_feature and list_annotations. Answers { items: [{ body, face?, edge?, vertex?, kind, … the measure as get_topology gives it (a body: volume, area, centroid, bbox) }], bbox? (around them all), pair? } and, for two items, pair: { distance (the smallest, mm), from, to (the closest points, on the first and second item), angle? (degrees, where both have a direction: planes, lines, axes), centers? ({ distance, from, to } between circle or sphere centres and axes, where it differs) }. Two faces give the width or gap between them (two opposite sides of a box: distance = its size, angle 0), two bodies the clearance between them (0 when they touch). A name the body doesn't have is refused with its input path. A free point in space can't be a target. Changes nothing.",
    input: z.object({
      items: z
        .array(
          z.object({
            body: name("The body: '<feature id>:<n>' (get_bodies), or a feature id that made one."),
            face: z.string().min(1).optional().describe("A face's persistent name."),
            edge: z.string().min(1).optional().describe("An edge's persistent name."),
            edgeBetween: z
              .tuple([z.string().min(1), z.string().min(1)])
              .optional()
              .describe('The edge between two faces, by their persistent names.'),
            vertex: z.string().min(1).optional().describe("A vertex's persistent name."),
          }),
        )
        .min(1, 'Give one or two things to measure.')
        .max(2, 'Give one or two things to measure: a pair has a distance, three have none.')
        .describe(
          'One or two things to measure: with two, how far apart they are and at what angle. At most one of face, edge, edgeBetween, vertex per item; none measures the body.',
        ),
    }),
  },
  get_selection: {
    description: 'What the person has selected in the app: [{ kind, id }].',
    input: empty,
  },
  list_annotations: {
    description:
      "The design's numbered notes (#1, #2, …) in number order, ticked-off ones last: [{ number, text, done, hidden, anchor }], where anchor says what it is on, with names to paste into add_feature/edit_feature: { kind: 'model' | 'free' | 'sketch', status: 'ok' | 'moved' (found again by a guess) | 'detached' (its geometry is gone) | 'pending', at (world mm; sketch mm for a sketch note), normal (a flat face's), face | edge | vertex | body | sketchEntity, body ('<feature id>:<n>'), feature (the feature that made the face), sketch }. When the person says \"#3\", read it here.",
    input: z.object({
      includeDone: z
        .boolean()
        .default(true)
        .describe('Also list the ticked-off notes (default true).'),
    }),
  },
  screenshot: {
    description:
      "A picture of the model as a PNG, framed on the bodies, drawn apart from the person's view (which doesn't move; waits up to 5 s for the view to be drawn). Without inputs: the app's current view direction, sketches and construction shown, 768 px. Inputs pick another side, only some bodies (framed on them), a section that cuts away what lies past a plane (a floor plan: view 'top', section on 'xy' at the floor's height), the annotations' numbered badges, and the size. Sizes come from get_bodies, not pictures. An open drawing is finished first (back to the model). At most one per second.",
    input: z.object({
      view: z
        .union([z.enum(SNAPSHOT_VIEWS), z.tuple([z.number(), z.number(), z.number()])])
        .optional()
        .describe(
          "Where to look from: 'iso', 'top', 'bottom', 'front', 'back', 'left', 'right', or [x, y, z], the direction from the model to the camera.",
        ),
      bodies: z
        .array(geomRef)
        .optional()
        .describe('Only these bodies (references, ids from get_bodies), framed on them.'),
      section: z
        .object({
          plane: z
            .union([z.enum(['xy', 'xz', 'yz']), geomRef])
            .describe("'xy', 'xz', 'yz' or a construction plane { kind: 'plane', id }."),
          offset: z
            .union([z.number(), z.string()])
            .optional()
            .describe("Along the plane's normal: a number of mm or '10 mm'. Default 0."),
        })
        .optional()
        .describe(
          "Cuts away everything on the side the plane's normal points to (above an 'xy' plane).",
        ),
      overlays: z
        .boolean()
        .optional()
        .describe('Sketches and construction geometry; default true.'),
      annotations: z
        .boolean()
        .optional()
        .describe(
          "The annotations' numbered badges (#1, #2, …) at their anchors, not hidden ones; default false. No text: list_annotations has it.",
        ),
      size: z
        .number()
        .int()
        .min(512)
        .max(1536)
        .optional()
        .describe('Width and height in px; default 768.'),
    }),
  },
  list_sheets: {
    description:
      "The design's drawing sheets and which one is open in the app: { open, sheets: [{ id, name, paper { size, orientation, width, height } (mm), scale, projection, decimals, titleBlock?, views: [{ id, name, at (sheet mm from the top-left, y down), from ('front', … | { direction, up } | { parent, side }), scale, right, up (world directions of the view's x and y), bodies? }], items: [{ id, kind, view?, text?, type?, value? (mm or degrees, measured now), state, message? }] }] }. state: ok, moved (found again by its fingerprint: check it), detached (its geometry is gone; the message says why; the export writes ?), invalid (the geometry doesn't make it). Changes nothing.",
    input: empty,
  },
  add_sheet: {
    description:
      "Adds a drawing sheet and answers it as list_sheets does. start 'standard' (the default) puts the Front view and the Top, side and Isometric views projected from it on the sheet, laid out and scaled to fit as the app's New drawing does; 'empty' adds none. Doesn't open the drawing. One undo step.",
    input: z.object({
      name: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .optional()
        .describe("The sheet's name; default 'Sheet <n>'."),
      size: z
        .union([
          z.enum(SHEET_PAPER_SIZES),
          z.tuple([z.number().min(10).max(10000), z.number().min(10).max(10000)]),
        ])
        .optional()
        .describe("A paper (default 'A3') or [width, height] in mm."),
      orientation: z.enum(['landscape', 'portrait']).optional().describe('Default landscape.'),
      projection: z
        .enum(['first', 'third'])
        .optional()
        .describe("The projection angle projected views follow; default 'first'."),
      scale: sheetScale
        .optional()
        .describe(
          "The sheet's scale; default: the largest standard one that fits ('standard'), else 1:1.",
        ),
      start: z
        .enum(['standard', 'empty'])
        .default('standard')
        .describe("'standard': the four standard views, fitted; 'empty': none."),
      bodies: z
        .array(z.string().min(1))
        .optional()
        .describe("The bodies the views draw ('<feature id>:<n>'); default: every shown body."),
      titleBlock: z.enum(['simple', 'full', 'none']).optional().describe("Default 'simple'."),
      fields: z
        .record(z.string(), z.string())
        .optional()
        .describe(
          "The title block's fields (title, drawnBy, …); default: the design's name as title and its units. '{date}', '{version}' and '{= width}' are filled when it is drawn. Never put a person's name in unasked.",
        ),
    }),
  },
  add_view: {
    description:
      "Adds a view to a sheet: a base view looking along a standard direction (from: 'front', 'top', …) or { direction, up }, or a view projected from another (parent and side), which stays lined up with it. Answers { id, name }. One undo step.",
    input: z.object({
      sheet: sheetName,
      at: viewPlace,
      from: z
        .union([
          z.enum(Object.keys(SHEET_STANDARD_VIEWS) as [string, ...string[]]),
          z.strictObject({
            direction: z
              .tuple([z.number(), z.number(), z.number()])
              .describe('Where the view looks, world.'),
            up: z
              .tuple([z.number(), z.number(), z.number()])
              .describe('The world direction up the sheet.'),
          }),
        ])
        .optional()
        .describe("A base view's direction; default 'front'."),
      parent: z
        .string()
        .min(1)
        .optional()
        .describe('A projected view: the view (name or id) it is projected from.'),
      side: z
        .enum(SHEET_VIEW_SIDES)
        .optional()
        .describe(
          "A projected view: where it sits from its parent; the 'iso-…' ones are isometric.",
        ),
      name: z
        .string()
        .trim()
        .min(1)
        .max(100)
        .optional()
        .describe("The view's name; default as the app names it."),
      scale: sheetScale.optional().describe("A base view's own scale; default the sheet's."),
      style: z
        .enum(['visible', 'hidden'])
        .optional()
        .describe(
          "A base view's lines: 'visible' edges only, or 'hidden' (the default): and hidden edges dashed.",
        ),
      bodies: z
        .array(z.string().min(1))
        .optional()
        .describe("A base view's bodies ('<feature id>:<n>'); default every shown body."),
    }),
  },
  add_dimension: {
    description:
      "Adds a dimension to a view, measured from the model each time it is drawn, and answers { id, value (model mm, degrees for an angle), text (as printed), state }: read it to check the model's sizes. linear: two anchors (vertices or edge points), or one straight edge (its length); radius and diameter: one circular edge; angle: two straight edges. A name not in the view's bodies, or anchors that measure nothing, are refused and nothing changes. One undo step.",
    input: z.object({
      sheet: sheetName,
      view: z.string().min(1).describe('The view (name or id).'),
      type: z.enum(SHEET_DIMENSION_TYPES).describe('What it measures.'),
      anchors: z
        .array(sheetAnchor)
        .min(1)
        .max(2)
        .describe('What it measures from: one or two anchors, as the type takes them.'),
      at: viewMm("Where its text goes (off the part, so it doesn't sit on the lines)"),
      direction: z
        .enum(SHEET_DIMENSION_DIRECTIONS)
        .optional()
        .describe(
          'A linear one: measured horizontally, vertically or along the anchors; default from where the text is.',
        ),
      decimals: z.int().min(0).max(4).optional().describe("Decimals shown; default the sheet's."),
      before: z.string().max(100).optional().describe("Text before the value, e.g. '4× '."),
      after: z.string().max(100).optional().describe('Text after the value.'),
    }),
  },
  add_note: {
    description:
      "Adds a note to a sheet: a text at a place on the sheet, or, with view and anchor, a leader note whose arrow points at the model. Fields in braces ('{date}', '{= width}') are filled when it is drawn. Answers { id }. One undo step.",
    input: z.object({
      sheet: sheetName,
      text: z.string().trim().min(1).max(2000).describe('The note, plain text; new lines allowed.'),
      at: sheetPoint(
        "A text's top-left corner in sheet mm (from the paper's top-left, y down); a leader note's text in view mm, as add_dimension's at.",
      ),
      view: z
        .string()
        .min(1)
        .optional()
        .describe('A leader note: the view (name or id) it points into.'),
      anchor: sheetAnchor.optional().describe('A leader note: what its arrow points at.'),
      size: z
        .number()
        .min(1)
        .max(50)
        .optional()
        .describe("A text's letter height, mm; default 3.5."),
    }),
  },
  export_sheet: {
    description:
      "Exports sheets as the app's Export drawing does, every view drawn exactly and every dimension measured now (a detached one is written as its text with ?): format 'pdf' writes one PDF (a page per sheet) and answers its path; 'png' answers a picture of each sheet to look at. At most one export every 2 s. Changes nothing.",
    input: z.object({
      format: z
        .enum(['pdf', 'png'])
        .describe("'pdf': a file, its path answered; 'png': a picture of each sheet."),
      sheets: z
        .array(z.string().min(1))
        .min(1)
        .optional()
        .describe(
          "The sheets (names or ids), written in the design's order; default: the open one (else the first) for png, every sheet for pdf.",
        ),
      size: z
        .int()
        .min(512)
        .max(2400)
        .optional()
        .describe("png: the picture's longer side in px; default 1600."),
      stickies: z
        .boolean()
        .optional()
        .describe('Also the sticky notes on screen only; default: only those switched to Print.'),
    }),
  },
  list_commands: {
    description: "The app's commands run_command takes: [{ id, label, group, unavailable? }].",
    input: empty,
  },
  set_parameter: {
    description:
      "Sets a parameter, or creates it when no parameter has that name. expression is needed only for a new parameter (an existing one keeps its own); comment and group (the Parameters dialog's heading) are set with it, '' clears either. Sketches re-solve. One undo step. For several, use set_parameters.",
    input: z.object(parameterFields),
  },
  set_parameters: {
    description:
      "Sets or creates many parameters in one undo step and one recompute: new ones are made first, so an expression may use a parameter made in the same call. Each entry is as set_parameter takes it. One bad entry refuses all of them and names it ('parameters.3.expression: …'); nothing changes.",
    input: z.object({
      parameters: z
        .array(z.object(parameterFields))
        .min(1)
        .describe('The parameters to set, in order.'),
    }),
  },
  remove_parameter: {
    description:
      'Deletes a user parameter. Refused while an expression, a feature or a joint uses it (the answer names the users: change those first). A model parameter (d3) belongs to its dimension and is not removed this way. One undo step.',
    input: z.object({ name: z.string().min(1).describe("The parameter's name.") }),
  },
  rename_parameter: {
    description:
      'Renames a parameter, a user one or a model one (d1, the name a sketch dimension or feature input carries): every expression that uses it follows. Refused for a name that is taken, reserved or not valid. One undo step.',
    input: z.object({
      name: z.string().min(1).describe('The current name.'),
      newName: z.string().min(1).describe('The new name.'),
    }),
  },
  apply_configuration: {
    description:
      "Applies a configuration (by id or name): its parameters take the configuration's values.",
    input: z.object({ configuration: z.string().min(1).describe('The configuration id or name.') }),
  },
  add_sketch: {
    description:
      "Adds a sketch on a plane with the shapes given and answers its id, its profiles (the references an extrude's profiles take) and regions: per profile, in the same order, { profile, area (mm²), box and centroid (sketch mm), outer and holes (curve ids), shapes (indices of the shapes bounding it) }, to tell a ring from the hole inside it, and frame: { origin, xDir, yDir, normal } in world mm, where sketch x and y go (a one-side extrude goes along normal), and curves: every line, circle and arc drawn as { id, type, ref, shape (index of the input shape), from and to (sketch mm), center and radius, construction? }, and freedom { dof, free?, over? }: dof 0 means every size and position follows its dimensions; plain numbers leave the curves in free (ids), expressions pin them. Plane: 'xy', 'xz', 'yz', a construction plane { kind: 'plane', id: '<feature id>' } or a planar face reference. One undo step. At the timeline marker, or right after (after) or before (before) a feature given by id.",
    input: z.object({
      plane: z
        .union([z.enum(['xy', 'xz', 'yz']), geomRef])
        .describe(
          "'xy', 'xz' or 'yz' (the origin planes), a construction plane { kind: 'plane', id: '<feature id>' } (offsetPlane, …) or a planar face reference.",
        ),
      shapes: z
        .array(shape)
        .min(1)
        .describe('What to draw: objects whose `shape` names the kind (rectangle, circle, …).'),
      name: z.string().optional().describe('A name for the sketch.'),
      ...placement,
    }),
  },
  edit_sketch: {
    description:
      "Changes a sketch in one undo step, in this order: remove (curves and dimensions by id, as get_feature lists them; a curve takes its points, constraints and dimensions with it), set (an existing curve's from, to, center or radius, plain sketch mm; curves keep their ids, so what is built on them stays), dimensions (a dimension's new expression, e.g. '55 mm' or 'width / 2'), add (shapes as add_sketch takes them, numbered from 0). The sketch is solved after each part; a refusal anywhere changes nothing. Answers { id, name, curves (shape: the index into add for new ones), dimensions, profiles, regions, freedom, unmet? (indices into set whose values the solve didn't keep) }. freedom { dof, free?, over? }: dof 0 means every size and position follows its dimensions; plain numbers leave the curves in free, and redrawing them with expressions (remove, then add) pins them.",
    input: z.object({
      id: id('The sketch feature id.'),
      remove: z
        .array(z.string().min(1))
        .optional()
        .describe('Ids of curves and dimensions to delete.'),
      set: z.array(sketchSet).optional().describe('Existing curves moved.'),
      dimensions: z
        .array(
          z.object({
            id: id("The dimension's id (get_feature's dimensions[].id)."),
            expression: expr('Its new value'),
          }),
        )
        .optional()
        .describe("Existing dimensions' new expressions."),
      add: z
        .array(shape)
        .optional()
        .describe('Shapes to draw into the sketch, as add_sketch takes them.'),
    }),
  },
  add_feature: {
    description:
      "Adds a feature at the timeline marker (or where after/before say) through the document API: type is the API method's feature type ('extrude', 'box', 'fillet', …) and inputs its plain values (see the skill's references/api.md); { edgeBetween: [faceName, faceName] } names the edge between two faces. A bad input answers the input's path and changes nothing. With after or before (a feature id; at most one) it goes there instead, and a position before a feature it uses is refused; inserted after a rolled-back feature it is rolled back too (result: rolledBack). One undo step.",
    input: z.object({
      type: z.string().min(1).describe("The feature type, e.g. 'extrude'."),
      inputs: z.record(z.string(), z.unknown()).default({}).describe("The method's inputs."),
      name: z.string().optional().describe('A name for the feature.'),
      ...placement,
    }),
  },
  move_feature: {
    description:
      'Moves a feature to right after (after) or before (before) another, given by id; give one of them. Refused, with the reason, when it would come before a feature it builds on or after one that builds on it. The marker stays between the same features. Answers { id, name, index }. One undo step.',
    input: z.object({
      id: id('The feature id.'),
      after: z.string().min(1).optional().describe('A feature id: move right after it.'),
      before: z.string().min(1).optional().describe('A feature id: move right before it.'),
    }),
  },
  move_marker: {
    description:
      'Moves the timeline marker: the model is computed up to the feature given as after (the marker goes right after it: the last feature is the whole model) or before (right before it; the first feature rolls back everything). Give one. Answers { marker (the number of features computed), rolledBack: [feature ids] }. One undo step.',
    input: z.object({
      after: z.string().min(1).optional().describe('A feature id: the marker goes right after it.'),
      before: z
        .string()
        .min(1)
        .optional()
        .describe('A feature id: the marker goes right before it.'),
    }),
  },
  edit_feature: {
    description:
      "Changes some inputs of a feature (the API's plain values, as add_feature). Inputs not named keep their values. One undo step.",
    input: z.object({
      id: id('The feature id.'),
      inputs: z.record(z.string(), z.unknown()).describe('The inputs to change.'),
    }),
  },
  set_body_appearance: {
    description:
      'Changes how a body looks: its colour, opacity, name and whether it is shown. Inputs not given keep their values. One undo step.',
    input: z.object({
      id: id(
        "The body's id from get_bodies (<feature id>:<n>), or a feature id that made one body.",
      ),
      color: z
        .string()
        .regex(/^#[0-9a-f]{6}$/i, 'A colour is #rrggbb.')
        .optional()
        .describe("Its colour, '#rrggbb'."),
      opacity: z.number().min(0.1).max(1).optional().describe('0.1 (nearly clear) to 1 (opaque).'),
      name: z.string().trim().min(1).optional().describe("The body's name."),
      visible: z.boolean().optional().describe('Shown (true) or hidden (false).'),
    }),
  },
  suppress: {
    description: 'Suppresses a feature (on: true) or brings it back (on: false). One undo step.',
    input: z.object({ id: id('The feature id.'), on: z.boolean().default(true) }),
  },
  rename: {
    description: 'Renames a feature. One undo step.',
    input: z.object({ id: id('The feature id.'), name: z.string().min(1) }),
  },
  remove: {
    description: 'Deletes a feature; refused while another feature uses it. One undo step.',
    input: z.object({ id: id('The feature id.') }),
  },
  add_annotation: {
    description:
      "Leaves a numbered note on geometry, in a sketch or at a point, and answers its { number, id }. Numbers are never reused. A name that doesn't resolve in the model is refused with its input path and nothing changes. One undo step.",
    input: z.object({
      text: z.string().trim().min(1).max(2000).describe('The note, plain text.'),
      anchor: annotationAnchor,
    }),
  },
  edit_annotation: {
    description:
      'Changes a note by its number: its text, done (ticked off, when the person agrees), hidden, or anchor (what it is on, as add_annotation takes it). Answers the note as list_annotations does. One undo step.',
    input: z.object({
      number: annotationNumber,
      text: z.string().trim().min(1).max(2000).optional().describe('The new text.'),
      done: z.boolean().optional().describe('Ticked off (true) or open again (false).'),
      hidden: z.boolean().optional().describe('Not drawn (true) or drawn (false).'),
      anchor: annotationAnchor.optional(),
    }),
  },
  remove_annotation: {
    description:
      "Deletes notes by number and answers { removed }. Their numbers are not given again. Never delete a person's note unasked. One undo step.",
    input: z.object({
      numbers: z.array(annotationNumber).min(1).describe('The numbers to delete.'),
    }),
  },
  run_command: {
    description:
      "Runs one of the app's commands by id (list_commands lists them). One that opens a dialog or a sketch answers `opened`: it is finished in the app, and change tools are refused until then.",
    input: z.object({ id: id('The command id.') }),
  },
  undo: { description: 'Undoes the last change (an agent change is one step).', input: empty },
  redo: { description: 'Redoes the change undo took back.', input: empty },
  save: { description: 'Saves the open design now (it also saves itself).', input: empty },
  export: {
    description:
      'Exports bodies as STL, 3MF or STEP: the visible ones (all when none is), or exactly those in bodies, hidden ones included. Extrudo writes the file and answers its path and the bodies written. At most one every 2 s, 20 MB at most.',
    input: z.object({
      format: z.enum(['stl', '3mf', 'step']),
      bodies: z
        .array(geomRef)
        .optional()
        .describe('Only these bodies (references, ids from get_bodies), hidden ones included.'),
    }),
  },
  get_skill: {
    description: "The Extrudo skill's SKILL.md: how to model in Extrudo with these tools.",
    input: empty,
  },
} as const satisfies Record<string, { description: string; input: z.ZodType }>;

export type ToolName = keyof typeof TOOL_SCHEMAS;
export type ToolInput<T extends ToolName> = z.infer<(typeof TOOL_SCHEMAS)[T]['input']>;

export const TOOL_NAMES = Object.keys(TOOL_SCHEMAS) as ToolName[];

/** The tools that change the open design: refused while none is open. */
export const CHANGE_TOOLS: ReadonlySet<ToolName> = new Set([
  'rename_design',
  'set_parameter',
  'set_parameters',
  'remove_parameter',
  'rename_parameter',
  'apply_configuration',
  'add_sketch',
  'edit_sketch',
  'add_feature',
  'edit_feature',
  'move_feature',
  'move_marker',
  'set_body_appearance',
  'suppress',
  'rename',
  'remove',
  'add_annotation',
  'edit_annotation',
  'remove_annotation',
  'add_sheet',
  'add_view',
  'add_dimension',
  'add_note',
  'run_command',
  'undo',
  'redo',
]);

/** The tools as MCP lists them. */
export function toolDefinitions(): AgentToolDefinition[] {
  return TOOL_NAMES.map((name) => {
    const { description, input } = TOOL_SCHEMAS[name];
    const schema = z.toJSONSchema(input, { io: 'input' }) as Record<string, unknown>;
    delete schema.$schema;
    return { name, description, inputSchema: { ...schema, type: 'object' } };
  });
}
