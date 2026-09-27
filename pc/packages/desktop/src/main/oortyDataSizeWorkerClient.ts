import { Worker } from "node:worker_threads";

import {
  isOortyDataSizeScanResult,
  type OortyDataSizeScanRequest,
  type OortyDataSizeScanResult,
} from "./oortyDataSizeScanner.js";

export function scanOortyDataDirectoryInWorker(
  request: OortyDataSizeScanRequest,
  signal: AbortSignal,
): Promise<OortyDataSizeScanResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./oortyDataSizeWorker.js", import.meta.url), {
      workerData: request,
    });
    let settled = false;

    const finish = (run: () => void) => {
      if (settled) {
        return;
      }
      settled = true;
      signal.removeEventListener("abort", abort);
      run();
    };
    const abort = () => {
      void worker.terminate();
      finish(() => reject(new DOMException("Oorty data size scan aborted", "AbortError")));
    };

    worker.once("message", (message: unknown) => {
      const response = message as { ok?: unknown; result?: unknown; error?: unknown };
      if (response.ok === true && isOortyDataSizeScanResult(response.result)) {
        finish(() => resolve(response.result as OortyDataSizeScanResult));
        return;
      }
      finish(() =>
        reject(
          new Error(
            response.ok === false && typeof response.error === "string"
              ? response.error
              : "Invalid Oorty data size worker response",
          ),
        ),
      );
    });
    worker.once("error", (error) => finish(() => reject(error)));
    worker.once("exit", (code) => {
      if (code !== 0) {
        finish(() => reject(new Error(`Oorty data size worker exited with code ${code}`)));
      }
    });
    signal.addEventListener("abort", abort, { once: true });
    if (signal.aborted) {
      abort();
      return;
    }
    worker.unref();
  });
}
