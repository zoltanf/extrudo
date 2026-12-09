/**
 * The built-in document commands: document settings, parameters, timeline
 * features, the timeline marker, body metadata. Feature-specific commands
 * (edit a sketch, change an extrude) come with their features.
 */
import { removeAnnotationsFrom } from './annotations';
import { CommandError, type DocumentDraft, defineCommand } from './commands';
import { isReservedName } from './expr/evaluate';
import {
  lowestFreeModelParameterName,
  mentionedNames,
  mentions,
  nextModelParameterName,
  parameterNames,
  renameReferences,
} from './expr/parameters';
import { spellOutUnit } from './expr/spell-unit';
import { dropFeatureFromGroups, normalizeGroupsInPlace } from './groups';
import type { BodyId, FeatureId, ParameterId, ViewId } from './ids';
import { makesFeatures } from './plugin-feature';
import {
  type BodyMeta,
  type ExtrudoDocument,
  type Feature,
  type FeatureInputs,
  type LengthUnit,
  MAX_SECTION_PLANES,
  type NamedView,
  PARAMETER_NAME,
  type Parameter,
  type RenderSettings,
  RenderSettingsSchema,
  type Settings,
  type UnitKind,
  type ViewCamera,
  type ViewSection,
  ViewSectionSchema,
} from './schema';
import { mapSheetFieldTexts, renameSheetFieldReferences } from './sheet-fields';
import type { Sheet } from './sheet-schema';
import { dimensionUnit } from './sketch/dimensions';
import type { SketchDimension } from './sketch/schema';
import { referencedFeatures } from './timeline';

export const renameDocument = defineCommand<{ name: string }>(
  'document.rename',
  'Rename document',
  (draft, { name }) => {
    draft.name = requireName(name);
  },
);

/**
 * Brings back a saved version's content (FR-PRJ-03, P2-14): its settings,
 * parameters, timeline, groups, components, joints, bodies, views,
 * configurations, attachments, annotations and sheets. The document's ID, name and
 * dates stay, so the project stays the same project. One undo step.
 * Attachments come back with the rest: a version's texts need the fonts it
 * carried (P4-03b), and its groups come back with the timeline they were folds
 * of (ADR-0065 §1). The annotation counter never goes back: a number given
 * since the version was saved is not given again (ADR-0126 §2). With `name`,
 * the name comes back too, in the same step (trimmed, as a rename stores it;
 * one with nothing in it is not taken): Load from disk takes the file's
 * version of the design (ADR-0065, amendment of 2026-12-09); a version from
 * the versions panel keeps the name.
 */
export const restoreVersion = defineCommand<{ doc: ExtrudoDocument; name?: boolean }>(
  'document.restoreVersion',
  'Restore version',
  (draft, { doc, name }) => {
    if (name) {
      // As a rename stores it (trimmed); a name with nothing in it keeps this one.
      const taken = doc.name.trim();
      if (taken) draft.name = taken;
    }
    draft.settings = doc.settings;
    draft.parameters = doc.parameters;
    draft.features = doc.features;
    draft.timelineMarker = doc.timelineMarker;
    draft.bodies = doc.bodies;
    draft.views = doc.views;
    draft.render = doc.render;
    draft.configurations = doc.configurations;
    draft.attachments = doc.attachments;
    draft.groups = doc.groups;
    draft.components = doc.components;
    draft.joints = doc.joints;
    draft.annotations = doc.annotations;
    if (doc.sheets) draft.sheets = doc.sheets;
    else delete draft.sheets;
    const counter = Math.max(draft.annotationCounter ?? 0, doc.annotationCounter ?? 0);
    if (counter > 0) draft.annotationCounter = counter;
    normalizeGroupsInPlace(draft);
  },
);

export const updateSettings = defineCommand<Partial<Settings>>(
  'document.settings',
  'Change document settings',
  (draft, changes) => {
    const from = draft.settings.units;
    Object.assign(draft.settings, changes);
    if (changes.units !== undefined && changes.units !== from) keepLengths(draft, from);
  },
);

/**
 * Spells the old unit out on every plain length number in the document
 * (ADR-0113 §1), so a change of the document unit changes what is displayed
 * and what a newly typed number means, never the model: a `10` extrude in a
 * millimetre design becomes `10 mm`, not ten inches. Parameters and their
 * slider ranges, configurations, feature inputs and sketch dimensions; angles
 * and unitless numbers are left alone.
 */
function keepLengths(draft: DocumentDraft, unit: LengthUnit): void {
  const spell = (expression: string) => spellOutUnit(expression, unit);
  const lengthParameters = new Set<ParameterId>();
  for (const parameter of draft.parameters) {
    if (parameter.unit !== 'length') continue;
    lengthParameters.add(parameter.id);
    parameter.expression = spell(parameter.expression);
    const slider = parameter.customizer;
    if (slider?.min !== undefined) slider.min = spell(slider.min);
    if (slider?.max !== undefined) slider.max = spell(slider.max);
    if (slider?.step !== undefined) slider.step = spell(slider.step);
  }
  for (const configuration of draft.configurations ?? []) {
    for (const [key, expression] of Object.entries(configuration.values)) {
      const id = key as ParameterId;
      if (lengthParameters.has(id)) configuration.values[id] = spell(expression);
    }
  }
  for (const feature of draft.features) {
    for (const value of Object.values(feature.inputs)) {
      if (value.kind === 'expr') {
        if ((value.unit ?? 'length') === 'length') value.expr = spell(value.expr);
      } else if (value.kind === 'sketchData') {
        for (const d of Object.values(value.sketch.dimensions)) {
          if (dimensionUnit(d) === 'length') d.expr = spell(d.expr);
        }
      }
    }
  }
}

export const addParameter = defineCommand<{ parameter: Parameter }>(
  'parameter.add',
  'Add parameter',
  (draft, { parameter }) => {
    checkParameterName(draft, parameter.name);
    if (draft.parameters.some((p) => p.id === parameter.id)) {
      throw new CommandError(`Parameter ${parameter.id} already exists.`);
    }
    draft.parameters.push(parameter);
  },
);

/**
 * Adds parameters in one step, each with `addParameter`'s checks, in order;
 * the names in use are read once, so many parameters cost what they are
 * (an importer's: a file may bring thousands). Refuses all of them on the
 * first that `addParameter` would refuse.
 */
export const addParameters = defineCommand<{ parameters: readonly Parameter[] }>(
  'parameter.addMany',
  'Add parameters',
  (draft, { parameters }) => {
    const taken = parameterNames(draft);
    const ids = new Set(draft.parameters.map((p) => p.id));
    for (const parameter of parameters) {
      const problem = parameterNameProblem(parameter.name, taken);
      if (problem) throw new CommandError(problem);
      if (ids.has(parameter.id))
        throw new CommandError(`Parameter ${parameter.id} already exists.`);
      taken.add(parameter.name);
      ids.add(parameter.id);
      draft.parameters.push(parameter);
    }
  },
);

export const updateParameter = defineCommand<{
  id: ParameterId;
  changes: Partial<Omit<Parameter, 'id'>>;
}>('parameter.update', 'Edit parameter', (draft, { id, changes }) => {
  const parameter = findParameter(draft, id);
  const oldName = parameter.name;
  if (changes.name !== undefined && changes.name !== oldName) {
    checkParameterName(draft, changes.name);
  }
  Object.assign(parameter, changes);
  // A rename carries over to every expression that uses the parameter,
  // sketch dimensions included.
  if (parameter.name !== oldName) rewriteReferences(draft, oldName, parameter.name);
});

/**
 * Renames a model parameter (`d1`, ADR-0142): the name a sketch dimension or
 * a feature input carries. Same name rules as a user parameter; every
 * expression that used the old name follows, in the same undo step.
 */
export const renameModelParameter = defineCommand<{ name: string; newName: string }>(
  'parameter.renameModel',
  'Rename parameter',
  (draft, { name, newName }) => {
    const { holder } = modelParameterHolder(draft, name);
    if (newName === name) return;
    checkParameterName(draft, newName);
    holder.paramName = newName;
    rewriteReferences(draft, name, newName);
  },
);

/** The non-driven dimension or `expr` input that carries the model parameter `name`. */
function modelParameterHolder(draft: DocumentDraft, name: string) {
  for (const entry of featureExpressions(draft)) {
    if (!entry.holder.driven && entry.holder.paramName === name) return entry;
  }
  throw new CommandError(`There is no model parameter named "${name}".`);
}

/**
 * Hands a model parameter's name and value to a new user parameter (ADR-0142):
 * the user parameter `name` takes the expression, the dimension or input
 * keeps pointing at it by name and gets a fresh `dN` of its own. Expressions
 * that used `name` need no change. There is no way back; undo is the way.
 */
export const makeUserParameter = defineCommand<{ name: string; id: ParameterId }>(
  'parameter.makeUser',
  'Make user parameter',
  (draft, { name, id }) => {
    const { holder, dimension } = modelParameterHolder(draft, name);
    const expression = holder.expr;
    const unit = dimension
      ? dimensionUnit(holder as SketchDimension)
      : ((holder as { unit?: UnitKind }).unit ?? 'length');
    holder.paramName = nextModelParameterName(draft as ExtrudoDocument);
    holder.expr = name;
    draft.parameters.push({ id, name, expression, unit });
  },
);

/**
 * Gives a renamed model parameter the lowest free `dN` again (ADR-0142),
 * usually the name it was born with; expressions follow.
 */
export const resetModelParameterName = defineCommand<{ name: string }>(
  'parameter.resetModelName',
  'Reset parameter name',
  (draft, { name }) => {
    const { holder } = modelParameterHolder(draft, name);
    const newName = lowestFreeModelParameterName(draft as ExtrudoDocument);
    holder.paramName = newName;
    rewriteReferences(draft, name, newName);
  },
);

/** Rewrites `oldName` to `newName` in every expression that names it. */
function rewriteReferences(draft: DocumentDraft, oldName: string, newName: string): void {
  for (const p of draft.parameters) {
    if (mentions(p.expression, oldName)) {
      p.expression = renameReferences(p.expression, oldName, newName);
    }
  }
  // Slider ranges too (ADR-0086 §2).
  for (const p of draft.parameters) {
    const range = p.customizer;
    if (!range) continue;
    for (const field of ['min', 'step', 'max'] as const) {
      const text = range[field];
      if (text !== undefined && mentions(text, oldName)) {
        range[field] = renameReferences(text, oldName, newName);
      }
    }
  }
  for (const { holder } of featureExpressions(draft)) {
    if (mentions(holder.expr, oldName))
      holder.expr = renameReferences(holder.expr, oldName, newName);
  }
  // A joint's limits too (ADR-0081 §4).
  for (const joint of draft.joints ?? []) {
    for (const limit of [joint.min, joint.max]) {
      if (limit && mentions(limit.expr, oldName)) {
        limit.expr = renameReferences(limit.expr, oldName, newName);
      }
    }
  }
  // A named view's section (ADR-0045's amendment of 2026-11-06).
  const rename = (text: string) =>
    mentions(text, oldName) ? renameReferences(text, oldName, newName) : text;
  for (const view of draft.views) {
    const section = view.section;
    if (section?.kind === 'planes') {
      for (const plane of section.planes) plane.offset = rename(plane.offset);
    } else if (section?.kind === 'box') {
      const [cx, cy, cz] = section.center;
      const [hx, hy, hz] = section.half;
      section.center = [rename(cx), rename(cy), rename(cz)];
      section.half = [rename(hx), rename(hy), rename(hz)];
    }
  }
  // A sheet text's `{= …}` fields (ADR-0143's S5 amendment).
  if (draft.sheets) {
    draft.sheets = draft.sheets.map((sheet) =>
      mapSheetFieldTexts(sheet as Sheet, (text) =>
        renameSheetFieldReferences(text, oldName, newName),
      ),
    );
  }
}

/**
 * Deletes a parameter and every value a configuration stored for it, so no
 * configuration is left naming something that isn't there (ADR-0059 §2). One
 * undo step.
 */
export const removeParameter = defineCommand<{ id: ParameterId }>(
  'parameter.remove',
  'Delete parameter',
  (draft, { id }) => {
    const { name } = findParameter(draft, id);
    refuseIfUsed(draft, name);
    draft.parameters = draft.parameters.filter((p) => p.id !== id);
    for (const configuration of draft.configurations ?? []) {
      if (id in configuration.values) delete configuration.values[id];
    }
  },
);

/**
 * Inserts a feature at the timeline marker (FR-TL-02), or at `index`. The
 * marker moves past the new feature when it lands in the active part.
 */
export const insertFeature = defineCommand<{ feature: Feature; index?: number }>(
  'feature.insert',
  'Add feature',
  (draft, { feature, index = draft.timelineMarker }) => {
    if (draft.features.some((f) => f.id === feature.id)) {
      throw new CommandError(`Feature ${feature.id} already exists.`);
    }
    if (!Number.isInteger(index) || index < 0 || index > draft.features.length) {
      throw new CommandError(`Can't insert a feature at position ${index}.`);
    }
    draft.features.splice(index, 0, feature);
    if (index <= draft.timelineMarker) draft.timelineMarker += 1;
  },
);

/**
 * Replaces the named inputs; inputs not named keep their values. With
 * `replace`, the feature's inputs become exactly `inputs` (a feature dialog's
 * OK, P2-05: an input its dialog now hides goes away).
 */
export const updateFeatureInputs = defineCommand<{
  id: FeatureId;
  inputs: FeatureInputs;
  replace?: boolean;
}>('feature.inputs', 'Edit feature', (draft, { id, inputs, replace = false }) => {
  const feature = findFeature(draft, id);
  if (replace) feature.inputs = { ...inputs };
  else Object.assign(feature.inputs, inputs);
});

export const renameFeature = defineCommand<{ id: FeatureId; name: string }>(
  'feature.rename',
  'Rename feature',
  (draft, { id, name }) => {
    findFeature(draft, id).name = requireName(name);
  },
);

export const setFeatureSuppressed = defineCommand<{ id: FeatureId; suppressed: boolean }>(
  'feature.suppress',
  'Suppress feature',
  (draft, { id, suppressed }) => {
    findFeature(draft, id).suppressed = suppressed;
  },
);

/** Shows or hides features' own geometry in the view (P1-12): a browser eye, one undo step. */
export const setFeatureVisibility = defineCommand<{ ids: readonly FeatureId[]; visible: boolean }>(
  'feature.visibility',
  'Change visibility',
  (draft, { ids, visible }) => {
    for (const id of ids) {
      const feature = findFeature(draft, id);
      if (visible) delete feature.visible;
      else feature.visible = false;
    }
  },
);

/** Whether a feature's own geometry is shown (`visible` is absent or `true`). */
export function isFeatureVisible(feature: Pick<Feature, 'visible'>): boolean {
  return feature.visible !== false;
}

/**
 * Deletes a feature. Refused, with a message, while other features refer to
 * its geometry, or while an expression outside it uses one of its named
 * dimensions: those would break (P1-12). The timeline's groups follow the
 * deletion (ADR-0065 §1): a group that loses a member keeps it, a group that
 * was one feature long is dropped. A sketch takes its own annotations along
 * (ADR-0126 §3); annotations on other geometry stay and detach.
 */
export const removeFeature = defineCommand<{ id: FeatureId }>(
  'feature.remove',
  'Delete feature',
  (draft, { id }) => {
    const index = draft.features.findIndex((f) => f.id === id);
    if (index < 0) throw new CommandError(`Feature ${id} doesn't exist.`);
    const feature = draft.features[index] as Feature;
    const users = featuresReferring(draft, id);
    if (users.length > 0) {
      throw new CommandError(
        `Can't delete ${feature.name}: ${listOf(users)} ${users.length === 1 ? 'uses' : 'use'} it. Change or delete ${users.length === 1 ? 'that' : 'those'} first.`,
      );
    }
    const own = new Set<object>();
    for (const input of Object.values(feature.inputs)) {
      if (input.kind === 'sketchData')
        for (const d of Object.values(input.sketch.dimensions)) own.add(d);
    }
    for (const holder of own as Set<{ paramName?: string }>) {
      if (!holder.paramName) continue;
      try {
        refuseIfUsed(draft, holder.paramName, own);
      } catch (error) {
        if (!(error instanceof CommandError)) throw error;
        throw new CommandError(`Can't delete ${feature.name}: ${error.message}`);
      }
    }
    dropFeatureFromGroups(draft, index);
    draft.features.splice(index, 1);
    removeAnnotationsFrom(draft, (a) => a.anchor.kind === 'sketch' && a.anchor.sketch === id);
    if (index < draft.timelineMarker) draft.timelineMarker -= 1;
    normalizeGroupsInPlace(draft);
  },
);

/** Rolls the model back to `index` features (FR-TL-02). */
export const moveTimelineMarker = defineCommand<{ index: number }>(
  'timeline.marker',
  'Move timeline marker',
  (draft, { index }) => {
    if (!Number.isInteger(index) || index < 0 || index > draft.features.length) {
      throw new CommandError(`Can't move the timeline marker to ${index}.`);
    }
    draft.timelineMarker = index;
  },
);

/** Body metadata fields that can be cleared back to their defaults. */
export type ClearableBodyField = 'color' | 'opacity' | 'ghost';

/**
 * How a body is shown: `'shown'`, `'ghost'` (a grey see-through shape that
 * takes no part in picking or anything else) or `'hidden'` (ADR-0030's
 * amendment, 2026-10-09). A body with no metadata at all is `'shown'`. The
 * stored form is `visible: false` plus `ghost: true` for a ghost; the pair is
 * kept by `updateBody`, so no caller can store an invalid one.
 */
export function bodyDisplay(meta?: BodyMeta): 'shown' | 'ghost' | 'hidden' {
  if (!meta || meta.visible) return 'shown';
  return meta.ghost ? 'ghost' : 'hidden';
}

/**
 * Creates the body's metadata or changes part of it; `clear` removes
 * optional fields (the default colour, opaque again, a ghost). A name is
 * trimmed and can't be empty.
 *
 * The ghost pair rule (ADR-0030's amendment): `ghost: true` makes the body
 * hidden (`visible: false`), and a body that ends up `visible: true` never
 * keeps `ghost`. So `ghost` is stored only as `true` and only with
 * `visible: false`; hiding a ghost passes `clear: ['ghost']` (what
 * `BodyActions.setDisplay` does).
 */
export const updateBody = defineCommand<{
  id: BodyId;
  changes: Partial<BodyMeta>;
  clear?: readonly ClearableBodyField[];
}>('body.update', 'Change body', (draft, { id, changes, clear = [] }) => {
  const { name, visible, ghost, ...rest } = changes;
  let body = draft.bodies[id];
  if (!body) {
    body = { name: requireName(name ?? ''), visible: visible ?? true };
    draft.bodies[id] = body;
  } else {
    if (name !== undefined) body.name = requireName(name);
    if (visible !== undefined) body.visible = visible;
  }
  for (const [key, value] of Object.entries(rest)) {
    if (value !== undefined) Object.assign(body, { [key]: value });
  }
  for (const key of clear) delete body[key];
  if (ghost !== undefined) {
    if (ghost) body.ghost = true;
    else delete body.ghost;
  }
  // The pair rule: a ghost is hidden, and a visible body is never a ghost.
  if (ghost === true) body.visible = false;
  if (body.visible) delete body.ghost;
});

/**
 * Stores metadata for bodies that have none (ADR-0030): the names the app
 * gave them when they first appeared ("Body3"). Bodies that already have
 * metadata keep it. The app amends this into the undo step that made the
 * bodies (`DocumentState.amend`), so undo and redo take the names with them.
 */
export const nameBodies = defineCommand<{ bodies: Readonly<Record<BodyId, BodyMeta>> }>(
  'body.name',
  'Name bodies',
  (draft, { bodies }) => {
    for (const [id, meta] of Object.entries(bodies) as [BodyId, BodyMeta][]) {
      if (draft.bodies[id]) continue;
      draft.bodies[id] = { ...meta, name: requireName(meta.name) };
    }
  },
);

/**
 * The name a newly saved view starts from (ADR-0008's amendment, 2026-10-10):
 * "View1", "View2"…, the lowest number no view uses, as body names work.
 * Pure, so the name the popover prefills is the one that gets stored.
 */
export function defaultViewName(views: readonly NamedView[]): string {
  const taken = new Set(views.map((v) => v.name));
  let next = 1;
  while (taken.has(`View${next}`)) next++;
  return `View${next}`;
}

/**
 * A view name the way the view commands store it: trimmed and non-empty; a
 * name another view already has (not `exceptId`) gets the next free
 * "`<name>` 2" ("Front" taken → "Front 2", then "Front 3"). Views' names are
 * compared exactly, case sensitively, like every name but a configuration's.
 */
export function uniqueViewName(
  views: readonly NamedView[],
  wanted: string,
  exceptId?: ViewId,
): string {
  const trimmed = wanted.trim();
  if (!trimmed) throw new CommandError("The name can't be empty.");
  const taken = (name: string) => views.some((v) => v.id !== exceptId && v.name === name);
  if (!taken(trimmed)) return trimmed;
  let n = 2;
  while (taken(`${trimmed} ${n}`)) n++;
  return `${trimmed} ${n}`;
}

function findView(draft: DocumentDraft, id: ViewId) {
  const view = draft.views.find((v) => v.id === id);
  if (!view) throw new CommandError(`View ${id} doesn't exist.`);
  return view;
}

/** The section as the schema accepts it, or a plain refusal (no planes, too many). */
function checkedSection(section: ViewSection): ViewSection {
  const parsed = ViewSectionSchema.safeParse(section);
  if (parsed.success) return parsed.data;
  if (section.kind === 'planes') {
    if (section.planes.length === 0) throw new CommandError('A section needs at least one plane.');
    if (section.planes.length > MAX_SECTION_PLANES) {
      throw new CommandError(`A section has at most ${MAX_SECTION_PLANES} planes.`);
    }
  }
  throw new CommandError("The view's section is invalid.");
}

/**
 * Saves the current camera, and the section shown with it when `section` is
 * given, as a named view (ADR-0008's amendment, ADR-0045's amendment of
 * 2026-11-06). The caller (the app) reads both from the viewport store and
 * puts a fresh ID in the payload. A name taken by another view is uniquified
 * ("Front" → "Front 2"); the name can't be empty.
 */
export const saveView = defineCommand<{
  id: ViewId;
  name: string;
  camera: ViewCamera;
  section?: ViewSection;
}>('view.save', 'Save view', (draft, { id, name, camera, section }) => {
  if (draft.views.some((v) => v.id === id)) {
    throw new CommandError(`View ${id} already exists.`);
  }
  const view: NamedView = { id, name: uniqueViewName(draft.views, name), camera };
  if (section !== undefined) view.section = checkedSection(section);
  draft.views.push(view);
});

/**
 * Renames a view, or overwrites its camera with the current one (the
 * browser's "Update to Current View"), or its section, or any of them. For
 * `section`, `undefined` leaves it alone, `null` removes it, a value replaces
 * it. One undo step.
 */
export const updateView = defineCommand<{
  id: ViewId;
  name?: string;
  camera?: ViewCamera;
  section?: ViewSection | null;
}>('view.update', 'Update view', (draft, { id, name, camera, section }) => {
  const view = findView(draft, id);
  if (name !== undefined) view.name = uniqueViewName(draft.views, name, id);
  if (camera !== undefined) view.camera = camera;
  if (section === null) delete view.section;
  else if (section !== undefined) view.section = checkedSection(section);
});

/** Deletes a named view. Nothing refers to one, so nothing is refused. */
export const removeView = defineCommand<{ id: ViewId }>(
  'view.remove',
  'Delete view',
  (draft, { id }) => {
    const index = draft.views.findIndex((v) => v.id === id);
    if (index < 0) throw new CommandError(`View ${id} doesn't exist.`);
    draft.views.splice(index, 1);
  },
);

/**
 * Stores the Render dialog's settings (ADR-0101 §4). The dialog dispatches it
 * only when the settings differ from the stored ones, so a repeated render
 * makes no undo step. The payload is validated by the schema.
 */
export const setRenderSettings = defineCommand<{ render: RenderSettings }>(
  'render.set',
  'Set render settings',
  (draft, { render }) => {
    const parsed = RenderSettingsSchema.safeParse(render);
    if (!parsed.success) throw new CommandError('The render settings are invalid.');
    draft.render = parsed.data;
  },
);

/**
 * The names new bodies get, in the order given: "Body1", "Body2"…, the
 * lowest numbers that no stored body (live or gone) and no earlier new body
 * uses. Pure, so the name the browser shows before it is stored is the one
 * that gets stored.
 */
export function newBodyNames(
  doc: Pick<ExtrudoDocument, 'bodies'>,
  ids: readonly BodyId[],
): Record<BodyId, string> {
  const taken = new Set(Object.values(doc.bodies).map((m) => m.name));
  const names = {} as Record<BodyId, string>;
  let next = 1;
  for (const id of ids) {
    while (taken.has(`Body${next}`)) next++;
    const name = `Body${next}`;
    names[id] = name;
    taken.add(name);
  }
  return names;
}

/**
 * Names of the features whose references point into feature `id`: `<id>/…`
 * reference IDs (a sketch's profiles), and bodies it made (`<id>:<n>`, a
 * Remove or an extrude's picked bodies, ADR-0030).
 */
function featuresReferring(draft: DocumentDraft, id: FeatureId): string[] {
  const prefix = `${id}/`;
  const bodies = `${id}:`;
  // A script's geometry is its generated features' (ADR-0070 §1), and a
  // plugin feature's (ADR-0077 §3): any stored reference into it — a face's
  // name, an edge's, a body, a profile — uses it.
  const type = draft.features.find((f) => f.id === id)?.type;
  const script = type !== undefined && makesFeatures(type);
  const ids = new Set<string>(draft.features.map((f) => f.id));
  return draft.features
    .filter(
      (f) =>
        f.id !== id &&
        ((script && referencedFeatures(f as Feature, ids).includes(id)) ||
          Object.values(f.inputs).some(
            (input) =>
              input.kind === 'ref' &&
              input.refs.some(
                (ref) =>
                  ref.id === id ||
                  ref.id.startsWith(prefix) ||
                  (ref.kind === 'body' && ref.id.startsWith(bodies)),
              ),
          )),
    )
    .map((f) => f.name);
}

function findFeature(draft: DocumentDraft, id: FeatureId) {
  const feature = draft.features.find((f) => f.id === id);
  if (!feature) throw new CommandError(`Feature ${id} doesn't exist.`);
  return feature;
}

function findParameter(draft: DocumentDraft, id: ParameterId) {
  const parameter = draft.parameters.find((p) => p.id === id);
  if (!parameter) throw new CommandError(`Parameter ${id} doesn't exist.`);
  return parameter;
}

/**
 * Why `name` can't name a new parameter, with `taken` the names in use (user
 * and model parameters); undefined when it can.
 */
export function parameterNameProblem(
  name: string,
  taken: { has(name: string): boolean },
): string | undefined {
  if (!PARAMETER_NAME.test(name))
    return `"${name}" isn't a valid parameter name: use a letter or _ followed by letters, digits or _.`;
  if (isReservedName(name)) return `"${name}" is a unit, function or constant; pick another name.`;
  if (taken.has(name)) return `A parameter named "${name}" already exists.`;
  return undefined;
}

function checkParameterName(draft: DocumentDraft, name: string): void {
  if (!PARAMETER_NAME.test(name) || isReservedName(name)) {
    throw new CommandError(parameterNameProblem(name, new Set()) as string);
  }
  if (parameterNames(draft).has(name)) {
    throw new CommandError(`A parameter named "${name}" already exists.`);
  }
}

/** Every expression inside features: `expr` inputs and sketch dimensions. */
function* featureExpressions(draft: ExtrudoDocument | DocumentDraft): Generator<{
  feature: Feature;
  holder: { expr: string; paramName?: string; driven?: boolean };
  dimension: boolean;
}> {
  for (const feature of draft.features) {
    for (const input of Object.values(feature.inputs)) {
      if (input.kind === 'expr') yield { feature, holder: input, dimension: false };
      else if (input.kind === 'sketchData') {
        for (const holder of Object.values(input.sketch.dimensions)) {
          yield { feature, holder, dimension: true };
        }
      }
    }
  }
}

/**
 * Something whose expression names a parameter (ADR-0086 §4): what the
 * Parameters dialog lists as "Used by", and what deleting the parameter is
 * refused over.
 */
export type ParameterUse =
  /** A user parameter's expression. */
  | { kind: 'parameter'; id: ParameterId; name: string }
  /** A user parameter's slider range (ADR-0086 §2). */
  | { kind: 'range'; id: ParameterId; name: string; field: 'min' | 'max' | 'step' }
  /**
   * A feature input or a sketch dimension; `paramName` is its model parameter
   * (`d4`) when it has one, and `dimension` says it is a sketch dimension.
   */
  | {
      kind: 'feature';
      featureId: FeatureId;
      feature: string;
      paramName?: string;
      dimension: boolean;
    }
  /** A joint's limit (ADR-0081 §4). */
  | { kind: 'joint'; joint: string; end: 'min' | 'max'; quantity: 'travel' | 'angle' };

/**
 * Everything whose expression names the parameter `name`, in document order:
 * user parameters (their expression, then their slider ranges), feature
 * inputs and sketch dimensions, joint limits. A driven dimension only records
 * what it measured, and the model parameter `name` itself isn't its own user.
 */
export function parameterUsers(doc: ExtrudoDocument | DocumentDraft, name: string): ParameterUse[] {
  return [...usesOf(doc, name, new Set())];
}

/**
 * Every name that `parameterUsers` finds a use of, in one pass over the
 * document: for a parameter name, `parameterUsers(doc, name)` is empty exactly
 * when the set lacks it. The same rules: a parameter's expression doesn't use
 * its own name, a feature input or sketch dimension doesn't use its own model
 * parameter, and a driven dimension uses nothing.
 */
export function usedParameterNames(doc: ExtrudoDocument | DocumentDraft): Set<string> {
  const used = new Set<string>();
  const add = (text: string, own?: string) => {
    for (const name of mentionedNames(text)) if (name !== own) used.add(name);
  };
  for (const p of doc.parameters) add(p.expression, p.name);
  for (const p of doc.parameters) {
    for (const field of ['min', 'step', 'max'] as const) {
      const text = p.customizer?.[field];
      if (text !== undefined) add(text);
    }
  }
  for (const { holder } of featureExpressions(doc)) {
    if (!holder.driven) add(holder.expr, holder.paramName);
  }
  for (const joint of doc.joints ?? []) {
    if (joint.min) add(joint.min.expr);
    if (joint.max) add(joint.max.expr);
  }
  return used;
}

function* usesOf(
  doc: ExtrudoDocument | DocumentDraft,
  name: string,
  except: ReadonlySet<object>,
): Generator<ParameterUse> {
  for (const p of doc.parameters) {
    if (p.name !== name && mentions(p.expression, name)) {
      yield { kind: 'parameter', id: p.id, name: p.name };
    }
  }
  for (const p of doc.parameters) {
    for (const field of ['min', 'step', 'max'] as const) {
      const text = p.customizer?.[field];
      if (text !== undefined && mentions(text, name)) {
        yield { kind: 'range', id: p.id, name: p.name, field };
      }
    }
  }
  for (const { feature, holder, dimension } of featureExpressions(doc)) {
    if (except.has(holder) || holder.driven || holder.paramName === name) continue;
    if (!mentions(holder.expr, name)) continue;
    yield {
      kind: 'feature',
      featureId: feature.id,
      feature: feature.name,
      ...(holder.paramName === undefined ? {} : { paramName: holder.paramName }),
      dimension,
    };
  }
  for (const joint of doc.joints ?? []) {
    const quantity = joint.type === 'slider' ? 'travel' : 'angle';
    if (joint.min && mentions(joint.min.expr, name)) {
      yield { kind: 'joint', joint: joint.name, end: 'min', quantity };
    }
    if (joint.max && mentions(joint.max.expr, name)) {
      yield { kind: 'joint', joint: joint.name, end: 'max', quantity };
    }
  }
}

/**
 * Refuses, with a message naming them, if any expression outside `except`
 * refers to the parameter `name` (before deleting it, or the dimensions
 * that carry it). Parameters and named sketch dimensions are listed by
 * name, feature inputs and other dimensions by their feature.
 */
export function refuseIfUsed(
  draft: DocumentDraft,
  name: string,
  except: ReadonlySet<object> = new Set(),
): void {
  const users = new Set<string>();
  for (const use of usesOf(draft, name, except)) {
    if (use.kind === 'parameter') users.add(`\`${use.name}\``);
    else if (use.kind === 'range') users.add(`the slider range of \`${use.name}\``);
    else if (use.kind === 'feature') {
      users.add(use.dimension && use.paramName ? `\`${use.paramName}\`` : use.feature);
    } else {
      users.add(`${use.joint}'s ${use.end === 'min' ? 'minimum' : 'maximum'} ${use.quantity}`);
    }
  }
  if (users.size > 0) {
    const list = [...users];
    throw new CommandError(
      `\`${name}\` is used by ${listOf(list)}. Change ${list.length === 1 ? 'that' : 'those'} first.`,
    );
  }
}

function listOf(items: string[]): string {
  return items.length === 1
    ? (items[0] as string)
    : `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
}

function requireName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) throw new CommandError("The name can't be empty.");
  return trimmed;
}
