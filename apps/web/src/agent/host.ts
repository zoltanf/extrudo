/**
 * What the agent tools need from the open design (P6-08, ADR-0087 §5): the
 * shell implements `AgentHost` in `AppShell`, the way it wires the native
 * menus, and registers it while the design is open (`agentHosts`). The tools
 * stay plain functions over it, tested with a fake.
 */
import type {
  Annotation,
  AnnotationReport,
  BodyId,
  Command,
  DocumentStore,
  FeatureId,
  GeomRef,
  ModelStore,
  SessionStore,
  SketchData,
} from '@extrudo/core';
import type { BodyTopology, Inspection, NamedTarget, SheetModelKernel } from '@extrudo/kernel';
import type { SketchStatus } from '@extrudo/sketch/inference';
import { createStore } from 'zustand/vanilla';
import type { OpenSketch } from '../annotations/anchor';
import type { AgentExportFormat } from '../platform/agent';
import type { SheetFieldExtras } from '../sheets/sheetParts';
import type { SheetViewsKernel } from '../sheets/viewRunner';
import type { SnapshotOptions } from '../viewport/snapshotView';

/** A body as `get_bodies` answers it. */
export interface AgentBody {
  id: string;
  name: string;
  /** `#rrggbb`; absent: the theme's default body colour. */
  color?: string;
  /** 0.1–1; absent: opaque. */
  opacity?: number;
  /** mm³ */
  volume: number;
  /** mm */
  box: { min: [number, number, number]; max: [number, number, number] } | undefined;
  visible: boolean;
}

/** Two bodies that share volume, as `check_interference` answers them. */
export interface AgentInterference {
  a: string;
  b: string;
  /** mm³ */
  volume: number;
  /** mm */
  box: { min: readonly [number, number, number]; max: readonly [number, number, number] };
}

/** One of the app's commands, as `list_commands` lists it. */
export interface AgentCommand {
  id: string;
  label: string;
  group: string;
  unavailable?: string;
  run(): void;
}

/**
 * What the sheet tools ask of the kernel (P6-24 S6): the project's `Recomputer`, which
 * draws views, resolves anchors, reads parts lists and gives a reference with its
 * fingerprint by its persistent name.
 */
export interface AgentSheetKernel extends SheetModelKernel, SheetViewsKernel {
  reference(
    body: BodyId,
    kind: 'vertex' | 'edge' | 'face',
    name: string,
  ): Promise<GeomRef | undefined>;
}

/** A sketch solved with the shell's solver, nothing stored (ADR-0171 slice 3). */
export interface AgentSketchSolve {
  ok: boolean;
  /** Where the solve puts what it moved, as `setSketchGeometry` takes it. */
  points: Record<string, { x: number; y: number }>;
  radii: Record<string, number>;
  status: SketchStatus;
}

export interface AgentHost {
  /** The open design's project id. */
  readonly designId: string;
  readonly store: DocumentStore;
  readonly session: SessionStore;
  readonly model: ModelStore<unknown>;
  /** The shell's `apply`: the commands in one step, and the sketches they touch re-solved. */
  apply(commands: readonly Command<unknown>[]): void;
  /** Resolves once a change can be applied with its sketches solved (the solver is in). */
  ready(): Promise<void>;
  /**
   * Solves `data` (default: the stored sketch) with the document's dimension values and
   * changes nothing. Undefined while the solver isn't in, and while the person has a sketch
   * open for editing (the shell's solver is that sketch's) (ADR-0171 slice 3).
   */
  solveSketch(feature: FeatureId, data?: SketchData): AgentSketchSolve | undefined;
  /** The bodies at the marker with their measures (the kernel's, as Print Info's). */
  bodies(): Promise<AgentBody[]>;
  /** The pairs of these bodies (at the marker) that share volume; touching ones aren't. */
  interference(bodies: readonly string[]): Promise<AgentInterference[]>;
  /**
   * Measures bodies, faces, edges and vertices given by persistent name, at the marker
   * (ADR-0171 slice 2): the kernel's `Inspection`. Rejects with the kernel's message when a
   * body or a name isn't there.
   */
  measure(targets: readonly NamedTarget[]): Promise<Inspection>;
  /** A body's faces, and with `edges` its edges, by persistent name with their measures. */
  topology(body: BodyId, options?: { edges?: boolean }): Promise<BodyTopology>;
  /**
   * Where an annotation would be in the model at the marker (ADR-0126 §4): its
   * reference resolved, with the current name and fingerprint. Undefined while
   * the kernel can't say.
   */
  resolveAnnotation(annotation: Annotation): Promise<AnnotationReport | undefined>;
  /** The sketch open for editing and its plane, if one is: its notes are drawn even hidden. */
  openSketch?(): OpenSketch | undefined;
  /**
   * A square PNG of the model, `size` px, through a camera of its own (the
   * person's view doesn't move); null when the view isn't drawn or none of
   * `options.bodies` is shown.
   */
  snapshot(size: number, options?: SnapshotOptions): Promise<Blob | null>;
  commands(): readonly AgentCommand[];
  undo(): void;
  redo(): void;
  save(): Promise<void>;
  /**
   * The bodies as a file's bytes: exactly `bodies` (ids, hidden ones included) when given,
   * else the visible ones (all when none is).
   */
  exportModel(format: AgentExportFormat, bodies?: readonly string[]): Promise<Uint8Array>;
  /** The kernel the sheet tools use; undefined while it isn't there. */
  sheetKernel(): AgentSheetKernel | undefined;
  /** What the export dialog fills fields with: the newest version, the filament's density. */
  sheetFields(): Promise<SheetFieldExtras>;
  /** Finish Drawing, the app's way, when the drawing is open: back to the model. */
  finishDrawing(): void;
  /** An SVG of a sheet (`paper` mm) as a PNG, its longer side `size` px; null if it fails. */
  sheetPng(
    svg: string,
    paper: { width: number; height: number },
    size: number,
  ): Promise<Blob | null>;
}

/**
 * The bodies an export takes: `ids` when given (hidden ones included), else the shown ones,
 * else all (as the Export dialog starts). Both the shell's host and the tool's answer use it.
 */
export function exportedEntries<T extends { id: string; display: string }>(
  entries: readonly T[],
  ids?: readonly string[],
): T[] {
  if (ids) return entries.filter((e) => ids.includes(e.id));
  const shown = entries.filter((e) => e.display !== 'hidden');
  return shown.length > 0 ? shown : [...entries];
}

/** The open design's host, while one is open. */
export const agentHosts = createStore<{ host: AgentHost | undefined }>()(() => ({
  host: undefined,
}));

/** Registers the shell's host; the returned function unregisters it (if still current). */
export function registerAgentHost(host: AgentHost): () => void {
  agentHosts.setState({ host });
  return () => {
    if (agentHosts.getState().host === host) agentHosts.setState({ host: undefined });
  };
}

/** Resolves with the host of design `id` once it is registered; rejects after `timeoutMs`. */
export function waitForHost(id: string, timeoutMs = 30_000): Promise<AgentHost> {
  const current = agentHosts.getState().host;
  if (current?.designId === id) return Promise.resolve(current);
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe();
      reject(new Error(`The design didn't open within ${timeoutMs / 1000} s.`));
    }, timeoutMs);
    const unsubscribe = agentHosts.subscribe(({ host }) => {
      if (host?.designId !== id) return;
      clearTimeout(timer);
      unsubscribe();
      resolve(host);
    });
  });
}

/**
 * Resolves once the model is computed for the document as it is now (or
 * failed), or after `timeoutMs`, so a change's answer can say how it went.
 */
export function settled(host: AgentHost, timeoutMs = 30_000): Promise<void> {
  const done = () => {
    const model = host.model.getState();
    // A failed recompute is an answer too (it sets no `doc`): say so instead of waiting.
    return (
      model.status === 'failed' ||
      (model.status !== 'computing' && model.doc === host.store.getState().doc)
    );
  };
  if (done()) return Promise.resolve();
  return new Promise((resolve) => {
    const finish = () => {
      clearTimeout(timer);
      unsubscribe();
      resolve();
    };
    const timer = setTimeout(finish, timeoutMs);
    const unsubscribe = host.model.subscribe(() => {
      if (done()) finish();
    });
  });
}
