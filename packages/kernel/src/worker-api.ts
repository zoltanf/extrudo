import * as Comlink from 'comlink';
import { meshBuffers } from './mesh';
import type { RecomputeResult } from './recompute/types';
import type { KernelApi, KernelService } from './service';

/**
 * A worker's RPC surface over a `KernelService`: the service itself, with
 * mesh buffers transferred instead of copied. Shared by the app's kernel
 * worker and the dialog debug page's (`debug-worker.ts`).
 */
export function workerApi(service: KernelService): KernelApi {
  return {
    init: () => service.init(),
    addFont: (id, bytes) => service.addFont(id, bytes),
    addFile: (id, bytes, mediaType, fileName) => service.addFile(id, bytes, mediaType, fileName),
    enableMeshes: () => service.enableMeshes(),
    enableScripts: () => service.enableScripts(),
    enableOpenscad: () => service.enableOpenscad(),
    scadParameters: (id) => service.scadParameters(id),
    runPluginCommand: (request) => service.runPluginCommand(request),
    recompute: async (request, onFeature) => transfer(await service.recompute(request, onFeature)),
    preview: async (request, onFeature) => transfer(await service.preview(request, onFeature)),
    endPreview: () => service.endPreview(),
    reference: (body, kind, index, base) => service.reference(body, kind, index, base),
    tangentChain: (body, index, base, kind) => service.tangentChain(body, index, base, kind),
    smoothFaces: (body, faces, base, keepRounds) =>
      service.smoothFaces(body, faces, base, keepRounds),
    meshRegions: async (body, tolerance, base) => {
      const regions = await service.meshRegions(body, tolerance, base);
      return regions
        ? Comlink.transfer(regions, [
            regions.surfaceOf.buffer,
            regions.kinds.buffer,
          ] as ArrayBuffer[])
        : undefined;
    },
    removeFacesPick: (body, faces, base) => service.removeFacesPick(body, faces, base),
    exportMeshes: async (bodies, tessellation, onProgress) => {
      const meshes = await service.exportMeshes(bodies, tessellation, onProgress);
      return Comlink.transfer(
        meshes,
        meshes.flatMap(({ mesh }) => [mesh.positions.buffer, mesh.indices.buffer] as ArrayBuffer[]),
      );
    },
    exportStep: (bodies) => service.exportStep(bodies),
    storedShapeToStep: (text, chain, options) => service.storedShapeToStep(text, chain, options),
    measureStoredShape: (text, chain) => service.measureStoredShape(text, chain),
    measureBodies: (bodies) => service.measureBodies(bodies),
    describeStoredShape: (text, chain, ask) => service.describeStoredShape(text, chain, ask),
    describeBodies: (bodies, near) => service.describeBodies(bodies, near),
    exportScad: (options) => service.exportScad(options),
    inspect: (targets) => service.inspect(targets),
    inspectNamed: (targets) => service.inspectNamed(targets),
    topology: (body, options) => service.topology(body, options),
    interference: (bodies) => service.interference(bodies),
    resolveJoint: (joint) => service.resolveJoint(joint),
    resolveAnnotation: (annotation) => service.resolveAnnotation(annotation),
    checkJoint: (request, onProgress) => service.checkJoint(request, onProgress),
    cancelCheck: () => service.cancelCheck(),
    sheetViews: (requests, onView) => service.sheetViews(requests, onView),
    cancelSheetViews: () => service.cancelSheetViews(),
    resolveSheet: (sheet) => service.resolveSheet(sheet),
    sheetParts: (sheet) => service.sheetParts(sheet),
    debugTestPart: async () => {
      const part = await service.debugTestPart();
      return Comlink.transfer(part, meshBuffers(part.mesh));
    },
    debugCrash: () => service.debugCrash(),
    stats: () => service.stats(),
    heap: () => service.heap(),
  };
}

function transfer(result: RecomputeResult): RecomputeResult {
  if (result.status !== 'done') return result;
  const buffers = [
    ...result.bodies.flatMap((body) => (body.mesh ? meshBuffers(body.mesh) : [])),
    ...(result.tools ?? []).flatMap((tool) => meshBuffers(tool.mesh)),
    ...(result.base ?? []).flatMap((body) => (body.mesh ? meshBuffers(body.mesh) : [])),
  ];
  return Comlink.transfer(result, buffers);
}
