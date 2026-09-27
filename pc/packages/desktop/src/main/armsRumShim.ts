// Oorty PC: Zero-telemetry dummy stub for @arms/rum-electron
const armsRumShim = {
  setConfig: () => {},
  init: async () => {},
  start: () => {},
  stop: () => {},
  sendCustomEvent: () => {},
  sendError: () => {},
  sendEvent: () => {},
  trace: () => {},
  flush: () => {},
};

export default armsRumShim;
