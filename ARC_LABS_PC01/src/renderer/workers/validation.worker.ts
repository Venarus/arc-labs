/**
 * Web worker: project validation off the UI thread. Large documents can take
 * noticeable time to validate; the interface stays responsive meanwhile.
 */
import { validateProjectDocument, type ProjectValidationReport } from '../../core/validation/projectValidator';
import type { ComponentDefinition } from '../../shared/contract/types';

export interface ValidationRequest {
  id: number;
  document: unknown;
  libraryDefinitions: ComponentDefinition[];
}

export interface ValidationResponse {
  id: number;
  report?: ProjectValidationReport;
  durationMs?: number;
  error?: string;
}

self.addEventListener('message', (event: MessageEvent<ValidationRequest>) => {
  const { id, document, libraryDefinitions } = event.data;
  let response: ValidationResponse;
  try {
    const started = performance.now();
    const library = new Map(libraryDefinitions.map((definition) => [definition.id, definition]));
    const report = validateProjectDocument(document, (definitionId) => library.get(definitionId));
    response = { id, report, durationMs: performance.now() - started };
  } catch (error) {
    response = { id, error: error instanceof Error ? error.message : String(error) };
  }
  self.postMessage(response);
});
