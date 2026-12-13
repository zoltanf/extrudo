import * as Comlink from 'comlink';
import type { KernelConnection } from './client';
import type { KernelApi } from './service';

/** Starts the kernel in a module Web Worker. Pass this to `new KernelClient(…)`. */
export function spawnBrowserKernel(): KernelConnection {
  return connect(
    new Worker(new URL('./worker.ts', import.meta.url), { type: 'module', name: 'extrudo-kernel' }),
  );
}

/**
 * The dialog debug page's kernel (`#/debug/dialog`): the app's kernel plus
 * the engine's test feature types (`debug-worker.ts`). Not for projects.
 */
export function spawnDebugKernel(): KernelConnection {
  return connect(
    new Worker(new URL('./debug-worker.ts', import.meta.url), {
      type: 'module',
      name: 'extrudo-kernel-debug',
    }),
  );
}

/**
 * Connects to a kernel worker someone else started: the app's own entry
 * (`apps/web/src/project/kernelWorker.ts`), which is the kernel's
 * (`serveKernel`, `@extrudo/kernel/worker`) plus the script runner the kernel
 * may not import itself (ADR-0070 §2).
 */
export function connectKernelWorker(worker: Worker): KernelConnection {
  return connect(worker);
}

function connect(worker: Worker): KernelConnection {
  const api = Comlink.wrap<KernelApi>(worker);
  // Callbacks cross the worker boundary as proxies.
  // (A Comlink proxy has no own keys to spread, so every method is listed.)
  const proxied: KernelApi = {
    init: () => api.init(),
    addFont: (id, bytes) => api.addFont(id, bytes),
    addFile: (id, bytes, mediaType, fileName) => api.addFile(id, bytes, mediaType, fileName),
    enableMeshes: () => api.enableMeshes(),
    enableScripts: () => api.enableScripts(),
    enableOpenscad: () => api.enableOpenscad(),
    scadParameters: (id) => api.scadParameters(id),
    runPluginCommand: (request) => api.runPluginCommand(request),
    recompute: (request, onFeature) =>
      api.recompute(request, onFeature && Comlink.proxy(onFeature)),
    preview: (request, onFeature) => api.preview(request, onFeature && Comlink.proxy(onFeature)),
    endPreview: () => api.endPreview(),
    reference: (body, kind, index, base) => api.reference(body, kind, index, base),
    tangentChain: (body, index, base, kind) => api.tangentChain(body, index, base, kind),
    smoothFaces: (body, faces, base, keepRounds) => api.smoothFaces(body, faces, base, keepRounds),
    meshRegions: (body, tolerance, base) => api.meshRegions(body, tolerance, base),
    removeFacesPick: (body, faces, base) => api.removeFacesPick(body, faces, base),
    exportMeshes: (bodies, tessellation, onProgress) =>
      api.exportMeshes(bodies, tessellation, onProgress && Comlink.proxy(onProgress)),
    exportStep: (bodies) => api.exportStep(bodies),
    storedShapeToStep: (text, chain, options) => api.storedShapeToStep(text, chain, options),
    measureStoredShape: (text, chain) => api.measureStoredShape(text, chain),
    measureBodies: (bodies) => api.measureBodies(bodies),
    describeStoredShape: (text, chain, ask) => api.describeStoredShape(text, chain, ask),
    describeBodies: (bodies, near) => api.describeBodies(bodies, near),
    exportScad: (options) => api.exportScad(options),
    inspect: (targets) => api.inspect(targets),
    inspectNamed: (targets) => api.inspectNamed(targets),
    topology: (body, options) => api.topology(body, options),
    interference: (bodies) => api.interference(bodies),
    resolveJoint: (joint) => api.resolveJoint(joint),
    resolveAnnotation: (annotation) => api.resolveAnnotation(annotation),
    checkJoint: (request, onProgress) =>
      api.checkJoint(request, onProgress && Comlink.proxy(onProgress)),
    cancelCheck: () => api.cancelCheck(),
    sheetViews: (requests, onView) => api.sheetViews(requests, onView && Comlink.proxy(onView)),
    cancelSheetViews: () => api.cancelSheetViews(),
    resolveSheet: (sheet) => api.resolveSheet(sheet),
    sheetParts: (sheet) => api.sheetParts(sheet),
    debugTestPart: () => api.debugTestPart(),
    debugCrash: () => api.debugCrash(),
    stats: () => api.stats(),
    heap: () => api.heap(),
  };
  return {
    api: proxied,
    terminate: () => {
      api[Comlink.releaseProxy]();
      worker.terminate();
    },
    onFatal: (listener) => {
      worker.addEventListener('error', (event) => {
        listener(new Error(event.message || 'the kernel worker failed'));
      });
    },
  };
}
