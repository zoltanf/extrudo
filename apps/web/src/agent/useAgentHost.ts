/**
 * The shell's side of the agent tools (P6-08, ADR-0087 §5): `AppShell` hands
 * its stores, `apply`, commands, kernel and autosave to this hook, which
 * registers an `AgentHost` for the open design while the shell is mounted. The
 * host reads the latest of each through a ref, so it is registered once per
 * design and never holds a stale command list. Only where the platform has an
 * agent bridge (the desktop): on the web nothing is registered.
 */
import type {
  Annotation,
  AnnotationReport,
  BodyId,
  Command,
  DocumentStore,
  ModelStore,
  SessionStore,
  Sheet,
  SheetAnchors,
  SheetParts,
} from '@extrudo/core';
import {
  type BodyTopology,
  type ExportBody,
  type Inspection,
  type Interference,
  type ModelExporter,
  meshBodies,
  meshBytes,
  type NamedTarget,
  RESOLUTIONS,
  stepBody,
} from '@extrudo/kernel';
import { useEffect, useRef } from 'react';
import type { OpenSketch } from '../annotations/anchor';
import type { MeasureKernel } from '../measure/inspection';
import type { AgentExportFormat } from '../platform/agent';
import { finishDrawing } from '../sheets/mode';
import type { SheetFieldExtras } from '../sheets/sheetParts';
import { sheetSvgSnapshot } from '../sheets/snapshot';
import type { SheetViewsKernel } from '../sheets/viewRunner';
import { bodyEntries } from '../shell/bodies';
import type { AppCommand } from '../shell/commands';
import type { ToolHost } from '../sketch/tools/host';
import { APP_VERSION } from '../version';
import type { ViewportStore } from '../viewport/store';
import {
  type AgentBody,
  type AgentHost,
  type AgentSheetKernel,
  exportedEntries,
  registerAgentHost,
} from './host';

export interface AgentShell {
  enabled: boolean;
  store: DocumentStore;
  session: SessionStore;
  model: ModelStore<unknown>;
  viewport: ViewportStore;
  kernel:
    | (ModelExporter &
        MeasureKernel &
        Partial<{
          interference(bodies: readonly BodyId[]): Promise<Interference[]>;
          // Measuring by persistent name (ADR-0171 slice 2).
          inspectNamed(targets: readonly NamedTarget[]): Promise<Inspection>;
          topology(body: BodyId, options?: { edges?: boolean }): Promise<BodyTopology>;
          resolveAnnotation(annotation: Annotation): Promise<AnnotationReport | undefined>;
          // The sheet tools' calls (P6-24 S6): the project's `Recomputer` has them all.
          sheetViews: SheetViewsKernel['sheetViews'];
          cancelSheetViews(): void;
          bodyVersions(): Record<BodyId, string>;
          resolveSheet(
            sheet: Sheet,
            options?: { quiet?: boolean },
          ): Promise<SheetAnchors | undefined>;
          sheetParts(sheet: Sheet, options?: { quiet?: boolean }): Promise<SheetParts | undefined>;
        }>)
    | undefined;
  apply(command: Command<unknown>): void;
  commands: readonly AppCommand[];
  save(): Promise<void>;
  /** The sketch open for editing and its plane, if one is (screenshot badges, ADR-0126 S4). */
  openSketch?(): OpenSketch | undefined;
  /** The sketch tools' host (loaded lazily): its `apply` solves, once its solver is in. */
  toolHost: Pick<ToolHost, 'whenSolverReady' | 'solveSketch'> | undefined;
  /** What the export dialog fills a sheet's fields with (the newest version, the filament). */
  sheetFields(): Promise<SheetFieldExtras>;
}

/** The bodies an export takes (`exportedEntries`: those asked for, else the shown ones, else all). */
function exportBodies(shell: AgentShell, ids?: readonly string[]): ExportBody[] {
  const { doc } = shell.store.getState();
  const model = shell.model.getState();
  const names = new Map((doc.components ?? []).map((c) => [c.id, c.name]));
  const entries = bodyEntries(doc, model.bodies, model.origins);
  return exportedEntries(entries, ids).map((entry) => {
    const component = entry.component === undefined ? undefined : names.get(entry.component);
    return {
      id: entry.id,
      meta: entry.meta,
      ...(entry.mesh && { mesh: true }),
      ...(entry.component !== undefined &&
        component !== undefined && { component: { id: entry.component, name: component } }),
    };
  });
}

function createShellHost(designId: string, current: { current: AgentShell }): AgentHost {
  const shell = () => current.current;
  const command = (id: string) => shell().commands.find((c) => c.id === id);
  return {
    designId,
    store: shell().store,
    session: shell().session,
    model: shell().model,
    apply(commands) {
      const { apply, store } = shell();
      // The shell's `apply` takes one command; several go in one step of their own.
      if (commands.length === 1) {
        apply(commands[0] as Command<unknown>);
        return;
      }
      store.getState().beginTransaction(commands[0]?.label ?? 'Agent');
      try {
        for (const c of commands) apply(c);
        store.getState().commitTransaction();
      } catch (error) {
        store.getState().cancelTransaction();
        throw error;
      }
    },
    async bodies() {
      const { store, model, kernel } = shell();
      const { doc } = store.getState();
      const state = model.getState();
      const entries = bodyEntries(doc, state.bodies, state.origins);
      const inspection = kernel
        ? await kernel.inspect(entries.map((e) => ({ kind: 'body', body: e.id, index: 0 })))
        : undefined;
      return entries.map((entry, i): AgentBody => {
        const item = inspection?.items[i];
        const body = item?.kind === 'body' ? item : undefined;
        return {
          id: entry.id,
          name: entry.meta.name,
          ...(entry.meta.color !== undefined && { color: entry.meta.color }),
          ...(entry.meta.opacity !== undefined && { opacity: entry.meta.opacity }),
          volume: body ? Math.round(body.volume * 1000) / 1000 : Number.NaN,
          box: body ? { min: [...body.bbox.min], max: [...body.bbox.max] } : undefined,
          visible: entry.display !== 'hidden',
        };
      });
    },
    async interference(bodies) {
      const { kernel } = shell();
      if (!kernel?.interference) throw new Error("The geometry kernel isn't ready yet.");
      return kernel.interference(bodies as BodyId[]);
    },
    async measure(targets) {
      const { kernel } = shell();
      if (!kernel?.inspectNamed) throw new Error("The geometry kernel isn't ready yet.");
      return kernel.inspectNamed(targets);
    },
    async topology(body, options) {
      const { kernel } = shell();
      if (!kernel?.topology) throw new Error("The geometry kernel isn't ready yet.");
      return kernel.topology(body, options);
    },
    openSketch: () => shell().openSketch?.(),
    async resolveAnnotation(annotation) {
      return shell().kernel?.resolveAnnotation?.(annotation);
    },
    async ready() {
      // The tool host is a lazy chunk: wait for it (10 s at most), then for its solver.
      for (let i = 0; i < 200 && !shell().toolHost; i++) {
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      await shell().toolHost?.whenSolverReady();
    },
    solveSketch: (feature, data) => shell().toolHost?.solveSketch(feature, data),
    snapshot: (size, options) =>
      shell().viewport.getState().snapshot?.(size, options) ?? Promise.resolve(null),
    commands: () =>
      shell().commands.map(({ id, label, group, unavailable, run }) => ({
        id,
        label,
        group,
        ...(unavailable !== undefined && { unavailable }),
        run,
      })),
    // The shell's own Undo and Redo: they close an open dialog first. A finished
    // sketch's edits are one step for an agent: its Undo reverts them, where the
    // person's reopens the sketch (ADR-0010's amendment of 2026-11-06).
    undo: () => {
      const store = shell().store.getState();
      const run = store.reopenTag === undefined ? command('undo')?.run : undefined;
      (run ?? (() => store.undo()))();
    },
    redo: () => (command('redo')?.run ?? (() => shell().store.getState().redo()))(),
    save: () => shell().save(),
    async exportModel(format: AgentExportFormat, ids?: readonly string[]) {
      const s = shell();
      const { kernel } = s;
      if (!kernel) throw new Error("The geometry kernel isn't ready yet.");
      const name = s.store.getState().doc.name;
      const bodies = exportBodies(s, ids);
      if (bodies.length === 0) throw new Error('There are no bodies to export.');
      if (format === 'step') {
        const solid = bodies.filter((b) => !b.mesh);
        if (solid.length === 0)
          throw new Error('STEP takes only solid bodies, and there are none.');
        return new TextEncoder().encode(await kernel.exportStep(solid.map(stepBody)));
      }
      const meshed = await meshBodies(kernel, bodies, RESOLUTIONS.medium);
      return meshBytes(meshed, format, { application: `Extrudo ${APP_VERSION}`, project: name });
    },
    sheetKernel() {
      // `Recomputer.reference` takes a persistent name as well as a mesh index.
      const k = shell().kernel as (AgentShell['kernel'] & Partial<AgentSheetKernel>) | undefined;
      return k?.sheetViews &&
        k.cancelSheetViews &&
        k.bodyVersions &&
        k.resolveSheet &&
        k.sheetParts &&
        k.reference
        ? (k as AgentSheetKernel)
        : undefined;
    },
    sheetFields: () => shell().sheetFields(),
    finishDrawing() {
      const { store, session, viewport, model } = shell();
      finishDrawing({ store, session, viewport, model });
    },
    sheetPng: (svg, paper, size) => sheetSvgSnapshot(svg, paper, size),
  };
}

/** Registers the open design's `AgentHost` while the shell is mounted (desktop only). */
export function useAgentHost(shell: AgentShell): void {
  const current = useRef(shell);
  current.current = shell;
  const { enabled, store } = shell;
  useEffect(() => {
    if (!enabled) return;
    return registerAgentHost(createShellHost(store.getState().doc.id, current));
  }, [enabled, store]);
}
